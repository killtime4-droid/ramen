/* 돈 드는 API 없이 라면 정보를 찾는 곳.
   1) Open Food Facts: 무료, 키 없음. 바코드로 제품을 찾는다.
   2) 온디바이스 OCR: Tesseract.js(브라우저 안 WASM)로 영양성분표 글자를 읽고, 정규식으로 숫자를 뽑는다.
      글자 인식 데이터는 처음 한 번만 내려받고, 그다음부터는 휴대폰에 저장된 것을 쓴다. 사진은 밖으로 나가지 않는다. */
(function () {
  const OFF_FIELDS = [
    "code", "product_name", "product_name_ko", "generic_name", "brands", "quantity", "product_quantity",
    "serving_size", "serving_quantity", "nutriments", "ingredients_text", "ingredients_text_ko", "ingredients_text_en", "allergens_tags",
    "nutrition_data_per",
  ].join(",");
  const OFF_ALLERGY = {
    "en:gluten": "밀", "en:wheat": "밀", "en:soybeans": "대두", "en:milk": "우유", "en:eggs": "계란",
    "en:crustaceans": "갑각류", "en:molluscs": "연체동물류", "en:fish": "어류", "en:sesame-seeds": "참깨",
    "en:peanuts": "땅콩", "en:nuts": "견과류", "en:pork": "돼지고기", "en:beef": "쇠고기", "en:chicken": "닭고기",
    "en:shrimp": "새우", "en:squid": "오징어", "en:shellfish": "조개류",
  };
  const TESSERACT_URL = "https://cdn.jsdelivr.net/npm/tesseract.js@7.0.0/dist/tesseract.min.js";

  const round1 = (n) => Math.round(n * 10) / 10;

  /* ---------- Open Food Facts ---------- */
  // 찾으면 { found: true, draft, basis }, 없으면 { found: false }, 인터넷이 안 되면 예외.
  async function lookupOFF(code) {
    const url = `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(code)}.json?fields=${OFF_FIELDS}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    let res;
    try {
      res = await fetch(url, { signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }
    if (res.status === 404) return { found: false };
    if (!res.ok) throw new Error(`Open Food Facts 응답 ${res.status}`);
    const data = await res.json();
    if (data.status !== 1 || !data.product) return { found: false };
    return { found: true, ...offToDraft(data.product) };
  }

  function offToDraft(p) {
    const n = p.nutriments || {};
    const name = (p.product_name_ko || p.product_name || p.generic_name || "").trim();
    const brand = String(p.brands || "").split(",")[0].trim();
    const serving = Number(p.serving_quantity) || 0;
    const quantity = Number(p.product_quantity) || 0;
    // 라면은 보통 1봉지가 1회 제공량이다. 묶음 상품(600g 같은)은 무게를 비워 두고 사용자가 고치게 한다.
    const weight = serving || (quantity > 0 && quantity <= 300 ? quantity : 0);
    const pick = (key, toMg) => {
      const per = n[`${key}_serving`];
      const per100 = n[`${key}_100g`];
      let value = null;
      if (per != null && serving) value = Number(per);
      else if (per100 != null && weight) value = Number(per100) * weight / 100;
      else if (per != null) value = Number(per);
      if (value == null || !Number.isFinite(value)) return null;
      return toMg ? Math.round(value * 1000) : round1(value);
    };
    let kcal = pick("energy-kcal", false);
    if (kcal == null) {
      const kj = pick("energy", false);
      if (kj != null) kcal = Math.round(kj / 4.184);
    }
    let na = pick("sodium", true);
    if (na == null) {
      const salt = pick("salt", true);
      if (salt != null) na = Math.round(salt / 2.5);
    }
    const nutrition = {
      weight: weight || null, kcal: kcal == null ? null : Math.round(kcal), na,
      carbo: pick("carbohydrates"), sugar: pick("sugars"), fat: pick("fat"), sat_fat: pick("saturated-fat"),
      trans: pick("trans-fat"), chol: pick("cholesterol", true), pro: pick("proteins"), fiber: pick("fiber"),
    };
    const hasNumbers = nutrition.kcal != null || nutrition.na != null;
    const basis = !hasNumbers ? "영양성분이 등록되어 있지 않음"
      : serving ? `1회 제공량 ${serving}g 기준`
      : weight ? `100g당 값을 내용량 ${weight}g으로 환산`
      : "기준 무게를 몰라 100g/1회 값 그대로";
    return {
      hasNumbers,
      basis,
      draft: {
        name, brand,
        form: /컵|사발|cup|bowl/i.test(`${name} ${p.quantity || ""}`) ? "컵라면" : "봉지라면",
        ingredients: (p.ingredients_text_ko || p.ingredients_text_en || p.ingredients_text || "").trim(),
        allergy: [...new Set((p.allergens_tags || []).map((tag) => OFF_ALLERGY[tag]).filter(Boolean))],
        ...nutrition,
      },
    };
  }

  /* ---------- 온디바이스 OCR ---------- */
  let tesseractLoading = null;
  let worker = null;

  function loadTesseract() {
    if (window.Tesseract) return Promise.resolve(window.Tesseract);
    if (!tesseractLoading) {
      tesseractLoading = new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.src = TESSERACT_URL;
        script.crossOrigin = "anonymous";
        script.onload = () => resolve(window.Tesseract);
        script.onerror = () => { tesseractLoading = null; reject(new Error("글자 인식 도구를 내려받지 못했습니다. 처음 한 번은 인터넷이 필요합니다.")); };
        document.head.appendChild(script);
      });
    }
    return tesseractLoading;
  }

  async function getWorker(onProgress) {
    if (worker) return worker;
    const T = await loadTesseract();
    worker = await T.createWorker(["kor", "eng"], 1, {
      logger: (m) => {
        if (!onProgress || !m) return;
        if (m.status === "recognizing text") onProgress(`글자 읽는 중 ${Math.round((m.progress || 0) * 100)}%`);
        else if (/loading|download/i.test(m.status || "")) onProgress(`글자 인식 데이터 준비 중 ${Math.round((m.progress || 0) * 100)}% (처음 한 번만)`);
      },
    });
    return worker;
  }

  // 흑백·대비를 올리고 긴 변을 약 2000px로 맞춘다. 작은 표 글씨가 잘 읽힌다.
  function prepare(img) {
    const w = img.naturalWidth || img.videoWidth || img.width;
    const h = img.naturalHeight || img.videoHeight || img.height;
    const scale = Math.min(2.5, 2000 / Math.max(w, h));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(w * scale);
    canvas.height = Math.round(h * scale);
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const frame = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const d = frame.data;
    let min = 255;
    let max = 0;
    for (let i = 0; i < d.length; i += 4) {
      const g = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      d[i] = g;
      if (g < min) min = g;
      if (g > max) max = g;
    }
    const span = Math.max(1, max - min);
    for (let i = 0; i < d.length; i += 4) {
      const g = ((d[i] - min) * 255) / span;
      d[i] = d[i + 1] = d[i + 2] = g;
    }
    ctx.putImageData(frame, 0, 0);
    return canvas;
  }

  // 글줄이 가로가 되는 각도를 찾는다: 어두운 점들을 각도별로 가로줄에 투영해, 줄이 가장 또렷한 각도를 고른다.
  function estimateSkew(canvas) {
    const scale = Math.min(1, 500 / canvas.width);
    const w = Math.max(1, Math.round(canvas.width * scale));
    const h = Math.max(1, Math.round(canvas.height * scale));
    const small = document.createElement("canvas");
    small.width = w;
    small.height = h;
    const ctx = small.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(canvas, 0, 0, w, h);
    const d = ctx.getImageData(0, 0, w, h).data;
    let sum = 0;
    for (let i = 0; i < d.length; i += 4) sum += d[i];
    const mean = sum / (w * h);
    const xs = [];
    const ys = [];
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        if (d[(y * w + x) * 4] < mean - 40) { xs.push(x - w / 2); ys.push(y - h / 2); }
      }
    }
    if (xs.length < 50) return 0;
    const score = (deg) => {
      const a = (deg * Math.PI) / 180;
      const sin = Math.sin(a);
      const cos = Math.cos(a);
      const size = w + h;
      const bins = new Float64Array(size * 2);
      for (let i = 0; i < xs.length; i += 1) bins[Math.round(ys[i] * cos - xs[i] * sin) + size] += 1;
      let s = 0;
      for (let i = 0; i < bins.length; i += 1) s += bins[i] * bins[i];
      return s;
    };
    let best = 0;
    let bestScore = score(0);
    for (let deg = -15; deg <= 15; deg += 1) {
      const s = score(deg);
      if (s > bestScore) { best = deg; bestScore = s; }
    }
    for (let deg = best - 0.75; deg <= best + 0.75; deg += 0.25) {
      const s = score(deg);
      if (s > bestScore) { best = deg; bestScore = s; }
    }
    return best;
  }

  function rotate(canvas, deg) {
    if (!deg) return canvas;
    const a = (deg * Math.PI) / 180;
    const w = canvas.width;
    const h = canvas.height;
    const out = document.createElement("canvas");
    out.width = Math.round(Math.abs(w * Math.cos(a)) + Math.abs(h * Math.sin(a)));
    out.height = Math.round(Math.abs(w * Math.sin(a)) + Math.abs(h * Math.cos(a)));
    const ctx = out.getContext("2d");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.translate(out.width / 2, out.height / 2);
    ctx.rotate(-a);
    ctx.drawImage(canvas, -w / 2, -h / 2);
    return out;
  }

  async function recognize(img, onProgress) {
    const w = await getWorker(onProgress);
    const canvas = prepare(img);
    const { data } = await w.recognize(rotate(canvas, estimateSkew(canvas)));
    return (data && data.text) || "";
  }

  /* ---------- 영양성분표 정규식 파싱 ---------- */
  function normalize(text) {
    return String(text || "")
      .replace(/[！-～]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0))
      .replace(/([가-힣])[ \t]+(?=[가-힣])/g, "$1")          // '나 트 륨' → '나트륨'
      .replace(/(\d)[ \t]*[,.][ \t]*(\d{3})(?!\d)/g, "$1,$2")  // '1. 790' → '1,790'
      .replace(/(\d)[Oo]/g, "$10").replace(/[Oo](\d)/g, "0$1")
      .replace(/(\d)\s*(?:rng|mq|m9|rnq|mgj)/gi, "$1mg")
      .replace(/\s*[|]\s*/g, " ");
  }

  const KEYS = {
    na: /나트[륨름롬룸륨]/,
    carbo: /탄수화[물뭍묻]/,
    sugar: /당[류루]/,
    sat_fat: /포화지[방빙]/,
    trans: /트랜스지[방빙]/,
    fat: /(?:^|[^스화])지[방빙]/m,
    chol: /콜레스[테태]롤/,
    pro: /단백[질잘짐]/,
    fiber: /식이섬유/,
  };

  // 한국 1일 영양성분 기준치. 표의 % 칸으로 OCR이 잘못 읽은 숫자('79 g' → '7909')를 바로잡는다.
  const DAILY = { na: 2000, carbo: 324, sugar: 100, fat: 54, sat_fat: 15, chol: 300, pro: 55, fiber: 25 };
  const UNIT = { na: "mg", chol: "mg" };

  function toNumber(raw) {
    let s = String(raw).replace(/[.,]$/, "");
    if (/^\d{1,2},\d{3}$/.test(s)) s = s.replace(",", "");
    const n = Number(s.replace(/,/g, "."));
    return Number.isFinite(n) ? n : null;
  }

  // 항목 이름 뒤 같은 줄에서 양과 %를 꺼낸다.
  function readLine(text, key, re) {
    const m = (re || KEYS[key]).exec(text);
    if (!m) return null;
    const start = m.index + m[0].length;
    const end = text.indexOf("\n", start);
    const rest = text.slice(start, end < 0 ? undefined : end);
    const tokens = [...rest.matchAll(/(\d[\d,]*(?:\.\d+)?)\s*(%|mg|g|9)?/gi)];
    if (!tokens.length) return null;
    const first = tokens[0];
    if (first[2] === "%") return null;
    const raw = first[1];
    let pct = null;
    const pctToken = tokens.slice(1).find((tk) => tk[2] === "%") || (tokens.length > 1 ? tokens[tokens.length - 1] : null);
    if (pctToken) {
      pct = toNumber(pctToken[1]);
      if (pct != null && pct > 300 && pctToken[2] !== "%") pct = toNumber(String(pctToken[1]).slice(0, -1));
    }
    // 끝 1~2글자가 단위('g'→'9','0')가 붙은 것일 수 있어 후보를 만든다.
    const candidates = [];
    for (let cut = 0; cut <= 2; cut += 1) {
      const s = cut ? raw.slice(0, -cut) : raw;
      if (!/\d$/.test(s.replace(/[.,]$/, ""))) continue;
      const n = toNumber(s);
      if (n != null) candidates.push(n);
    }
    if (!candidates.length) return null;
    const dv = DAILY[key];
    if (dv && pct != null && pct > 0) {
      let best = null;
      for (const c of candidates) {
        const diff = Math.abs((c / dv) * 100 - pct);
        if (best == null || diff < best.diff) best = { c, diff };
      }
      if (best.diff <= Math.max(3, pct * 0.2)) return best.c;
    }
    const unitRead = first[2] && first[2] !== "9" ? first[2].toLowerCase() : "";
    if (!unitRead && UNIT[key] !== "mg" && /9$/.test(raw) && raw.length > 1 && candidates.length > 1) return candidates[1];
    return candidates[0];
  }

  function cuts(raw) {
    const list = [];
    for (let cut = 0; cut <= 2; cut += 1) {
      const s = cut ? raw.slice(0, -cut) : raw;
      const n = s ? toNumber(s) : null;
      if (n != null && n > 0) list.push(n);
    }
    return list;
  }

  // 머리줄('총 내용량 120g 505kcal')이 망가졌을 때: 탄수화물·단백질·지방으로 계산한 열량(4·4·9)과
  // 1g당 열량(라면은 3~6kcal)이 맞는 숫자를 고른다.
  function fixHeader(t, out, weight, setWeight) {
    const lines = t.split("\n");
    const header = lines.find((line) => /내용량|영양정보|kcal/.test(line)) || "";
    const raws = [...header.matchAll(/\d[\d,.]*/g)].map((m) => m[0].replace(/[.,]$/, ""));
    const atwater = out.carbo != null && out.pro != null && out.fat != null ? 4 * out.carbo + 4 * out.pro + 9 * out.fat : null;
    if (atwater && (out.kcal == null || Math.abs(out.kcal - atwater) / atwater > 0.25)) {
      let best = null;
      for (const raw of raws) for (const n of cuts(raw)) {
        const diff = Math.abs(n - atwater) / atwater;
        if (diff <= 0.2 && (!best || diff < best.diff)) best = { n, diff };
      }
      if (best) out.kcal = Math.round(best.n);
    }
    if (weight == null || weight > 400 || weight < 30) {
      const kcal = out.kcal || atwater;
      for (const raw of raws) {
        const hit = cuts(raw).find((n) => n >= 30 && n <= 400 && Number.isInteger(n) && n !== out.kcal && (!kcal || (kcal / n >= 3 && kcal / n <= 6)));
        if (hit) { setWeight(hit); return; }
      }
      if (weight != null && (weight > 400 || weight < 30)) setWeight(null);
    }
  }

  function parseNutrition(text) {
    const t = normalize(text)
      .replace(/k\s*[ce]\s*a\s*[l1I]/gi, "kcal")
      .replace(/(^|[^a-z])[oO]\s*(?=m?g\b)/g, "$10");
    const out = {};
    let weight = null;
    const w1 = /총?내용량[^\d\n]{0,6}(\d{2,4}(?:\.\d+)?)/.exec(t);
    const w2 = /(\d{2,3}(?:\.\d+)?)\s*g\s*\(?\s*\d{2,4}\s*kcal/i.exec(t);
    if (w1) weight = Number(w1[1]);
    else if (w2) weight = Number(w2[1]);
    // '1일 기준치 2,000kcal' 같은 안내 문구는 건너뛴다.
    const kcals = [...t.matchAll(/(\d[\d,]*)\s*kcal/gi)].map((m) => Number(m[1].replace(/,/g, ""))).filter((n) => n > 0 && n <= 1500);
    out.kcal = kcals.length ? kcals[0] : readLine(t, "kcal", /열량/);
    for (const key of Object.keys(KEYS)) out[key] = readLine(t, key);
    // 항목 이름이 망가져도('나트륨' → 'LIEE') 'mg'와 %가 기준치에 맞으면 나트륨·콜레스테롤로 본다.
    for (const line of t.split("\n")) {
      const m = /(\d[\d,]*)\s*mg[^\d\n]*(\d{1,3})\s*%/i.exec(line);
      if (!m) continue;
      const n = toNumber(m[1]);
      const pct = Number(m[2]);
      if (n == null || !pct) continue;
      if (out.na == null && Math.abs((n / DAILY.na) * 100 - pct) <= Math.max(2, pct * 0.1)) out.na = n;
      else if (out.chol == null && n !== out.na && Math.abs((n / DAILY.chol) * 100 - pct) <= Math.max(2, pct * 0.1)) out.chol = n;
    }
    fixHeader(t, out, weight, (w) => { weight = w; });
    // 100g당으로 적힌 표면 내용량으로 환산한다.
    const per100 = /100\s*(?:g|ml)\s*당/i.test(t) && !/총내용량당/.test(t);
    let basis = "포장 1개 전체 기준";
    if (per100 && weight) {
      const f = weight / 100;
      for (const key of Object.keys(out)) if (out[key] != null) out[key] = key === "na" || key === "chol" || key === "kcal" ? Math.round(out[key] * f) : round1(out[key] * f);
      basis = `100g당 값을 내용량 ${weight}g으로 환산`;
    } else if (per100) {
      basis = "100g당 값 그대로 (내용량을 못 읽음)";
    }
    // 말이 안 되는 숫자는 비워서 사용자가 보게 한다.
    const limits = { kcal: 1500, na: 6000, carbo: 250, sugar: 100, fat: 100, sat_fat: 60, trans: 10, chol: 500, pro: 80, fiber: 40 };
    const doubtful = [];
    for (const [key, max] of Object.entries(limits)) {
      if (out[key] != null && (out[key] < 0 || out[key] > max)) { doubtful.push(key); out[key] = null; }
    }
    const found = Object.values(out).filter((v) => v != null).length;
    return { nutrition: { weight, ...out }, basis, found, doubtful };
  }

  window.RamenSources = { lookupOFF, offToDraft, recognize, parseNutrition, normalize, loadTesseract };
})();
