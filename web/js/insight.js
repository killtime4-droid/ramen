/* 종합 점수 · 성분 자동 검출 · 대체 추천 · 내 별점/메모 (window.RamenInsight)
   전부 기기 안에서 계산한다(API 비용 0원).
   별점/메모는 별도 IndexedDB "ramen-reviews" 에만 저장한다. DB 자동 업데이트("ramen-db")는 이 저장소를 읽지도 쓰지도 않는다. */
(function () {
  const T = (s, v) => (window.I18N ? window.I18N.t(s, v) : String(s).replace(/\{(\w+)\}/g, (m, k) => (v && v[k] != null ? v[k] : "")));
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  /* ---------- 1. 종합 점수 ---------- */
  // [키, 최대 감점, 감점이 시작되는 값, 최대 감점이 되는 값] — 라면 1개(또는 섭취량) 기준
  const WEIGHTS = [["na", 45, 500, 2500], ["sat_fat", 25, 2, 12], ["sugar", 15, 3, 15], ["kcal", 15, 250, 700]];
  const GRADES = [[80, "우수", "g1"], [60, "보통", "g2"], [40, "주의", "g3"], [0, "피함", "g4"]];
  // 나트륨이 없으면 점수를 매기지 않는다. 그 밖의 빈 값은 빼고, 있는 항목의 비중으로 환산한다.
  function score(v) {
    if (!v || v.na == null) return null;
    let pen = 0, total = 0, missing = 0;
    for (const [key, max, lo, hi] of WEIGHTS) {
      if (v[key] == null) { missing += 1; continue; }
      total += max;
      pen += max * Math.min(1, Math.max(0, (v[key] - lo) / (hi - lo)));
    }
    const s = Math.round(100 - (pen / total) * 100);
    const g = GRADES.find(([min]) => s >= min);
    return { score: s, grade: g[1], cls: g[2], missing };
  }
  // factor: 섭취량 배수, naKeep: 국물·소스를 남겨 줄어든 나트륨 비율(1 = 다 먹음)
  function itemScore(item, factor, naKeep) {
    if (!item) return null;
    // 라면이 아닌 카테고리(과자·죽·캔·주류)는 categories.js 의 규칙으로 채점한다. 라면 계산은 그대로.
    const C = window.RamenCategories;
    if (C && C.of(item) !== "ramen") return C.score(item, factor, naKeep);
    const f = factor || 1;
    const at = (k) => (item[k] == null ? null : item[k] * f);
    const na = at("na");
    return score({ na: na == null ? null : na * (naKeep == null ? 1 : naKeep), sat_fat: at("sat_fat"), sugar: at("sugar"), kcal: at("kcal") });
  }
  // 점수 등급의 영어 표기는 한 벌로 고정한다(다른 화면의 '주의' 번역 사전과 섞이지 않게).
  const GRADE_EN = { 우수: "Good", 보통: "Fair", 주의: "Caution", 피함: "Avoid" };
  const gradeLabel = (grade) => (window.I18N && window.I18N.lang === "en" ? GRADE_EN[grade] || grade : grade);
  const badge = (r) => (r ? `<span class="sc ${r.cls}" title="${esc(T("종합 점수"))}">${r.score}<em>${esc(gradeLabel(r.grade))}</em></span>` : "");

  /* ---------- 2. 원재료·알레르기·첨가물 자동 검출 ---------- */
  const RULES = [
    ["밀", /밀가루|소맥|(^|[^가-힣])밀($|[^가-힣크])|\bwheat/i],
    ["대두", /대두|(^|[^땅완강렌])콩|\bsoy/i],
    ["계란", /계란|난백|난황|전란|\beggs?\b/i],
    ["우유", /우유|유청|탈지분유|전지분유|치즈|버터|(?<!coconut )\bmilk|\bwhey\b|\bcheese\b/i],
    ["돼지고기", /돼지|돈골|돈지|\bpork/i],
    ["쇠고기", /쇠고기|소고기|우골|우지|\bbeef/i],
    ["닭고기", /닭|계육|치킨|\bchicken/i],
    ["새우", /새우|\bshrimp|\bprawn/i],
    ["팜유", /팜유|팜올레인|팜스테아린|\bpalm/i],
    ["MSG", /\bMSG\b|글루타민산|monosodium glutamate|\bE621\b/i],
    ["향미증진제", /향미증진제|이노신산|구아닐산|disodium|\bE627\b|\bE631\b/i],
    ["산화방지제", /산화방지제|\bTBHQ\b|\bBHA\b|\bBHT\b/i],
  ];
  const ADDITIVES = ["팜유", "MSG", "향미증진제", "산화방지제"];
  const ALSO = { 새우: "갑각류" };
  const tagCache = new WeakMap();
  // 표기된 알레르기 + 원재료 글자에서 찾은 성분
  function tags(item) {
    if (!item) return [];
    if (tagCache.has(item)) return tagCache.get(item);
    const text = `${item.ingredients || ""} ${item.ingredients_ko || ""}`.replace(/no[- ]?(added )?msg|msg[- ]?free|MSG ?무첨가/gi, " ");
    const out = new Set(item.allergy || []);
    for (const [name, re] of RULES) if (re.test(text)) { out.add(name); if (ALSO[name]) out.add(ALSO[name]); }
    const list = [...out];
    tagCache.set(item, list);
    return list;
  }

  /* ---------- 3. 같은 계열 대체 추천 ---------- */
  function kind(item) {
    if (item.broth !== false && !/볶음|비빔|짜장|짜파|yakisoba|goreng|焼そば|炒/i.test(item.name)) return "국물";
    return /볶|짜장|짜파|yakisoba|goreng|fried|焼そば|炒/i.test(item.name) ? "볶음" : "비빔";
  }
  const hasBrand = (it) => { const b = String(it.brand || "").trim(); return !!b && b !== "-" && b !== "외식"; };
  const baseName = (n) => String(n || "").replace(/\s*\([^)]*\)\s*$/, "").replace(/\s+/g, "").toLowerCase();
  // 같은 봉지/컵 + 같은 국물/비빔/볶음. 같은 국가에 2개 이상 있으면 그 안에서 고른다.
  function alternatives(items, cur, mine, limit) {
    const me = itemScore(cur);
    if (!cur || !me) return [];
    const seen = new Set([baseName(cur.name)]);
    const k = kind(cur);
    const Cat = window.RamenCategories, curCat = Cat ? Cat.of(cur) : null;
    let pool = [];
    for (const it of items) {
      if (it.form !== cur.form || it.na == null || it.na <= 0 || (it._audit && it._audit.check) || (it.weight && it.weight < 60) || kind(it) !== k) continue;
      if (mine && tags(it).some((t) => mine.has(t))) continue;   // 내 기피 성분이 든 제품은 권하지 않는다
      if (Cat && Cat.of(it) !== curCat) continue;
      if (hasBrand(cur) && !hasBrand(it)) continue;
      if ((cur.kcal > 0 && !(it.kcal >= cur.kcal * 0.5)) || it.na < cur.na * 0.25 || (cur.weight > 0 && it.weight > 0 && it.na / it.weight < (cur.na / cur.weight) * 0.25)) continue;   // 한 끼로 바꿀 만한 양·간(면 사리·재료만 든 것 빼기)   // 회사 제품에는 회사 제품만(브랜드 없는 식약처 원재료 '국수 삶은것' 등은 빼기)   // 생식품 등 다른 분류가 '봉지라면' 형태로 들어와도 권하지 않는다
      const s = itemScore(it);
      if (!s || s.missing > 1 || !(it.na < cur.na || s.score > me.score) || s.score < me.score) continue;
      pool.push({ item: it, s, dNa: Math.round(it.na - cur.na), dScore: s.score - me.score });
    }
    const local = pool.filter((r) => r.item.country === cur.country);
    if (local.length >= 2) pool = local;
    pool.sort((a, b) => b.s.score - a.s.score || a.item.na - b.item.na);
    const out = [];
    for (const r of pool) {
      const b = baseName(r.item.name);
      if (seen.has(b)) continue;
      seen.add(b);
      out.push(r);
      if (out.length >= (limit || 3)) break;
    }
    return out;
  }

  /* ---------- 4. 내 별점 · 한줄 메모 · 재구매 ---------- */
  const LS = "ramen-reviews";   // IndexedDB 를 못 쓸 때의 폴백 키
  const map = new Map();        // 제품명 → { name, stars, memo, again, upd, del }
  let dbp = null;
  function db() {
    if (!("indexedDB" in window)) return Promise.reject(new Error("no_idb"));
    if (!dbp) {
      dbp = new Promise((resolve, reject) => {
        const req = indexedDB.open("ramen-reviews", 1);
        req.onupgradeneeded = () => req.result.createObjectStore("r", { keyPath: "name" });
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => { dbp = null; reject(req.error); };
      });
    }
    return dbp;
  }
  function lsSave() { try { localStorage.setItem(LS, JSON.stringify([...map.values()])); } catch (_) { /* 공간 부족 */ } }
  async function write(fn) {
    try {
      const d = await db();
      await new Promise((resolve, reject) => { const tx = d.transaction("r", "readwrite"); fn(tx.objectStore("r")); tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); });
      return true;
    } catch (_) { lsSave(); return false; }
  }
  async function load() {
    let rows = [];
    try {
      const d = await db();
      rows = await new Promise((resolve) => { const r = d.transaction("r").objectStore("r").getAll(); r.onsuccess = () => resolve(r.result || []); r.onerror = () => resolve([]); });
    } catch (_) { /* 아래 폴백 */ }
    try { rows = rows.concat(JSON.parse(localStorage.getItem(LS) || "[]")); } catch (_) { /* 깨진 값 무시 */ }
    for (const r of rows) if (r && r.name && (!map.has(r.name) || (r.upd || 0) > (map.get(r.name).upd || 0))) map.set(r.name, r);
  }
  const put = (rec) => { map.set(rec.name, rec); return write((s) => s.put(rec)); };
  const get = (name) => { const r = map.get(name); return r && !r.del ? r : null; };
  const list = () => [...map.values()].filter((r) => !r.del);
  const save = (name, d) => put({ name, stars: Math.min(5, Math.max(0, Math.round(Number(d.stars) || 0))), memo: String(d.memo || "").slice(0, 80), again: !!d.again, upd: Date.now() });
  // 지움 표시를 남겨 두면 다른 기기와 동기화해도 되살아나지 않는다.
  const remove = (name) => put({ name, del: true, upd: Date.now() });
  async function removeAll() { for (const r of list()) await remove(r.name); }
  async function wipe() { map.clear(); try { localStorage.removeItem(LS); } catch (_) { /* 무시 */ } await write((s) => s.clear()); }
  const exportData = () => [...map.values()];
  async function merge(rows) {
    let n = 0;
    for (const r of Array.isArray(rows) ? rows : []) {
      if (!r || typeof r.name !== "string") continue;
      const have = map.get(r.name);
      if (have && (have.upd || 0) >= (r.upd || 0)) continue;
      if (r.del) await put({ name: r.name, del: true, upd: r.upd || 0 });
      else { await put({ name: r.name, stars: Math.min(5, Math.max(0, Math.round(Number(r.stars) || 0))), memo: String(r.memo || "").slice(0, 80), again: !!r.again, upd: r.upd || 0 }); n += 1; }
    }
    return n;
  }
  // DB 업데이트로 제품 이름이 바뀌면 새 이름으로 옮긴다(resolve: 옛 이름 → 현재 이름). 새 이름에 기록이 있으면 건드리지 않는다.
  async function migrate(resolve) {
    for (const r of list()) {
      const now = resolve(r.name);
      if (now && now !== r.name && !map.has(now)) { await put(Object.assign({}, r, { name: now })); await remove(r.name); }
    }
  }

  window.RamenInsight = {
    score, itemScore, badge, gradeLabel, tags, ADDITIVES, kind, alternatives,
    reviews: { load, get, list, save, remove, removeAll, wipe, exportData, merge, migrate },
  };
})();
