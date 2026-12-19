/**
 * 라면 앱 서버리스 AI 보조 (Cloudflare Workers 무료 티어용 단일 파일)
 *
 * 앱은 키를 모른다. 이 Worker 의 POST /api/analyze-ramen 으로 사진(base64 JPEG)이나 OCR 글자만 보낸다.
 * Worker 는 환경변수 GEMINI_API_KEY(시크릿)로 Gemini 를 부르고, 표준 영양성분 JSON 만 돌려준다.
 * POST /api/generate-product-image 는 올린 사진을 바탕으로 깔끔한 스튜디오형 제품 썸네일(base64)을 만들어 돌려준다.
 *
 * 환경변수
 *   GEMINI_API_KEY   (필수, 시크릿)   wrangler secret put GEMINI_API_KEY
 *   GEMINI_MODEL     (선택)           기본 gemini-flash-lite-latest. 쉼표로 여러 개를 주면 404 일 때 다음 모델로.
 *   ALLOWED_ORIGINS  (선택)           쉼표 구분. 기본 GitHub Pages 주소 + 로컬 개발 주소
 *   DAILY_LIMIT      (선택)           전체 하루 호출 수. 기본 200
 *   PER_IP_LIMIT     (선택)           IP 하나당 하루 호출 수. 기본 20
 *   GEMINI_IMAGE_MODEL (선택)         썸네일 생성 모델. 기본 gemini-2.5-flash-image. 쉼표로 여러 개(404 이면 다음)
 *   IMAGE_DAILY_LIMIT  (선택)         썸네일 생성 전체 하루 수. 기본 50 (이미지 생성은 비싸서 따로 센다)
 *   IMAGE_PER_IP_LIMIT (선택)         썸네일 생성 IP당 하루 수. 기본 5
 *   QUOTA            (선택, KV 바인딩) 있으면 하루 한도를 정확히 센다. 없으면 인스턴스 메모리로 대략 센다.
 */

const MAX_BODY = 1_500_000;        // 요청 본문 1.5MB (사진은 앱에서 1280px JPEG 로 줄여 보낸다)
const MAX_TEXT = 4000;             // OCR 글자 최대 길이
const DEFAULT_ORIGINS = [
  "https://killtime4-droid.github.io",
  "http://127.0.0.1",
  "http://localhost",
];
const memoryCount = new Map();     // KV 가 없을 때 쓰는 대략적인 카운터

const PROMPT = `너는 라면 포장 영양성분 판독기다. 주어진 포장 사진(또는 OCR 글자)에서 아래 JSON 하나만 출력한다.
규칙:
- 숫자는 1봉지(1컵) 전체 기준. 100g당 표만 있으면 내용량으로 환산한다. 환산했으면 basis 를 "100g 환산" 으로.
- 나트륨 mg, 열량 kcal, 나머지 g. 읽을 수 없는 값은 null. 추측해서 채우지 않는다.
- form 은 컵·사발·용기면 "컵라면", 아니면 "봉지라면".
- allergy 는 한글 배열(예: ["밀","대두","우유"]). 표시가 없으면 [].
- name 에는 무게 괄호를 넣지 않는다.
형식:
{"name":"","brand":"","country":"","form":"봉지라면","weight":null,"kcal":null,"na":null,"carbo":null,"pro":null,"fat":null,"sugar":null,"sat_fat":null,"allergy":[],"basis":"1개 전체"}`;

const IMAGE_PROMPT = (form, name) => `Using the attached photo as the only reference, create a clean studio e-commerce product thumbnail of this instant ramen ${form === "컵라면" ? "cup" : "package"}${name ? ` ("${name}")` : ""}.
Square 1:1, the whole product centered and upright, soft even lighting, plain light-gray seamless background, gentle shadow.
Keep the real packaging colors, logo placement and printed text as they appear; do not invent new text, prices, badges or extra products. No hands, no table, no clutter.`;

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const cors = corsHeaders(request, env);

    if (request.method === "OPTIONS") return new Response(null, { status: cors ? 204 : 403, headers: cors || {} });
    if (url.pathname === "/health") return json({ ok: true }, 200, cors);
    if (url.pathname === "/api/generate-product-image") return generateImage(request, env, cors);
    if (url.pathname !== "/api/analyze-ramen") return json({ error: "not_found" }, 404, cors);
    if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405, cors);
    if (!cors) return json({ error: "origin_not_allowed" }, 403);
    if (!env.GEMINI_API_KEY) return json({ error: "server_not_configured" }, 500, cors);

    // 크기 제한: 헤더로 먼저 거르고, 실제 본문도 다시 잰다.
    const declared = Number(request.headers.get("content-length") || 0);
    if (declared > MAX_BODY) return json({ error: "too_large", max: MAX_BODY }, 413, cors);
    const raw = await request.text();
    if (raw.length > MAX_BODY) return json({ error: "too_large", max: MAX_BODY }, 413, cors);

    let body;
    try { body = JSON.parse(raw); } catch { return json({ error: "bad_json" }, 400, cors); }
    const image = typeof body.image === "string" ? body.image.replace(/^data:image\/\w+;base64,/, "") : "";
    const text = typeof body.text === "string" ? body.text.slice(0, MAX_TEXT) : "";
    if (!image && text.trim().length < 10) return json({ error: "need_image_or_text" }, 400, cors);
    if (image && !/^[A-Za-z0-9+/=]+$/.test(image.slice(0, 200))) return json({ error: "bad_image" }, 400, cors);

    // 하루 호출량 제한 (전체 + IP별)
    const ip = request.headers.get("cf-connecting-ip") || "unknown";
    const quota = await takeQuota(env, ip);
    if (!quota.ok) return json({ error: "daily_limit", scope: quota.scope }, 429, cors);

    try {
      const result = await askGemini(env, image, text, body.barcode);
      return json({ ok: true, result, model: result._model, remaining: quota.remaining }, 200, cors);
    } catch (error) {
      const status = error.status === 429 ? 429 : 502;
      return json({ error: status === 429 ? "upstream_limit" : "upstream_error", detail: String(error.message || error).slice(0, 200) }, status, cors);
    }
  },
};

function corsHeaders(request, env) {
  const origin = request.headers.get("origin") || "";
  const allowed = (env.ALLOWED_ORIGINS ? env.ALLOWED_ORIGINS.split(",") : DEFAULT_ORIGINS).map((o) => o.trim()).filter(Boolean);
  // 로컬 개발 주소는 포트와 상관없이 허용
  const ok = allowed.some((a) => origin === a || ((a === "http://127.0.0.1" || a === "http://localhost") && origin.startsWith(a + ":")));
  if (!ok) return null;
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
  };
}

function json(data, status = 200, cors = null) {
  return new Response(JSON.stringify(data), {
    status,
    headers: Object.assign({ "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }, cors || {}),
  });
}

// 크기·형식·출처 검사를 마친 요청 본문을 돌려준다. 실패하면 { error: Response }.
async function readBody(request, env, cors) {
  if (request.method !== "POST") return { error: json({ error: "method_not_allowed" }, 405, cors) };
  if (!cors) return { error: json({ error: "origin_not_allowed" }, 403) };
  if (!env.GEMINI_API_KEY) return { error: json({ error: "server_not_configured" }, 500, cors) };
  const declared = Number(request.headers.get("content-length") || 0);
  if (declared > MAX_BODY) return { error: json({ error: "too_large", max: MAX_BODY }, 413, cors) };
  const raw = await request.text();
  if (raw.length > MAX_BODY) return { error: json({ error: "too_large", max: MAX_BODY }, 413, cors) };
  try { return { body: JSON.parse(raw) }; } catch { return { error: json({ error: "bad_json" }, 400, cors) }; }
}

async function generateImage(request, env, cors) {
  const { body, error } = await readBody(request, env, cors);
  if (error) return error;
  const image = typeof body.image === "string" ? body.image.replace(/^data:image\/\w+;base64,/, "") : "";
  if (!image) return json({ error: "need_image" }, 400, cors);
  if (!/^[A-Za-z0-9+/=]+$/.test(image.slice(0, 200))) return json({ error: "bad_image" }, 400, cors);
  const form = body.form === "컵라면" ? "컵라면" : "봉지라면";
  const name = typeof body.name === "string" ? body.name.replace(/["\\\n\r]/g, " ").trim().slice(0, 60) : "";

  const ip = request.headers.get("cf-connecting-ip") || "unknown";
  const quota = await takeQuota(env, ip, "img", Number(env.IMAGE_DAILY_LIMIT || 50), Number(env.IMAGE_PER_IP_LIMIT || 5));
  if (!quota.ok) return json({ error: "daily_limit", scope: quota.scope }, 429, cors);

  const models = (env.GEMINI_IMAGE_MODEL || "gemini-2.5-flash-image").split(",").map((m) => m.trim()).filter(Boolean);
  let last = null;
  for (const model of models) {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": env.GEMINI_API_KEY },
      body: JSON.stringify({
        contents: [{ parts: [{ text: IMAGE_PROMPT(form, name) }, { inline_data: { mime_type: "image/jpeg", data: image } }] }],
        generationConfig: { responseModalities: ["IMAGE"], imageConfig: { aspectRatio: "1:1" } },
      }),
    });
    if (res.ok) {
      const data = await res.json();
      const parts = (((data.candidates || [])[0] || {}).content || { parts: [] }).parts || [];
      const pic = parts.map((p) => p.inline_data || p.inlineData).find((d) => d && d.data);
      if (!pic) return json({ error: "no_image" }, 502, cors);
      const mime = /^image\/(png|jpeg|webp)$/.test(pic.mime_type || pic.mimeType || "") ? (pic.mime_type || pic.mimeType) : "image/png";
      return json({ ok: true, image: `data:${mime};base64,${pic.data}`, model, remaining: quota.remaining }, 200, cors);
    }
    last = res.status;
    if (res.status !== 404) break;
  }
  return json({ error: last === 429 ? "upstream_limit" : "upstream_error", detail: `HTTP ${last}` }, last === 429 ? 429 : 502, cors);
}

async function takeQuota(env, ip, bucket = "q", dailyOverride, ipOverride) {
  const day = new Date().toISOString().slice(0, 10);
  const dailyLimit = dailyOverride || Number(env.DAILY_LIMIT || 200);
  const ipLimit = ipOverride || Number(env.PER_IP_LIMIT || 20);
  const keys = { all: `${bucket}:${day}:all`, ip: `${bucket}:${day}:ip:${ip}` };
  const get = async (k) => env.QUOTA ? Number((await env.QUOTA.get(k)) || 0) : (memoryCount.get(k) || 0);
  const put = async (k, v) => env.QUOTA ? env.QUOTA.put(k, String(v), { expirationTtl: 60 * 60 * 36 }) : memoryCount.set(k, v);
  const [all, mine] = await Promise.all([get(keys.all), get(keys.ip)]);
  if (all >= dailyLimit) return { ok: false, scope: "global" };
  if (mine >= ipLimit) return { ok: false, scope: "ip" };
  await Promise.all([put(keys.all, all + 1), put(keys.ip, mine + 1)]);
  return { ok: true, remaining: Math.min(dailyLimit - all - 1, ipLimit - mine - 1) };
}

async function askGemini(env, image, text, barcode) {
  const models = (env.GEMINI_MODEL || "gemini-flash-lite-latest,gemini-2.5-flash-lite").split(",").map((m) => m.trim()).filter(Boolean);
  const parts = [{ text: PROMPT + (barcode ? `\n바코드: ${String(barcode).replace(/\D/g, "").slice(0, 14)}` : "") }];
  if (image) parts.push({ inline_data: { mime_type: "image/jpeg", data: image } });
  if (text) parts.push({ text: `OCR 글자:\n${text}` });

  let last = null;
  for (const model of models) {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": env.GEMINI_API_KEY },
      body: JSON.stringify({ contents: [{ parts }], generationConfig: { temperature: 0, responseMimeType: "application/json" } }),
    });
    if (res.ok) {
      const data = await res.json();
      const out = (((data.candidates || [])[0] || {}).content || { parts: [] }).parts.map((p) => p.text || "").join("");
      const parsed = JSON.parse(out.replace(/^```(?:json)?\s*|\s*```$/g, "") || "{}");
      return Object.assign(normalize(parsed), { _model: model });
    }
    last = Object.assign(new Error(`HTTP ${res.status}`), { status: res.status });
    if (res.status !== 404) break;   // 모델 이름이 없을 때만 다음 모델로
  }
  throw last || new Error("no_model");
}

// 표준 스키마로 고정: 숫자는 숫자 또는 null, 상식 범위를 벗어나면 null
function normalize(r) {
  const n = (v, lo, hi) => {
    if (v == null || v === "") return null;
    const x = Number(String(v).replace(/,/g, "").replace(/[^0-9.\-]/g, ""));
    return Number.isFinite(x) && x >= lo && x <= hi ? Math.round(x * 10) / 10 : null;
  };
  const s = (v, max = 80) => (typeof v === "string" ? v.trim().slice(0, max) : "");
  let allergy = r.allergy;
  if (typeof allergy === "string") allergy = allergy.split(/[,·\s]+/);
  return {
    name: s(r.name).replace(/\s*\(\s*\d+(?:\.\d+)?\s*g\s*\)\s*$/, ""),
    brand: s(r.brand, 40),
    country: s(r.country, 20),
    form: /컵|cup|사발|용기/i.test(`${r.form || ""}`) ? "컵라면" : "봉지라면",
    weight: n(r.weight, 10, 2000),
    kcal: n(r.kcal, 20, 2500),
    na: n(r.na, 10, 9000),
    carbo: n(r.carbo, 0, 400),
    pro: n(r.pro, 0, 150),
    fat: n(r.fat, 0, 150),
    sugar: n(r.sugar, 0, 150),
    sat_fat: n(r.sat_fat, 0, 100),
    allergy: Array.isArray(allergy) ? allergy.map((a) => s(String(a), 12)).filter(Boolean).slice(0, 20) : [],
    basis: s(r.basis, 20) || "1개 전체",
  };
}
