/* 범용 식품 스캐너 1단계 (window.RamenCategories)
   ① 카테고리 자동 분류  ② 카테고리별 채점·옵션 규칙(RULES)  ③ 주류 알코올/열량 계산  ④ OFF 결과 IndexedDB 캐시
   새 카테고리를 넣으려면 CATS·LABEL·RULES 에 한 줄씩만 추가한다. 기존 라면 DB 항목은 cat 이 없으면 전부 ramen. */
(function () {
  // 식품군(자동 추론). can 은 예전 저장분 호환용 옛 이름이다(of() 가 음료/통조림으로 풀어 준다).
  // dish: 포장 상품이 아닌 흔한 음식(요리) 1인분(data/dishes_kr.json). 자동 분류(classify)로는 붙지 않고 앱이 만든 음식 항목에만 쓴다.
  const CATS = ["ramen", "snack", "bakery", "drink", "dairy", "porridge", "canned", "sauce", "alcohol", "dish", "other"];
  const LABEL = { ramen: "면·라면류", snack: "스낵·과자", bakery: "빵·베이커리", drink: "음료·커피", dairy: "유제품", porridge: "간편식·죽", canned: "통조림·가공육", sauce: "소스·양념", alcohol: "주류", dish: "음식(1인분)", other: "기타 식품" };

  /* ---------- 1. 자동 분류 ---------- */
  // OFF categories_tags 우선, 그다음 제품명·글자 키워드. ORDER 에서 먼저 맞는 식품군을 쓴다.
  const T_ = (words) => new RegExp(`(?:^|:)(?:${words})(?:$|-)`);
  const TAG_RE = {
    alcohol: T_("beers?|wines?|alcoholic-beverages|spirits|liquors?|sake|soju|whisk(?:e)?ys?|vodkas?|rums?|gins?|ciders?|hard-seltzers?|cocktails?"),
    ramen: T_("instant-noodles?|instant-ramen|noodle-soups?|cup-noodles?|ramen|ramyeon|pot-noodles?|noodles?|pastas?"),
    dairy: T_("dairies|milks?|yogh?urts?|cheeses?|butters?|creams?|dairy-drinks?|fermented-milks?|ice-creams?|plant-based-milks?|soy-milks?|soya-milks?|oat-milks?|almond-milks?|dairy-desserts?|flavou?red-milks?"),
    drink: T_("beverages|sodas?|soft-drinks?|carbonated-drinks?|energy-drinks?|coffees?|iced-coffees?|coffee-drinks?|ready-to-drink-coffees?|lattes?|cappuccinos?|colas?|juices?|fruit-juices?|fruit-based-beverages|vegetable-juices?|nectars?|waters?|mineral-waters?|spring-waters?|sparkling-waters?|teas?|iced-teas?|green-teas?|tea-based-beverages|plant-based-beverages|sports-drinks?|isotonic-drinks?|smoothies|lemonades?|non-alcoholic-beverages|unsweetened-beverages|sweetened-beverages|artificially-sweetened-beverages|sodas-with-sugar|diet-sodas?|kombuchas?|cocoa-beverages"),
    canned: T_("canned-[a-z-]+|tunas?|luncheon-meats?|spam|sardines?|mackerels?|sausages?|hams?|processed-meats?|meat-based-products|canned-foods?"),
    porridge: T_("porridges?|congee|rice-porridges?|retort|ready-meals?|instant-rice|cooked-rice|instant-soups?|soups?|meals?|lunch-boxes|sandwiches|dumplings"),
    sauce: T_("sauces?|condiments?|ketchups?|mayonnaises?|soy-sauces?|pastes?|seasonings?|spices?|dressings?|vinegars?|gochujang|jams?|spreads?"),
    bakery: T_("breads?|pastries|cakes?|viennoiseries|bakery-products|croissants?|donuts?|muffins?|pies?|sponge-cakes?"),
    snack: T_("snacks?|biscuits?|cookies?|crackers?|chips|crisps|chocolates?|candies|confectioneries|desserts?|sweet-snacks?|salty-snacks?|wafers?|puddings?|jellies|gummies|cereal-bars?|nuts"),
  };
  const WORD_RE = {
    alcohol: /맥주|소주|와인|막걸리|양주|위스키|보드카|하이볼|사케|청주|칵테일|럼(?![가-힣])|\bbeer\b|\bwine\b|\bsoju\b|whisk(?:e)?y|vodka|highball|\bsake\b|ビール|ワイン|酒|啤酒|葡萄酒/i,
    ramen: /라면|라멘|면류|짬뽕|우동|짜장면|짜파게티|국수|파스타|ramyun|ramyeon|ramen|instant noodle|cup noodle|noodles?\b|pasta|ラーメン|拉面|拉麵|方便面|mì\b|mie\b|mì gói/i,
    dairy: /우유|요거트|요구르트|요플레|치즈|버터|크림|아이스크림|두유|케피어|연유|\bmilk\b|yogh?urt|kefir|cheese|butter|cream\b|ice cream|soy ?milk|oat ?milk|ヨーグルト|牛乳|酸奶/i,
    drink: /음료|녹차|홍차|보리차|옥수수차|둥굴레차|헛개|탄산|콜라|사이다|환타|스프라이트|커피|라떼|아메리카노|카푸치노|모카|에스프레소|프라푸치노|주스|에이드|스무디|식혜|수정과|이온|에너지|박카스|탄산수|생수|\bsoda\b|\bcola\b|coffee|latte|americano|cappuccino|mocha|espresso|juice|lemonade|energy drink|beverage|\btea\b|drink|water\b|sparkling|smoothie|缶コーヒー|饮料|ジュース|お茶/i,
    canned: /통조림|참치|스팸|런천|꽁치|소시지|햄(?![가-힣])|\bcanned\b|\btuna\b|\bspam\b|sausage|\bham\b|sardine|缶詰|罐头/i,
    porridge: /죽(?![가-힣])|전복죽|호박죽|누룽지|즉석밥|햇반|레토르트|간편식|도시락|김밥|샌드위치|만두|덮밥|porridge|congee|retort|ready meal|lunch box|sandwich|dumpling|お粥|粥|弁当/i,
    sauce: /소스|양념|고추장|된장|간장|케첩|마요네즈|드레싱|식초|잼|\bsauce\b|ketchup|mayonnaise|dressing|seasoning|paste\b|vinegar|ソース|醤油|酱/i,
    bakery: /빵(?![가-힣])|케이크|파이|도넛|머핀|크루아상|베이글|bread|cake|croissant|donut|muffin|bagel|bakery|pastr|パン\b|面包/i,
    snack: /과자|스낵|칩(?![가-힣])|깡(?![가-힣])|과자|쿠키|비스킷|비스켓|초콜릿|초코|사탕|젤리|디저트|크래커|웨하스|견과|snack|chips?\b|cookie|biscuit|chocolate|candy|cracker|wafer|dessert|nuts?\b|スナック|お菓子|饼干|零食/i,
  };
  // 태그는 '유제품'이 음료보다 먼저(우유에도 beverages 태그가 붙는다), 글자는 '음료'가 먼저(커피우유·라떼는 음료).
  const ORDER = ["alcohol", "ramen", "dairy", "drink", "canned", "porridge", "sauce", "bakery", "snack"];
  const WORD_ORDER = ["alcohol", "ramen", "drink", "dairy", "canned", "porridge", "sauce", "bakery", "snack"];
  // fallback: 근거가 없을 때의 결과. 새 등록·불러오기는 "other", 옛 저장분(분류 없음)은 라면 앱 시절처럼 "ramen".
  function classify(input, fallback) {
    if (!input) return fallback || "other";
    if (typeof input === "object" && input.cat) { const k = legacy(input); if (k) return k; }
    const tags = (Array.isArray(input.tags) ? input.tags : []).map((x) => String(x).toLowerCase());
    for (const c of ORDER) if (tags.some((x) => TAG_RE[c].test(x))) return c;
    const text = `${input.name || ""} ${input.brand || ""} ${input.text || ""}`;
    for (const c of WORD_ORDER) if (WORD_RE[c].test(text)) return c;
    return fallback || "other";
  }
  // 저장된 cat 값을 현재 식품군으로 풀어 준다(옛 "can" → 음료/통조림).
  function legacy(item) {
    if (CATS.includes(item.cat)) return item.cat;
    if (item.cat === "can") return isDrink(item) ? "drink" : "canned";
    return "";
  }
  const of = (item) => {
    if (!item) return "ramen";
    const k = item.cat ? legacy(item) : "";
    if (k) return k;
    if (!item.custom && !item.fetched) return "ramen";   // 내장 1,224개 DB
    return classify({ name: item.name, brand: item.brand, text: item.ingredients, tags: item.cats }, "ramen");
  };
  // 음료인지(통조림과 구분): 이름·OFF 태그 기준
  const isDrink = (item) => /음료|탄산|콜라|사이다|커피|주스|에너지|이온|차(?![가-힣])|soda|cola|coffee|juice|drink|beverage|water|tea|energy/i.test(`${(item && item.name) || ""} ${((item && item.cats) || []).join(" ")}`);

  /* ---------- 2. 식품군별 채점·옵션 규칙 ---------- */
  // weights: [키, 최대 감점, 감점 시작값, 최대 감점값]  good: [키, 최대 가점, 시작값, 최대값]  모두 '선택한 섭취량' 기준
  const SNACK_W = [["sugar", 30, 5, 25], ["sat_fat", 30, 2, 10], ["kcal", 25, 150, 500], ["na", 15, 150, 600]];
  const RULES = {
    ramen: { title: "면·라면류", weights: [["na", 45, 500, 2500], ["sat_fat", 25, 2, 12], ["sugar", 15, 3, 15], ["kcal", 15, 250, 700]], portions: null, sim: "broth", focus: [] },
    snack: { title: "스낵·과자", weights: SNACK_W, portions: [["1/2봉지", 0.5], ["1봉지", 1], ["1회 제공량", "serving"]], focus: ["sugar", "sat_fat", "kcal"] },
    bakery: { title: "빵·베이커리", weights: SNACK_W, portions: [["1/2개", 0.5], ["1개", 1], ["1회 제공량", "serving"]], focus: ["sugar", "sat_fat", "kcal"] },
    drink: { title: "음료·커피", weights: [["sugar", 50, 5, 30], ["kcal", 30, 40, 200], ["na", 20, 50, 300]], portions: [["1/2캔", 0.5], ["1캔", 1], ["1회 제공량", "serving"]], focus: ["sugar", "kcal", "caffeine"] },
    dairy: { title: "유제품", weights: [["sugar", 35, 6, 25], ["sat_fat", 30, 2, 10], ["kcal", 20, 100, 350], ["na", 15, 100, 500]], good: [["pro", 10, 3, 12]], portions: [["1/2개", 0.5], ["1개", 1], ["1회 제공량", "serving"]], focus: ["sugar", "sat_fat", "kcal"] },
    porridge: { title: "간편식·도시락·죽", weights: [["na", 40, 400, 1500], ["carbo", 20, 40, 90], ["kcal", 15, 200, 500], ["sat_fat", 10, 2, 8]], good: [["pro", 15, 3, 15]], portions: [["1/2개", 0.5], ["1개", 1]], focus: ["na", "carbo", "pro"] },
    canned: { title: "통조림·가공육", weights: [["na", 45, 300, 1200], ["fat", 25, 5, 25], ["sat_fat", 20, 2, 8], ["kcal", 10, 150, 400]], drain: { na: 0.7, fat: 0.6, sat_fat: 0.6, kcal: 0.8 }, portions: [["1/2캔", 0.5], ["1캔", 1]], focus: ["na", "fat", "sat_fat"] },   // drain: 기름·국물을 빼면 줄어드는 비율(추정)
    sauce: { title: "소스·양념", weights: [["na", 55, 200, 1500], ["sugar", 30, 2, 15], ["kcal", 15, 30, 200]], portions: [["1/2회", 0.5], ["1회 제공량", "serving"], ["1개", 1]], focus: ["na", "sugar", "kcal"] },
    alcohol: { title: "주류", weights: [["alc", 45, 10, 40], ["kcal", 30, 80, 400], ["sugar", 25, 3, 20]], portions: [["1/2병", 0.5], ["1병", 1]], alcohol: true, focus: ["alc", "kcal", "sugar"] },
    dish: { title: "음식(1인분)", weights: [["na", 40, 600, 2500], ["kcal", 25, 400, 1000], ["sat_fat", 15, 3, 12], ["sugar", 10, 5, 25]], good: [["pro", 15, 10, 30]], portions: [["1/2인분", 0.5], ["1인분", 1], ["1.5인분", 1.5]], focus: ["na", "kcal", "pro"] },
    other: { title: "일반 식품", weights: [["kcal", 25, 200, 600], ["na", 25, 300, 1200], ["sugar", 20, 5, 25], ["sat_fat", 20, 3, 12], ["fat", 10, 10, 35]], good: [["pro", 8, 4, 20]], portions: [["1/2개", 0.5], ["1개", 1], ["1회 제공량", "serving"]], focus: ["kcal", "na", "sugar", "fat", "pro"] },
  };
  // 상세 화면 강조 카드: 키 → [라벨, 단위, 하루 기준]. 기준은 일반적인 성인 권장·상한(참고용).
  const FOCUS_DEF = { sugar: ["당류", "g", 50], sat_fat: ["포화지방", "g", 15], kcal: ["열량", "kcal", 2000], na: ["나트륨", "mg", 2000], carbo: ["탄수화물", "g", 324], pro: ["단백질", "g", 55], fat: ["지방", "g", 54], caffeine: ["카페인", "mg", 400], alc: ["순수 알코올", "g", 20] };
  const GRADES = [[80, "우수", "g1"], [60, "보통", "g2"], [40, "주의", "g3"], [0, "피함", "g4"]];

  /* ---------- 목록 화면 규칙 (식품군을 골랐을 때의 형태 필터·정렬·요약·열) ---------- */
  const LIST = {
    ramen: { forms: [], sorts: [["na", "나트륨순"], ["kcal", "열량순"], ["name", "이름순"], ["score", "점수순"]], low: "저나트륨", sum: ["na", "kcal"], cols: ["kcal", "na"] },
    snack: { forms: [], sorts: [["sugar", "당류순"], ["kcal", "열량순"], ["name", "이름순"], ["score", "점수순"]], low: "저당", sum: ["sugar", "kcal"], cols: ["sugar", "kcal"] },
    bakery: { forms: [], sorts: [["sugar", "당류순"], ["kcal", "열량순"], ["name", "이름순"], ["score", "점수순"]], low: "저당", sum: ["sugar", "kcal"], cols: ["sugar", "kcal"] },
    drink: { forms: [], sorts: [["sugar", "당류순"], ["kcal", "열량순"], ["name", "이름순"], ["score", "점수순"]], low: "저당", sum: ["sugar", "kcal"], cols: ["sugar", "kcal"] },
    dairy: { forms: [], sorts: [["sugar", "당류순"], ["kcal", "열량순"], ["name", "이름순"], ["score", "점수순"]], low: "저당", sum: ["sugar", "kcal"], cols: ["sugar", "kcal"] },
    porridge: { forms: [["cup", "컵"], ["pouch", "파우치"]], sorts: [["na", "나트륨순"], ["kcal", "열량순"], ["name", "이름순"], ["score", "점수순"]], low: "저나트륨", sum: ["na", "kcal"], cols: ["kcal", "na"] },
    canned: { forms: [], sorts: [["na", "나트륨순"], ["kcal", "열량순"], ["name", "이름순"], ["score", "점수순"]], low: "저나트륨", sum: ["na", "kcal"], cols: ["kcal", "na"] },
    sauce: { forms: [], sorts: [["na", "나트륨순"], ["sugar", "당류순"], ["name", "이름순"], ["score", "점수순"]], low: "저나트륨", sum: ["na", "sugar"], cols: ["na", "sugar"] },
    alcohol: { forms: [], sorts: [["abv", "도수순"], ["vol", "용량순"], ["name", "이름순"], ["score", "점수순"]], low: "저도수", sum: ["abv", "count"], cols: ["abv", "vol"] },
    dish: { forms: [], sorts: [["na", "나트륨순"], ["kcal", "열량순"], ["name", "이름순"], ["score", "점수순"]], low: "저나트륨", sum: ["na", "kcal"], cols: ["kcal", "na"] },
    other: { forms: [], sorts: [["kcal", "열량순"], ["na", "나트륨순"], ["name", "이름순"], ["score", "점수순"]], low: "저나트륨", sum: ["kcal", "na"], cols: ["kcal", "na"] },
  };
  function subForm(item) {
    const c = of(item), txt = `${(item && item.name) || ""} ${((item && item.cats) || []).join(" ")}`;
    if (c === "porridge") return /컵|사발|cup|bowl/i.test(txt) ? "cup" : "pouch";
    return "";
  }
  // 오픈푸드DB '불러오기'용 검색 태그/검색어. 넓은 분류 태그는 무료 서버가 자주 503 을 돌려줘서 잘게 나눈 태그 + 한글/영문 검색어를 쓴다.
  const OFF_TAGS = {
    snack: ["snacks", "salty-snacks", "biscuits", "chocolates", "sweet-snacks", "chips-and-fries"], bakery: ["breads", "pastries", "cakes", "biscuits-and-cakes"],
    drink: ["beverages", "coffees", "teas", "sodas", "fruit-juices", "energy-drinks", "waters", "iced-teas", "plant-based-beverages"], dairy: ["milks", "yogurts", "cheeses", "dairy-drinks"],
    porridge: ["meals", "ready-meals", "rice-porridges", "porridges", "congee", "lunch-boxes"], canned: ["canned-foods", "canned-fishes", "tunas", "luncheon-meats", "sausages"],
    sauce: ["sauces", "condiments", "soy-sauces"], alcohol: ["beers", "spirits", "wines", "soju"],
  };
  const OFF_WORDS = {
    snack: ["과자", "스낵", "쿠키", "초콜릿", "snack"], bakery: ["빵", "케이크", "bread"], drink: ["커피", "라떼", "아메리카노", "주스", "콜라", "사이다", "차", "음료", "coffee", "juice"], dairy: ["우유", "두유", "요거트", "치즈", "milk"],
    porridge: ["죽", "도시락", "즉석밥"], canned: ["참치", "스팸", "통조림", "소시지"], sauce: ["소스", "고추장", "간장"], alcohol: ["맥주", "소주", "와인", "beer"],
  };
  const BROWSE = ["snack", "drink", "porridge", "canned", "dairy", "bakery", "sauce", "alcohol"];   // '더 불러오기'가 돌아가며 받는 식품군
  const COUNTRY_TAG = { 한국: "south-korea", 일본: "japan", 중국: "china", 대만: "taiwan", 태국: "thailand", 베트남: "vietnam", 싱가포르: "singapore", 말레이시아: "malaysia", 인도네시아: "indonesia", 인도: "india", 미국: "united-states", 프랑스: "france", 독일: "germany", 영국: "united-kingdom" };
  // 지금 가진 제품 안에 실제로 있는 식품군만(0개 탭 방지). 반환: [[식품군, 개수], …] (CATS 순서)
  function present(items) {
    const n = {};
    for (const it of items) { const c = of(it); n[c] = (n[c] || 0) + 1; }
    return CATS.filter((c) => n[c]).map((c) => [c, n[c]]);
  }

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
    const cat = of(item);
    return Object.assign({ cat }, RULES[cat] || RULES.other);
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
      const req = indexedDB.open("ramen-foods", 4);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains("off")) req.result.createObjectStore("off", { keyPath: "code" });
        if (!req.result.objectStoreNames.contains("lists")) req.result.createObjectStore("lists", { keyPath: "key" });   // 카테고리+국가별로 이미 불러온 기록(빈 결과 포함)
        if (!req.result.objectStoreNames.contains("packs")) req.result.createObjectStore("packs", { keyPath: "key" });   // 나라별 대량 데이터 팩(data/foods_xx.json 변환본). 상한 정리(prune) 대상이 아니다.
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
  async function itemsDelete(names) {
    try {
      const db = await idb();
      await new Promise((res) => { const tx = db.transaction("items", "readwrite"), st = tx.objectStore("items"); names.forEach((n) => st.delete(n)); tx.oncomplete = res; tx.onerror = res; });
    } catch (_) { /* 정리는 덤 */ }
  }
  async function listPut(meta) {
    try { const db = await idb(); await new Promise((res) => { const tx = db.transaction("lists", "readwrite"); tx.objectStore("lists").put(Object.assign({}, meta, { ts: Date.now() })); tx.oncomplete = res; tx.onerror = res; }); } catch (_) { /* 캐시는 덤 */ }
  }
  async function listsAll() {
    try { const db = await idb(); return await new Promise((res, rej) => { const rq = db.transaction("lists").objectStore("lists").getAll(); rq.onsuccess = () => res(rq.result || []); rq.onerror = () => rej(rq.error); }); } catch (_) { return []; }
  }
  async function packGet(key) {
    try { const db = await idb(); return await new Promise((res) => { const rq = db.transaction("packs").objectStore("packs").get(key); rq.onsuccess = () => res(rq.result || null); rq.onerror = () => res(null); }); } catch (_) { return null; }
  }
  async function packPut(rec) {
    try { const db = await idb(); await new Promise((res) => { const tx = db.transaction("packs", "readwrite"); tx.objectStore("packs").put(Object.assign({}, rec, { ts: Date.now() })); tx.oncomplete = res; tx.onerror = res; }); } catch (_) { /* 캐시는 덤 */ }
  }
  async function packsAll() {
    try { const db = await idb(); return await new Promise((res) => { const rq = db.transaction("packs").objectStore("packs").getAll(); rq.onsuccess = () => res(rq.result || []); rq.onerror = () => res([]); }); } catch (_) { return []; }
  }
  async function itemsAll() {
    try {
      const db = await idb();
      return await new Promise((res, rej) => { const rq = db.transaction("items").objectStore("items").getAll(); rq.onsuccess = () => res(rq.result || []); rq.onerror = () => rej(rq.error); });
    } catch (_) { return []; }
  }

  window.RamenCategories = { CATS, LABEL, RULES, classify, of, isDrink, rulesFor, score, alcohol, parseAlcohol, portionFactor, cachePut, cacheGet, cacheAll, cacheClear, itemsPut, itemsDelete, itemsAll, packGet, packPut, packsAll, listPut, listsAll, prune, cacheCount, CACHE_MAX, FOCUS_DEF, LIST, subForm, OFF_TAGS, OFF_WORDS, COUNTRY_TAG, BROWSE, present };
})();
