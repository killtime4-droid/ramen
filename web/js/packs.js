/* 나라별 대량 푸드 팩(data/foods_xx.json): 사용자가 국가를 고르면 그 나라 파일을 1회만 받아 IndexedDB(packs)에 저장하고 즉시 목록에 합친다.
   - 내장 라면 DB·내가 등록/수정한 제품은 건드리지 않는다(앱의 rebuildItems 가 이름·바코드가 겹치면 팩 쪽을 버린다).
   - 앱 파일 캐시(서비스 워커)에는 넣지 않는다: 용량이 커서 IndexedDB 한 곳에만 둔다. */
(function () {
  const PACK_VER = "2027.01.20";   // 팩 파일을 새로 만들었을 때만 올린다(올리면 사용자 기기에서 1회 다시 받는다)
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
    const kcal = num(r.kcal), na = num(r.sodium_mg), sugar = num(r.sugars_g), pro = num(r.protein_g), fat = num(r.fat_g);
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
      n100, pack_g: known ? Math.round(w) : null, serving_g: null,
      lmt: num(r.updated_at), complete: [nut.kcal, nut.na, nut.sugar, nut.fat, nut.pro].filter((v) => v != null).length,
      serving: null, form: /컵|사발|cup|bowl/i.test(name) ? "컵라면" : "봉지라면", ingredients: "", allergy: [], abv: null, vol: null, caffeine: null,
    }, nut, { country: ko, source: "off", barcode: String(r.barcode || "").replace(/\D/g, ""), fetched: true, pack: true, saved_at: new Date().toISOString(),
      basis: known ? `100g당 값을 내용량 ${Math.round(w)}g으로 환산 (데이터 팩)` : "내용량 정보가 없어 100g당 값 그대로 (데이터 팩)" });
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
    if (!C || !C.packsAll || !Object.keys(meta()).length) return out;
    for (const rec of await C.packsAll()) if (rec && rec.ver === PACK_VER && KO[rec.key]) out[KO[rec.key]] = rec.items || [];
    return out;
  }
  window.RamenPacks = { ensure, cached, has: (c) => !!FILE[c], FILE, last: () => last, convert, PACK_VER };
})();
