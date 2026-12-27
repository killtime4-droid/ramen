/* 돈 드는 API 없이 라면 정보를 찾는 곳.
   1) Open Food Facts: 무료, 키 없음. 바코드로 제품을 찾는다.
   2) 온디바이스 OCR: Tesseract.js(브라우저 안 WASM)로 영양성분표 글자를 읽고, 정규식으로 숫자를 뽑는다.
      글자 인식 데이터는 처음 한 번만 내려받고, 그다음부터는 휴대폰에 저장된 것을 쓴다. 사진은 밖으로 나가지 않는다. */
(function () {
  const OFF_FIELDS = [
    "code", "product_name", "product_name_ko", "generic_name", "brands", "quantity", "product_quantity",
    "serving_size", "serving_quantity", "nutriments", "ingredients_text", "ingredients_text_ko", "ingredients_text_en", "allergens_tags",
    "nutrition_data_per", "categories_tags", "countries_tags", "image_front_small_url", "image_front_url", "image_small_url", "image_url", "last_modified_t",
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
  const T = (s, v) => (window.I18N ? window.I18N.t(s, v) : s);
  const EN_LABEL = { na: "sodium", carbo: "carbs", sugar: "sugars", fat: "fat", sat_fat: "sat. fat", trans: "trans fat", chol: "cholesterol", pro: "protein", fiber: "fiber", kcal: "calories", weight: "net weight" };
  const isEn = () => window.I18N && window.I18N.lang === "en";

  const Cat = () => window.RamenCategories;
  // UPC-A(12자리) ↔ EAN-13(앞에 0 하나): 같은 상품이 자릿수 차이로 빠지지 않게 가능한 표기를 모두 돌려준다(13자리를 먼저).
  function barcodeVariants(code) {
    const c = String(code || "").replace(/\D/g, "");
    const out = [], add = (x) => { if (x && !out.includes(x)) out.push(x); };
    if (!c) return out;
    if (c.length === 12) { add("0" + c); add(c); }
    else if (c.length === 13) { add(c); if (c[0] === "0") add(c.slice(1)); }
    else if (c.length === 14 && c[0] === "0") { add(c.slice(1)); add(c); }
    else add(c);
    return out;
  }
  async function lookupOFF(code) {
    // 오프라인이면 캐시에서, 온라인이어도 네트워크가 실패하면 캐시로 되돌린다. 자릿수 표기(12/13)가 달라도 모두 찾아본다.
    const vars = barcodeVariants(code);
    let cached = null;
    if (Cat()) for (const v of vars) { cached = await Cat().cacheGet(v); if (cached) break; }
    if (cached && typeof navigator !== "undefined" && navigator.onLine === false) return Object.assign({}, cached, { found: true, cached: true, via: { code: vars[0], status: "cache" } });
    let lastErr = null, status = 0;
    for (const v of vars) {
      try {
        const r = await lookupOFFNet(v);
        status = r.status || status;
        if (r.found) return Object.assign(r, { via: { code: v, status: r.status } });
      } catch (error) { lastErr = error; }
    }
    if (lastErr) {
      if (cached) return Object.assign({}, cached, { found: true, cached: true, via: { code: vars[0], status: "cache" } });
      throw lastErr;
    }
    return { found: false, via: { code: vars[0], status: status || 404 } };
  }
  async function lookupOFFNet(code) {
    const url = `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(code)}.json?fields=${OFF_FIELDS}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    let res;
    try {
      res = await fetch(url, { signal: controller.signal });
    } catch (e) {
      const err = new Error(e && e.name === "AbortError" ? T("시간 초과 (8초)") : T("연결 실패 (인터넷 확인)"));
      err.status = 0;
      logReq({ url, status: 0, err: err.message, want: "바코드", country: "" });
      throw err;
    } finally {
      clearTimeout(timer);
    }
    if (res.status === 404) { logReq({ url, status: 404, raw: 0, kept: 0, want: "바코드", country: "" }); return { found: false, status: 404 }; }
    if (!res.ok) { const err = new Error(`HTTP ${res.status}`); err.status = res.status; logReq({ url, status: res.status, err: err.message, want: "바코드", country: "" }); throw err; }
    const data = await res.json();
    logReq({ url, status: res.status, raw: data.product ? 1 : 0, kept: data.status === 1 ? 1 : 0, want: "바코드", country: "" });
    if (data.status !== 1 || !data.product) return { found: false, status: res.status };
    const out = { found: true, status: res.status, ...offToDraft(data.product) };
    if (Cat()) Cat().cachePut(code, out);   // 다음엔 오프라인에서도 바로 열리게 기기 IndexedDB 에 보관
    return out;
  }

  /* 오픈푸드DB 무료 검색(키·서버 없음)으로 카테고리별 제품 목록을 가져온다.
     want: snack/porridge/can/alcohol, country: 한국 등(DB 국가명). 반환: 앱 목록에 바로 쓸 수 있는 항목 배열(중복 이름 제거). */
  // 무료 검색 호출 제한(분당 10회)을 지키기 위한 앱 전체 공용 대기열: 최근 60초에 8회까지만 보낸다.
  const hits = [];
  async function politely() {
    for (;;) {
      const now = Date.now();
      while (hits.length && now - hits[0] > 60000) hits.shift();
      if (hits.length < 8) { hits.push(now); return; }
      await new Promise((r) => setTimeout(r, Math.min(5000, 60000 - (now - hits[0]) + 50)));
    }
  }
  /* ---------- 수집 진단: 요청 주소 · HTTP 상태 · 받은 건수 · 거른 건수 · 오류 이유 (자가 진단 시트·콘솔) ---------- */
  const diag = [];
  function logReq(e) {
    diag.unshift(Object.assign({ t: Date.now() }, e));
    if (diag.length > 40) diag.length = 40;
    try { console.info("[FoodScan OFF]", `HTTP ${e.status || "-"}`, `받음 ${e.raw == null ? "-" : e.raw}`, `통과 ${e.kept == null ? "-" : e.kept}`, e.drop ? JSON.stringify(e.drop) : "", e.err || "", e.url); } catch (_) { /* 무시 */ }
  }
  // 한 번의 호출: JSON 을 받아 오거나, 실패 이유(HTTP 코드 · 시간 초과 · 연결 실패 · 형식 오류)를 숨기지 않고 돌려준다.
  async function getJson(url, ms) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), ms || 10000);
    try {
      const res = await fetch(url, { signal: controller.signal });
      if (!res.ok) return { data: null, status: res.status, err: `HTTP ${res.status}` };
      try { return { data: await res.json(), status: res.status, err: "" }; } catch (_) { return { data: null, status: res.status, err: T("응답 형식 오류") }; }
    } catch (e) {
      return { data: null, status: 0, err: e && e.name === "AbortError" ? T("시간 초과") : T("연결 실패") };
    } finally { clearTimeout(timer); }
  }
  // 열량·나트륨·당류·단백질이 모두 비어 있는 껍데기 데이터는 받지 않는다
  const hasData = (d) => d.kcal != null || d.na != null || d.sugar != null || d.pro != null;
  async function searchOFFCategory(want, country, page, known, onProgress, lim) {
    lim = lim || {};
    const C = Cat();
    const ctag = (C && C.COUNTRY_TAG[country]) || "";
    const jobs = ((C && C.OFF_TAGS[want]) || []).map((tag) => ({ tag })).concat(((C && C.OFF_WORDS[want]) || []).map((word) => ({ word })));
    const seen = new Set(known || []);
    const out = [];
    let ok = 0, fail = 0, reqs = 0, lastErr = "";
    const started = performance.now();
    for (const job of jobs) {
      if (out.length >= (lim.max || 60) || reqs >= (lim.reqs || 4) || performance.now() - started > 40000) break;   // 한 번에 최대 4회 요청·약 25개
      if (onProgress) onProgress(out.length);
      const base = "https://world.openfoodfacts.org";
      const url = job.tag
        ? `${base}/api/v2/search?categories_tags=en:${encodeURIComponent(job.tag)}${ctag ? `&countries_tags=en:${ctag}` : ""}&fields=${OFF_FIELDS}&page_size=${lim.size || 60}&sort_by=unique_scans_n&page=${page || 1}`
        : `${base}/cgi/search.pl?search_terms=${encodeURIComponent(job.word)}&search_simple=1&action=process&json=1&page_size=${lim.size || 50}&page=${page || 1}&fields=${OFF_FIELDS}${ctag ? `&tagtype_0=countries&tag_contains_0=contains&tag_0=${ctag}` : ""}`;
      await politely();
      reqs += 1;
      const r = await getJson(url, 9000), data = r.data;
      const drop = { 이름없음: 0, 영양값없음: 0, 국가불일치: 0, 분류제외: 0, 중복: 0 }, before = out.length;
      if (!data) { fail += 1; lastErr = r.err; logReq({ url, status: r.status, err: r.err, want, country }); await new Promise((r2) => setTimeout(r2, 500)); continue; }   // 무료 서버가 바쁠 때(503)는 건너뛰고 다음 검색으로
      ok += 1;
      for (const p of data.products || []) {
        const conv = offToDraft(p), d = conv.draft;
        if (!d.name) { drop.이름없음 += 1; continue; }
        if (!hasData(d)) { drop.영양값없음 += 1; continue; }
        if (!ownCountry(p, country)) { drop.국가불일치 += 1; continue; }
        // 태그 검색은 그 태그가 식품군을 정해 주므로 받되(술·라면으로 읽힌 것만 제외), 검색어 검색은 분류가 정확히 맞을 때만 받는다.
        if (job.tag ? (d.cat === "alcohol" && want !== "alcohol") || (d.cat === "ramen" && want !== "ramen") : d.cat !== want) { drop.분류제외 += 1; continue; }
        let name = d.name;
        if (d.weight && !/\(\s*\d/.test(name)) name = `${name} (${Math.round(d.weight)}g)`;
        if (seen.has(name) && d.brand) name = `${name} · ${d.brand}`;
        if (seen.has(name)) { drop.중복 += 1; continue; }
        seen.add(name);
        out.push(Object.assign({}, d, { name, cat: want, country: ownCountry(p, country), form: "봉지라면", source: "off", barcode: String(p.code || ""), fetched: true, saved_at: new Date().toISOString(), basis: conv.basis }));
      }
      logReq({ url, status: r.status, raw: (data.products || []).length, kept: out.length - before, drop, want, country });
      await new Promise((r2) => setTimeout(r2, 400));   // 무료 서버 예의
    }
    if (!ok && fail) { const e = new Error(`${T("오픈푸드DB에 연결하지 못했습니다. 잠시 뒤 다시 시도해 주세요.")} (${lastErr})`); e.reason = lastErr; throw e; }
    // 같은 나라(바코드 앞자리·표기 국가)로 확인되는 제품을 먼저 둔다 → 상한을 넘으면 타국가 데이터부터 잘린다
    out.sort((a, b) => (b.country === country) - (a.country === country));
    if (out.length > (lim.max || 60)) out.length = lim.max || 60;
    out.failed = fail;   // 일부 요청이 실패(서버 혼잡)했는지: 결과가 비었어도 '진짜 없음'이 아닐 수 있다
    out.reason = lastErr;
    return out;
  }

  // 오픈푸드DB 제품 → 앱 목록 항목(식품군은 태그·이름·영양 특성으로 자동 추론). 이미 있는 이름이면 null.
  const COUNTRY_KO_SET = new Set(["한국", "일본", "중국", "대만", "태국", "베트남", "싱가포르", "말레이시아", "인도네시아", "인도", "미국", "프랑스", "독일", "영국"]);
  const COUNTRY_KO = { "south-korea": "한국", japan: "일본", china: "중국", taiwan: "대만", thailand: "태국", vietnam: "베트남", singapore: "싱가포르", malaysia: "말레이시아", indonesia: "인도네시아", india: "인도", "united-states": "미국", france: "프랑스", germany: "독일", "united-kingdom": "영국" };
  // 제품의 기준 국가: ① 바코드 앞 3자리 ② 표기된 판매 국가(countries_tags) ③ 조회한 국가(호출한 쪽이 넘김)
  function ownCountry(p, hint) {
    const F = window.RamenFuzzy;
    const byCode = F && F.countryFromBarcode ? F.countryFromBarcode(p.code) : "";
    const code = byCode && COUNTRY_KO_SET.has(byCode) ? byCode : "";
    const tags = (p.countries_tags || []).map((c) => COUNTRY_KO[String(c).replace(/^en:/, "")]).filter(Boolean);
    // 조회한 나라: 바코드 국가코드 '또는' 판매 국가 표기 중 하나만 맞아도 그 나라 제품으로 본다(OR)
    if (hint && (code === hint || tags.includes(hint))) return hint;
    if (code) return code;   // 그 밖에는 바코드 앞자리가 가장 정확하다
    if (tags.length) return tags[0];
    // 표기 국가가 아예 없을 때만 조회한 나라로 본다. 지원하지 않는 나라로만 표기됐으면 빈 값(받지 않음).
    return (p.countries_tags || []).length ? "" : (hint || "");
  }
  function productToItem(p, country, seen) {
    const conv = offToDraft(p), d = conv.draft;
    if (!d.name || !hasData(d)) return null;
    let name = d.name;
    if (d.weight && !/\(\s*\d/.test(name)) name = `${name} (${Math.round(d.weight)}g)`;
    if (seen.has(name) && d.brand) name = `${name} · ${d.brand}`;
    const own = ownCountry(p, country);
    if (!own) return null;
    if (seen.has(name)) return null;
    seen.add(name);
    return Object.assign({}, d, { name, country: own, form: "봉지라면", source: "off", barcode: String(p.code || ""), fetched: true, saved_at: new Date().toISOString(), basis: conv.basis });
  }
  // 세계 푸드 증분 동기화용: 한 나라의 최근 수정순 한 쪽(소량). 이름 중복 검사는 하지 않고(호출한 쪽이 바코드로 병합) 값이 빈 제품만 거른다.
  async function worldPage(country, page, size) {
    const C = Cat(), tag = C && C.COUNTRY_TAG[country];
    if (!tag) return { items: [], ok: false };
    await politely();
    const url = `https://world.openfoodfacts.org/api/v2/search?countries_tags=en:${tag}&sort_by=last_modified_t&fields=${OFF_FIELDS}&page_size=${size || 30}&page=${page || 1}`;
    const r = await getJson(url, 10000), data = r.data;
    if (!data) { logReq({ url, status: r.status, err: r.err, want: "최신", country }); return { items: [], ok: false, reason: r.err }; }
    const items = [];
    for (const p of data.products || []) { const it = productToItem(p, country, new Set()); if (it && it.barcode) items.push(it); }
    logReq({ url, status: r.status, raw: (data.products || []).length, kept: items.length, want: "최신", country });
    return { items, ok: true, maxT: Math.max(0, ...(data.products || []).map((p) => Number(p.last_modified_t) || 0)), count: (data.products || []).length };
  }
  // 이름 검색(한글·영문·브랜드): 현재 국가 먼저, 비면 전 세계로 한 번 더. 무료 호출 제한 때문에 요청은 최대 2회.
  async function searchOFFText(term, country, page, known) {
    const C = Cat(), ctag = (C && C.COUNTRY_TAG[country]) || "";
    const seen = new Set(known || []), out = [];
    let ok = 0, fail = 0, lastErr = "";
    for (const tag of ctag ? [ctag, ""] : [""]) {
      if (tag === "" && ctag && (out.length || page > 1)) break;   // 국가 결과가 있으면(또는 다음 쪽이면) 전 세계 재검색은 하지 않는다
      await politely();
      const url = `https://world.openfoodfacts.org/cgi/search.pl?search_terms=${encodeURIComponent(term)}&search_simple=1&action=process&json=1&page_size=25&page=${page || 1}&fields=${OFF_FIELDS}${tag ? `&tagtype_0=countries&tag_contains_0=contains&tag_0=${tag}` : ""}`;
      const r = await getJson(url, 10000), data = r.data, before = out.length;
      if (!data) { fail += 1; lastErr = r.err; logReq({ url, status: r.status, err: r.err, want: "검색", country }); continue; }
      ok += 1;
      for (const p of data.products || []) { const it = productToItem(p, country, seen); if (it) out.push(it); }
      logReq({ url, status: r.status, raw: (data.products || []).length, kept: out.length - before, want: "검색", country });
    }
    if (!ok && fail) { const e = new Error(`${T("오픈푸드DB에 연결하지 못했습니다. 잠시 뒤 다시 시도해 주세요.")} (${lastErr})`); e.reason = lastErr; throw e; }
    out.failed = fail;
    return out;
  }
  // 바코드 번호 조회(결과는 'off' 저장소에도 캐시된다)
  async function lookupItemByBarcode(code, country, known) {
    const r = await lookupOFF(code);
    if (!r || !r.found || !r.draft) return [];
    const seen = new Set(known || []);
    const it = productToItem({ code, product_name: r.draft.name }, country, seen) || null;
    // offToDraft 를 다시 거치지 않고 초안을 그대로 쓴다
    const d = r.draft;
    if (!d.name || !hasData(d)) return [];
    let name = d.name;
    if (d.weight && !/\(\s*\d/.test(name)) name = `${name} (${Math.round(d.weight)}g)`;
    if (seen.has(name) && d.brand) name = `${name} · ${d.brand}`;
    if (seen.has(name)) return [];
    return [Object.assign({}, d, { name, country: ownCountry({ code }) || country || "한국", form: "봉지라면", source: "off", barcode: String(code), fetched: true, saved_at: new Date().toISOString(), basis: r.basis })];
  }

  // 100g 에 900kcal 넘게 들어갈 수는 없다(순수 지방이 900). 4.184 로 나눈 값이 탄·단·지 계산과 15% 안에서 맞으면 kJ 를 kcal 칸에 적은 것으로 보고 환산한다. 안 맞으면 그대로 두어 검산 경고가 뜨게 한다.
  function kjSlip(k100, c, p, f) {
    if (!(k100 > 900) || c == null || p == null || f == null) return 1;
    const th = 4 * c + 4 * p + 9 * f;
    return th > 0 && Math.abs(k100 / 4.184 - th) <= th * 0.15 ? 1 / 4.184 : 1;
  }
  function offToDraft(p) {
    // 빈 문자열·숫자가 아닌 값·음수는 '없음'으로 본다(Number("") 이 0 이 되어 '0g' 으로 둔갑하는 것을 막는다)
    const n = Object.fromEntries(Object.entries(p.nutriments || {}).filter(([k, v]) => v != null && (!/_(100g|serving)$/.test(k) || (String(v).trim() !== "" && Number(v) >= 0))));
    const name = (p.product_name_ko || p.product_name || p.generic_name || "").trim();
    const brand = String(p.brands || "").split(",")[0].trim();
    const cats = Array.isArray(p.categories_tags) ? p.categories_tags.slice(0, 40) : [];
    const cat = Cat() ? Cat().classify({ name: `${name} ${p.quantity || ""}`, brand, tags: cats, text: "" }) : "ramen";
    const serving = Number(p.serving_quantity) || 0;
    const quantity = Number(p.product_quantity) || 0;
    // 라면은 보통 1봉지가 1개 총량이다. 1회 제공량이 포장 총량보다 많이 작으면(예: 1/2봉지) 총량을 쓴다.
    // 묶음 상품(600g 같은)은 1회 제공량을 쓰고, 둘 다 없으면 무게를 비워 사용자가 고치게 한다.
    const single = quantity > 0 && quantity <= 300;
    const weight = serving && (!single || serving >= quantity * 0.8) ? serving : (single ? quantity : serving);
    // 내용량(quantity)이 비어 있는 제품이 많다(특히 프랑스·유럽). 라면이 아닌 식품은 100g당 값을 그대로 쓰고(내용량 100g 가정) 껍데기로 버리지 않는다.
    const has100 = ["energy-kcal", "energy", "sugars", "sodium", "salt", "proteins", "fat", "carbohydrates"].some((k) => n[`${k}_100g`] != null);
    const assumed = !weight && cat !== "ramen" && has100;
    const w100 = weight || (assumed ? 100 : 0);
    const pick = (key, toMg) => {
      const per = n[`${key}_serving`];
      const per100 = n[`${key}_100g`] != null ? n[`${key}_100g`] : (p.nutrition_data_per === "100g" ? n[key] : undefined);
      let value = null;
      // 100g 값이 기준(OFF 의 _serving 은 이 값에서 계산되거나 입력이 어긋난 경우가 있다). 총량을 알면 총량으로 환산한다.
      if (per100 != null && w100) value = Number(per100) * w100 / 100;
      else if (per != null && serving && w100) value = Number(per) * w100 / serving;
      else if (per != null) value = Number(per);
      if (value == null || !Number.isFinite(value)) return null;
      return toMg ? Math.round(value * 1000) : round1(value);
    };
    let kcal = pick("energy-kcal", false);
    if (kcal == null) {   // kcal 이 없으면 kJ(energy_100g 는 kJ) ÷ 4.184
      const kj = pick("energy", false) != null ? pick("energy", false) : pick("energy-kj", false);
      if (kj != null) kcal = Math.round(kj / 4.184);
    }
    // 원본 기준(100g당) 값: 포장 환산 전 숫자를 그대로 남겨 화면에서 환산값과 대조한다. 단위 규칙은 위와 같다(나트륨 g→mg ×1000, 소금 g→나트륨 mg ×400, kJ÷4.184).
    const raw100 = (key, toMg) => {
      const a = n[`${key}_100g`] != null ? n[`${key}_100g`] : (p.nutrition_data_per === "100g" ? n[key] : undefined);
      let v = null;
      if (a != null) v = Number(a);
      else if (n[`${key}_serving`] != null && serving) v = Number(n[`${key}_serving`]) * 100 / serving;
      if (v == null || !Number.isFinite(v)) return null;
      return toMg ? Math.round(v * 1000) : round1(v);
    };
    let k100 = raw100("energy-kcal", false);
    if (k100 == null) { const kj = raw100("energy", false) != null ? raw100("energy", false) : raw100("energy-kj", false); if (kj != null) k100 = Math.round(kj / 4.184); }
    const slip = kjSlip(k100, raw100("carbohydrates"), raw100("proteins"), raw100("fat"));
    if (slip !== 1) { k100 = Math.round(k100 * slip); if (kcal != null) kcal = Math.round(kcal * slip); }
    let na100 = raw100("sodium", true);
    if (na100 == null) { const salt = raw100("salt", true); if (salt != null) na100 = Math.round(salt / 2.5); }
    const n100 = { kcal: k100 == null ? null : Math.round(k100), na: na100, carbo: raw100("carbohydrates"), sugar: raw100("sugars"), fat: raw100("fat"), sat_fat: raw100("saturated-fat"), pro: raw100("proteins") };
    const unit = /\d\s*(?:ml|cl|dl|l)\b/i.test(`${p.quantity || ""} ${p.serving_size || ""}`) ? "ml" : "g";
    let na = pick("sodium", true);
    if (na == null) {
      const salt = pick("salt", true);
      if (salt != null) na = Math.round(salt / 2.5);
    }
    const nutrition = {
      weight: w100 || null, kcal: kcal == null ? null : Math.round(kcal), na,
      carbo: pick("carbohydrates"), sugar: pick("sugars"), fat: pick("fat"), sat_fat: pick("saturated-fat"),
      trans: pick("trans-fat"), chol: pick("cholesterol", true), pro: pick("proteins"), fiber: pick("fiber"),
    };
    const hasNumbers = nutrition.kcal != null || nutrition.na != null;
    // 교차 검증: 라면 1개로는 말이 안 되는 값은 '확인 필요'로 알려 사용자가 포장과 대조하게 한다.
    const warns = [];
    if (nutrition.na != null && (nutrition.na < 100 || nutrition.na > 4500)) warns.push(T("나트륨 {n}mg", { n: nutrition.na }));
    if (nutrition.kcal != null && (nutrition.kcal < 100 || nutrition.kcal > 1200)) warns.push(T("열량 {n}kcal", { n: nutrition.kcal }));
    const per100Raw = n["energy-kcal_100g"], perRaw = n["energy-kcal_serving"];
    if (weight && Math.abs(weight - 100) > 15 && per100Raw != null && perRaw != null && Math.abs(Number(per100Raw) - Number(perRaw)) < 1 && serving) warns.push(T("1회 제공량 값이 100g 값과 같음"));
    if (!w100) warns.push(T("총 무게를 몰라 환산하지 못함"));
    const warn = warns.length ? T("확인 필요 · {w} · 포장의 영양정보와 비교해 주세요", { w: warns.join(", ") }) : "";
    const basis = !hasNumbers ? (!weight && (n["energy-kcal_100g"] != null || n["sodium_100g"] != null) ? T("총 무게를 몰라 환산하지 못함") : T("영양성분이 등록되어 있지 않음"))
      : weight ? T("100g당 값을 내용량 {g}g으로 환산", { g: weight })
      : assumed ? (quantity > 0 ? T("1회 제공량 정보가 없어 100g당 값 그대로 (총내용량 {g}g)", { g: Math.round(quantity) }) : T("내용량 정보가 없어 100g당 값 그대로"))
      : T("기준 무게를 몰라 100g/1회 값 그대로");
    // 제품 사진(앞면): 작은 것 우선, 없으면 큰 것. https 만 쓴다.
    // 카테고리(과자·죽·캔·주류·라면): OFF 분류 태그 + 제품명 키워드. 주류는 도수·용량도 함께 가져온다.
    const abvRaw = Number(n.alcohol_100g != null ? n.alcohol_100g : n.alcohol);
    const volMl = (() => { const m = String(p.quantity || "").match(/(\d+(?:[.,]\d+)?)\s*(ml|cl|l)\b/i); if (!m) return 0; const x = Number(m[1].replace(",", ".")); return /^cl$/i.test(m[2]) ? x * 10 : /^l$/i.test(m[2]) ? x * 1000 : x; })();
    const image = [p.image_front_small_url, p.image_front_url, p.image_small_url, p.image_url].find((u) => typeof u === "string" && /^https:\/\//.test(u)) || "";
    return {
      hasNumbers,
      basis,
      warn,
      draft: {
        name, brand, image, cat, cats, n100, unit, pack_g: quantity || null, serving_g: serving || null,
        lmt: Number(p.last_modified_t) || null,   // 오픈푸드DB 원본의 최종 수정 시각(초) — 증분 동기화·'최종 수정일' 표시에 쓴다
        complete: [nutrition.kcal, nutrition.na, nutrition.sugar, nutrition.fat, nutrition.pro].filter((v) => v != null).length,   // 필수 영양성분 5개 중 채워진 수
        caffeine: n.caffeine_100g != null && weight ? Math.round(Number(n.caffeine_100g) * weight * 10) : null,
        abv: cat === "alcohol" && abvRaw > 0 ? abvRaw : null, vol: cat === "alcohol" && volMl > 0 ? volMl : null, serving: serving || null,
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
        script.onerror = () => { tesseractLoading = null; reject(new Error(T("글자 인식 도구를 내려받지 못했습니다. 처음 한 번은 인터넷이 필요합니다."))); };
        document.head.appendChild(script);
      });
    }
    return tesseractLoading;
  }

  let progressCb = null;
  let progressTag = "";

  const workers = {};   // 언어 조합별 워커 캐시 (기본 kor+eng, 일부 나라는 해당 언어를 지연 추가)
  async function getWorker(onProgress, extra) {
    progressCb = onProgress || null;
    const langs = extra === "kor-only" ? ["kor"] : ["kor", "eng"].concat(extra && !["kor", "eng"].includes(extra) ? [extra] : []);
    const key = langs.join("+");
    if (workers[key]) return workers[key];   // 만드는 중인 약속도 그대로 재사용한다(시간 초과 뒤 다시 시도해도 처음부터 받지 않음)
    workers[key] = (async () => {
      const Tess = await loadTesseract();   // (T 는 번역 함수라서 이름을 겹치지 않게 한다)
      try {
        return await Tess.createWorker(langs, 1, {
          logger: (m) => {
            if (!progressCb || !m) return;
            if (m.status === "recognizing text") progressCb(`${progressTag}${T("글자 인식 중 {p}%", { p: Math.round((m.progress || 0) * 100) })}`);
            else if (/loading|download/i.test(m.status || "")) progressCb(T("인식 데이터 준비 {p}% (최초 1회)", { p: Math.round((m.progress || 0) * 100) }));
          },
        });
      } catch (e) {
        throw new Error(`${T("글자 인식 엔진을 시작하지 못했습니다")}: ${(e && (e.message || e)) || ""}`);
      }
    })().catch((e) => { delete workers[key]; throw e; });
    return workers[key];
  }
  // 글자 인식 엔진이 이미 준비됐는지(처음이면 스크립트·언어 데이터를 내려받아야 하므로 시간 제한을 넉넉히 준다)
  const ocrReadyKeys = {};
  function ocrReady(extra) { return !!ocrReadyKeys[["kor", "eng"].concat(extra && !["kor", "eng"].includes(extra) ? [extra] : []).join("+")]; }

  // 흑백·대비를 올리고 긴 변을 약 2000px로 맞춘다. 작은 표 글씨가 잘 읽힌다.
  function prepare(img) {
    const w = img.naturalWidth || img.videoWidth || img.width;
    const h = img.naturalHeight || img.videoHeight || img.height;
    const scale = Math.min(2.5, 1200 / w, 2000 / h);   // 가로 최대 1200px(고해상도 사진에서 멈추거나 빈 글자가 나오는 것 방지), 작은 사진은 최대 2.5배까지 키움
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

  /* 원본(흑백+스트레칭)으로 먼저 읽고, 점수가 enough 미만이면 CLAHE → 적응 이진화 → 강한 이진화로 최대 3회 다시 읽는다.
     opts.score(text) 가 가장 높은 결과를 고른다. 반환: { text, passes:[{label, ok, ms, score}], used } */
  async function recognize(img, onProgress, opts) {
    opts = opts || {};
    const score = opts.score || ((text) => text.replace(/\s/g, "").length);
    const enough = opts.enough == null ? Infinity : opts.enough;
    const maxPasses = Math.max(1, opts.maxPasses || 4);                 // 재시도 상한(기본 전체)
    const deadline = opts.deadline ? performance.now() + opts.deadline : Infinity;   // 이 시각 이후엔 재시도를 시작하지 않는다
    const w = await getWorker(onProgress, opts.lang);
    ocrReadyKeys[["kor", "eng"].concat(opts.lang && !["kor", "eng"].includes(opts.lang) ? [opts.lang] : []).join("+")] = true;
    const base = prepare(img);
    const angle = estimateSkew(base);
    const width = base.width;
    const height = base.height;
    const cache = {};
    let gray = null;
    const grayOf = () => {
      if (gray) return gray;
      const d = base.getContext("2d", { willReadFrequently: true }).getImageData(0, 0, width, height).data;
      gray = new Uint8ClampedArray(width * height);
      for (let i = 0, j = 0; i < gray.length; i += 1, j += 4) gray[i] = d[j];
      return gray;
    };
    const X = window.RamenEnhance;
    const variants = [
      { label: "원본", make: () => base },
      { label: "CLAHE", make: () => X.grayToCanvas(cache.clahe = cache.clahe || X.clahe(grayOf(), width, height), width, height) },
      { label: "적응 이진화", make: () => X.grayToCanvas(X.adaptive(cache.clahe = cache.clahe || X.clahe(grayOf(), width, height), width, height, null, 10), width, height) },
      { label: "강한 이진화", make: () => X.grayToCanvas(X.adaptive(grayOf(), width, height, Math.round(Math.min(width, height) / 8) | 1, 15), width, height) },
    ];
    const passes = [], extra = [];
    let best = null;
    const joined = () => [best ? best.text : "", ...extra].join("\n");
    // (속도) 같은 글자는 다시 채점하지 않는다: 제품명 확신 검사는 DB 전체를 훑어 한 번에 수백 ms 가 든다
    let lastT = null, lastS = 0;
    const scoreOf = (t) => (t === lastT ? lastS : ((lastT = t), (lastS = score(t))));
    for (let k = 0; k < Math.min(variants.length, maxPasses); k += 1) {
      if (k && performance.now() > deadline) break;
      const v = variants[k];
      const t0 = performance.now();
      progressTag = k ? `${T("{v} 재시도", { v: T(v.label) })} · ` : "";
      const { data } = await w.recognize(rotate(v.make(), angle));
      const text = (data && data.text) || "";
      const s = scoreOf(text);
      passes.push({ label: v.label, ok: s >= enough, ms: performance.now() - t0, score: s });
      if (!best || s > best.score) best = { text, score: s, label: v.label };
      if (s >= enough) break;
      // 앞면의 큰 제품명: 작게 줄여(약 600px) 흩어진 글자 모드로, 색을 여러 방식으로 갈라 빠르게 몇 번 더 읽는다(각 0.1~0.3초)
      if (k === 0 && opts.title) {
        let hit = false;
        try {
          await w.setParameters({ tessedit_pageseg_mode: "11" });
          // 옆으로 누운 사진(휴대폰을 돌려 찍음)은 똑바른 쪽 3가지 다음에 90°·270° 돌린 것도 본다
          // 표용 기울기 추정은 앞면 사진에서 크게 빗나가곤 한다(실제 2° → 추정 -16°). 제목 판은 사진 그대로(0°·90°·270°) 읽고, 보정본은 맨 뒤 보조로만.
          const side = (deg, tag) => titleVariants(img, deg).filter((v, i) => i !== 2 && i < 4).map((v) => Object.assign(v, { label: `${v.label} ${tag}` }));
          const up = titleVariants(img, 0), s90 = side(90, "90°"), s270 = side(-90, "270°");
          // 똑바른 '큰 글씨' → 색 덩어리(테두리 굵은 제목) → 90°·270° → 나머지
          const cm5 = up.filter((v) => v.cm === 5), cm7 = up.filter((v) => v.cm === 7);
          const skew = Math.abs(angle) >= 3 ? [Object.assign(titleVariants(img, angle)[0], { label: "큰 글씨 기울기 보정" })] : [];
          // 누운 사진: 90°·270° 중 글자가 더 읽힌 쪽만 '반전'판(빨강 바탕 흰 글씨 → 검은 글씨)으로 한 번 더 읽는다('YANGBAN'·'양반' 같은 작은 로고)
          const rotTxt = {};
          s90[0].rot = "90"; s270[0].rot = "270";
          const q = (t) => (String(t || "").match(/[가-힣]|[A-Za-z]{3,}/g) || []).length;
          const sideInv = { label: "큰 글씨 반전 누운 쪽", make: () => titleVariants(img, q(rotTxt["90"]) >= q(rotTxt["270"]) ? 90 : -90)[2].make() };
          const dg = up.filter((v) => v.glare);
          const tvs = [up[0], ...dg, ...cm5, s90[0], s270[0], sideInv, ...cm7, up[1], up[2], up[3], ...s90.slice(1), ...s270.slice(1), ...skew];
          const minIdx = 1 + dg.length + cm5.length;   // 색 덩어리 첫 묶음까지는 읽고 멈춘다('새우탕'만 보고 '큰사발면'을 놓치지 않게)
          for (const [ti, tv] of tvs.entries()) {
            if (performance.now() > deadline) break;   // 시간 상한을 넘기면 더 읽지 않는다
            const im = tv.make();
            if (!im) continue;   // 색 덩어리가 없는 사진
            const t1 = performance.now(), r = await w.recognize(im);
            const tx = (r && r.data && r.data.text) || "";
            if (tx.trim()) extra.push(tx);
            if (tv.rot) rotTxt[tv.rot] = tx;
            // 색 덩어리 첫 묶음 전에는 어차피 멈추지 않으므로 채점을 미룬다(글자가 안 늘었으면 앞 점수 그대로)
            const s2 = ti >= minIdx - 1 ? scoreOf(joined()) : lastS;
            passes.push({ label: tv.label, ok: s2 >= enough, ms: performance.now() - t1, score: s2 });
            if (s2 >= enough && ti >= minIdx - 1) { hit = true; break; }
          }
          if (!hit && scoreOf(joined()) >= enough) hit = true;
        } finally { await w.setParameters({ tessedit_pageseg_mode: "3" }).catch(() => null); }
        if (hit) break;
      }
    }
    progressTag = "";
    return { text: best.text, passes, used: best.label, fuzzyText: joined() };
  }
  /* 앞면 큰 글씨용 보정본: 긴 변을 약 640px 로 줄이고(큰 제목이 Tesseract 가 잘 읽는 크기가 되게) 색을 세 방식으로 흑백으로 바꾼다.
     ① 밝기 ② 가장 어두운 채널 반전(검정 바탕 노랑·흰 글씨) ③ 바탕색과의 거리(빨강·초록 바탕 흰 글씨) */
  function titleVariants(img, angle) {
    const w0 = img.naturalWidth || img.videoWidth || img.width, h0 = img.naturalHeight || img.videoHeight || img.height;
    const k = Math.min(1, 640 / Math.max(w0, h0)), w = Math.max(1, Math.round(w0 * k)), h = Math.max(1, Math.round(h0 * k));
    let px = null;
    const src = () => {
      if (px) return px;
      const c = document.createElement("canvas"); c.width = w; c.height = h;
      const x = c.getContext("2d", { willReadFrequently: true }); x.imageSmoothingQuality = "high"; x.drawImage(img, 0, 0, w, h);
      px = x.getImageData(0, 0, w, h).data; return px;
    };
    const paint = (f) => {
      const a = src(), c = document.createElement("canvas"); c.width = w; c.height = h;
      const x = c.getContext("2d"), o = x.createImageData(w, h);
      for (let i = 0; i < a.length; i += 4) { const v = f(a[i], a[i + 1], a[i + 2]); o.data[i] = o.data[i + 1] = o.data[i + 2] = v; o.data[i + 3] = 255; }
      x.putImageData(o, 0, 0); return rotate(c, angle);
    };
    const bgColor = () => {
      const a = src(), hist = new Map(); let bk = 0, bn = 0;
      for (let i = 0; i < a.length; i += 16) { const key = ((a[i] >> 4) << 8) | ((a[i + 1] >> 4) << 4) | (a[i + 2] >> 4); const n = (hist.get(key) || 0) + 1; hist.set(key, n); if (n > bn) { bn = n; bk = key; } }
      return [((bk >> 8) & 15) * 16 + 8, ((bk >> 4) & 15) * 16 + 8, (bk & 15) * 16 + 8];
    };
    // 색 덩어리: 사진의 주요 색 K개를 찾고(간단한 k-평균), 2~40%를 차지하는 색마다 '그 색만 검게' 칠한 판을 따로 읽는다.
    // 흰 테두리에 빨강·노랑을 채운 굵은 제품명처럼, 밝기로는 바탕과 구별되지 않는 글씨를 색으로 떼어 낸다.
    const masks = {};
    const colorMasks = (K) => {
      if (masks[K]) return masks[K];
      const a = src(), N = w * h, step = Math.max(1, Math.floor(N / 6000)), pts = [];
      for (let i = 0; i < N; i += step) pts.push(i * 4);
      let C = [];
      for (let j = 0; j < K; j += 1) { const q = pts[Math.floor(((j + 0.5) * pts.length) / K)]; C.push([a[q], a[q + 1], a[q + 2]]); }
      const near = (o) => { let bi = 0, bd = Infinity; for (let j = 0; j < K; j += 1) { const d = (a[o] - C[j][0]) ** 2 + (a[o + 1] - C[j][1]) ** 2 + (a[o + 2] - C[j][2]) ** 2; if (d < bd) { bd = d; bi = j; } } return bi; };
      for (let it = 0; it < 8; it += 1) {
        const S = C.map(() => [0, 0, 0, 0]);
        for (const o of pts) { const s = S[near(o)]; s[0] += a[o]; s[1] += a[o + 1]; s[2] += a[o + 2]; s[3] += 1; }
        C = S.map((s, j) => (s[3] ? [s[0] / s[3], s[1] / s[3], s[2] / s[3]] : C[j]));
      }
      const lab = new Uint8Array(N), cnt = new Array(K).fill(0);
      for (let i = 0; i < N; i += 1) { lab[i] = near(i * 4); cnt[lab[i]] += 1; }
      masks[K] = cnt.map((n, j) => [j, n / N]).filter(([, r]) => r >= 0.02 && r <= 0.4).map(([j]) => j);
      masks[K].lab = lab;
      return masks[K];
    };
    const colorMask = (K, n) => {
      const keep = colorMasks(K), j = keep[n];
      if (j == null) return null;
      const lab = keep.lab, c = document.createElement("canvas"); c.width = w; c.height = h;
      const x = c.getContext("2d"), o = x.createImageData(w, h);
      for (let i = 0; i < lab.length; i += 1) { const v = lab[i] === j ? 0 : 255; o.data[i * 4] = o.data[i * 4 + 1] = o.data[i * 4 + 2] = v; o.data[i * 4 + 3] = 255; }
      x.putImageData(o, 0, 0); return rotate(c, angle);
    };
    // 유광 비닐 반사: 거의 흰(가장 어두운 채널 > 225)·무채색 점 덩어리를, 둘레(약 1/30 크기 네모)의 반사 아닌 점 평균 밝기로 메운다.
    // 흰 바탕 포장(흰 점이 35% 넘음)이거나 반사가 거의 없으면(0.4% 미만) 만들지 않는다.
    const deglare = () => {
      const a = src(), N = w * h, m = new Uint8Array(N), lum = new Float64Array(N);
      let n = 0;
      for (let i = 0, j = 0; i < N; i += 1, j += 4) {
        const r = a[j], g = a[j + 1], b = a[j + 2], lo = Math.min(r, g, b), hi = Math.max(r, g, b);
        lum[i] = 0.299 * r + 0.587 * g + 0.114 * b;
        if (lo > 225 && hi - lo < 28) { m[i] = 1; n += 1; }
      }
      if (n < N * 0.004 || n > N * 0.35) return null;
      // 반사 자리를 조금 넓힌다(가장자리 번짐)
      const m2 = m.slice();
      for (let y = 1; y < h - 1; y += 1) for (let x = 1; x < w - 1; x += 1) { const i = y * w + x; if (!m[i] && (m[i - 1] || m[i + 1] || m[i - w] || m[i + w])) m2[i] = 1; }
      const r = Math.max(6, Math.round(Math.max(w, h) / 30)), W = w + 1, S = new Float64Array(W * (h + 1)), C = new Float64Array(W * (h + 1));
      for (let y = 0; y < h; y += 1) { let rs = 0, rc = 0; for (let x = 0; x < w; x += 1) { const i = y * w + x, ok = m2[i] ? 0 : 1; rs += ok * lum[i]; rc += ok; S[(y + 1) * W + x + 1] = S[y * W + x + 1] + rs; C[(y + 1) * W + x + 1] = C[y * W + x + 1] + rc; } }
      const c = document.createElement("canvas"); c.width = w; c.height = h;
      const x2 = c.getContext("2d"), o = x2.createImageData(w, h);
      for (let y = 0; y < h; y += 1) {
        const y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
        for (let x = 0; x < w; x += 1) {
          const i = y * w + x;
          let v = lum[i];
          if (m2[i]) { const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1), cnt = C[y1 * W + x1] - C[y0 * W + x1] - C[y1 * W + x0] + C[y0 * W + x0]; v = cnt ? (S[y1 * W + x1] - S[y0 * W + x1] - S[y1 * W + x0] + S[y0 * W + x0]) / cnt : 128; }
          o.data[i * 4] = o.data[i * 4 + 1] = o.data[i * 4 + 2] = v; o.data[i * 4 + 3] = 255;
        }
      }
      x2.putImageData(o, 0, 0);
      // 메운 판의 대비를 다시 편다(반사가 빠지면 글자와 바탕 차이가 작아 보인다)
      const X = window.RamenEnhance;
      if (X && X.stretch) { const g = new Uint8ClampedArray(N); const d = x2.getImageData(0, 0, w, h).data; for (let i = 0; i < N; i += 1) g[i] = d[i * 4]; return rotate(X.grayToCanvas(X.stretch(g), w, h), angle); }
      return rotate(c, angle);
    };
    return [
      { label: "큰 글씨", make: () => paint((r, g, b) => 0.299 * r + 0.587 * g + 0.114 * b) },
      { label: "큰 글씨 밝기 반전", make: () => paint((r, g, b) => 255 - (0.299 * r + 0.587 * g + 0.114 * b)) },   // 검정 바탕 노랑 글씨
      { label: "큰 글씨 반전", make: () => paint((r, g, b) => 255 - Math.min(r, g, b)) },
      { label: "큰 글씨 색 분리", make: () => { const [R, G, B] = bgColor(); return paint((r, g, b) => Math.max(0, 255 - Math.sqrt((r - R) ** 2 + (g - G) ** 2 + (b - B) ** 2) * 1.6)); } },
      { label: "큰 글씨 색 덩어리", make: () => colorMask(5, 0), group: [5, 4] },   // 5색: 최대 4판
      { label: "큰 글씨 색 덩어리 7", make: () => colorMask(7, 0), group: [7, 5] },  // 7색: 최대 5판
      { label: "큰 글씨 반사 지움", make: () => deglare(), glare: true },   // 반짝이는 비닐: 하얗게 날아간 반사 자리를 주변 색으로 메운 판(반사가 없으면 null)
    ].flatMap((v) => (v.group ? Array.from({ length: v.group[1] }, (_, n) => ({ label: v.label, make: () => colorMask(v.group[0], n), cm: v.group[0] })) : [v]));
  }

  /* ---------- 영양성분표 크롭 인식 ----------
     잘라 낸 표만 1000~1400px 로 맞추고, 그림자·조명 얼룩을 지운 뒤(배경 나누기) 고대비 → 적응 이진화 순으로 여러 번 읽는다.
     각 결과를 합쳐(parseNutritionMulti) 열량 검산까지 맞는 조합이 나오면 바로 멈춘다. */
  function flatten(gray, w, h) {
    // 배경 밝기(큰 네모 평균)로 나눠 조명 차이를 없앤다
    const r = Math.max(12, Math.round(w / 40)), W = w + 1, I = new Float64Array(W * (h + 1));
    for (let y = 0; y < h; y += 1) { let row = 0; for (let x = 0; x < w; x += 1) { row += gray[y * w + x]; I[(y + 1) * W + x + 1] = I[y * W + x + 1] + row; } }
    const out = new Uint8ClampedArray(gray.length);
    for (let y = 0; y < h; y += 1) {
      const y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
      for (let x = 0; x < w; x += 1) {
        const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1);
        const mean = (I[y1 * W + x1] - I[y0 * W + x1] - I[y1 * W + x0] + I[y0 * W + x0]) / ((x1 - x0) * (y1 - y0));
        out[y * w + x] = Math.min(255, (gray[y * w + x] / Math.max(1, mean)) * 215);
      }
    }
    return out;
  }
  // 검은 띠 위 흰 글씨: 주변(큰 네모) 평균이 어두운 곳만 밝기를 뒤집어 검은 글씨·흰 바탕으로 만든다
  function invertDark(gray, w, h) {
    // 창은 글자 몇 개 크기로 넓게(흰 획이 많아도 띠 안이면 평균이 어둡게 나오도록), 기준은 '절반 넘게 어두움'
    const r = Math.max(20, Math.round(w / 16)), W = w + 1, I = new Float64Array(W * (h + 1));
    for (let y = 0; y < h; y += 1) { let row = 0; for (let x = 0; x < w; x += 1) { row += gray[y * w + x]; I[(y + 1) * W + x + 1] = I[y * W + x + 1] + row; } }
    let out = null;
    for (let y = 0; y < h; y += 1) {
      const y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
      for (let x = 0; x < w; x += 1) {
        const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1);
        const mean = (I[y1 * W + x1] - I[y0 * W + x1] - I[y1 * W + x0] + I[y0 * W + x0]) / ((x1 - x0) * (y1 - y0));
        if (mean < 135) { if (!out) out = new Uint8ClampedArray(gray); out[y * w + x] = 255 - gray[y * w + x]; }
      }
    }
    return out || gray;
  }
  function smooth(gray, w, h) {   // 3×3 평균(잡음 제거)
    const out = new Uint8ClampedArray(gray);
    for (let y = 1; y < h - 1; y += 1) for (let x = 1; x < w - 1; x += 1) {
      const i = y * w + x;
      out[i] = (gray[i - w - 1] + 2 * gray[i - w] + gray[i - w + 1] + 2 * gray[i - 1] + 4 * gray[i] + 2 * gray[i + 1] + gray[i + w - 1] + 2 * gray[i + w] + gray[i + w + 1]) / 16;
    }
    return out;
  }
  // 배경을 흰색으로: 종이 밝기(중앙값)에서 잡음 폭만큼 아래까지는 모두 흰색으로 날리고, 글자 쪽만 0~255로 편다.
  function whiten(gray) {
    const hist = new Uint32Array(256);
    for (let i = 0; i < gray.length; i += 1) hist[gray[i]] += 1;
    const at = (q) => { let s = 0; for (let v = 0; v < 256; v += 1) { s += hist[v]; if (s >= gray.length * q) return v; } return 255; };
    const bg = at(0.5), spread = Math.max(4, at(0.75) - bg), ink = Math.min(at(0.015), bg - 30), hi = Math.max(ink + 25, bg - Math.min(3.2 * spread, (bg - ink) * 0.5));
    const out = new Uint8ClampedArray(gray.length);
    for (let i = 0; i < gray.length; i += 1) out[i] = ((gray[i] - ink) * 255) / (hi - ink);
    return out;
  }
  // 잡음 크기(이웃 점 차이의 평균). 클수록 평활을 더 한다.
  function noiseOf(gray, w, h) {
    let s = 0, n = 0;
    for (let y = 1; y < h - 1; y += 3) for (let x = 1; x < w - 1; x += 3) { const i = y * w + x, d = Math.abs(gray[i] * 2 - gray[i - 1] - gray[i + 1]); if (d < 60) { s += d; n += 1; } }
    return n ? s / n : 0;
  }
  // 표의 가로·세로줄 지우기: 글자 획보다 훨씬 긴 검은 줄만 흰색으로(줄이 글자에 붙어 'g'·'%'를 망가뜨리는 것 방지)
  function eraseRules(gray, w, h) {
    const out = new Uint8ClampedArray(gray), min = Math.round(w * 0.085), T0 = 165;
    const sweep = (n, m, at, thick) => {
      for (let a = 0; a < n; a += 1) {
        let start = -1, gap = 0;
        for (let b = 0; b <= m; b += 1) {
          const ink = b < m && gray[at(a, b)] < T0;
          if (ink) { if (start < 0) start = b; gap = 0; } else if (start >= 0) {
            gap += 1;
            if (gap > 2 || b === m) {
              const end = b - gap;
              if (end - start >= min) for (let d = -thick; d <= thick; d += 1) if (a + d >= 0 && a + d < n) for (let q = start; q <= end; q += 1) out[at(a + d, q)] = 255;
              start = -1; gap = 0;
            }
          }
        }
      }
    };
    sweep(h, w, (y, x) => y * w + x, 1);
    sweep(w, h, (x, y) => y * w + x, 1);
    return out;
  }
  const TABLE_WIDTH = 1300;
  function prepareTable(img) {
    const w0 = img.naturalWidth || img.videoWidth || img.width, h0 = img.naturalHeight || img.videoHeight || img.height;
    const k = Math.min(3, TABLE_WIDTH / w0, 2600 / h0), w = Math.max(1, Math.round(w0 * k)), h = Math.max(1, Math.round(h0 * k));
    const c = document.createElement("canvas"); c.width = w; c.height = h;
    const x = c.getContext("2d", { willReadFrequently: true });
    x.imageSmoothingQuality = "high"; x.fillStyle = "#fff"; x.fillRect(0, 0, w, h); x.drawImage(img, 0, 0, w, h);
    return c;
  }
  const grayOfCanvas = (c) => window.RamenEnhance.toGray(c.getContext("2d", { willReadFrequently: true }).getImageData(0, 0, c.width, c.height).data, c.width * c.height);
  async function recognizeTable(img, onProgress, opts) {
    opts = opts || {};
    const X = window.RamenEnhance, w = await getWorker(onProgress, opts.lang);
    ocrReadyKeys[["kor", "eng"].concat(opts.lang && !["kor", "eng"].includes(opts.lang) ? [opts.lang] : []).join("+")] = true;
    let base = prepareTable(img);
    let g = grayOfCanvas(base);
    const dark = g.reduce((s, v) => s + v, 0) / g.length < 95;   // 어두운 바탕·흰 글씨 표는 뒤집는다
    if (dark) g = g.map((v) => 255 - v);
    else g = invertDark(g, base.width, base.height);   // 표 머리의 검은 띠(흰 글씨 '영양정보 … kcal')만 뒤집는다
    const noise = noiseOf(g, base.width, base.height);
    for (let k = 0; k < (noise > 9 ? 4 : noise > 4 ? 2 : 1); k += 1) g = smooth(g, base.width, base.height);
    const flat0 = whiten(flatten(g, base.width, base.height));
    if (opts.debug) opts.debug.noise = noise;
    base = rotate(X.grayToCanvas(flat0, base.width, base.height), estimateSkew(X.grayToCanvas(flat0, base.width, base.height)));
    const W = base.width, H = base.height, flat = opts.keepRules ? grayOfCanvas(base) : eraseRules(grayOfCanvas(base), W, H);
    base = X.grayToCanvas(flat, W, H);
    if (opts.debug) opts.debug.base = base;
    const variants = [
      { label: "고대비", psm: "6", make: () => base },
      { label: "적응 이진화", psm: "6", make: () => X.grayToCanvas(X.adaptive(flat, W, H, Math.round(W / 26) | 1, 18), W, H) },
      { label: "한글 전용", psm: "6", kor: true, make: () => base },
      { label: "강한 이진화", psm: "6", make: () => X.grayToCanvas(X.adaptive(flat, W, H, Math.round(W / 14) | 1, 32), W, H) },
    ].filter((v, i) => !opts.only || opts.only.includes(i));
    const texts = [], passes = [], t00 = performance.now();
    let parsed = null;
    try {
      for (let k = 0; k < variants.length; k += 1) {
        if (k > 1 && performance.now() - t00 > (opts.deadline || 14000)) break;
        const v = variants[k], t0 = performance.now();
        progressTag = `${k + 1}/${variants.length} · `;
        const eng = v.kor && !opts.lang ? await getWorker(onProgress, "kor-only").catch(() => w) : w;   // 한글 항목명이 영문자로 읽히는 것을 막는 한국어 전용 판독
        await eng.setParameters({ tessedit_pageseg_mode: v.psm, preserve_interword_spaces: "1" });
        const { data } = await eng.recognize(v.make());
        texts.push((data && data.text) || "");
        parsed = parseNutritionMulti(texts, opts.learned);
        const n = parsed.nutrition, chk = checkNutrition(n);
        const good = chk.ok && (chk.diff || 0) <= 10 && n.na != null && n.sugar != null && n.sat_fat != null && !parsed.doubtful.length;
        passes.push({ label: v.label, ok: good, ms: performance.now() - t0, score: parsed.found });
        if (good && k >= 1) break;   // 두 번 읽은 결과가 서로 맞고 검산도 통과하면 끝
      }
    } finally {
      progressTag = "";
      await w.setParameters({ tessedit_pageseg_mode: "3", preserve_interword_spaces: "0" }).catch(() => null);   // 전체 인식 설정으로 되돌린다
    }
    const at = texts.map((x) => parseNutrition(x, opts.learned).found), bi = at.indexOf(Math.max(...at));
    return { text: texts[bi] || "", texts, parsed, passes, used: (passes[bi] || {}).label || "" };
  }

  /* ---------- 영양성분표 정규식 파싱 ---------- */
  // 영어·일본어·중국어 영양표의 항목 이름을 한국어 이름으로 바꿔서 같은 규칙으로 읽는다(순서 중요: 포화·트랜스·총 지방을 먼저).
  const LABEL_MAP = [
    [/(?:of which\s*)?saturate[sd]\b(?:\s*fat(?:ty acids)?)?|(?:dont\s*)?acides\s*gras\s*satur.s|(?:davon\s*)?ges.{1,2}ttigte\s*fetts.{1,2}uren/gi, "포화지방"],
    [/mati.res\s*grasses|\bfett\b/gi, "지방"], [/\bglucides\b|kohlenhydrate/gi, "탄수화물"], [/(?:dont\s*|davon\s*)?\b(?:sucres|zucker)\b/gi, "당류"],
    [/prot.ines\b|eiwei(?:ß|ss|b|B)/gi, "단백질"], [/\b(?:salt|sel|salz)\b|食塩相当量/gi, "소금환산"], [/trans\s*fat(?:ty acids)?/gi, "트랜스지방"], [/(?:total\s*)?\bfat\b/gi, "지방"],
    [/total\s*carbohydrates?|carbohydrates?|carbs?\b/gi, "탄수화물"], [/sugars?\b/gi, "당류"], [/\bsodium\b/gi, "나트륨"], [/\bproteins?\b/gi, "단백질"],
    [/\bcholesterol\b/gi, "콜레스테롤"], [/dietary\s*fib(?:er|re)|\bfib(?:er|re)\b/gi, "식이섬유"], [/\b(?:calories|energy)\b/gi, "열량"],
    [/ナトリウム/g, "나트륨"], [/炭水化物/g, "탄수화물"], [/たんぱく質|タンパク質/g, "단백질"], [/脂質/g, "지방"], [/糖質/g, "당류"], [/エネルギー/g, "열량"],
    [/碳水化合物/g, "탄수화물"], [/蛋白质/g, "단백질"], [/脂肪/g, "지방"], [/能量/g, "열량"], [/钠/g, "나트륨"],
  ];
  function normalize(text) {
    let src = String(text || "");
    for (const [re, ko] of LABEL_MAP) src = src.replace(re, ko);
    return src
      .replace(/[！-～]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0))
      .replace(/(\d)[ \t]*[.·][ \t]+(\d{1,2})(?=[ \t]*g)/gi, "$1.$2")   // '7. 5g' → '7.5g'
      .replace(/([가-힣])[ \t]+(?=[가-힣])/g, "$1")          // '나 트 륨' → '나트륨'
      .replace(/(\d)[ \t]*[,.][ \t]*(\d{3})(?!\d)/g, "$1,$2")  // '1. 790' → '1,790'
      .replace(/(\d{1,2})[ \t]+(\d{3})(?=[ \t]*mg)/gi, "$1,$2")  // '1 790mg' → '1,790mg'
      .replace(/(\d)[Oo]/g, "$10").replace(/[Oo](\d)/g, "0$1")
      .replace(/(\d)\s*(?:rng|mq|m9|rnq|mgj)/gi, "$1mg")
      .replace(/[ \t]*[|][ \t]*/g, " ");   // 세로줄만 지운다(줄바꿈은 지키기)
  }

  const KEYS = {
    na: /[나니너][트드][륨름롬룸률룹]/,
    carbo: /[탄단][수슈]화[물뭍묻룰몸몰융뮬]/,
    sugar: /당[류루뉴]/,
    sat_fat: /[포표보]화지[방빙]/,
    trans: /[트드][랜렌]스지[방빙]/,
    fat: /(?:^|[^스화])지[방빙]/m,
    chol: /[콜꼴]레스[테태][롤몰콜꼴]/,
    pro: /[단탄][백벡][질잘짐칠실]/,
    fiber: /식이섬유/,
  };

  // 한국 1일 영양성분 기준치. 표의 % 칸으로 OCR이 잘못 읽은 숫자('79 g' → '7909')를 바로잡는다.
  const DAILY = { na: 2000, carbo: 324, sugar: 100, fat: 54, sat_fat: 15, chol: 300, pro: 55, fiber: 25 };
  const UNIT = { na: "mg", chol: "mg" };
  // 라면 1개에서 이보다 크면 소수점이 빠졌을 가능성이 높다.
  const TYPICAL = { sugar: 20, sat_fat: 20, trans: 3, fat: 40, pro: 30, carbo: 150, fiber: 15 };
  const LABEL = { na: "나트륨", carbo: "탄수화물", sugar: "당류", fat: "지방", sat_fat: "포화지방", trans: "트랜스지방", chol: "콜레스테롤", pro: "단백질", fiber: "식이섬유", kcal: "열량", weight: "총내용량" };

  function toNumber(raw) {
    let s = String(raw).replace(/[.,]$/, "");
    if (/^\d{1,3},\d{3}$/.test(s)) s = s.replace(",", "");
    const n = Number(s.replace(/,/g, "."));
    return Number.isFinite(n) ? n : null;
  }

  // 항목 이름 뒤 같은 줄에서 양과 %를 꺼낸다.
  // 같은 항목 이름이 여러 번 나와도('나트륨 30% 저감' 같은 문구) 숫자가 읽히는 첫 줄을 쓴다.
  function readLine(text, key, re, ctx) {
    const src = re || KEYS[key];
    const g = new RegExp(src.source, src.flags.replace("g", "") + "g");
    let m;
    while ((m = g.exec(text))) {
      const v = readAt(text, key, m, ctx);
      if (v != null) return v;
      if (m[0] === "") g.lastIndex += 1;
    }
    return null;
  }
  // 다음 영양 항목 이름(한 줄에 두 항목이 있는 표에서 옆 항목의 숫자·%를 가져오지 않게 여기서 끊는다)
  const NEXT_LABEL = /[나니너][트드][륨름롬룸률룹]|[탄단][수슈]화[물뭍묻룰몸몰융뮬]|당[류루뉴]|[포표보]화지[방빙]|[트드][랜렌]스지[방빙]|지[방빙]|[콜꼴]레스[테태][롤몰콜꼴]|[단탄][백벡][질잘짐칠실]|식이섬유|열량|소금환산/;
  const VALUE_RE = /([<＜]?\s*\d[\d,]*(?:\.\d+)?)\s*(%|mg|㎎|g|9(?![\d.]))?/gi;
  // 항목 이름 바로 뒤의 숫자 하나를 읽는다. 단위(mg/g)와 % 기준치를 함께 보고 가장 말이 되는 값을 고르고, 나머지 가능성은 ctx.alts 에 남긴다(검산에서 사용).
  function readAt(text, key, m, ctx) {
    const start = m.index + m[0].length;
    const endAt = text.indexOf("\n", start);
    const end = endAt < 0 ? text.length : endAt;
    let rest = text.slice(start, end);
    const nx = rest.search(NEXT_LABEL);
    if (nx >= 0) rest = rest.slice(0, nx);
    let tokens = [...rest.matchAll(VALUE_RE)];
    if (!tokens.length && nx < 0 && endAt >= 0) {   // 이름과 숫자가 다른 줄로 나뉘어 읽힌 표: 다음 줄이 숫자로만 시작하면 짝으로 본다
      const e2 = text.indexOf("\n", endAt + 1);
      const line2 = text.slice(endAt + 1, e2 < 0 ? undefined : e2);
      if (/^\s*[<＜]?\s*\d/.test(line2) && !NEXT_LABEL.test(line2)) tokens = [...line2.matchAll(VALUE_RE)];
    }
    if (!tokens.length) return null;
    const first = tokens[0];
    if (first[2] === "%") return null;
    const mg = UNIT[key] === "mg";
    const unit = first[2] && first[2] !== "9" ? (/^(mg|㎎)$/i.test(first[2]) ? "mg" : "g") : "";
    let raw = first[1].replace(/[<＜\s]/g, "");
    // 나트륨·콜레스테롤: '1,7909'(mg 의 g 가 9 로 읽힘)처럼 천 단위 3자리 뒤에 붙은 1~2글자는 단위 찌꺼기다.
    if (mg) raw = raw.replace(/^(\d{1,2})[.](\d{3})\d{0,3}$/, "$1,$2").replace(/^(\d{1,3},\d{3})\d{1,3}$/, "$1");   // '1.230088' → 1,230
    if (ctx) ctx.raws[key] = raw;
    const n = toNumber(raw);
    if (n == null) return null;
    if (mg && !unit && /[.]/.test(raw) && n < 20) return null;   // 단위도 없는 '1.89' 같은 나트륨은 읽다 만 숫자
    // % 칸: '%' 가 또렷하면 그 값, 아니면 '90%'→'9096'·'24%'→'249' 처럼 붙은 찌꺼기를 뗀 값들도 가능성으로 둔다.
    const pcts = [];
    const pctToken = tokens.slice(1).find((tk) => tk[2] === "%") || (tokens.length === 2 && (!tokens[1][2] || tokens[1][2] === "9") ? tokens[1] : null);
    if (pctToken) {
      const d = pctToken[1].replace(/[<＜\s,]/g, "");
      if (pctToken[2] === "%") pcts.push({ p: Number(d), w: 1 });
      else {
        if (pctToken[2] === "9") pcts.push({ p: Number(d), w: 0.7 });
        if (/9[60]$/.test(d) && d.length > 2) pcts.push({ p: Number(d.slice(0, -2)), w: 0.8 });
        if (/[968]$/.test(d) && d.length > 1) pcts.push({ p: Number(d.slice(0, -1)), w: 0.6 });
        pcts.push({ p: Number(d), w: 0.4 });
      }
    }
    // 후보: [값, 믿음]. 단위가 또렷이 읽혔으면 숫자 끝을 자르지 않고, 안 읽혔을 때만 g 가 9·8·0·6 으로 붙은 경우를 의심한다.
    const list = [];
    const add = (v, w) => { if (v != null && Number.isFinite(v) && !list.some((x) => Math.abs(x.v - v) < 1e-9)) list.push({ v, w }); };
    const digits = raw.replace(/,/g, "");
    const lead0 = /^0\d+$/.test(digits);   // '02g' → 0.2g
    if (!unit && /^0[98]$/.test(digits)) add(0, 1);        // '0g' 가 '09' 로
    else if (!unit && /^0\d[98]$/.test(digits)) add(Number(`0.${digits[1]}`), 1);   // '0.2g' 가 '029' 로
    else if (lead0) add(Number(`0.${digits.slice(1)}`), 1);
    if (!unit && /\.\d+[98]$/.test(raw)) add(Number(raw.slice(0, -1)), 1);   // '4.2g' 가 '4.29' 로
    if (mg && unit === "g" && n < 20) add(Math.round(n * 1000), 1);        // 나트륨을 g 로 적은 표(0.8g) → mg
    else if (!mg && unit === "mg") { add(Math.round(n) / 1000, n >= 100 ? 1 : 0.4); add(n, n >= 100 ? 0.3 : 0.6); }   // g 항목에 mg: 큰 수면 진짜 mg 표기, 작은 수면 g 를 mg 로 잘못 읽은 것
    else if (!lead0) add(n, unit ? 1 : 0.7);
    if (!unit && !/[.,]/.test(raw) && digits.length > 1) {
      for (let cut = 1; cut <= Math.min(2, digits.length - 1); cut += 1) if (/^[9860]+$/.test(digits.slice(-cut))) add(toNumber(digits.slice(0, -cut)), (/^[98]/.test(digits.slice(-cut)) ? 0.6 : 0.3) / cut);
    }
    if (!unit && mg && /^\d{1,3},\d{3}$/.test(raw) === false && digits.length > 3) for (let cut = 1; cut <= Math.min(3, digits.length - 2); cut += 1) add(toNumber(digits.slice(0, -cut)), 0.45 / cut);
    if (!mg && !/[.]/.test(raw) && digits.length >= 2 && !lead0) {   // 소수점이 빠진 경우('4.2g' → '42g'·'429')
      if (!unit && digits.length >= 3 && /[98]$/.test(digits)) add(Number(digits.slice(0, -1)) / 10, 0.3);
      add(n / 10, 0.25);
    }
    // 사용자가 전에 고쳐 준 버릇: 끝에 붙던 단위 찌꺼기, 빠지던 소수점
    const learned = ctx && ctx.learned;
    let taught = null;
    if (learned && !unit) {
      const rank = rankOf(ctx);
      const sufs = Object.entries((learned.suffix || {})[key] || {}).sort((a, b) => (rank(`suffix:${key}:${b[0]}`).conf - rank(`suffix:${key}:${a[0]}`).conf) || (b[1] - a[1]));
      for (const [suf] of sufs) {
        if (rank(`suffix:${key}:${suf}`).hold || !(digits.length > suf.length && digits.endsWith(suf))) continue;
        const v = toNumber(digits.slice(0, -suf.length));
        if (v != null) { taught = { v, note: isEn() ? `${key}: drop "${suf}"` : `${key}: 끝 '${suf}' 제거`, id: `suffix:${key}:${suf}` }; break; }
      }
    }
    if (learned && !taught && (learned.decimal || {})[key] && !rankOf(ctx)(`decimal:${key}`).hold && !/[.]/.test(raw) && n >= 10 && n > (TYPICAL[key] || Infinity)) taught = { v: n / 10, note: isEn() ? `${key}: restore decimal` : `${key}: 소수점 복원`, id: `decimal:${key}` };
    if (taught) { const ex = list.find((x) => Math.abs(x.v - taught.v) < 1e-9); if (ex) ex.w = Math.max(ex.w, 0.95); else list.push({ v: taught.v, w: 0.95 }); }
    // % 기준치와 맞으면 강한 근거(표의 %는 정수 반올림이므로 ±0.6%p 안쪽)
    const dv = ((ctx && ctx.dv) || DAILY)[key];
    if (dv && pcts.length) for (const c of list) {
      let gain = -0.25;
      for (const { p, w } of pcts) {
        if (!(p > 0) || p > 400) { if (p === 0 && c.v / dv < 0.006) gain = Math.max(gain, 0.5 * w); continue; }
        const diff = Math.abs((c.v / dv) * 100 - p);
        if (diff <= Math.max(0.6, p * 0.015)) { gain = Math.max(gain, w); c.pct = true; } else if (diff <= Math.max(1.5, p * 0.05)) gain = Math.max(gain, 0.3 * w);
      }
      c.w += gain;
    }
    list.sort((a, b) => b.w - a.w);
    if (ctx) {
      ctx.alts[key] = list;
      ctx.misfit = (ctx.misfit || []).filter((k) => k !== key);
      if (dv && pcts.length && pcts.some((x) => x.p > 0) && !list[0].pct) ctx.misfit.push(key);   // 읽은 값이 표의 % 와 안 맞음 → '확인'
    }
    if (taught && Math.abs(list[0].v - taught.v) < 1e-9) { ctx.applied.push(taught.note); ctx.ids.push(taught.id); }
    return list[0].v;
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
    const header = lines.filter((line) => /내용량|영양정보|kcal/.test(line)).slice(0, 3).join(" ");   // 머리가 두 줄('총 내용량 138g' / '영양정보 155kcal')이어도 함께 본다
    // 내용량 숫자(그 숫자에 'g'가 9 로 붙은 꼴 포함)는 열량 후보에서 뺀다: '총 내용량 138g' 의 138 을 열량으로 잡지 않게
    const wNum = (/(?:총?내용량)[^\d\n]{0,8}(\d{1,4})/.exec(t) || [])[1];
    const raws = [...header.matchAll(/\d[\d,.]*/g)].map((m) => m[0].replace(/[.,]$/, "")).filter((r) => !(wNum && (r === wNum || r === `${wNum}9` || r === `${wNum}8`)) && !(weight && Number(r) === weight));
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

  // 붙은 찌꺼기 d 자리를 떼었을 때 5kcal 단위(한국 표시 기준)로 끝나면 먼저 본다
  const fit5 = (raw, d) => { const v = Number(raw.slice(0, raw.length - d)); return v >= 30 && v <= 1500 && v % 5 === 0 ? 1 : 0; };
  // 진화 엔진이 있으면 신뢰도 높은 규칙부터, 계속 틀리는 규칙(보류)은 건너뛴다. 없으면 예전 순서.
  function rankOf(ctx) {
    return (ctx && ctx.rank) || (() => ({ conf: 0.5, hold: false }));
  }
  function applyAliases(t, learned, applied, ctx) {
    const aliases = (learned && learned.aliases) || {};
    const rank = rankOf(ctx);
    const list = Object.entries(aliases).sort((a, b) => (rank(`alias:${b[0]}`).conf - rank(`alias:${a[0]}`).conf) || (b[0].length - a[0].length));
    for (const [label, key] of list) {
      if (!LABEL[key] || label.length < 2 || !t.includes(label)) continue;
      if (rank(`alias:${label}`).hold) continue;
      t = t.split(label).join(` ${LABEL[key]} `);
      applied.push(`'${label}' → ${LABEL[key]}`);
      if (ctx) ctx.ids.push(`alias:${label}`);
    }
    return t;
  }

  /* 항목 이름이 깨져도('탄수화물' → 'E4818') 표의 줄 순서는 정해져 있다: 위·아래로 읽힌 항목 사이에 빈 항목 수와
     이름 모를 숫자 줄 수가 똑같을 때만 차례대로 채운다. 채운 항목은 ctx.guessed 로 남겨 '확인' 표시를 한다. */
  const findLabel = (line, key) => new RegExp(KEYS[key].source, KEYS[key].flags.replace("g", "")).test(line);
  const ORDER = ["na", "carbo", "sugar", "fat", "trans", "sat_fat", "chol", "pro"];
  function fillByOrder(t, out, ctx) {
    if (!/나트륨|탄수화물|지방|단백질|당류/.test(t)) return;
    const rows = [];
    for (const line of t.split("\n")) {
      if (!/\d/.test(line) || /총?내용량|kcal|영양정보|기준|식이섬유/.test(line)) continue;
      const hits = ORDER.filter((k) => findLabel(line, k));
      if (hits.length > 1) return;   // 한 줄에 여러 항목인 표는 순서로 추측하지 않는다
      if (!hits.length && !/^\D*?[^\d]*\d[\d,]*(?:\.\d+)?\s*(?:mg|g|9|%|\s|$)/i.test(line)) continue;
      rows.push({ key: hits[0] || "", line });
    }
    for (let i = 0; i < rows.length; i += 1) {
      if (rows[i].key) continue;
      let a = i - 1; while (a >= 0 && !rows[a].key) a -= 1;
      let b = i + 1; while (b < rows.length && !rows[b].key) b += 1;
      const from = a >= 0 ? ORDER.indexOf(rows[a].key) : -1, to = b < rows.length ? ORDER.indexOf(rows[b].key) : ORDER.length;
      const need = ORDER.slice(from + 1, to), have = rows.slice(a + 1, b);
      if (to > from && need.length === have.length) need.forEach((key, k) => {
        if (out[key] != null) return;
        // 이름 자리의 글자 조각('E4818')은 버리고, 마지막 띄어쓰기 덩어리의 숫자부터 읽는다
        const m = /^\s*[^\s\d]*\d*[^\s\d,.]*\s+(?=[<＜]?\d)/.exec(have[k].line) || { index: 0, 0: "" };
        const v = readAt(have[k].line, key, m, ctx);
        const top = v != null && ctx.alts[key] && ctx.alts[key][0];
        if (top && (top.pct || key === "trans")) { out[key] = v; ctx.guessed.push(key); } else if (ctx.alts[key]) delete ctx.alts[key];
      });
      i = b - 1;
    }
  }
  const DAILY_US = { na: 2300, carbo: 275, sugar: 50, fat: 78, sat_fat: 20, chol: 300, pro: 50, fiber: 28 };
  // 글자 → 표에 '적힌 그대로'의 값(환산 전). 줄 단위로 항목 이름과 숫자를 짝짓는다.
  function parseCore(text, learned) {
    const us = /nutrition\s*facts|daily\s*value/i.test(String(text || "")) && !/나트륨|영양정보/.test(String(text || "").replace(/\s/g, ""));
    const ctx = { learned: learned || null, raws: {}, alts: {}, applied: [], ids: [], guessed: [], dv: us ? DAILY_US : DAILY, rank: window.RamenEvolution ? window.RamenEvolution.ranker() : null };
    let t = normalize(text)
      .replace(/k\s*[ceo]\s*a\s*[l1I|]/gi, "kcal")
      // 굵은 흰 글씨 '80kcal' 이 '8Nkcal'·'8n0kcal' 로 읽힌 경우: kcal 바로 앞 숫자 사이의 영문 찌꺼기를 0 또는 빈칸으로
      .replace(/(\d)\s*[Kk](?=kcal)/g, "$1").replace(/(\d)[A-Za-z@](\d)(?=\s*kcal)/g, "$1$2").replace(/(\d)[NnOoDQ@](?=\s*kcal)/g, "$10")
      .replace(/(^|[^a-z])[oO]\s*(?=m?g\b)/g, "$10")
      .replace(/2[,.]?\s?000\s*k?cal/gi, " ").replace(/필요\s*(?:한\s*)?열량|열량에따라/g, " ");   // '1일 2,000kcal 기준' 안내 문구는 값이 아니다
    // 'mg' 가 '079'·'07g' 로 읽힌 경우('5mg' → '5079'): 같은 줄의 % 칸과 맞을 때만 되돌린다(나트륨 2,000mg · 콜레스테롤 300mg 기준)
    t = t.replace(/(나트륨|콜레스테롤)([^\d\n]{0,6})(\d{1,4}?)07[9g](?=[^\d\n])([^\n]*?)(\d{1,3})\s*%/g, (m, lab, sep, num, rest, pct) => {
      const dv = lab === "나트륨" ? 2000 : 300, p = (Number(num) / dv) * 100;
      if (!num || Math.abs(p - Number(pct)) > Math.max(1.5, Number(pct) * 0.15)) return m;
      ctx.applied.push(`${lab} ${num}079→${num}mg`);
      return `${lab}${sep}${num}mg${rest}${pct}%`;
    });
    t = applyAliases(t, learned, ctx.applied, ctx);
    const out = {};
    // --- 내용량 · 1회 제공량
    let weight = null, sure = false, serving = null, servings = null;
    const w1 = /(?:총?내용량|(?:net\s*(?:wt|weight)|内容量|净含量)\.?)[^\d\n]{0,8}(\d{1,3}(?:,\d{3})+|\d{1,4}(?:\.\d+)?)\s*(kg|g|ml|㎖|l(?![a-z]))?/i.exec(t);
    const w2 = /(\d{2,3}(?:\.\d+)?)\s*g\s*\(?\s*\d{2,4}\s*kcal/i.exec(t);
    if (w1) {
      weight = Number(w1[1].replace(/,/g, "")); sure = !!w1[2];
      if (/^(kg|l)$/i.test(w1[2] || "")) weight *= 1000;
      if (!sure && weight >= 100 && /[89]$/.test(w1[1])) { ctx.applied.push(`내용량 ${w1[1]}→${Math.floor(weight / 10)}`); weight = Math.floor(weight / 10); }   // 'g'가 8·9로 읽힘
    } else if (w2) { weight = Number(w2[1]); sure = true; }
    const sv = /1\s*(?:회제공량|회분량|회분|회|봉지|봉|개|컵|캔|병|조각|포|팩|스틱|食|個|袋|本)\s*[（(]?\s*(\d+(?:\.\d+)?)\s*(?:g|ml)\s*[)）]?\s*(?:당|あたり|当たり)/i.exec(t) || /serving\s*size[^\n]*?(\d+(?:\.\d+)?)\s*(?:g|ml)\b/i.exec(t);
    if (sv) serving = Number(sv[1]);
    const sc = /(\d+(?:\.\d+)?)\s*servings?\s*per/i.exec(t); if (sc) servings = Number(sc[1]);
    // --- 열량
    const kcals = [...t.matchAll(/(\d[\d,]*(?:\.\d+)?)\s*kcal/gi)].map((m) => Number(m[1].replace(/,/g, ""))).filter((n) => n > 0 && n <= 5000);
    const kj = /(\d[\d,]*(?:\.\d+)?)\s*kj/i.exec(t);
    if (kcals.length) { out.kcal = kcals[0]; ctx.alts.kcal = kcals.slice(0, 3).map((v, k) => ({ v, w: k ? 0.3 : 1.2 })); }
    else {
      out.kcal = readLine(t, "kcal", /열량/, ctx);
      const rk = /(?:열량|영양정보|내용량[^\n]{0,14}?\s)[^\d\n]{0,4}(\d{4,6})/.exec(t);   // 'kcal' 이 '16리'·'10' 처럼 숫자로 읽혀 붙은 경우('490kcal' → '49016키')   // '505kcal' 이 '50513!' 로 읽힌 경우: 뒤 찌꺼기를 떼어 본다
      if ((out.kcal == null || out.kcal > 1500) && rk && !(w1 && rk[1] === w1[1])) for (const d of [1, 2, 3].sort((a, b) => fit5(rk[1], b) - fit5(rk[1], a))) { const v = Number(rk[1].slice(0, rk[1].length - d)); if (v >= 30 && v <= 1500) { out.kcal = v; ctx.applied.push(`kcal ${rk[1]}→${v}`); ctx.alts.kcal = [{ v, w: 0.5 }]; break; } }
      if (out.kcal == null && kj) { out.kcal = Math.round(Number(kj[1].replace(/,/g, "")) / 4.184); ctx.alts.kcal = [{ v: out.kcal, w: 0.9 }]; }
      if (out.kcal === 0 && !/열량\s*0\s*(?:$|\n|k)/m.test(t)) out.kcal = null;
    }
    for (const key of Object.keys(KEYS)) out[key] = readLine(t, key, null, ctx);
    if (out.na == null) {   // 소금(食塩相当量·salt)만 적힌 표: 소금 1g = 나트륨 400mg
      const sm = /소금환산[^\d\n]{0,8}(\d+(?:[.,]\d+)?)\s*g/i.exec(t);
      if (sm) { out.na = Math.round(Number(sm[1].replace(",", ".")) * 400); ctx.alts.na = [{ v: out.na, w: 1 }]; ctx.applied.push(`소금 ${sm[1]}g→나트륨 ${out.na}mg`); }
    }
    // 항목 이름이 망가져도('나트륨' → 'LIEE') 'mg'와 %가 기준치에 맞으면 나트륨·콜레스테롤로 본다.
    for (const line of t.split("\n")) {
      const m = /(\d[\d,]*)\s*mg[^\d\n]*(\d{1,3})\s*%/i.exec(line);
      if (!m) continue;
      const n = toNumber(m[1]), pct = Number(m[2]);
      if (n == null || !pct) continue;
      if (out.na == null && Math.abs((n / ctx.dv.na) * 100 - pct) <= Math.max(1, pct * 0.05)) { out.na = n; ctx.alts.na = [{ v: n, w: 1.5, pct: true }]; }
      else if (out.chol == null && n !== out.na && Math.abs((n / ctx.dv.chol) * 100 - pct) <= Math.max(1, pct * 0.05)) out.chol = n;
    }
    fillByOrder(t, out, ctx);
    if (!sure && !(weight && kcals.length)) fixHeader(t, out, weight, (w) => { weight = w; });
    // 내용량의 'g' 가 0 으로 읽힌 경우('136g' → '1360'): 열량·성분 합과 견줘 한 자리 줄인 값이 말이 될 때만 줄이고 '확인' 표시를 한다.
    let wGuess = false;
    if (!sure && weight >= 100 && weight % 10 === 0 && out.kcal > 0) {
      const w = weight / 10, sum = (out.carbo || 0) + (out.pro || 0) + (out.fat || 0);
      if (out.kcal <= w * 9.2 && sum > 0 && sum <= w * 1.02 && (weight >= 1000 || out.kcal / weight < 0.6)) { weight = w; wGuess = true; }
    }
    // --- 표의 기준: 100g당 / 1회당 / 포장 전체. 100g 과 총량 칸이 둘 다 있으면 먼저 나오는(왼쪽) 칸이 읽힌 값이다.
    let a100 = t.search(/(?<!\d)100\s*(?:g|ml|㎖|9|6|q)?\s*(?:당(?![류루뉴])|あたり|当たり)|(?:per|pour|je|pro|每)\s*100\s*(?:g|ml|克|毫升)/i);
    // '당'이 안 읽혀도 내용량이 따로 있고(100 이 아님) '100g 420kcal' 이 줄 앞에 있으면 100g 기준 표다
    if (a100 < 0 && weight && weight !== 100) a100 = t.search(/(?:^|\n)[^\d\n가-힣]{0,4}100\s*(?:g|ml|9|6|q)\s*[^\d\n]{0,5}\d{2,3}\s*(?:kcal|%)/i);
    const aTot = t.search(/총내용량(?:\d+\s*(?:g|ml))?당/);
    const per100 = a100 >= 0 && (aTot < 0 || a100 < aTot), perTot = aTot >= 0 && !per100;
    return { out, weight, sure, wGuess, serving, servings, per100, perTot, ctx, text: t };
  }
  const atwater = (o) => (o.carbo != null && o.pro != null && o.fat != null ? 4 * o.carbo + 4 * o.pro + 9 * o.fat : null);
  // 여러 번 읽은 결과(보정본별)를 한 표로 합친다: 항목마다 후보에 표를 주고, '탄4·단4·지9 = 열량', 당류≤탄수화물, 포화≤지방이 성립하는 조합을 고른다.
  /* 한국 영양표 표시 기준(식품등의 표시기준)의 반올림 단위: 열량 5kcal, 나트륨 120mg 이하 5mg·초과 10mg, 탄수화물·당류·단백질 1g,
     지방·포화·트랜스 5g 이하 0.1g·초과 1g, 콜레스테롤 5mg. 이 단위에 맞지 않는 숫자는 잘못 읽었을 가능성이 크다('3.4g' → '3.45'). */
  const isInt = (v) => Math.abs(v - Math.round(v)) < 1e-9, isDec1 = (v) => Math.abs(v * 10 - Math.round(v * 10)) < 1e-6;
  function krFit(key, v) {
    if (v == null || !(v >= 0)) return true;
    if (key === "kcal" || key === "chol") return isInt(v) && Math.round(v) % 5 === 0;
    if (key === "na") return isInt(v) && (v <= 120 ? Math.round(v) % 5 === 0 : Math.round(v) % 10 === 0);
    if (key === "carbo" || key === "sugar" || key === "pro") return isInt(v);
    if (key === "fat" || key === "sat_fat" || key === "trans") return v <= 5 ? isDec1(v) : isInt(v);
    return true;
  }
  // 단위 'g' 를 숫자로 잘못 읽어 끝자리가 하나 더 붙은 경우의 원래 값 후보(3.45 → 3.4, 12.9 → 12)
  function krCut(key, v) {
    if (!["carbo", "sugar", "pro", "fat", "sat_fat", "trans"].includes(key) || isInt(v)) return null;
    const one = Math.floor(v * 10 + 1e-6) / 10, whole = Math.floor(v + 1e-9);
    return [one, whole].find((x) => x !== v && krFit(key, x)) ?? null;
  }
  function mergeCores(cores) {
    const keys = ["kcal", ...Object.keys(KEYS)], pool = {}, kr = !!cores.kr;
    for (const key of keys) {
      const list = [];
      const add = (v, w, n) => { const ex = list.find((x) => Math.abs(x.v - v) < 1e-9); if (ex) { ex.w += w; ex.n += n; } else list.push({ v, w, n }); };
      cores.forEach((c, i) => {
        const alts = c.ctx.alts[key] && c.ctx.alts[key].length ? c.ctx.alts[key] : c.out[key] != null ? [{ v: c.out[key], w: 0.7 }] : [];
        alts.forEach((a, k) => {
          if (a.v == null) return;
          let w = Math.max(0.02, a.w) * (k ? 0.5 : 1) * (1 - i * 0.02);
          if (kr && !krFit(key, a.v)) { const cut = krCut(key, a.v); if (cut != null) add(cut, w * 0.8, 0); w *= 0.5; }   // 한국 표 기준에 안 맞는 값은 덜 믿는다
          add(a.v, w, k ? 0 : 1);
        });
      });
      pool[key] = list.sort((a, b) => b.w - a.w).slice(0, 5);
    }
    const none = [{ v: null, w: 0 }], P = (k) => (pool[k].length ? pool[k] : none);
    let best = null;
    for (const c of P("carbo")) for (const f of P("fat")) for (const p of P("pro")) for (const k of P("kcal")) {
      const aw = atwater({ carbo: c.v, fat: f.v, pro: p.v });
      let s = c.w + f.w + p.w + k.w;
      if (aw != null && k.v != null) { const e = Math.abs(aw - k.v) / Math.max(20, k.v, aw); s += e <= 0.06 ? 2 : e <= 0.12 ? 1.2 : e <= 0.25 ? 0.2 : -1.2; }
      else if (k.v != null && 4 * (c.v || 0) + 4 * (p.v || 0) + 9 * (f.v || 0) > k.v * 1.2 + 20) s -= 2;   // 일부만 읽혔어도 이미 표기 열량을 넘으면 틀린 조합
      if (!best || s > best.s) best = { s, c, f, p, k };
    }
    const out = {};
    for (const key of keys) out[key] = pool[key].length ? pool[key][0].v : null;
    Object.assign(out, { carbo: best.c.v, fat: best.f.v, pro: best.p.v, kcal: best.k.v });
    const under = (key, cap) => { if (cap == null || out[key] == null || out[key] <= cap + 0.05) return; const alt = pool[key].find((x) => x.v <= cap + 0.05); if (alt) out[key] = alt.v; };
    under("sugar", out.carbo); under("sat_fat", out.fat); under("trans", out.fat);
    // 읽은 값들이 서로 갈린 항목은 '확인' 표시 대상
    const split = keys.filter((k) => { const top = pool[k].filter((x) => x.n > 0); return top.length > 1 && !(pool[k][0].v === out[k] && pool[k][0].w > 1.6 * (pool[k][1] ? pool[k][1].w : 0)); });
    return { out, split };
  }
  function finishParse(cores, learned) {
    const lead = cores[0], M = mergeCores(cores), out = M.out;
    const pickW = cores.filter((c) => c.weight != null).sort((a, b) => (b.sure - a.sure));
    let weight = pickW.length ? pickW[0].weight : null;
    const votes = {}; pickW.filter((c) => c.sure).forEach((c) => { votes[c.weight] = (votes[c.weight] || 0) + 1; });
    const topW = Object.entries(votes).sort((a, b) => b[1] - a[1])[0]; if (topW) weight = Number(topW[0]);
    const per100 = cores.filter((c) => c.per100).length > cores.filter((c) => c.perTot).length;
    const servingC = cores.find((c) => c.serving != null), serving = servingC ? servingC.serving : null;
    const servings = (cores.find((c) => c.servings) || {}).servings || null;
    // 말이 안 되는 숫자는 비워서 사용자가 보게 한다(표에 적힌 기준 그대로 검사).
    const bagKcal = weight && !per100 ? Math.max(1500, weight * 9.2) : 1500, bag = weight && !per100 ? Math.max(250, weight) : 250;
    const limits = per100 ? { kcal: 905, na: 40000, carbo: 100, sugar: 100, fat: 100, sat_fat: 100, trans: 20, chol: 1500, pro: 100, fiber: 100 }
      : { kcal: bagKcal, na: Math.max(6000, (weight || 0) * 40), carbo: bag, sugar: Math.max(100, bag === 250 ? 0 : bag), fat: Math.max(100, bag === 250 ? 0 : bag), sat_fat: Math.max(60, bag === 250 ? 0 : bag), trans: 10, chol: 1500, pro: Math.max(80, bag === 250 ? 0 : bag), fiber: 100 };
    const doubtful = M.split.slice();
    if (weight != null && !cores.some((c) => c.sure && c.weight === weight) && cores.some((c) => c.wGuess && c.weight === weight)) doubtful.push("weight");
    for (const c of cores) for (const k of c.ctx.misfit || []) if (out[k] != null && c.out[k] === out[k] && !cores.some((o) => o.out[k] === out[k] && !(o.ctx.misfit || []).includes(k))) doubtful.push(k);
    for (const c of cores) for (const k of c.ctx.guessed) if (out[k] != null && !cores.some((o) => o.out[k] === out[k] && !o.ctx.guessed.includes(k))) doubtful.push(k);
    for (const [key, max] of Object.entries(limits)) if (out[key] != null && (out[key] < 0 || out[key] > max)) { doubtful.push(key); out[key] = null; }
    // 앞자리가 빠진 열량('1040kcal' → '40'): 탄수화물·단백질·지방으로 계산한 열량의 40%도 안 되면 틀린 값보다 빈칸이 낫다
    { const aw = atwater(out); if (out.kcal != null && aw >= 50 && out.kcal < aw * 0.4) { doubtful.push("kcal"); out.kcal = null; } }
    // 검산으로 확인되지 않는 표에서는, % 칸과도 안 맞고 한 번만 읽힌 값을 모두 '확인' 대상으로 둔다(틀린 값이 조용히 지나가지 않게).
    if (!checkNutrition(Object.assign({}, out)).ok) for (const k of Object.keys(out)) {
      if (out[k] == null || k === "fiber") continue;
      const backed = cores.some((c) => (c.ctx.alts[k] || []).some((a) => a.pct && Math.abs(a.v - out[k]) < 1e-9)) || cores.filter((c) => c.out[k] === out[k]).length >= 2;
      if (!backed) doubtful.push(k);
    }
    if (weight != null && cores.length > 1 && cores.filter((c) => c.weight === weight).length < 2) doubtful.push("weight");
    // 기준 환산 + 100g 원본값 보존
    const mgKey = (k) => k === "na" || k === "chol" || k === "kcal";
    const scale = (f) => { for (const k of Object.keys(out)) if (out[k] != null) out[k] = mgKey(k) ? Math.round(out[k] * f) : round1(out[k] * f); };
    const snap = (g) => { if (!(g > 0)) return null; const o = {}; for (const k of ["kcal", "na", "carbo", "sugar", "fat", "sat_fat", "pro"]) o[k] = out[k] == null ? null : mgKey(k) ? Math.round(out[k] * 100 / g) : round1(out[k] * 100 / g); return o; };
    let basis = T("포장 1개 전체 기준"), n100 = null, pack = weight, servingG = null;
    if (per100) {
      n100 = snap(100);
      if (weight) { scale(weight / 100); basis = T("100g당 값을 내용량 {g}g으로 환산", { g: weight }); }
      else basis = T("100g당 값 그대로 (내용량을 못 읽음)");
    } else if (serving && (!weight || serving < weight * 0.95)) {
      n100 = snap(serving); servingG = serving; pack = weight || (servings ? round1(serving * servings) : null); weight = serving;
      basis = T("1회 {g}g 기준", { g: serving });
    } else if (weight) n100 = snap(weight);
    const found = Object.values(out).filter((v) => v != null).length;
    return { nutrition: { weight, ...out }, basis, found, doubtful: [...new Set(doubtful)], raws: lead.ctx.raws, applied: lead.ctx.applied, appliedIds: lead.ctx.ids, n100, pack_g: pack || null, serving_g: servingG };
  }
  const KR_LABEL = /나트륨|탄수화물|단백질|포화지방|트랜스지방|콜레스테롤/;
  function parseNutrition(text, learned) { const cores = [parseCore(text, learned)]; cores.kr = (String(text || "").match(KR_LABEL) || []).length > 0 && countKr(text) >= 2; return finishParse(cores, learned); }
  const countKr = (t) => (String(t || "").match(/나트륨|탄수화물|단백질|포화지방|트랜스지방|콜레스테롤|당류/g) || []).length;
  // 보정본별로 읽은 글자 여러 개를 함께 써서 한 표로(영양표 크롭 인식)
  function parseNutritionMulti(texts, learned) {
    const cores = (texts || []).filter((x) => String(x || "").trim()).map((x) => parseCore(x, learned));
    if (!cores.length) return parseNutrition("", learned);
    cores.kr = (texts || []).some((t) => countKr(t) >= 2);   // 한국 영양표(항목 이름이 한글로 2개 이상)
    const q = (c) => Object.values(c.out).filter((v) => v != null).length;
    return finishParse(cores.sort((a, b) => q(b) - q(a)), learned);
  }

  /* ---------- 자동 검산 ----------
     이론 열량 = 탄수화물×4 + 단백질×4 + 지방×9. 표기 열량과 25% 이상 다르거나, 당류>탄수화물·포화지방>지방처럼 불가능한 값이면 의심 항목을 돌려준다. */
  function checkNutrition(v, opt) {
    const g = (k) => (v[k] == null || v[k] === "" || !Number.isFinite(Number(v[k])) ? null : Number(v[k]));
    const issues = [], kcal = g("kcal"), carbo = g("carbo"), pro = g("pro"), fat = g("fat"), weight = g("weight");
    const theory = atwater({ carbo, pro, fat });
    // 알코올(1g=7kcal)·식이섬유(1g≈2kcal)·당알코올은 4·4·9로 계산되지 않으므로 아는 만큼 뺀다
    const abv = g("abv"), vol = g("vol"), fiber = g("fiber") || 0;
    const alc = abv && vol ? vol * (abv / 100) * 0.789 * 7 : 0;
    let diff = null;
    const polyol = /무설탕|제로|껌|자일리톨|알룰로스|당알코올|말티톨|에리스리톨|sugar.?free|zero|\bgum\b|xylitol|erythritol|maltitol|sans sucres|ohne zucker|zuckerfrei/i.test(v.name || "");
    if (kcal != null && theory != null && !(opt && opt.alcohol && !alc)) {
      // 이론 열량 = 탄수화물×4 + 단백질×4 + 지방×9. 차이는 '표기 열량' 대비로 잰다
      const lo = Math.max(0, theory + alc - fiber * 4 - (polyol ? 4 * Math.max(0, carbo - (g("sugar") || 0)) : 0)), hi = theory + alc + fiber * 2;
      const near = kcal < lo ? lo : kcal > hi ? hi : kcal, gap = Math.abs(kcal - near);
      diff = Math.round((gap / Math.max(1, kcal)) * 100);
      if (gap / Math.max(1, kcal) >= 0.25 && gap >= 10) issues.push({ code: "atwater", keys: ["kcal", "carbo", "pro", "fat"], text: T("표기 열량 {k}kcal ↔ 이론 열량 {a}kcal ({d}% 차이)", { k: Math.round(kcal), a: Math.round(theory + alc), d: diff }) });
    }
    if (g("sugar") != null && carbo != null && g("sugar") > carbo + 0.05) issues.push({ code: "sugar", keys: ["sugar", "carbo"], text: T("당류 {a}g이 탄수화물 {b}g보다 많음", { a: g("sugar"), b: carbo }) });
    if (g("sat_fat") != null && fat != null && g("sat_fat") > fat + 0.05) issues.push({ code: "sat", keys: ["sat_fat", "fat"], text: T("포화지방 {a}g이 지방 {b}g보다 많음", { a: g("sat_fat"), b: fat }) });
    if (g("trans") != null && fat != null && g("trans") > fat + 0.5) issues.push({ code: "trans", keys: ["trans", "fat"], text: T("트랜스지방 {a}g이 지방 {b}g보다 많음", { a: g("trans"), b: fat }) });
    if (weight && (carbo || 0) + (pro || 0) + (fat || 0) > weight * 1.05 + 1) issues.push({ code: "mass", keys: ["weight", "carbo", "pro", "fat"], text: T("탄수화물·단백질·지방의 합이 내용량 {w}g보다 많음", { w: weight }) });
    if (weight && kcal != null && kcal > weight * 9.3 + 5) issues.push({ code: "dense", keys: ["kcal", "weight"], text: T("열량이 내용량에 비해 불가능하게 큼") });
    if (weight && g("na") != null && g("na") > weight * 400) issues.push({ code: "na", keys: ["na", "weight"], text: T("나트륨이 내용량에 비해 불가능하게 큼") });
    return { issues, theory: theory == null ? null : Math.round(theory + alc), diff, ok: !issues.length && theory != null && kcal != null };
  }

  /* ---------- 오차 자가 학습 ----------
     OCR이 읽은 값과 사용자가 고쳐 저장한 값을 비교해, 다음 파싱에 쓸 규칙을 남긴다.
     - 항목 이름이 깨져 못 찾음 → 그 줄의 글자를 별칭으로 ("LIEE" → 나트륨)
     - 숫자 끝에 단위가 붙음 → 끝 글자 패턴 ("7909" 인데 79 → "09")
     - 소수점이 빠짐 → 그 항목은 10으로 나눠 본다 ("63" 인데 6.3) */
  const LEARN_FIELDS = ["weight", "kcal", "na", "carbo", "sugar", "fat", "sat_fat", "trans", "chol", "pro"];

  function emptyLearned() {
    return { aliases: {}, suffix: {}, decimal: {}, history: [] };
  }

  function numStr(n) {
    return String(Number(n));
  }

  function learnFromCorrection(ocrText, parsed, saved, learned) {
    const L = Object.assign(emptyLearned(), learned || {});
    const notes = [];
    if (!ocrText || !parsed) return { learned: L, notes };
    const t = normalize(ocrText).replace(/k\s*[ce]\s*a\s*[l1I]/gi, "kcal");
    const lines = t.split("\n");
    for (const key of LEARN_FIELDS) {
      const got = parsed.nutrition[key];
      const fixed = saved[key];
      if (fixed == null || fixed === "" || !Number.isFinite(Number(fixed))) continue;
      const want = Number(fixed);
      if (got != null && Math.abs(got - want) < 0.05) continue;
      const fixedStr = numStr(want);
      const raw = parsed.raws && parsed.raws[key];
      let rule = "";
      if (raw) {
        const digits = raw.replace(/,/g, "");
        if (digits.length > fixedStr.length && digits.startsWith(fixedStr) && digits.length - fixedStr.length <= 2) {
          const suf = digits.slice(fixedStr.length);
          L.suffix[key] = L.suffix[key] || {};
          L.suffix[key][suf] = (L.suffix[key][suf] || 0) + 1;
          rule = `끝 '${suf}'는 단위 찌꺼기`;
        } else if (!raw.includes(".") && Math.abs(Number(digits) / 10 - want) < 0.05) {
          L.decimal[key] = (L.decimal[key] || 0) + 1;
          rule = "소수점이 빠짐";
        }
      }
      if (!rule && (got == null || !raw)) {
        // 그 숫자가 있는 줄에서, 숫자 앞 글자를 이 항목의 별칭으로 기억한다.
        const forms = [fixedStr.replace(".", "\\."), want.toLocaleString("en-US").replace(/[.,]/g, (c) => `\\${c}`)];
        const pattern = new RegExp(`(^|[^\\d.,])(${forms.join("|")})(?!\\d)`);
        for (const line of lines) {
          const m = pattern.exec(line);
          if (!m) continue;
          const label = line.slice(0, m.index + m[1].length).replace(/[^가-힣A-Za-z]+/g, "");
          if (label.length < 2 || label.length > 12) continue;
          if ((KEYS[key] && KEYS[key].test(label)) || Object.values(LABEL).includes(label)) break;
          L.aliases[label] = key;
          rule = `'${label}'${josa(label, "을", "를")} ${LABEL[key]}${josa(LABEL[key], "으로", "로")} 기억`;
          break;
        }
      }
      const now = new Date();
      L.history.unshift({ at: `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`, key, got: got == null ? null : got, raw: raw || "", fixed: want, rule });
      if (rule) notes.push(isEn() ? `${EN_LABEL[key] || key}: ${ruleEn(rule)}` : `${LABEL[key]}: ${rule}`);
    }
    L.history = L.history.slice(0, 60);
    return { learned: L, notes };
  }

  // 받침이 있으면 a, 없으면 b. 영문·숫자로 끝나면 받침 없는 쪽으로 본다(단, 'ㄹ' 받침 + 으로/로 는 '로').
  function josa(word, a, b) {
    const ch = String(word || "").trim().slice(-1);
    if (/\d/.test(ch)) {
      // 영·일·삼·육·칠·팔은 받침이 있고, 그중 일·칠·팔은 ㄹ 받침이다.
      if (!"013678".includes(ch)) return b;
      return a === "으로" && "178".includes(ch) ? b : a;
    }
    const code = ch.charCodeAt(0) - 0xac00;
    if (code < 0 || code > 11171) return b;
    const jong = code % 28;
    if (!jong) return b;
    if (a === "으로" && jong === 8) return b;
    return a;
  }

  // 저장된 규칙 메모(한국어)를 영어 화면용으로 바꾼다.
  function ruleEn(rule) {
    let m = /^끝 '(.+)'는 단위 찌꺼기$/.exec(rule);
    if (m) return `trailing "${m[1]}" is unit noise`;
    if (rule === "소수점이 빠짐") return "missing decimal point";
    m = /^'(.+)'.\s(.+?)(?:으로|로) 기억$/.exec(rule);
    if (m) return `remember "${m[1]}" as ${EN_LABEL[Object.keys(LABEL).find((k) => LABEL[k] === m[2])] || m[2]}`;
    return rule;
  }

  /* 학습 규칙을 사람이 볼 수 있는 목록으로. id 로 개별 삭제한다. */
  function listRules(learned) {
    if (isEn()) return listRulesEn(learned);
    const L = Object.assign(emptyLearned(), learned || {});
    const example = (key, test) => L.history.find((h) => h.key === key && test(h));
    const rules = [];
    for (const [label, key] of Object.entries(L.aliases)) {
      const h = example(key, (x) => (x.rule || "").startsWith(`'${label}'`));
      rules.push({
        id: `alias:${label}`, type: "라벨", key, field: LABEL[key] || key,
        text: `'${label}'${josa(label, "을", "를")} ${LABEL[key] || key}${josa(LABEL[key] || key, "으로", "로")} 인식`,
        example: h ? `${h.at} · ${h.fixed}${UNIT[key] || ""}` : "",
      });
    }
    for (const [key, map] of Object.entries(L.suffix)) {
      for (const [suf, count] of Object.entries(map)) {
        const h = example(key, (x) => (x.rule || "").startsWith(`끝 '${suf}'`));
        const raw = h && h.raw ? h.raw : `${h ? h.fixed : "N"}${suf}`;
        rules.push({
          id: `suffix:${key}:${suf}`, type: "끝자리", key, field: LABEL[key] || key, count,
          text: `${LABEL[key] || key}${josa(LABEL[key] || key, "을", "를")} ${raw}${josa(raw, "으로", "로")} 읽던 패턴 → ${h ? h.fixed : `끝 '${suf}' 제거`} 보정`,
          example: `끝 '${suf}' 제거 · ${count}회`,
        });
      }
    }
    for (const [key, count] of Object.entries(L.decimal)) {
      const h = example(key, (x) => x.rule === "소수점이 빠짐");
      rules.push({
        id: `decimal:${key}`, type: "소수점", key, field: LABEL[key] || key, count,
        text: h ? `${LABEL[key] || key}${josa(LABEL[key] || key, "을", "를")} ${h.raw || h.got}${josa(String(h.raw || h.got), "으로", "로")} 읽던 패턴 → ${h.fixed} 보정` : `${LABEL[key] || key} 소수점 복원`,
        example: `÷10 · ${count}회`,
      });
    }
    return rules;
  }

  function listRulesEn(learned) {
    const L = Object.assign(emptyLearned(), learned || {});
    const example = (key, test) => L.history.find((h) => h.key === key && test(h));
    const name = (key) => EN_LABEL[key] || key;
    const rules = [];
    for (const [label, key] of Object.entries(L.aliases)) {
      const h = example(key, (x) => (x.rule || "").startsWith(`'${label}'`));
      rules.push({ id: `alias:${label}`, type: "라벨", key, field: name(key), text: `Read "${label}" as ${name(key)}`, example: h ? `${h.at} · ${h.fixed}${UNIT[key] || ""}` : "" });
    }
    for (const [key, map] of Object.entries(L.suffix)) {
      for (const [suf, count] of Object.entries(map)) {
        const h = example(key, (x) => (x.rule || "").startsWith(`끝 '${suf}'`));
        const raw = h && h.raw ? h.raw : `${h ? h.fixed : "N"}${suf}`;
        rules.push({ id: `suffix:${key}:${suf}`, type: "끝자리", key, field: name(key), count, text: `${name(key)} read as ${raw} → corrected to ${h ? h.fixed : `drop "${suf}"`}`, example: `drop "${suf}" · ${count}×` });
      }
    }
    for (const [key, count] of Object.entries(L.decimal)) {
      const h = example(key, (x) => x.rule === "소수점이 빠짐");
      rules.push({ id: `decimal:${key}`, type: "소수점", key, field: name(key), count, text: h ? `${name(key)} read as ${h.raw || h.got} → corrected to ${h.fixed}` : `Restore decimal point in ${name(key)}`, example: `÷10 · ${count}×` });
    }
    return rules;
  }

  function forgetRule(learned, id) {
    const L = JSON.parse(JSON.stringify(Object.assign(emptyLearned(), learned || {})));
    const [type, a, b] = id.split(":");
    if (type === "alias") delete L.aliases[a];
    if (type === "suffix" && L.suffix[a]) { delete L.suffix[a][b]; if (!Object.keys(L.suffix[a]).length) delete L.suffix[a]; }
    if (type === "decimal") delete L.decimal[a];
    return L;
  }

  // 다른 기기에서 가져온 학습을 합친다: 별칭은 합집합(내 것 우선), 횟수는 큰 쪽, 기록은 이어 붙여 중복 제거.
  function mergeLearned(mine, theirs) {
    const A = Object.assign(emptyLearned(), mine || {});
    const B = Object.assign(emptyLearned(), theirs || {});
    const out = { aliases: Object.assign({}, B.aliases, A.aliases), suffix: {}, decimal: {}, history: [] };
    for (const key of new Set([...Object.keys(A.suffix), ...Object.keys(B.suffix)])) {
      out.suffix[key] = {};
      for (const suf of new Set([...Object.keys(A.suffix[key] || {}), ...Object.keys(B.suffix[key] || {})])) {
        out.suffix[key][suf] = Math.max((A.suffix[key] || {})[suf] || 0, (B.suffix[key] || {})[suf] || 0);
      }
    }
    for (const key of new Set([...Object.keys(A.decimal), ...Object.keys(B.decimal)])) out.decimal[key] = Math.max(A.decimal[key] || 0, B.decimal[key] || 0);
    const seen = new Set();
    for (const h of [...A.history, ...B.history]) {
      const sig = `${h.at}|${h.key}|${h.got}|${h.fixed}`;
      if (!seen.has(sig)) { seen.add(sig); out.history.push(h); }
    }
    out.history = out.history.slice(0, 60);
    return out;
  }

  function learnedCount(learned) {
    if (!learned) return 0;
    const suf = Object.values(learned.suffix || {}).reduce((s, o) => s + Object.keys(o).length, 0);
    return Object.keys(learned.aliases || {}).length + suf + Object.keys(learned.decimal || {}).length;
  }

  // 사진의 빛 반사 비율(거의 흰·무채색 점, 흰 바탕 포장이면 0): 글자를 못 읽었을 때 '비스듬히 다시 찍기' 안내에 쓴다
  function glareRatio(img) {
    try {
      const w0 = img.naturalWidth || img.videoWidth || img.width, h0 = img.naturalHeight || img.videoHeight || img.height;
      const k = Math.min(1, 200 / Math.max(w0, h0)), w = Math.max(1, Math.round(w0 * k)), h = Math.max(1, Math.round(h0 * k));
      const c = document.createElement("canvas"); c.width = w; c.height = h;
      const x = c.getContext("2d", { willReadFrequently: true }); x.drawImage(img, w0 * 0.1, h0 * 0.1, w0 * 0.8, h0 * 0.8, 0, 0, w, h);
      const a = x.getImageData(0, 0, w, h).data;
      let n = 0;
      for (let j = 0; j < a.length; j += 4) { const lo = Math.min(a[j], a[j + 1], a[j + 2]), hi = Math.max(a[j], a[j + 1], a[j + 2]); if (lo > 225 && hi - lo < 28) n += 1; }
      const r = n / (w * h);
      return r > 0.35 ? 0 : r;
    } catch (_) { return 0; }
  }
  window.RamenSources = { glareRatio, kjSlip, recognizeTable, parseNutritionMulti, checkNutrition, barcodeVariants, ocrReady, warmOCR: (lang) => getWorker(null, lang).catch(() => null), lookupOFF, searchOFFCategory, searchOFFText, lookupItemByBarcode, worldPage, ownCountry, diag, offToDraft, recognize, parseNutrition, normalize, loadTesseract, learnFromCorrection, learnedCount, emptyLearned, listRules, forgetRule, mergeLearned };
})();
