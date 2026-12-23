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

  function offToDraft(p) {
    const n = p.nutriments || {};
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
    let na100 = raw100("sodium", true);
    if (na100 == null) { const salt = raw100("salt", true); if (salt != null) na100 = Math.round(salt / 2.5); }
    const n100 = { kcal: k100 == null ? null : Math.round(k100), na: na100, carbo: raw100("carbohydrates"), sugar: raw100("sugars"), fat: raw100("fat"), sat_fat: raw100("saturated-fat"), pro: raw100("proteins") };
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
        name, brand, image, cat, cats, n100, pack_g: quantity || null, serving_g: serving || null,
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
    const langs = ["kor", "eng"].concat(extra && !["kor", "eng"].includes(extra) ? [extra] : []);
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
    const passes = [];
    let best = null;
    for (let k = 0; k < Math.min(variants.length, maxPasses); k += 1) {
      if (k && performance.now() > deadline) break;
      const v = variants[k];
      const t0 = performance.now();
      progressTag = k ? `${T("{v} 재시도", { v: T(v.label) })} · ` : "";
      const { data } = await w.recognize(rotate(v.make(), angle));
      const text = (data && data.text) || "";
      const s = score(text);
      passes.push({ label: v.label, ok: s >= enough, ms: performance.now() - t0, score: s });
      if (!best || s > best.score) best = { text, score: s, label: v.label };
      if (s >= enough) break;
    }
    progressTag = "";
    return { text: best.text, passes, used: best.label };
  }

  /* ---------- 영양성분표 정규식 파싱 ---------- */
  // 영어·일본어·중국어 영양표의 항목 이름을 한국어 이름으로 바꿔서 같은 규칙으로 읽는다(순서 중요: 포화·트랜스·총 지방을 먼저).
  const LABEL_MAP = [
    [/saturated\s*fat(?:ty acids)?/gi, "포화지방"], [/trans\s*fat(?:ty acids)?/gi, "트랜스지방"], [/(?:total\s*)?\bfat\b/gi, "지방"],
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
      .replace(/([가-힣])[ \t]+(?=[가-힣])/g, "$1")          // '나 트 륨' → '나트륨'
      .replace(/(\d)[ \t]*[,.][ \t]*(\d{3})(?!\d)/g, "$1,$2")  // '1. 790' → '1,790'
      .replace(/(\d{1,2})[ \t]+(\d{3})(?=[ \t]*mg)/gi, "$1,$2")  // '1 790mg' → '1,790mg'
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
  function readAt(text, key, m, ctx) {
    const start = m.index + m[0].length;
    const end = text.indexOf("\n", start);
    const rest = text.slice(start, end < 0 ? undefined : end);
    const tokens = [...rest.matchAll(/(\d[\d,]*(?:\.\d+)?)\s*(%|mg|g|9)?/gi)];
    if (!tokens.length) return null;
    const first = tokens[0];
    if (first[2] === "%") return null;
    // 나트륨·콜레스테롤: '1,7909'(mg 의 g 가 9 로 읽힘)처럼 천 단위 3자리 뒤에 붙은 1~2글자는 단위 찌꺼기다.
    const raw = UNIT[key] === "mg" ? first[1].replace(/^(\d{1,3},\d{3})\d{1,2}$/, "$1") : first[1];
    if (ctx) ctx.raws[key] = raw;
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
      if (UNIT[key] === "mg" && /,\d{1,2}$/.test(s)) continue;   // '1,79' 처럼 잘린 천 단위는 후보에서 뺀다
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
    // 사용자가 전에 고쳐 준 버릇을 먼저 쓴다: 끝에 붙던 단위 찌꺼기, 빠지던 소수점.
    const learned = ctx && ctx.learned;
    if (learned) {
      const digits = raw.replace(/,/g, "");
      const rank = rankOf(ctx);
      const sufs = Object.entries((learned.suffix || {})[key] || {}).sort((a, b) => (rank(`suffix:${key}:${b[0]}`).conf - rank(`suffix:${key}:${a[0]}`).conf) || (b[1] - a[1]));
      for (const [suf] of sufs) {
        if (rank(`suffix:${key}:${suf}`).hold) continue;
        if (digits.length > suf.length && digits.endsWith(suf)) {
          const n = toNumber(digits.slice(0, -suf.length));
          if (n != null) { ctx.applied.push(isEn() ? `${key}: drop "${suf}"` : `${key}: 끝 '${suf}' 제거`); ctx.ids.push(`suffix:${key}:${suf}`); return n; }
        }
      }
      if ((learned.decimal || {})[key] && !rank(`decimal:${key}`).hold && !/[.]/.test(raw) && candidates[0] >= 10 && candidates[0] > (TYPICAL[key] || Infinity)) {
        ctx.applied.push(isEn() ? `${key}: restore decimal` : `${key}: 소수점 복원`);
        ctx.ids.push(`decimal:${key}`);
        return candidates[0] / 10;
      }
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

  function parseNutrition(text, learned) {
    const ctx = { learned: learned || null, raws: {}, applied: [], ids: [], rank: window.RamenEvolution ? window.RamenEvolution.ranker() : null };
    let t = normalize(text)
      .replace(/k\s*[ce]\s*a\s*[l1I]/gi, "kcal")
      .replace(/(^|[^a-z])[oO]\s*(?=m?g\b)/g, "$10");
    t = applyAliases(t, learned, ctx.applied, ctx);
    const out = {};
    let weight = null;
    const w1 = /총?내용량[^\d\n]{0,6}(\d{2,4}(?:\.\d+)?)/.exec(t);
    const w2 = /(\d{2,3}(?:\.\d+)?)\s*g\s*\(?\s*\d{2,4}\s*kcal/i.exec(t);
    if (w1) weight = Number(w1[1]);
    else if (w2) weight = Number(w2[1]);
    // '1일 기준치 2,000kcal' 같은 안내 문구는 건너뛴다.
    const kcals = [...t.matchAll(/(\d[\d,]*)\s*kcal/gi)].map((m) => Number(m[1].replace(/,/g, ""))).filter((n) => n > 0 && n <= 1500);
    out.kcal = kcals.length ? kcals[0] : readLine(t, "kcal", /열량/, ctx);
    // 'kcal'이 '13!'처럼 읽혀 숫자 뒤에 찌꺼기가 붙은 경우('50513!' → 505): 정상 범위가 될 때까지 뒤 1~3자리를 떼어 본다.
    if (out.kcal == null || out.kcal > 1500) {
      const rk = /열량[^\d\n]{0,4}(\d{4,6})/.exec(t);
      if (rk) for (let d = 1; d <= 3; d += 1) { const v = Number(rk[1].slice(0, rk[1].length - d)); if (v >= 30 && v <= 1500) { out.kcal = v; ctx.applied.push(`kcal ${rk[1]}→${v}`); break; } }
    }
    // 내용량 뒤의 'g'가 8·9로 읽힌 경우('1208' → 120)
    if (weight != null && weight >= 1000 && /[89]$/.test(String(weight)) && weight < 5000) { ctx.applied.push(`내용량 ${weight}→${Math.floor(weight / 10)}`); weight = Math.floor(weight / 10); }
    for (const key of Object.keys(KEYS)) out[key] = readLine(t, key, null, ctx);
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
    let basis = T("포장 1개 전체 기준");
    if (per100 && weight) {
      const f = weight / 100;
      for (const key of Object.keys(out)) if (out[key] != null) out[key] = key === "na" || key === "chol" || key === "kcal" ? Math.round(out[key] * f) : round1(out[key] * f);
      basis = T("100g당 값을 내용량 {g}g으로 환산", { g: weight });
    } else if (per100) {
      basis = T("100g당 값 그대로 (내용량을 못 읽음)");
    }
    // 말이 안 되는 숫자는 비워서 사용자가 보게 한다.
    const limits = { kcal: 1500, na: 6000, carbo: 250, sugar: 100, fat: 100, sat_fat: 60, trans: 10, chol: 500, pro: 80, fiber: 40 };
    const doubtful = [];
    for (const [key, max] of Object.entries(limits)) {
      if (out[key] != null && (out[key] < 0 || out[key] > max)) { doubtful.push(key); out[key] = null; }
    }
    const found = Object.values(out).filter((v) => v != null).length;
    return { nutrition: { weight, ...out }, basis, found, doubtful, raws: ctx.raws, applied: ctx.applied, appliedIds: ctx.ids };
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

  window.RamenSources = { barcodeVariants, ocrReady, warmOCR: (lang) => getWorker(null, lang).catch(() => null), lookupOFF, searchOFFCategory, searchOFFText, lookupItemByBarcode, worldPage, ownCountry, diag, offToDraft, recognize, parseNutrition, normalize, loadTesseract, learnFromCorrection, learnedCount, emptyLearned, listRules, forgetRule, mergeLearned };
})();
