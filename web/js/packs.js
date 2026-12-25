/* 나라별 대량 푸드 팩(data/foods_xx.json): 사용자가 국가를 고르면 그 나라 파일을 1회만 받아 IndexedDB(packs)에 저장하고 즉시 목록에 합친다.
   - 내장 라면 DB·내가 등록/수정한 제품은 건드리지 않는다(앱의 rebuildItems 가 이름·바코드가 겹치면 팩 쪽을 버린다).
   - 앱 파일 캐시(서비스 워커)에는 넣지 않는다: 용량이 커서 IndexedDB 한 곳에만 둔다. */
(function () {
  const PACK_VER = "2027.01.23";   // 팩 파일을 새로 만들었을 때만 올린다(올리면 사용자 기기에서 1회 다시 받는다)
  const FILE = { 한국: "kr", 일본: "jp", 미국: "us", 프랑스: "fr", 베트남: "vn", 태국: "th", 중국: "cn" };
  const KO = { KR: "한국", JP: "일본", US: "미국", FR: "프랑스", VN: "베트남", TH: "태국", CN: "중국" };
  const GROUP = { "면·라면류": "ramen", "스낵·과자": "snack", "빵·베이커리": "bakery", "음료·커피": "drink", "유제품": "dairy", "주류": "alcohol" };
  const META = "ramen-loaded-packs";   // loaded_packs: { kr: true, jp: true … } — 저장된 팩 표시(없으면 저장소를 뒤지지 않는다)
  const meta = () => { try { return JSON.parse(localStorage.getItem(META) || "{}"); } catch (_) { return {}; } };
  const mark = (f, on) => { try { const m = meta(); if (on) m[f] = true; else delete m[f]; localStorage.setItem(META, JSON.stringify(m)); } catch (_) { /* 무시 */ } };
  const loading = {};   // 나라별 진행 중인 약속(같은 나라를 두 번 받지 않는다)
  const last = { country: "", n: 0, from: "", err: "" };   // 자가 진단용

  const num = (v) => { const x = Number(v); return v == null || v === "" || !Number.isFinite(x) ? null : x; };
  const r1 = (v) => (v == null ? null : Math.round(v * 10) / 10);
  function groupOf(label, name, brand) {
    if (GROUP[label]) return GROUP[label];
    const C = window.RamenCategories, g = C ? C.classify({ name, brand, tags: [], text: "" }, "other") : "other";
    if (label === "간편식·통조림") return g === "porridge" || g === "canned" ? g : "canned";
    return g;   // 기타 푸드: 이름으로 다시 분류하고, 근거가 없으면 기타
  }
  // 팩 한 줄 → 앱 항목. 영양값은 100g(ml)당이므로, 내용량(serving)을 알면 그 양으로 환산한다(오픈푸드DB 수집분과 같은 방식).
  function toItem(r, ko, seen) {
    const name0 = String(r.name || "").replace(/\s+/g, " ").trim();
    if (!name0) return null;
    const kj = num(r.energy_kj), salt = num(r.salt_g);
    let kcal = num(r.kcal) != null ? num(r.kcal) : kj != null ? kj / 4.184 : null;
    if (kcal > 900 && window.RamenSources && window.RamenSources.kjSlip) kcal *= window.RamenSources.kjSlip(kcal, num(r.carbs_g), num(r.protein_g), num(r.fat_g));
    const na = num(r.sodium_mg) != null ? num(r.sodium_mg) : salt != null ? salt * 400 : null, sugar = num(r.sugars_g), pro = num(r.protein_g), fat = num(r.fat_g);
    if (kcal == null && na == null && sugar == null && pro == null) return null;   // 껍데기 제외
    const m = String(r.serving || "").match(/(\d+(?:[.,]\d+)?)\s*(g|ml|cl|l)\b/i);
    let w = 0;
    if (m) { const x = Number(m[1].replace(",", ".")); w = /^cl$/i.test(m[2]) ? x * 10 : /^l$/i.test(m[2]) ? x * 1000 : x; }
    const known = w >= 10 && w <= 5000;
    const k = known ? w / 100 : 1, sc = (v, d) => (v == null ? null : d ? Math.round(v * k) : r1(v * k));
    const group = groupOf(r.category, name0, r.brand);
    let name = name0;
    if (known && !/\(\s*\d/.test(name)) name = `${name} (${Math.round(w)}g)`;
    if (seen.has(name) && r.brand) name = `${name} · ${String(r.brand).split(",")[0].trim()}`;
    if (seen.has(name)) name = `${name} · ${String(r.barcode || r.id || "").slice(-4)}`;
    if (seen.has(name)) return null;
    seen.add(name);
    const image = typeof r.image === "string" && /^https:\/\//.test(r.image) ? r.image : "";
    const n100 = { kcal: kcal == null ? null : Math.round(kcal), na: na == null ? null : Math.round(na), carbo: r1(num(r.carbs_g)), sugar: r1(sugar), fat: r1(fat), sat_fat: r1(num(r.sat_fat_g)), pro: r1(pro) };
    const nut = { weight: known ? Math.round(w) : 100, kcal: sc(kcal, true), na: sc(na, true), carbo: sc(num(r.carbs_g)), sugar: sc(sugar), fat: sc(fat), sat_fat: sc(num(r.sat_fat_g)), pro: sc(pro) };
    return Object.assign({
      name, brand: String(r.brand || "").split(",")[0].trim(), image, cat: group, cats: [],
      n100, pack_g: num(r.pack_g) > 0 ? num(r.pack_g) : null, serving_g: known && String(r.serving).trim() !== "100g" ? Math.round(w) : null,   // serving 은 1회 제공량이다. 총내용량은 따로 있을 때만 쓴다
      unit: m && /l$/i.test(m[2]) ? "ml" : "g",
      lmt: num(r.updated_at), complete: [nut.kcal, nut.na, nut.sugar, nut.fat, nut.pro].filter((v) => v != null).length,
      serving: null, form: /컵|사발|cup|bowl/i.test(name) ? "컵라면" : "봉지라면", ingredients: "", allergy: [], abv: null, vol: null, caffeine: null,
    }, nut, { country: ko, source: "off", barcode: String(r.barcode || "").replace(/\D/g, ""), fetched: true, pack: true, saved_at: new Date().toISOString(),
      basis: known ? `100g당 값을 1회 제공량 ${Math.round(w)}g으로 환산 (데이터 팩)` : "내용량 정보가 없어 100g당 값 그대로 (데이터 팩)" });
  }
  function convert(rows, ko) {
    const seen = new Set(), out = [];
    for (const r of rows) { const it = toItem(r, ko, seen); if (it) out.push(it); }
    return out;
  }
  // 나라 하나의 팩: 저장본(버전이 같으면) → 없으면 data/foods_xx.json 1회 다운로드 → 변환해 저장. 실패해도 앱은 그대로 동작(오류 이유만 돌려준다).
  function ensure(country) {
    const f = FILE[country];
    if (!f) return Promise.resolve({ items: [], from: "none" });
    if (loading[country]) return loading[country];
    loading[country] = (async () => {
      const C = window.RamenCategories, key = f.toUpperCase();
      try {
        const rec = C && C.packGet && meta()[f] ? await C.packGet(key) : null;
        if (rec && rec.ver === PACK_VER && Array.isArray(rec.items)) { Object.assign(last, { country, n: rec.items.length, from: "저장본", err: "" }); return { items: rec.items, from: "cache" }; }
        const res = await fetch(`data/foods_${f}.json`, { cache: "no-cache" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const rows = await res.json();
        if (!Array.isArray(rows)) throw new Error("형식 오류");
        const items = convert(rows, country);
        if (C && C.packPut) { await C.packPut({ key, ver: PACK_VER, n: items.length, items }); mark(f, true); }
        Object.assign(last, { country, n: items.length, from: "다운로드", err: "" });
        return { items, from: "net" };
      } catch (e) {
        Object.assign(last, { country, n: 0, from: "", err: String((e && e.message) || e) });
        return { items: [], from: "err", err: last.err };
      } finally { delete loading[country]; }
    })();
    return loading[country];
  }
  // 이미 저장된 팩 전부(지난번에 고른 나라들): 앱을 열 때 '전체 국가' 목록에도 합치려고 쓴다.
  async function cached() {
    const C = window.RamenCategories, out = {};
    if (!C || !C.packGet) return out;
    // 저장된 나라만 골라 읽는다(식약처 5만 건·검색 색인까지 통째로 읽으면 시작이 느려진다)
    for (const rec of await Promise.all(Object.keys(meta()).map((f) => C.packGet(f.toUpperCase())))) if (rec && rec.ver === PACK_VER && KO[rec.key]) out[KO[rec.key]] = rec.items || [];
    return out;
  }
  /* ---------- 식약처(K-FIND) 공식 DB: data/foods_kr_mfds.json ----------
     파일이 있으면 앱을 열 때 읽어 IndexedDB(packs 의 KR_MFDS)에 저장한다. 파일이 바뀌면(ETag/수정 시각) 자동으로 다시 받는다.
     줄 형식은 build_mfds_foods.py 가 만든 것과, 공공데이터포털 표준데이터의 한글 열 이름을 그대로 둔 것 둘 다 읽는다. */
  const MFDS_URL = "data/foods_kr_mfds.json", MFDS_KEY = "KR_MFDS", MFDS_FMT = 2, MFDS_MAX = 80000;
  const mfdsLast = { n: 0, from: "", err: "", cut: 0 };
  const val = (v) => { const x = String(v == null ? "" : v).replace(/,/g, "").trim(); return /^\d+(?:\.\d+)?$/.test(x) ? Number(x) : null; };   // 빈칸·'-'·'미량' 등은 0 이 아니라 null
  const amount = (v) => { const m = String(v == null ? "" : v).replace(/,/g, "").match(/(\d+(?:\.\d+)?)\s*(kg|mg|g|ml|l|㎖|ℓ)?/i); if (!m || !(Number(m[1]) > 0)) return null; const u = (m[2] || "g").toLowerCase(); return u === "mg" ? null : { q: Number(m[1]) * (/^(kg|l|ℓ)$/.test(u) ? 1000 : 1), ml: /^(ml|l|㎖|ℓ)$/.test(u) }; };
  const MG = [["ramen", /면류|라면|국수|파스타/], ["alcohol", /주류|맥주|소주|와인|과실주|탁주|약주|리큐르|위스키/], ["bakery", /빵|떡|케이크/], ["dairy", /유가공|우유|발효유|치즈|버터|아이스크림|빙과/], ["drink", /음료|다류|커피|주스|두유|생수/], ["snack", /과자|캔디|초콜릿|코코아|껌|견과|시리얼/], ["sauce", /장류|조미|소스|드레싱|식초|식용유|유지|당류|잼/], ["porridge", /즉석|죽|밥|도시락|만두|국|탕|찌개/], ["canned", /통조림|식육|햄|소시지|수산|어육|절임|김치|두부|농산|알가공/]];
  function mfdsItem(r, seen) {
    const k = (...names) => { for (const n of names) if (r[n] != null && r[n] !== "") return r[n]; return null; };
    const raw = String(k("name", "식품명") || "").replace(/\s+/g, " ").trim();
    const code = String(k("code", "식품코드") || "");
    const name0 = (/^D2/.test(code) ? raw.replace(/^[^_]{1,20}_(?=\S)/, "") : raw).replace(/_/g, " ").trim();   // 외식 업체 메뉴('피자_치즈캡')는 앞의 분류를 떼고, 일반 음식('김밥_돈가스')은 앞말이 음식 이름이라 남긴다
    if (!name0) return null;
    const base = amount(k("basis", "영양성분함량기준량", "영양성분함량 기준량")) || { q: 100, ml: false };
    const per = (...n) => { const v = val(k(...n)); return v == null ? null : v * 100 / base.q; };
    const c = { kcal: per("kcal", "에너지(kcal)"), na: per("sodium_mg", "나트륨(mg)"), carbo: per("carbs_g", "탄수화물(g)"), sugar: per("sugars_g", "당류(g)"), fat: per("fat_g", "지방(g)"), sat_fat: per("sat_fat_g", "포화지방산(g)"), trans: per("trans_g", "트랜스지방산(g)"), chol: per("chol_mg", "콜레스테롤(mg)"), pro: per("protein_g", "단백질(g)"), fiber: per("fiber_g", "식이섬유(g)") };
    if (c.kcal == null && c.na == null && c.sugar == null && c.pro == null) return null;
    const pack = amount(k("pack", "식품중량")), serv = amount(k("serving", "1회 섭취참고량", "1회섭취참고량"));
    const w = pack && pack.q <= 5000 ? pack.q : serv && serv.q <= 5000 ? serv.q : 100, ml = base.ml || !!(pack && pack.ml);
    const brand = String(k("brand", "제조사명", "업체명", "유통업체명", "수입업체명") || "").replace(/주식회사|\(주\)|㈜|\(유\)|해당없음/g, "").replace(/\s+/g, " ").trim();
    const seller = String(k("seller", "수입업체명", "유통업체명") || "").replace(/주식회사|(?:^|(?<=\/ ))주\)|\(주\)|㈜|\(유\)|해당없음/g, "").replace(/\s+/g, " ").trim();
    const label = [k("category"), k("식품중분류명"), k("식품대분류명")].filter(Boolean).join(" "), hit = MG.find(([, re]) => re.test(String(k("category", "식품중분류명", "대표식품명") || ""))) || MG.find(([, re]) => re.test(label));
    const C = window.RamenCategories, group = C && C.LABEL && C.LABEL[r.category] ? r.category : hit ? hit[0] : C ? C.classify({ name: name0, brand, tags: [], text: "" }, "other") : "other";
    const size = (pack && pack.q <= 5000) || (serv && serv.q <= 5000) ? ` (${Math.round(w)}${ml ? "ml" : "g"})` : "";
    let name = /\d\s*(?:kg|g|ml|l)\s*\)/i.test(name0) ? name0 : name0 + size;
    if (seen.has(name) && brand) name = `${name} · ${brand}`;
    if (seen.has(name)) return null;
    seen.add(name);
    const whole = (x) => x === "kcal" || x === "na" || x === "chol", n100 = {}, nut = {};
    for (const x of Object.keys(c)) { n100[x] = c[x] == null ? null : whole(x) ? Math.round(c[x]) : r1(c[x]); nut[x] = c[x] == null ? null : whole(x) ? Math.round(c[x] * w / 100) : r1(c[x] * w / 100); }
    const date = Date.parse(String(k("updated", "데이터생성일자", "데이터기준일자") || ""));
    return Object.assign({ name, core: name0, brand, country: "한국", cat: group, cats: [], form: /컵|사발|용기/.test(name) ? "컵라면" : "봉지라면", weight: Math.round(w), unit: ml ? "ml" : "g" }, nut, {
      n100, pack_g: pack ? pack.q : null, serving_g: serv ? serv.q : null, serving: null, ingredients: "", allergy: [], abv: null, vol: null, caffeine: null, image: "", barcode: String(k("barcode") || "").replace(/\D/g, ""),
      code, seller: seller && seller !== brand ? seller : "", lmt: Number.isFinite(date) ? date / 1000 : null, complete: [nut.kcal, nut.na, nut.sugar, nut.fat, nut.pro].filter((v) => v != null).length,
      source: "mfds", mfds: true, fetched: true, basis: pack ? `100${ml ? "ml" : "g"}당 값을 총내용량 ${Math.round(w)}${ml ? "ml" : "g"}으로 환산 (식약처)` : "식약처 100g당 값" });
  }
  function convertMfds(data) {
    const rows = Array.isArray(data) ? data : (data && (data.records || data.items || data.data)) || null;
    if (!Array.isArray(rows)) throw new Error("형식 오류");
    const seen = new Set(), out = [];
    for (const r of rows) { if (out.length >= MFDS_MAX) break; const it = r && typeof r === "object" ? mfdsItem(r, seen) : null; if (it) out.push(it); }
    mfdsLast.cut = Math.max(0, rows.length - MFDS_MAX);
    return out;
  }
  async function mfdsCached() {
    const C = window.RamenCategories, rec = C && C.packGet ? await C.packGet(MFDS_KEY) : null;
    if (!rec || rec.fmt !== MFDS_FMT || !Array.isArray(rec.items)) return null;
    Object.assign(mfdsLast, { n: rec.items.length, from: "저장본", err: "" });
    return rec;
  }
  // 바뀐 것이 없으면 null, 새로 받았으면 항목 배열. 오프라인·오류면 저장본을 그대로 쓴다.
  async function mfdsRefresh() {
    const C = window.RamenCategories, old = await mfdsCached();
    try {
      const head = await fetch(MFDS_URL, { method: "HEAD", cache: "no-cache" });
      if (!head.ok) { Object.assign(mfdsLast, { err: head.status === 404 ? "파일 없음" : `HTTP ${head.status}` }); return null; }
      const tag = head.headers.get("etag") || head.headers.get("last-modified") || "";
      if (old && tag && old.ver === tag) return null;
      const res = await fetch(MFDS_URL, { cache: "no-cache" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const items = convertMfds(await res.json());
      if (C && C.packPut) await C.packPut({ key: MFDS_KEY, ver: tag, fmt: MFDS_FMT, n: items.length, items });
      Object.assign(mfdsLast, { n: items.length, from: "다운로드", err: "" });
      return items;
    } catch (e) { mfdsLast.err = String((e && e.message) || e); return null; }
  }
  /* ---------- 식약처 전체 자료 검색(data/mfds/) ----------
     기본 5만 건에 없는 나머지 약 30만 건. 첫 검색 때 이름·업체명 색인만 1회 받아 저장하고, 영양값은 찾은 제품이 든 조각 파일만 받는다. */
  const REST_KEYS = ["code", "name", "basis", "pack", "updated", "brand", "category", "kcal", "sodium_mg", "carbs_g", "sugars_g", "fat_g", "sat_fat_g", "trans_g", "chol_mg", "protein_g", "fiber_g"];   // build_mfds_foods.py 와 같은 순서
  const FULL = "data/mfds/", FULL_IDX = "MFDS_IDX", FULL_BRD = "MFDS_BRD", FULL_SEL = "MFDS_SEL", FOUND = "MFDS_FOUND", FOUND_MAX = 5000;
  const fullNorm = (s) => String(s || "").normalize("NFKC").toLowerCase().replace(/[\s_~]+/g, "");
  // 업체명 비교용: 회사 형태 표시를 떼고, 한글로 적은 영문 약자를 하나로 맞춘다(씨제이 = CJ)
  const ABBR = [["씨제이", "cj"], ["에스피씨", "spc"], ["지에스", "gs"], ["비지에프", "bgf"], ["에프앤비", "f&b"], ["에프엔비", "f&b"], ["에치와이", "hy"], ["에이치와이", "hy"], ["엘지", "lg"], ["오케이에프", "okf"]];
  const brandNorm = (s) => { let x = fullNorm(s).replace(/주식회사|\(주\)|㈜|\(유\)|유한회사/g, ""); for (const [a, b] of ABBR) if (x.includes(a)) x = x.split(a).join(b); return x; };
  // 자료에 적힌 법인 이름이 흔히 부르는 이름과 다른 곳
  const ALIAS = { "쿠팡": "씨피엘비", "세븐일레븐": "코리아세븐", "스타벅스": "에스씨케이컴퍼니", "gs25": "gs리테일", "cu": "bgf", "emart": "이마트", "costco": "코스트코", "homeplus": "홈플러스", "무지": "무인양품", "muji": "무인양품" };
  const brandAlts = (w) => { const b = brandNorm(w); return [...new Set([w, b, ALIAS[w]].filter((x) => x && x.length >= 2))]; };
  // 'CU' 는 cup·cucumber 같은 영어 낱말 속 글자와 구분한다(앞뒤가 영문자면 아님)
  const alone = (s, w) => w !== "cu" || /(?:^|[^a-z])cu(?![a-z])/.test(s);
  const wordsOf = (q) => [...new Set(String(q).split(/\s+/).map(fullNorm).filter(Boolean))];
  // 기본 목록 검색: 낱말마다 이름이나 업체명에 있으면 찾은 것으로 본다('농심 새우깡', 'CJ 만두')
  const hayMemo = new WeakMap();
  // 영문 이름 라면은 화면에 보이는 한글 이름으로도 찾는다('닛신 컵누들' → Nissin Cup Noodle)
  const koName = (it) => (window.RamenKo && /[A-Za-z]{2,}/.test(it.name || "") && !(it.cat && it.cat !== "ramen") ? window.RamenKo.name(it) || "" : "");
  const hayOf = (it) => {
    let h = hayMemo.get(it);
    if (h == null) { h = `${fullNorm(`${it.name} ${it.name_ko || ""} ${koName(it)}`)}\n${fullNorm(it.brand)} ${brandNorm(`${it.brand || ""} ${it.brand_ko || ""}`)} ${fullNorm(it.seller)} ${brandNorm(it.seller)}`; hayMemo.set(it, h); }
    return h;
  };
  /* 한글 자모: 초성 검색('ㅅㄹㅁ' → 신라면)과 오타 너그러운 검색('불닥볶음면' → 불닭볶음면)에 쓴다 */
  const CHO = "ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ", JUNG = "ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ", JONG = " ㄱㄲㄳㄴㄵㄶㄷㄹㄺㄻㄼㄽㄾㄿㅀㅁㅂㅄㅅㅆㅇㅈㅊㅋㅌㅍㅎ";
  const jamo = (s) => s.replace(/[가-힣]/g, (c) => { const n = c.charCodeAt(0) - 0xac00; return CHO[Math.floor(n / 588)] + JUNG[Math.floor((n % 588) / 28)] + (n % 28 ? JONG[n % 28] : ""); });
  // 검색어는 NFKC 로 바뀌어 'ㅅ'(호환 자모)이 'ᄉ'(첫소리 자모, U+1100~)가 된다. 둘 다 받는다
  const choIdx = (c) => { const k = c.charCodeAt(0); return k >= 0x1100 && k <= 0x1112 ? k - 0x1100 : CHO.indexOf(c); };
  const SOFT = { 1: 0, 4: 3, 8: 7, 10: 9, 13: 12 };   // ㄲ·ㄸ·ㅃ·ㅆ·ㅉ 은 예사소리와 같이 본다(ㅈㅍㄱㅌ → 짜파게티)
  const choRange = (i) => { const r = (x) => `${String.fromCharCode(0xac00 + x * 588)}-${String.fromCharCode(0xac00 + x * 588 + 587)}`; const pair = Object.entries(SOFT).find(([a, b]) => +a === i || b === i); return `[${pair ? `${r(+pair[0])}${r(pair[1])}` : r(i)}]`; };
  // 초성이 든 낱말('ㅅㄹㅁ', 'ㅂㄷ볶음면')은 자음 자리마다 그 자음으로 시작하는 글자를 받는 정규식으로 바꾼다
  const choRe = (w) => (w.length >= 2 && /[ㄱ-ㅎ\u1100-\u1112]/.test(w) && /^[ㄱ-ㅎ\u1100-\u1112가-힣a-z0-9]+$/.test(w) ? new RegExp([...w].map((c) => (choIdx(c) >= 0 ? choRange(choIdx(c)) : c)).join("")) : null);
  function matcher(query) {
    const words = wordsOf(query).map((w) => [w, brandAlts(w), choRe(w)]);
    if (!words.length) return () => false;
    return (it) => {
      const h = hayOf(it), cut = h.indexOf("\n");
      return words.every(([w, alts, re]) => (h.includes(w) && alone(h, w)) || (re && re.test(h.slice(0, cut))) || alts.some((b) => b !== "cu" && h.indexOf(b, cut) >= 0));
    };
  }
  /* 찾은 게 하나도 없을 때만 쓰는 '비슷한 이름' 검색: 자모 단위로 몇 글자 틀려도(오타·받침 빠짐) 이름 속 어디든 맞으면 찾는다.
     돌려주는 함수: 틀린 자모 수(작을수록 비슷함), 맞지 않으면 -1 */
  const jamoMemo = new WeakMap();
  function fuzzy(query) {
    const q = fullNorm(query).replace(/[()[\]·.,/+\-]/g, "");
    if (q.length < 2 || /[ㄱ-ㅎ\u1100-\u1112]/.test(q)) return null;   // 초성 검색은 위 matcher 가 맡는다
    // 허용하는 오타 수: 한글 3글자까지 1, 6글자까지 2, 그 이상 3 (영문은 2.5자를 한 글자로 친다)
    const qj = jamo(q), n = qj.length, units = (q.match(/[가-힣]/g) || []).length + (q.match(/[a-z]/g) || []).length / 2.5, allow = units <= 3.5 ? 1 : units <= 6.5 ? 2 : 3;
    const sy = [...new Set(q)], need = sy.length <= 2 ? 1 : sy.length <= 4 ? sy.length - 1 : Math.ceil(sy.length * 0.6);
    const col = new Array(n + 1);
    return (it) => {
      const h = hayOf(it), name = h.slice(0, h.indexOf("\n"));
      let k = 0; for (const c of sy) if (name.includes(c) && ++k >= need) break;
      if (k < need) return -1;   // 같은 글자가 거의 없으면 볼 필요 없음
      let t = jamoMemo.get(it); if (t == null) { t = jamo(name); jamoMemo.set(it, t); }
      // 이름 속 어디서 시작해도 되는 편집 거리(Sellers)
      for (let i = 0; i <= n; i += 1) col[i] = i;
      let best = n;
      for (let j = 0; j < t.length; j += 1) {
        let prev = 0, ch = t[j];
        for (let i = 1; i <= n; i += 1) { const cur = col[i]; col[i] = Math.min(cur + 1, col[i - 1] + 1, prev + (qj[i - 1] === ch ? 0 : 1)); prev = cur; }
        if (col[n] < best) best = col[n];
      }
      return best <= allow ? best : -1;
    };
  }
  // 검색 정확도 점수(작을수록 먼저): 이름이 같음 → 검색어로 시작 → 안에 있음 → 낱말이 흩어짐 → 업체명만 맞음. 같으면 짧은 이름이 먼저
  function relevance(query) {
    const words = wordsOf(query);
    return (it) => {
      let nm = fullNorm(String(it.name_ko || it.name || "").split(" · ")[0].replace(/\(\s*[\d.,]+\s*(?:kg|g|ml|l)\s*\)/gi, ""));
      for (const b of [fullNorm(it.brand), brandNorm(it.brand)]) if (b.length >= 2 && nm.startsWith(b) && nm.length > b.length) { nm = nm.slice(b.length); break; }
      const key = words.filter((w) => nm.includes(w)).join("");
      return (!key ? 4 : nm === key ? 0 : nm.startsWith(key) ? 1 : nm.includes(key) ? 2 : 3) * 1000 + Math.min(400, nm.length) + (it._audit && it._audit.check ? 500 : 0);
    };
  }
  // 목록에 '수입·판매 이마트'를 붙일지: 검색어가 그 업체 때문에 맞았을 때만
  const sellerHit = (it, query) => { if (!it.seller || !query) return false; const s = `${fullNorm(it.seller)} ${brandNorm(it.seller)}`; return wordsOf(query).some((w) => brandAlts(w).some((b) => b !== "cu" && s.includes(b))); };
  let full = null, fullWait = null;
  const chunks = new Map();
  async function getJson(url) { const r = await fetch(url); if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); }
  function fullIndex() {
    if (full) return Promise.resolve(full);
    if (fullWait) return fullWait;
    fullWait = (async () => {
      const C = window.RamenCategories, old = C && C.packGet ? await C.packGet(FULL_IDX) : null;
      let m = null;
      try { const r = await fetch(`${FULL}meta.json`, { cache: "no-cache" }); if (r.ok) m = await r.json(); } catch (_) { /* 오프라인: 저장본 사용 */ }
      let text = old && (!m || old.ver === m.v) ? old.text : "";
      if (!m && old) m = old.meta;
      if (!m) throw new Error("offline");
      if (!text) {
        const r = await fetch(`${FULL}index.txt?v=${m.v}`);
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        text = await r.text();
        if (C && C.packPut) await C.packPut({ key: FULL_IDX, ver: m.v, meta: m, text });
      }
      const at = new Uint32Array(m.n + 1);
      let n = 1;
      for (let p = text.indexOf("\n"); p >= 0 && n < m.n; p = text.indexOf("\n", p + 1)) at[n++] = p + 1;
      at[m.n] = text.length + 1;
      if (n !== m.n) throw new Error("색인 오류");
      full = { meta: m, text, at };
      return full;
    })().finally(() => { fullWait = null; });
    return fullWait;
  }
  // 업체명(제조, 수입·유통) 색인(따로 저장). 못 받으면 이번에는 이름으로만 찾고 다음 검색 때 다시 받는다.
  async function nameList(file, key, m) {
    const C = window.RamenCategories, old = C && C.packGet ? await C.packGet(key) : null, had = old && old.ver === m.v && old.text;
    let text = had ? old.text : "";
    if (!text) {
      const r = await fetch(`${FULL}${file}?v=${m.v}`);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      text = await r.text();
    }
    const cut = text.indexOf("\n"), ids = text.slice(cut + 1).split(",");
    if (ids.length !== m.n) throw new Error("색인 오류");
    if (!had && C && C.packPut) await C.packPut({ key, ver: m.v, text });
    return { list: text.slice(0, cut).split("\t"), of: Uint16Array.from(ids, (x) => parseInt(x, 36)) };
  }
  async function fullNames() {
    const f = await fullIndex(), keys = (list) => list.map((b) => (b ? `${fullNorm(b)} ${brandNorm(b)}` : ""));
    await Promise.all([
      f.brands ? 0 : nameList("brand.txt", FULL_BRD, f.meta).then((x) => { f.brandOf = x.of; f.brands = keys(x.list); }).catch(() => 0),
      f.sellers ? 0 : nameList("seller.txt", FULL_SEL, f.meta).then((x) => { f.sellerOf = x.of; f.sellerKeys = keys(x.list); f.sellers = x.list; }).catch(() => 0),
    ]);
    return f;
  }
  // 검색어의 낱말이 모두 이름이나 업체명에 든 제품 번호. 순서: 이름이 같음 → 검색어로 시작 → 짧은 이름, 업소용은 뒤로
  async function fullSearch(query) {
    const { text, at, meta: m, brands, brandOf, sellerKeys, sellerOf } = await fullNames(), words = wordsOf(query);
    if (fullNorm(query).length < 2 || !words.length) return [];
    // 낱말마다 표시: 1 = 이름에 있음, 2 = 업체명에 있음
    const marks = words.map((w) => {
      const mark = new Uint8Array(m.n);
      let line = 0;
      for (let p = text.indexOf(w); p >= 0; p = text.indexOf(w, at[line + 1])) {
        let lo = line, hi = m.n - 1;
        while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (at[mid] <= p) lo = mid; else hi = mid - 1; }
        line = lo; if (alone(text.slice(at[line], at[line + 1] - 1), w)) mark[line] = 1;
        if (line + 1 >= m.n) break;
      }
      const alts = brandAlts(w).filter((b) => b !== "cu");
      for (const [list, of] of [[brands, brandOf], [sellerKeys, sellerOf]]) {
        if (!list || !alts.length) continue;
        const ok = list.map((x) => alts.some((b) => x.includes(b)));
        if (ok.includes(true)) for (let i = 0; i < m.n; i += 1) if (ok[of[i]]) mark[i] |= 2;
      }
      return mark;
    });
    const hits = [];
    for (let i = 0; i < m.n; i += 1) {
      if (!marks.every((k) => k[i])) continue;
      const s = text.slice(at[i], at[i + 1] - 1), big = s.endsWith("~"), nm = big ? s.slice(0, -1) : s;
      const all = words.filter((_, k) => marks[k][i] & 1).join("");   // 업체명으로 맞은 낱말은 빼고 이름과 견준다
      hits.push([(big ? 1000 : 0) + (!all ? 400 : nm === all ? 0 : nm.startsWith(all) ? 100 : nm.includes(all) ? 200 : 300) + Math.min(99, nm.length), i]);
    }
    return hits.sort((a, b) => a[0] - b[0] || a[1] - b[1]).map((h) => h[1]);
  }
  /* 사진 글자 → 식약처 전체(약 30만) 이름 후보: OCR 글자는 띄어쓰기·오타가 엉망이라 낱말 대신 한글 3글자 조각(영문은 4자+ 낱말)마다
     그 조각이 든 이름을 세어, 많이 겹친 이름 순으로 돌려준다. 너무 흔한 조각(3천 곳+)은 구별력이 없어 건너뛴다. 이름·업체명만 쓰므로 받는 자료는 색인뿐이다. */
  const LABELS = /영양정보|영양성분|원재료명|총내용량|내용량|소비기한|유통기한|품목보고번호|보관방법|1일영양성분기준치/g;
  async function fullPool(raw, cap) {
    const f = await fullIndex();
    try { await fullNames(); } catch (_) { /* 업체명 없이 이름으로만 */ }
    const { text, at, meta: m } = f, lim = cap || 400;
    const runs = String(raw || "").normalize("NFKC").toLowerCase().replace(/\s+/g, "").replace(LABELS, " ").match(/[가-힣]{2,}|[a-z]{4,}/g) || [];
    const grams = new Set();
    for (const r of runs) {
      if (/^[a-z]/.test(r) || r.length <= 3) { grams.add(r); continue; }
      for (let i = 0; i + 3 <= r.length; i += 1) grams.add(r.slice(i, i + 3));
    }
    const cnt = new Map();
    let used = 0;
    for (const g of grams) {
      if (used >= 160) break;
      const lines = [];
      let line = 0, over = false;
      for (let p = text.indexOf(g); p >= 0; p = text.indexOf(g, at[line + 1])) {
        let lo = line, hi = m.n - 1;
        while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (at[mid] <= p) lo = mid; else hi = mid - 1; }
        line = lo; lines.push(line);
        if (lines.length > 3000) { over = true; break; }
        if (line + 1 >= m.n) break;
      }
      if (over || !lines.length) continue;
      used += 1;
      const w = g.length >= 4 ? 2 : 1;
      for (const l of lines) cnt.set(l, (cnt.get(l) || 0) + w);
    }
    const nameAt = (i) => { const s = text.slice(at[i], at[i + 1] - 1); return s.endsWith("~") ? s.slice(0, -1) : s; };
    const ids = [...cnt.entries()].filter(([i, c]) => c >= 2 || nameAt(i).length <= 3)
      .sort((x, y) => y[1] - x[1] || nameAt(x[0]).length - nameAt(y[0]).length).slice(0, lim).map((e) => e[0]);
    return ids.map((i) => ({ name: nameAt(i), brand: f.brands && f.brandOf ? String(f.brands[f.brandOf[i]] || "").split(" ")[0] : "", country: "한국", _fid: i, big: text[at[i + 1] - 2] === "~" }));
  }
  async function chunk(no) {
    if (chunks.has(no)) return chunks.get(no);
    const { meta: m } = await fullIndex(), d = await getJson(`${FULL}c/${no}.json?v=${m.v}`);
    if (d.v !== m.v) { full = null; chunks.clear(); throw new Error("새 자료로 바뀌는 중"); }
    if (chunks.size > 200) chunks.clear();
    chunks.set(no, d.r);
    return d.r;
  }
  // 제품 번호들 → 앱 항목. used: 이미 쓰는 이름(겹치면 뒤에 업체명을 붙인다), have: 식품코드 → 이미 불러온 항목
  async function fullItems(ids, used, have) {
    const { meta: m, sellers, sellerOf } = await fullNames(), need = [...new Set(ids.map((i) => Math.floor(i / m.size)))], got = new Map();
    await Promise.all(Array.from({ length: Math.min(6, need.length) }, async () => { while (need.length) { const no = need.shift(); got.set(no, await chunk(no)); } }));
    const out = [];
    for (const i of ids) {
      const row = got.get(Math.floor(i / m.size))[i % m.size], r = {};
      m.keys.forEach((k, x) => { if (row[x] != null) r[k] = row[x]; });
      if (sellers) r.seller = sellers[sellerOf[i]];
      const old = have.get(r.code), it = (old && r.seller && !old.seller ? Object.assign({}, old, { seller: (mfdsItem(r, new Set()) || {}).seller || "" }) : old) || mfdsItem(r, used) || mfdsItem(Object.assign({}, r, { name: `${r.name} #${String(r.code).slice(-4)}` }), used);
      if (it) out.push(it);
    }
    return out;
  }
  /* 바코드 연결표(data/mfds/barcodes.txt, 약 18KB): 코레일유통 공개 자료의 바코드를 이름·용량·제조사로 식약처 제품에 이은 것. 저장해 두어 인터넷 없이도 쓴다. */
  const BAR_KEY = "MFDS_BAR", barKey = (c) => String(c || "").replace(/\D/g, "").replace(/^0+/, "");
  let bars = null, barWait = null;
  function shopBars() {
    if (bars) return Promise.resolve(bars);
    if (!barWait) barWait = (async () => {
      const C = window.RamenCategories;
      let text = "", fresh = false;
      try { const r = await fetch(`${FULL}barcodes.txt`, { cache: "no-cache" }); if (r.ok) { text = await r.text(); fresh = /^[0-9a-f]{10}\n\d/.test(text); } } catch (_) { /* 오프라인: 저장본 */ }
      if (fresh) { if (C && C.packPut) C.packPut({ key: BAR_KEY, text }).catch(() => 0); }
      else { const rec = C && C.packGet ? await C.packGet(BAR_KEY) : null; text = (rec && rec.text) || ""; }
      const lines = text.split("\n"), map = new Map();
      for (const l of lines.slice(1)) { const [b, code, at, q] = l.split(","); if (code) map.set(barKey(b), { code, at: at ? Number(at) : -1, q: Number(q) || 0 }); }
      if (map.size) bars = { v: lines[0], map };
      return bars || { v: "", map };
    })().finally(() => { barWait = null; });
    return barWait;
  }
  // 같은 제품의 다른 용량: 100g(ml)당 값은 그대로 두고 총내용량만 바꿔 환산한다
  function resized(it, q) {
    const n = it.n100 || {}, out = Object.assign({}, it), w = Math.round(q), u = it.unit || "g";
    for (const x of Object.keys(n)) out[x] = n[x] == null ? null : /^(?:kcal|na|chol)$/.test(x) ? Math.round(n[x] * q / 100) : r1(n[x] * q / 100);
    for (const x of Object.keys(out)) if (x[0] === "_") delete out[x];
    return Object.assign(out, { name: `${it.core} (${w}${u})`, code: `${it.code}@${w}`, weight: w, pack_g: q, serving_g: null, barcode: "", image: "", basis: `같은 제품 다른 용량의 100${u}당 값을 총내용량 ${w}${u}으로 환산 (식약처)` });
  }
  // 바코드 → 식약처 제품(없으면 null). find(식품코드): 이미 가진 항목, used: 쓰는 이름들
  async function shopItem(barcode, find, used) {
    const b = await shopBars(), hit = b.map.get(barKey(barcode));
    if (!hit) return null;
    const mine = hit.q ? find(`${hit.code}@${Math.round(hit.q)}`) : null;
    if (mine) return mine;
    let it = find(hit.code);
    if (!it && hit.at >= 0) {
      const size = 250, no = Math.floor(hit.at / size), d = await getJson(`${FULL}c/${no}.json?v=${b.v}`), row = d.v === b.v ? d.r[hit.at % size] : null, r = {};
      if (!row || row[0] !== hit.code) return null;   // 자료가 바뀌는 중이면 엉뚱한 제품을 열지 않는다
      REST_KEYS.forEach((k, x) => { if (row[x] != null) r[k] = row[x]; });
      const names = hit.q ? new Set() : used;
      it = mfdsItem(r, names) || mfdsItem(Object.assign({}, r, { name: `${r.name} #${String(r.code).slice(-4)}` }), names);
    }
    if (!it || !hit.q) return it;
    const out = resized(it, hit.q);
    if (used.has(out.name)) out.name += ` · ${it.brand || String(it.code).slice(-4)}`;
    return out;
  }
  async function foundCached() { const C = window.RamenCategories, rec = C && C.packGet ? await C.packGet(FOUND) : null; return rec && rec.fmt === MFDS_FMT && Array.isArray(rec.items) ? rec.items : []; }
  async function foundPut(items) { const C = window.RamenCategories; if (C && C.packPut) await C.packPut({ key: FOUND, fmt: MFDS_FMT, items }); }
  // 같은 제품인지: 식약처 자료에는 바코드가 없어 '이름이 같고 + 제조사가 같고 + 용량이 크게 다르지 않을 때'만 같은 제품으로 본다.
  const nz = (s) => String(s || "").normalize("NFKC").toLowerCase().replace(/\(?\d+(?:\.\d+)?\s*(?:kg|g|ml|l)\)?/g, "").replace(/[^0-9a-z가-힣]/g, "");
  const bz = (s) => { const F = window.RamenFuzzy, out = new Set(); for (const p of [String(s || ""), ...String(s || "").split(/[()/,]/)]) { const a = nz(p.replace(/주식회사|㈜|\(주\)|식품$|제\d공장|공장$/g, "")); if (a.length >= 2) out.add(a); const b = F && F.brandKo ? nz(F.brandKo(p)) : ""; if (b.length >= 2) out.add(b); } return [...out]; };
  const sameBrand = (a, b) => a.some((x) => b.some((y) => x === y || (Math.min(x.length, y.length) >= 2 && (x.startsWith(y) || y.startsWith(x)))));
  const coreMemo = new WeakMap();   // 제품 수만 건의 이름 분해를 저장할 때마다 되풀이하지 않는다
  function cores(it) {
    const key = `${it.core || it.name}|${it.brand}`, m = coreMemo.get(it);
    if (m && m.key === key) return m.v;
    const v = coresOf(it);
    coreMemo.set(it, { key, v });
    return v;
  }
  function coresOf(it) {
    const brands = bz(it.brand), out = new Set(), s = String(it.core || it.name || "").split(" · ")[0];
    for (const p of [s, s.replace(/\([^)]*\)/g, " "), ...(s.match(/\(([^)]*)\)/g) || [])]) { let v = nz(p); if (v.length >= 3) out.add(v); for (const b of brands) if (v.startsWith(b) && v.length >= b.length + 2) { v = v.slice(b.length); break; } if (v.length >= 2) out.add(v); }
    return { list: [...out], brands };
  }
  // skip(제품): 색인은 그대로 두고 지금은 쓰지 않는 제품을 건너뛸 때
  function twinIndex(items, skip) {
    const map = new Map();
    for (const it of items) { const c = cores(it); for (const k of c.list) { if (!map.has(k)) map.set(k, []); map.get(k).push({ it, brands: c.brands }); } }
    return (x) => {
      const c = cores(x), wx = x.pack_g || (x.n100 ? null : x.weight) || null;
      for (const k of c.list) for (const h of map.get(k) || []) {
        if (skip && skip(h.it)) continue;
        const wh = h.it.pack_g || (h.it.n100 ? null : h.it.weight) || null;
        if (sameBrand(c.brands, h.brands) && !(wx && wh && Math.abs(wx - wh) > Math.max(5, wh * 0.1))) return h.it;
      }
      return null;
    };
  }
  window.RamenPacks = { shopBars, shopItem, matcher, fuzzy, relevance, sellerHit, fullNorm, fullSearch, fullItems, fullPool, fullWarm: () => fullNames().then(() => true, () => false), foundCached, foundPut, FOUND_MAX, fullReady: () => !!full, mfdsCached, mfdsRefresh, convertMfds, mfdsLast: () => mfdsLast, twinIndex, ensure, cached, has: (c) => !!FILE[c], FILE, last: () => last, convert, PACK_VER };
})();
