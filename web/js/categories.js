/* 범용 식품 스캐너 1단계 (window.RamenCategories)
   ① 카테고리 자동 분류  ② 카테고리별 채점·옵션 규칙(RULES)  ③ 주류 알코올/열량 계산  ④ OFF 결과 IndexedDB 캐시
   새 카테고리를 넣으려면 CATS·LABEL·RULES 에 한 줄씩만 추가한다. 기존 라면 DB 항목은 cat 이 없으면 전부 ramen. */
(function () {
  const CATS = ["ramen", "snack", "porridge", "can", "alcohol"];
  const LABEL = { ramen: "라면", snack: "과자", porridge: "죽", can: "캔", alcohol: "주류" };

  /* ---------- 1. 자동 분류 ---------- */
  // OFF categories_tags 우선, 그다음 제품명·글자 키워드. 위에서부터 먼저 맞는 카테고리를 쓴다.
  const TAG_RE = {
    alcohol: /(?:^|:)(?:beers?|wines?|alcoholic-beverages|spirits|liquors?|sake|soju|whisk(?:e)?ys?|vodkas?|rums?|gins?|ciders?|hard-seltzers?|cocktails?)(?:$|-)/,
    ramen: /(?:^|:)(?:instant-noodles?|instant-ramen|noodle-soups?|cup-noodles?|ramen|ramyeon|pot-noodles?)(?:$|-)/,
    porridge: /(?:^|:)(?:porridges?|congee|rice-porridges?|retort|ready-meals?|instant-rice|cooked-rice|instant-soups?|soups?)(?:$|-)/,
    can: /(?:^|:)(?:canned-[a-z-]+|tunas?|luncheon-meats?|spam|sardines?|beverages|sodas?|soft-drinks?|carbonated-drinks?|energy-drinks?|coffees?|iced-coffees?|colas?|juices?|waters?|teas?|plant-based-beverages|canned-foods?)(?:$|-)/,
    snack: /(?:^|:)(?:snacks?|biscuits?|cookies?|crackers?|chips|crisps|chocolates?|candies|confectioneries|cakes?|breads?|pastries|desserts?|sweet-snacks?|salty-snacks?|wafers?|puddings?|jellies|gummies)(?:$|-)/,
  };
  const WORD_RE = {
    alcohol: /맥주|소주|와인|막걸리|양주|위스키|보드카|하이볼|사케|청주|칵테일|럼\b|\bbeer\b|\bwine\b|\bsoju\b|whisk(?:e)?y|vodka|highball|\bsake\b|ビール|ワイン|酒|啤酒|葡萄酒/i,
    ramen: /라면|라멘|면류|짬뽕|우동|짜장면|ramyun|ramyeon|ramen|instant noodle|cup noodle|noodles?\b|ラーメン|拉面|拉麵|方便面|mì\b|mie\b|mì gói/i,
    porridge: /죽\b|죽 |죽$|전복죽|호박죽|누룽지|즉석밥|햇반|레토르트|간편식|porridge|congee|retort|ready meal|お粥|粥/i,
    can: /통조림|참치|스팸|런천|꽁치|고등어캔|캔커피|캔\b|음료|탄산|콜라|사이다|커피|주스|에너지|이온|\bcan\b|canned|\btuna\b|\bspam\b|soda|cola|coffee|juice|energy drink|beverage|缶|罐头|罐裝/i,
    snack: /과자|스낵|칩\b|쿠키|비스킷|비스켓|초콜릿|초코|사탕|젤리|케이크|빵\b|디저트|파이|크래커|웨하스|snack|chips?\b|cookie|biscuit|chocolate|candy|cake|bread|cracker|wafer|dessert|スナック|お菓子|饼干|零食/i,
  };
  const ORDER = ["alcohol", "ramen", "porridge", "can", "snack"];
  function classify(input) {
    if (!input) return "ramen";
    if (typeof input === "object" && CATS.includes(input.cat)) return input.cat;
    const tags = (Array.isArray(input.tags) ? input.tags : []).map((x) => String(x).toLowerCase());
    for (const c of ORDER) if (tags.some((x) => TAG_RE[c].test(x))) return c;
    const text = `${input.name || ""} ${input.brand || ""} ${input.text || ""}`;
    for (const c of ORDER) if (WORD_RE[c].test(text)) return c;
    return "ramen";   // 근거가 없으면 기존 라면 앱처럼 취급
  }
  const of = (item) => (item && CATS.includes(item.cat) ? item.cat : item && !item.custom ? "ramen" : classify({ name: item && item.name, brand: item && item.brand, text: item && item.ingredients, tags: item && item.cats }));
  // 캔: 음료인지 통조림(식품)인지
  const isDrink = (item) => /음료|탄산|콜라|사이다|커피|주스|에너지|이온|차\b|soda|cola|coffee|juice|drink|beverage|water|tea|energy/i.test(`${(item && item.name) || ""} ${((item && item.cats) || []).join(" ")}`);

  /* ---------- 2. 카테고리별 채점·옵션 규칙 ---------- */
  // weights: [키, 최대 감점, 감점 시작값, 최대 감점값]  good: [키, 최대 가점, 시작값, 최대값]  모두 '선택한 섭취량' 기준
  const RULES = {
    ramen: { title: "라면", weights: [["na", 45, 500, 2500], ["sat_fat", 25, 2, 12], ["sugar", 15, 3, 15], ["kcal", 15, 250, 700]], needs: "na", portions: null, sim: "broth" },
    snack: { title: "과자·스낵", weights: [["sugar", 30, 5, 25], ["sat_fat", 30, 2, 10], ["kcal", 25, 150, 500], ["na", 15, 150, 600]], needs: null, portions: [["1/2봉지", 0.5], ["1봉지", 1], ["1회 제공량", "serving"]] },
    porridge: { title: "죽·간편식", weights: [["na", 40, 400, 1500], ["carbo", 20, 40, 90], ["kcal", 15, 200, 500], ["sat_fat", 10, 2, 8]], good: [["pro", 15, 3, 15]], needs: null, portions: [["1/2개", 0.5], ["1개", 1]] },
    can: {
      title: "캔(음료·통조림)", needs: null, portions: [["1/2캔", 0.5], ["1캔", 1]],
      drink: { weights: [["sugar", 50, 5, 30], ["kcal", 30, 40, 200], ["na", 20, 50, 300]] },
      food: { weights: [["na", 45, 300, 1200], ["fat", 25, 5, 25], ["sat_fat", 20, 2, 8], ["kcal", 10, 150, 400]], drain: { na: 0.7, fat: 0.6, sat_fat: 0.6, kcal: 0.8 } },   // 기름·국물을 빼면 줄어드는 비율(추정)
    },
    alcohol: { title: "주류", weights: [["alc", 45, 10, 40], ["kcal", 30, 80, 400], ["sugar", 25, 3, 20]], needs: null, portions: [["1/2병", 0.5], ["1병", 1]], alcohol: true },
  };
  // 상세 화면 강조 카드: 키 → [라벨, 단위, 하루 기준]. 기준은 일반적인 성인 권장·상한(참고용).
  const FOCUS_DEF = { sugar: ["당류", "g", 50], sat_fat: ["포화지방", "g", 15], kcal: ["열량", "kcal", 2000], na: ["나트륨", "mg", 2000], carbo: ["탄수화물", "g", 324], pro: ["단백질", "g", 55], fat: ["지방", "g", 54], caffeine: ["카페인", "mg", 400], alc: ["순수 알코올", "g", 20] };
  RULES.snack.focus = ["sugar", "sat_fat", "kcal"];
  RULES.porridge.focus = ["na", "carbo", "pro"];
  RULES.can.drink.focus = ["sugar", "kcal", "caffeine"];
  RULES.can.food.focus = ["na", "fat", "sat_fat"];
  RULES.alcohol.focus = ["alc", "kcal", "sugar"];
  const GRADES = [[80, "우수", "g1"], [60, "보통", "g2"], [40, "주의", "g3"], [0, "피함", "g4"]];

  /* ---------- 목록 화면 전환 규칙 (카테고리별 형태 필터·정렬·요약·열) ---------- */
  const LIST = {
    snack: { forms: [["snack", "스낵"], ["bakery", "빵·디저트"]], sorts: [["sugar", "당류 낮은순"], ["kcal", "열량 낮은순"], ["name", "이름순"], ["score", "점수 높은순"]], low: "저당", sum: ["sugar", "kcal"], cols: ["sugar", "kcal"] },
    porridge: { forms: [["cup", "컵"], ["pouch", "파우치"]], sorts: [["na", "나트륨 낮은순"], ["kcal", "열량 낮은순"], ["name", "이름순"], ["score", "점수 높은순"]], low: "저나트륨", sum: ["na", "kcal"], cols: ["kcal", "na"] },
    can: { forms: [["drink", "음료"], ["canned", "통조림"]], sorts: [["sugar", "당류 낮은순"], ["na", "나트륨 낮은순"], ["name", "이름순"], ["score", "점수 높은순"]], low: "저당·저염", sum: ["sugar", "na"], cols: ["sugar", "na"] },
    alcohol: { forms: [], sorts: [["abv", "도수 낮은순"], ["vol", "용량 작은순"], ["name", "이름순"], ["score", "점수 높은순"]], low: "저도수", sum: ["abv", "count"], cols: ["abv", "vol"] },
  };
  function subForm(item) {
    const c = of(item), txt = `${(item && item.name) || ""} ${((item && item.cats) || []).join(" ")}`;
    if (c === "snack") return /빵|케이크|디저트|파이|롤\b|도넛|머핀|pastr|bread|cake|dessert|bakery|donut|muffin|pie\b/i.test(txt) ? "bakery" : "snack";
    if (c === "porridge") return /컵|사발|cup|bowl/i.test(txt) ? "cup" : "pouch";
    if (c === "can") return isDrink(item) ? "drink" : "canned";
    return "";
  }
  // 오픈푸드DB '불러오기': 카테고리별 검색 태그 / 국가 태그
  // 넓은 분류 태그(snacks 등)는 무료 서버가 자주 503 을 돌려줘서, 잘게 나눈 태그 + 한글/영문 검색어를 차례로 시도한다.
  const OFF_TAGS = { snack: ["salty-snacks", "chips-and-fries", "breads", "biscuits", "chocolates", "sweet-snacks"], porridge: ["rice-porridges", "porridges", "congee"], can: ["canned-foods", "sodas", "coffees", "energy-drinks", "tunas"], alcohol: ["beers", "spirits", "wines", "soju"] };
  const OFF_WORDS = { snack: ["과자", "스낵", "쿠키", "snack"], porridge: ["죽", "porridge"], can: ["참치", "캔", "콜라", "커피"], alcohol: ["맥주", "소주", "와인", "beer"] };
  const COUNTRY_TAG = { 한국: "south-korea", 일본: "japan", 중국: "china", 대만: "taiwan", 태국: "thailand", 베트남: "vietnam", 싱가포르: "singapore", 말레이시아: "malaysia", 인도네시아: "indonesia", 인도: "india", 미국: "united-states" };

  /* ---------- 3. 주류: 순수 알코올·열량 ---------- */
  // 순수 알코올(g) = 용량(ml) × 도수(%)/100 × 0.789,  열량 ≈ 알코올 1g당 7kcal
  function alcohol(vol, abv) {
    const v = Number(vol), a = Number(abv);
    if (!(v > 0) || !(a > 0)) return null;
    const g = v * (a / 100) * 0.789;
    return { g: Math.round(g * 10) / 10, kcal: Math.round(g * 7), vol: v, abv: a };
  }
  // 포장 글자에서 도수(%)·용량(ml) 읽기. '알코올/ABV/vol/도' 곁의 숫자를 우선한다.
  function parseAlcohol(text) {
    const s = String(text || "").normalize("NFKC");
    let abv = null, vol = null;
    const a1 = s.match(/(?:알코올|도수|alc(?:ohol)?\.?|abv)[^\d]{0,6}(\d{1,2}(?:\.\d+)?)\s*(?:%|도)?/i) || s.match(/(\d{1,2}(?:\.\d+)?)\s*(?:%\s*(?:vol|abv)|도(?![가-힣]))/i);
    if (a1 && Number(a1[1]) > 0 && Number(a1[1]) <= 96) abv = Number(a1[1]);
    const v1 = s.match(/(\d{2,4}(?:\.\d+)?)\s*(ml|mL|㎖)/) || s.match(/(\d(?:\.\d+)?)\s*(l|L|ℓ)\b/);
    if (v1) { vol = /^l|ℓ/i.test(v1[2]) ? Number(v1[1]) * 1000 : Number(v1[1]); if (!(vol >= 30 && vol <= 5000)) vol = null; }
    return { abv, vol };
  }

  /* ---------- 4. 채점 ---------- */
  function rulesFor(item) {
    const cat = of(item), r = RULES[cat] || RULES.ramen;
    if (cat === "can") return Object.assign({ cat }, r, isDrink(item) ? r.drink : r.food, { kind: isDrink(item) ? "drink" : "food" });
    return Object.assign({ cat }, r);
  }
  // 반환 모양은 RamenInsight.score 와 같다: { score, grade, cls, missing } / 값이 하나도 없으면 null
  function score(item, factor, keep) {
    if (!item) return null;
    const rule = rulesFor(item), f = factor || 1;
    const v = {};
    for (const k of ["na", "sat_fat", "sugar", "kcal", "fat", "carbo", "pro"]) v[k] = item[k] == null ? null : item[k] * f;
    const al = rule.alcohol ? alcohol((item.vol || 0) * f, item.abv) : null;
    if (rule.alcohol) { v.alc = al ? al.g : null; if (v.kcal == null && al) v.kcal = al.kcal; }
    // 캔 통조림: 기름·국물을 뺀 값(추정)
    if (rule.drain && keep != null && keep < 1) for (const k of Object.keys(rule.drain)) if (v[k] != null) v[k] *= rule.drain[k];
    let pen = 0, total = 0, missing = 0;
    for (const [key, max, lo, hi] of rule.weights) {
      if (v[key] == null) { missing += 1; continue; }
      total += max;
      pen += max * Math.min(1, Math.max(0, (v[key] - lo) / (hi - lo)));
    }
    if (!total) return null;
    let s = 100 - (pen / total) * 100;
    for (const [key, max, lo, hi] of rule.good || []) if (v[key] != null) s += max * Math.min(1, Math.max(0, (v[key] - lo) / (hi - lo)));
    s = Math.round(Math.max(0, Math.min(100, s)));
    const g = GRADES.find(([min]) => s >= min);
    return { score: s, grade: g[1], cls: g[2], missing, alc: al };
  }
  // 1회 제공량 버튼의 배수: serving(g) / 총 무게(g), 슬라이더 범위(0.3~1.5) 안으로
  function portionFactor(p, item) {
    if (typeof p === "number") return p;
    const sv = Number(item && item.serving), w = Number(item && item.weight);
    if (!(sv > 0) || !(w > 0)) return null;
    return Math.min(1.5, Math.max(0.3, Math.round((sv / w) * 10) / 10));
  }

  /* ---------- 5. OFF 결과 IndexedDB 캐시 (ramen-foods) ---------- */
  let dbp = null;
  function idb() {
    if (dbp) return dbp;
    dbp = new Promise((resolve, reject) => {
      if (!window.indexedDB) { reject(new Error("no idb")); return; }
      const req = indexedDB.open("ramen-foods", 3);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains("off")) req.result.createObjectStore("off", { keyPath: "code" });
        if (!req.result.objectStoreNames.contains("lists")) req.result.createObjectStore("lists", { keyPath: "key" });   // 카테고리+국가별로 이미 불러온 기록(빈 결과 포함)
        if (!req.result.objectStoreNames.contains("items")) req.result.createObjectStore("items", { keyPath: "name" });   // 오픈푸드DB 에서 '불러오기'로 받은 제품 목록
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    }).catch((e) => { dbp = null; throw e; });
    return dbp;
  }
  const norm = (code) => String(code || "").replace(/\D/g, "");
  async function cachePut(code, rec) {
    try {
      const db = await idb();
      await new Promise((res, rej) => { const tx = db.transaction("off", "readwrite"); tx.objectStore("off").put(Object.assign({}, rec, { code: norm(code), ts: Date.now() })); tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
    } catch (_) { /* 캐시는 덤: 실패해도 앱은 그대로 */ }
  }
  async function cacheGet(code) {
    try {
      const db = await idb();
      return await new Promise((res, rej) => { const rq = db.transaction("off").objectStore("off").get(norm(code)); rq.onsuccess = () => res(rq.result || null); rq.onerror = () => rej(rq.error); });
    } catch (_) { return null; }
  }
  async function cacheAll() {
    try {
      const db = await idb();
      return await new Promise((res, rej) => { const rq = db.transaction("off").objectStore("off").getAll(); rq.onsuccess = () => res(rq.result || []); rq.onerror = () => rej(rq.error); });
    } catch (_) { return []; }
  }
  // 외부 캐시 상한: 180일이 지났거나 300개를 넘는 오래된 것만 지운다(이 저장소에는 내 데이터가 없다).
  const CACHE_MAX = 300, ITEMS_MAX = 600, CACHE_DAYS = 180;
  async function prune() {
    const all = await cacheAll();
    const cut = Date.now() - CACHE_DAYS * 864e5;
    const sorted = all.slice().sort((a, b) => (b.ts || 0) - (a.ts || 0));
    const drop = sorted.filter((r, i) => i >= CACHE_MAX || (r.ts || 0) < cut).map((r) => r.code);
    try {   // 180일 지난 '불러온 기록'은 지워 다음에 새로 받게 한다(제품 자체는 위 상한으로 관리)
      const metas = await listsAll();
      const old = metas.filter((m) => (m.ts || 0) < cut).map((m) => m.key);
      if (old.length) { const db = await idb(); await new Promise((res) => { const tx = db.transaction("lists", "readwrite"); old.forEach((k) => tx.objectStore("lists").delete(k)); tx.oncomplete = res; tx.onerror = res; }); }
    } catch (_) { /* 무시 */ }
    const its = (await itemsAll()).sort((a, b) => (b.ts || 0) - (a.ts || 0));
    const dropItems = its.filter((r, i) => i >= ITEMS_MAX || (r.ts || 0) < cut).map((r) => r.name);
    if (!drop.length && !dropItems.length) return 0;
    try {
      const db = await idb();
      await new Promise((res) => { const tx = db.transaction(["off", "items"], "readwrite"); const st = tx.objectStore("off"), si = tx.objectStore("items"); drop.forEach((c) => st.delete(c)); dropItems.forEach((n) => si.delete(n)); tx.oncomplete = res; tx.onerror = res; });
    } catch (_) { return 0; }
    return drop.length + dropItems.length;
  }
  async function cacheCount() { return (await cacheAll()).length + (await itemsAll()).length; }
  async function cacheClear() { try { const db = await idb(); await new Promise((res) => { const tx = db.transaction(["off", "items", "lists"], "readwrite"); tx.objectStore("off").clear(); tx.objectStore("items").clear(); tx.objectStore("lists").clear(); tx.oncomplete = res; tx.onerror = res; }); } catch (_) { /* 무시 */ } }
  // 불러온 제품 목록(외부 데이터): 저장 / 전부 읽기. 내가 먹음 기록을 남기면 앱이 '내 DB'로 승격해 이 저장소와 상관없이 남는다.
  async function itemsPut(list) {
    try {
      const db = await idb();
      await new Promise((res) => { const tx = db.transaction("items", "readwrite"), st = tx.objectStore("items"); list.forEach((it) => st.put(Object.assign({}, it, { ts: Date.now() }))); tx.oncomplete = res; tx.onerror = res; });
    } catch (_) { /* 캐시는 덤 */ }
  }
  async function listPut(meta) {
    try { const db = await idb(); await new Promise((res) => { const tx = db.transaction("lists", "readwrite"); tx.objectStore("lists").put(Object.assign({}, meta, { ts: Date.now() })); tx.oncomplete = res; tx.onerror = res; }); } catch (_) { /* 캐시는 덤 */ }
  }
  async function listsAll() {
    try { const db = await idb(); return await new Promise((res, rej) => { const rq = db.transaction("lists").objectStore("lists").getAll(); rq.onsuccess = () => res(rq.result || []); rq.onerror = () => rej(rq.error); }); } catch (_) { return []; }
  }
  async function itemsAll() {
    try {
      const db = await idb();
      return await new Promise((res, rej) => { const rq = db.transaction("items").objectStore("items").getAll(); rq.onsuccess = () => res(rq.result || []); rq.onerror = () => rej(rq.error); });
    } catch (_) { return []; }
  }

  window.RamenCategories = { CATS, LABEL, RULES, classify, of, isDrink, rulesFor, score, alcohol, parseAlcohol, portionFactor, cachePut, cacheGet, cacheAll, cacheClear, itemsPut, itemsAll, listPut, listsAll, prune, cacheCount, CACHE_MAX, FOCUS_DEF, LIST, subForm, OFF_TAGS, OFF_WORDS, COUNTRY_TAG };
})();
