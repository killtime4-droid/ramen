/* 휴대폰용 식단스캔(라면·과자·죽·캔·주류 건강 분석). 서버 없이 브라우저 안에서 모두 처리하고, 기록은 이 기기에만 남는다. */
const $ = (id) => document.getElementById(id);
const E = window.RamenEngine;
const N = window.RamenInsight;   // 종합 점수 · 성분 검출 · 대체 추천 · 내 별점
const C = window.RamenCoach;     // 식단 리포트 · 비교 · 백업 리마인드 · 데이터 점검
const A = window.RamenAgent;
const I = window.I18N;
const t = I.t;
const tv = I.tv;
const STORE = {
  recent: "ramen-recent",   // 최근 본 식품 이름(최대 12개)
  profile: "ramen-profile",
  meals: "ramen-meals",
  custom: "ramen-custom",
  barcodes: "ramen-barcodes",
  learn: "ramen-ocr-learn",
  aiCache: "ramen-ai-cache",   // { "bc:바코드" | "img:해시": 제품명 } AI 로 한 번 분석한 것은 다시 부르지 않는다
  aiUse: "ramen-ai-use",       // { day, count } 이 휴대폰의 하루 AI 호출 수
};
// 앱 버전: version.json 과 다르면 묵은 캐시를 버리고 새로 받는다. 배포할 때 version.json·sw.js 와 같이 올린다.
const APP_VERSION = "2027.03.29-gen99";
// sw.js 의 CACHE 번호와 같게 올린다. 드로어 하단에 v4.0 처럼 보인다.
const CACHE_NO = 127;
const CFG = window.RAMEN_CONFIG || {};
// 기기 지역: 첫 실행에서만 감지해 저장하고, 국가별 1일 나트륨 기준을 엔진에 연결한다(사용자가 바꾼 값이 항상 우선).
const Region = window.RamenRegion || null;
try { if (Region) { Region.init(); E.setRegionNa((sex) => Region.naFor(sex)); } } catch (_) { /* 감지 실패 시 기본값 */ }
function applyRegionCountry() {
  if (!Region) return;
  let want = null;
  try { want = Region.current().filter; } catch (_) { want = null; }
  if (want == null) {
    const home = Region.homeCountry();
    want = home && state.items.filter((i) => i.country === home).length >= 10 ? home : "전체";
  }
  state.country = want === "전체" || state.countries.includes(want) ? want : "전체";
}
// 예전 버전이 남긴 개인 API 키는 지운다. 이제 키는 서버(Worker)에만 있다.
try { localStorage.removeItem("ramen-gemini-key"); localStorage.removeItem("ramen-gemini-on"); } catch (_) {}
const MEAL_NAMES = ["아침", "점심", "저녁", "간식", "야식"];

// 저장된 값이 깨졌으면 state 를 만들기 전에 따로 보관하고 기본값으로 시작한다.
const brokenKeys = C.sanitize();
const V = window.RamenVault;                 // 이중 저장 · 마이그레이션 · 상태 진단
const hadKeys = V.presence();                // 되살릴지 판단용: 앱이 쓰기 전에 잰다
V.upgrade(defaultProfile());
V.watchReviews(N.reviews);

const state = {
  base: null,            // data/ramen.json
  items: [],             // 기본 + 내가 등록한 라면
  countries: [],
  profile: loadJSON(STORE.profile, null) || defaultProfile(),
  query: "",
  country: "전체",
  form: "전체",
  hideAllergy: false,
  cat: "all",            // 찾기 > 카테고리 칩(all/ramen/snack/porridge/can/alcohol)
  sub: "전체",           // 라면 외 카테고리의 '형태' 필터(스낵/빵·디저트, 컵/파우치, 음료/통조림)
  fetched: [],           // 오픈푸드DB '불러오기'로 받아 IndexedDB 에 보관한 제품
  lowNa: false,          // 찾기 > 저나트륨 탭
  prev: "list",          // 상세에서 돌아갈 화면
  view: "list",
  report: null,
  photoNote: null,
  diary: "today",
  day: "",
  review: null,          // 저장 전에 확인·수정하는 영양성분
  photoFor: null,        // 성분표 사진을 기다리는 바코드
  linking: null,         // 처음 보는 바코드
  cameraMsg: "",
};

/* ---------- 저장소 ---------- */
function loadJSON(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw == null ? fallback : JSON.parse(raw);
  } catch (error) {
    return fallback;
  }
}
let quotaWarned = false;
function saveJSON(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); if (key === STORE.meals || key === STORE.profile || key === STORE.custom) V.mirror(); return true; }
  catch (error) {
    // 저장 공간이 가득 차도 앱이 멈추지 않게 한다(화면 값은 유지, 안내만 한 번).
    if (!quotaWarned) { quotaWarned = true; try { toast(t("저장 공간이 부족합니다. 설정에서 백업 후 정리하세요.")); } catch (_) {} setTimeout(() => { quotaWarned = false; }, 15000); }
    return false;
  }
}
function defaultProfile() {
  return { sex: "남성", age: "성인 (19~64세)", condition: "없음", portion: 1, allergies: [], meal: "점심" };
}
function saveProfile() { saveJSON(STORE.profile, state.profile); }
function todayStr(date) {
  const d = date || new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function nowTime() {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}
function meals() { return loadJSON(STORE.meals, []); }
function saveMeals(list) { saveJSON(STORE.meals, list); }
function barcodeLinks() { return Object.assign({}, state.base ? state.base.barcodes : {}, loadJSON(STORE.barcodes, {})); }
function linkBarcode(code, name) {
  if (!code || !findItem(name)) return false;
  const mine = loadJSON(STORE.barcodes, {});
  mine[code] = name;
  saveJSON(STORE.barcodes, mine);
  if (window.RamenGenesis) window.RamenGenesis.onLink(code, name, findItem(name).code);   // 기여 큐에 자동 기록(식약처 제품이면 식품코드도: 공용 바코드 표에 넣을 때 쓴다)
  return true;
}
function findItem(name) {
  const hit = state.items.find((item) => item.name === name);
  if (hit) return hit;
  // DB 업데이트로 이름이 바뀐 제품(예: "(100g당)" → "(85g)")도 옛 이름(식단 기록·바코드 연결)으로 찾아진다.
  const renamed = state.base && state.base.renames && state.base.renames[name];
  return renamed ? state.items.find((item) => item.name === renamed) || null : null;
}

/* ---------- 이상치 검증 ----------
   - 1개 열량 100~1200kcal, 나트륨 100~4500mg 밖이면 '확인 필요'.
   - 수동검증이 아닌 항목이 '1개' 무게인데 열량이 g당 3.2kcal 미만이면(건면 기준 4~5.5) 100g 값이 들어온 것으로 보고
     무게/100 배로 환산한 뒤 '100g 환산' 표시. 생면·우동·냉면처럼 원래 묽은 면은 제외. */
const RANGE = { kcal: [100, 1200], na: [100, 4500] };
const NUTRI_KEYS = ["kcal", "na", "carbo", "sugar", "fat", "sat_fat", "trans", "chol", "pro", "fiber"];
function rangeIssues(values) {
  const out = [];
  // 사용자가 '정상'으로 확인해 준 값이 쌓이면 범위가 넓어진다(진화 엔진).
  const ranges = (window.RamenEvolution && window.RamenEvolution.ranges()) || RANGE;
  for (const [key, [lo, hi]] of Object.entries(ranges)) {
    const v = values[key];
    if (v == null || v === "") continue;
    if (Number(v) < lo || Number(v) > hi) out.push(t("{label} {v} (정상 {lo}~{hi})", { label: key === "kcal" ? t("열량") : t("나트륨"), v: Math.round(v), lo, hi }));
  }
  return out;
}
// 검증 스크립트가 남긴 issues 코드 → 사람이 읽는 말 (열량/나트륨 없음은 아래에서 따로 붙인다)
const VSRC_TEXT = { curated: "수록 제품 · 점검 통과", "off-check": "해외DB 값 · 점검 통과", "off-live": "오픈푸드DB 재확인 · 점검 통과", user: "내 기기 검증 완료 · 외부 데이터가 덮어쓰지 않음", ai: "AI 추정치 (실제 조리법·양에 따라 다를 수 있음)", "user-ai": "AI 추정치를 내가 수정한 값 (실제 조리법·양에 따라 다를 수 있음)" };
// 면·라면류가 아니면 '봉지라면' 대신 식품군 이름을 보인다
const formOrGroup = (rep) => { const K = window.RamenCategories, g = K ? K.of(findItem(rep.name) || rep) : "ramen"; return g === "ramen" ? tv(rep.form) : t(K.LABEL[g]); };
const isAiEst = (it) => !!(it && (it.vsrc === "ai" || it.vsrc === "user-ai"));   // 사진만 보고 추정한 값: 검증 완료로 올리지 않고, 공용 DB 기여에도 넣지 않는다
const isMine = (it) => !!(it && it.custom && it.verified === true && it.vsrc === "user");   // 내가 포장지로 확인·저장한 최상위 등급
const ISSUE_TEXT = {
  basis100: "100g 기준 값 (1개 무게를 몰라 환산 못함)", kcal_low: "열량이 낮음 (200kcal 미만)", kcal_high: "열량이 높음 (800kcal 초과)",
  na_low: "나트륨이 낮음 (100mg 미만)", na_high: "나트륨이 높음 (3,500mg 초과)", macro_mismatch: "탄·단·지로 계산한 열량과 25% 이상 차이",
  sat_gt_fat: "포화지방이 지방보다 큼", sugar_gt_carbo: "당류가 탄수화물보다 큼", density: "무게 대비 열량이 비정상", weight: "내용량 확인 필요",
};
function mathIssues(v) {
  const S = window.RamenSources;
  if (!S || !S.checkNutrition) return [];
  const alcohol = v.cat === "alcohol" || (v.cat == null && v.custom !== true && window.RamenCategories && v.name && window.RamenCategories.of(v) === "alcohol");
  return S.checkNutrition(v, { alcohol }).issues;
}
const WET_SNACK = /젤리|제리|쁘띠첼|데르뜨|밀감|감귤|한라봉|망고|판나코타|타코야끼|떡볶이|돌체구스토|멘토스|구미|푸딩|곤약|양갱|무스|젤로|한천|크림|앙금|시럽|껌|무설탕|제로|저당|슈가프리|알룰로스|jelly|gummy|pudding|konjac|zero/i;   // 물이 많거나 당알코올이라 원래 낮은 것
/* 외부 자료의 단위 실수 바로잡기(100g당 값으로 판단, 내가 저장·확인한 값과 내장 DB 값은 건드리지 않는다)
   ① 열량을 kJ 로 적음(탄·단·지 계산의 약 4.18배) → ÷4.184   ② kJ 가 아닌데 ÷4.184 를 한 번 더 함(약 1/4.18) → ×4.184
   ③ 나트륨 100g당 40,000mg 초과(소금 100%도 약 39,300mg) → mg 를 g 칸에 적은 것 → ÷1000 */
const LOWCAL = /무설탕|제로|저당|슈가프리|알룰로스|스테비아|에리스리톨|자일리톨|말티톨|당알코올|씨드니처|zero|sugar.?free|no sugar|diet|light|lite|keto|allulose|erythritol|xylitol|stevia|sans sucre|ohne zucker/i;
function unitFix(item) {
  const n = item.n100;
  if (!n || item.custom || item.confirmed || !item.fetched) return [];
  const fixes = [], c = n.carbo, p = n.pro, f = n.fat, k = n.kcal;
  const th = c != null && p != null && f != null ? 4 * c + 4 * p + 9 * f : null;
  let kf = 1;
  if (k != null && th >= 30 && c + p + f <= 105 && item.cat !== "alcohol" && !(Math.abs(k - th) <= th * 0.3)) {
    if (Math.abs(k / 4.184 - th) <= th * 0.15) kf = 1 / 4.184;
    // 반대 방향은 당알코올·알룰로스 제품(원래 열량이 낮음)과 헷갈리기 쉬워, 열량의 1/4 이상이 지방·단백질에서 나와야만 고친다
    else if (Math.abs(k * 4.184 - th) <= th * 0.15 && 9 * f + 4 * p >= th * 0.25 && item.cat !== "drink" && !LOWCAL.test(`${item.name} ${item.brand || ""}`)) kf = 4.184;
  }
  const nf = n.na != null && n.na > 40000 && n.na / 1000 <= 40000 ? 1 / 1000 : 1;
  if (kf === 1 && nf === 1) return [];
  item.n100 = Object.assign({}, n);
  if (kf !== 1) { item.n100.kcal = Math.round(k * kf); if (item.kcal != null) item.kcal = Math.round(item.kcal * kf); fixes.push(kf < 1 ? "열량을 kJ로 적은 값 → kcal로 환산" : "열량 단위 이중 환산 → 바로잡음"); }
  if (nf !== 1) { item.n100.na = Math.round(n.na * nf); if (item.na != null) item.na = Math.round(item.na * nf); fixes.push("나트륨 단위(g·mg) 오류 → 바로잡음"); }
  item.basis = [item.basis, ...fixes.map((x) => t(x))].filter(Boolean).join(" · ");
  return fixes;
}
// 내장 DB 제품 ↔ 식약처 공식 값 대조: 같은 제품이 식약처 자료에 있으면 1개 기준으로 맞춰 보여 주고, 10% 넘게 다르면 알린다
function officialHtml(src) {
  const o = src && !src.custom && !src.fetched && state.official ? state.official.get(src.name) : null;
  if (!o || !o.n100 || !src.weight) return "";
  const k = src.weight / 100, ok = o.n100.kcal != null ? Math.round(o.n100.kcal * k) : null, on = o.n100.na != null ? Math.round(o.n100.na * k) : null;
  const off = (a, b) => a != null && b != null && Math.abs(a - b) > Math.max(b * 0.1, 15);
  const bad = off(src.kcal, ok) || off(src.na, on);
  const d = o.lmt ? new Date(o.lmt * 1000) : null, date = d && !Number.isNaN(d.getTime()) ? `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, "0")}` : "";
  const line = t("식약처 공식 값({d}) · {w}g 기준: 열량 {k}kcal · 나트륨 {n}mg", { d: date, w: Math.round(src.weight), k: ok == null ? "-" : ok.toLocaleString("en-US"), n: on == null ? "-" : on.toLocaleString("en-US") });
  return `<div class="${bad ? "warnbox" : "tip"}" style="margin:8px 0 0">${bad ? `<b class="mathbad">${t("내장 DB 값과 식약처 공식 값이 다름 (포장지 확인 필요)")}</b><br>` : ""}${esc(line)}</div>`;
}
function auditItem(raw) {
  const item = Object.assign({}, raw);
  const fixed = unitFix(item);
  const reasons = [];
  let converted = false;
  const verified = !item.source && !item.custom;
  const audited = item.verified !== undefined;   // 전수 검증 스크립트를 거친 데이터는 환산이 이미 반영돼 있다
  const per100 = /\(100g당\)\s*$/.test(item.name);
  const wet = /우동|생면|냉면|숙면|쌀국수|면사리|볶음|야끼|udon|fresh|chilled|soba|wok|yakisoba|焼そば|cooked|ready/i.test(item.name);
  // 100g당 건면 값(300~550kcal)이 1개 무게(110g 이상)에 그대로 들어온 경우만 환산한다.
  // 100g 값(n100)에서 이미 환산해 온 제품(식약처·오픈푸드DB)은 다시 곱하지 않는다.
  if (!audited && !verified && !item.n100 && !per100 && !wet && item.weight >= 110 && item.kcal >= 300 && item.kcal <= 550 && item.kcal / item.weight < 3.2) {
    const k = item.weight / 100;
    for (const key of NUTRI_KEYS) if (item[key] != null) item[key] = key === "kcal" || key === "na" || key === "chol" ? Math.round(item[key] * k) : Math.round(item[key] * k * 10) / 10;
    converted = true;
  }
  if (item.verified === false && Array.isArray(item.issues)) {
    for (const code of item.issues) if (ISSUE_TEXT[code] && !reasons.includes(t(ISSUE_TEXT[code]))) reasons.push(t(ISSUE_TEXT[code]));
  }
  const other = !!item.mfds || (window.RamenCategories && window.RamenCategories.of(item) !== "ramen");   // 과자·죽·캔·주류에는 라면용 범위 점검을 쓰지 않는다
  if (!other) reasons.push(...rangeIssues(item));
  // 스프를 뺀 면만의 값이거나 조리 후 100g 값일 때 흔한 패턴: 즉석면은 보통 100g당 나트륨 800mg 이상.
  if (!other && !verified && item.na != null && item.weight && item.na / item.weight * 100 < 400 && !reasons.length) reasons.push(t("나트륨이 낮음(100g당 {n}mg · 스프 제외 값 의심)", { n: Math.round(item.na / item.weight * 100) }));
  // 내가 저장한 항목은 영양 균형(열량 계산값·포화지방·당류)도 점검한다. 확인 후 저장한 것(confirmed)은 다시 띄우지 않는다.
  if (!other && item.custom && !item.confirmed && window.RamenEvolution) {
    for (const a of window.RamenEvolution.anomalies(item, {})) if (a.code === "per100" && !reasons.includes(a.text)) reasons.push(a.text);
  }
  // 자동 검산(모든 출처): 탄4·단4·지9 열량, 당류>탄수화물, 포화지방>지방. 내가 확인하고 저장한 값(confirmed)은 다시 묻지 않는다.
  const math = item.confirmed ? [] : mathIssues(item).map((x) => x.text);
  reasons.push(...math);
  // 식약처 원본에는 1개(1회) 값을 100g 값으로 잘못 적은 과자·빵이 섞여 있다. 마른 식품인데 영양소 합이 100g 중 40g도 안 되면 값은 그대로 두고 경고만 한다.
  if (item.mfds && !item.confirmed && item.n100 && (item.cat === "snack" || item.cat === "bakery") && /^P10[13]/.test(item.code || "") && !WET_SNACK.test(item.name)) {
    const n = item.n100;
    if (n.kcal != null && n.kcal < 150 && n.carbo != null && n.pro != null && n.fat != null && n.carbo + n.pro + n.fat < 40) { const m = t("100g당 값이 지나치게 낮음(1개·1회 값일 수 있음)"); math.push(m); reasons.push(m); }
  }
  if (item.kcal == null) reasons.push(t("열량 정보 없음"));
  if (item.na == null && !other) reasons.push(t("나트륨 정보 없음"));
  Object.defineProperty(item, "_audit", { value: { converted, check: reasons.length > 0, reasons, math, fixed }, enumerable: false });
  return item;
}

const koCmp = new Intl.Collator("ko").compare;   // localeCompare 를 매번 부르는 것보다 훨씬 빠르다(제품이 1만 건을 넘을 수 있음)
// 식약처 항목은 수만 건이라 점검·정렬·짝 찾기 색인을 파일(또는 언어)이 바뀔 때만 새로 만든다. 저장할 때마다 다시 하면 휴대폰이 멈춘다.
// core = 기본 5만 건, found = 전체 자료에서 검색해 불러온 것(적어서 따로 계산한다)
const mfdsMemo = {};
const NO_ITEMS = [];
function mfdsReady(slot, src) {
  const lang = document.documentElement.lang, old = mfdsMemo[slot];
  if (old && old.src === src && old.lang === lang) return old;
  const list = src.map((it) => Object.assign(auditItem(it), { _bc: it.barcode || "", _img: it.image || "" })).sort((a, b) => koCmp(a.name, b.name));
  const off = new Set();
  return (mfdsMemo[slot] = { src, lang, list, off, codes: new Set(src.map((i) => i.code)), twin: window.RamenPacks.twinIndex(list, (i) => off.has(i)) });
}
/* 먹는샘물(생수): 식약처 영양성분 DB에는 먹는샘물이 없어 사진·이름으로 찾을 수 없었다. 국내에서 흔한 생수를 용량별로 넣어 둔다.
   열량·당·지방·단백질은 0. 나트륨은 L당 수 mg 수준이라 표시 기준(5mg 미만은 0)대로 0으로 두고, 무기물은 라벨을 보라고 적는다.
   내 제품·내장 DB·다른 DB에 같은 이름이 있으면 그쪽을 남긴다(rebuildItems). */
const WATER = [
  ["제주삼다수", "제주특별자치도개발공사", [330, 500, 1000, 2000]],
  ["백산수", "농심", [330, 500, 1000, 2000]],
  ["아이시스 8.0", "롯데칠성음료", [300, 500, 1000, 2000]],
  ["아이시스 평화공원 산림수", "롯데칠성음료", [500, 2000]],
  ["강원 평창수", "해태htb", [500, 2000]],
  ["석수", "하이트진로음료", [500, 2000]],
  ["퓨리스", "하이트진로음료", [500, 2000]],
  ["풀무원샘물", "풀무원", [500, 2000]],
  ["동원샘물", "동원F&B", [500, 2000]],
  ["스파클 생수", "스파클(주)", [500, 2000]],
  ["몽베스트 생수", "몽베스트(주)", [500, 2000]],
  ["휘오순수", "코카콜라음료", [500, 2000]],
  ["에비앙", "다논", [330, 500, 1500]],
  ["볼빅", "다논", [500, 1500]],
  ["피지워터", "FIJI Water", [500, 1000]],
  ["먹는샘물", "", [330, 500, 1000, 2000]],   // 브랜드를 못 읽었거나 목록에 없는 생수
];
const WATER_NOTE = "먹는샘물 · 열량·당류·지방 0 · 나트륨은 L당 수 mg(표시 기준상 0) · 무기물 함량은 라벨 참고";
let waterMemo = null;
function waterItems() {
  if (waterMemo) return waterMemo;
  const z = { kcal: 0, na: 0, carbo: 0, sugar: 0, fat: 0, sat_fat: 0, trans: 0, chol: 0, pro: 0 };
  return (waterMemo = WATER.flatMap(([n, brand, sizes]) => sizes.map((ml) => Object.assign({ name: `${n} (${ml}ml)`, brand, country: "한국", cat: "drink", water: true, weight: ml, unit: "ml", pack_g: ml, serving_g: ml, note: WATER_NOTE, vsrc: "water-rule" }, z))));
}
// 흔한 음식(data/dishes_kr.json, tools/build_dishes.py): 포장 없는 요리 사진은 글자·바코드가 없어 기기 안에서 알아볼 수 없다.
// 사진에서 못 찾으면 '음식 고르기'에서 한 번에 고르고, 고른 사진은 학습 사진으로 기억한다(다음엔 후보로). 값은 식약처 음식 자료 중간값(1인분 무게는 흔한 양).
const DISH_GROUPS = [["soup", "국·찌개"], ["rice", "밥·김밥"], ["main", "고기·반찬"], ["noodle", "면 요리"], ["snack", "분식·간식"]];
const DISH_NOTE = "식약처 음식 자료 중간값 · 1인분 무게는 흔한 양(추정)";
const DISH_NOTE_RECIPE = "흔한 조리법 기준 대략값 · 1인분 무게는 흔한 양(추정)";   // 식약처 자료에 원료(마른 면·떡)만 있는 음식(dishN 0)
const DISH_BROTH = new Set(["짬뽕", "물냉면", "잔치국수", "우동", "콩국수"]);   // 국·찌개 칸 말고도 국물이 있는 음식
// 음식(요리) 조언: 라면용 '면을 줄이고 국물·소스를 남기면' 문장 대신 1인분·국물 기준으로 말한다
function dishBrief(src, report, limit, today) {
  const na = report.values.na || 0, total = today + na, pct = Math.round((total / limit) * 100);
  const out = [{ level: total <= limit ? "ok" : total <= limit * 1.2 ? "warn" : "bad", text: t("이 음식까지 먹으면 오늘 나트륨 {pct}% ({total}/{limit}mg).", { pct, total: Math.round(total).toLocaleString(), limit: limit.toLocaleString() }) }];
  if (src.dishBroth) out.push({ level: "warn", text: t("국·찌개는 나트륨이 국물에 많이 있습니다. 건더기 위주로 먹고 국물을 남기면 줄어듭니다.") });
  else if (total > limit) { const half = today + na / 2; out.push({ level: "warn", text: t("반만 먹으면 오늘 {pct}% ({total}/{limit}mg).", { pct: Math.round((half / limit) * 100), total: Math.round(half).toLocaleString(), limit: limit.toLocaleString() }) }); }
  return out;
}
let dishRaw = null, dishMemo = null;
function dishItems() {
  if (dishMemo) return dishMemo;
  if (!dishRaw || !Array.isArray(dishRaw.items)) return [];
  return (dishMemo = dishRaw.items.map(([n, en, g, group, cnt, kcal, na, carbo, sugar, fat, sat, pro]) => {
    const x = (v) => (v == null ? null : Math.round((v * g) / 10) / 10);
    return { name: `${n} (1인분)`, name_en: `${en} (1 serving)`, dishName: n, brand: "", country: "한국", cat: "dish", dish: true, dishGroup: group, dishBroth: group === "soup" || DISH_BROTH.has(n), dishN: cnt,
      weight: g, unit: "g", pack_g: g, serving_g: g, kcal: Math.round((kcal * g) / 100), na: Math.round((na * g) / 100), carbo: x(carbo), sugar: x(sugar), fat: x(fat), sat_fat: x(sat), pro: x(pro),
      note: cnt ? DISH_NOTE : DISH_NOTE_RECIPE, vsrc: "dish" };
  }));
}
async function loadDishes() {
  try {
    const res = await fetch("data/dishes_kr.json");
    if (!res.ok) return;
    dishRaw = await res.json(); dishMemo = null;
    rebuildItems();
  } catch (_) { /* 음식 목록이 없어도 앱은 그대로 */ }
}
// 주류(data/alcohol.json): 술은 영양표시 의무가 없어 식약처 영양 DB에 거의 없다. 국내 주요 술(라벨 대표값)과 오픈푸드DB의 술을 도수·용량으로 넣는다.
const ALC_NA = { beer: 4, makgeolli: 5, cheongju: 2, liqueur: 2, wine: 1, sake: 2, other: 3 };   // 100ml당 나트륨(대략, 소주·증류주는 0)
let alcRaw = null, alcMemo = null, alcMore = null, alcMoreP = null;
const ALC_EST = "도수는 종류별 평균값(추정)입니다. 라벨의 도수·용량으로 고쳐 주세요.";
const ALC_EST_VOL = "용량은 흔한 크기(추정)입니다. 라벨과 다르면 용량을 고쳐 주세요.";
function alcoholItems() {
  if (alcMemo) return alcMemo;
  if (!alcRaw || !Array.isArray(alcRaw.items)) return [];
  return (alcMemo = alcRaw.items.concat(alcMore || []).map(([name, brand, country, abv, vol, kcal, kind, src, barcode, note, alias]) => ({
    name, brand, country, cat: "alcohol", alc: true, alcSrc: src, alcAlias: alias || "", abv, vol, weight: vol, unit: "ml", pack_g: vol, serving_g: vol, barcode: barcode || "",
    kcal, na: Math.round(((ALC_NA[kind] || 0) * vol) / 100), sugar: null, carbo: null, fat: null, sat_fat: null, pro: null, vsrc: "alcohol",
    alcNote: src === "est" ? (!note || /추정: 도수/.test(note) ? ALC_EST : ALC_EST_VOL) : src === "kr" ? (note && /기사|표기/.test(note) ? "도수는 최근 기사·판매 표기 기준입니다. 라벨과 다르면 위 도수·용량을 고쳐 주세요." : "도수는 라벨 대표값입니다. 라벨과 다르면 위 도수·용량을 고쳐 주세요.") : "오픈푸드DB에 등록된 도수·용량입니다.",
    alcKcalNote: src === "kr" ? "총 열량은 알코올 열량에 탄수화물 열량(종류별 대략값)을 더한 추정값입니다." : "",
  })));
}
async function loadAlcohol() {
  try {
    const res = await fetch("data/alcohol.json");
    if (!res.ok) return;
    alcRaw = await res.json(); alcMemo = null;
    rebuildItems();
    if (state.view === "list" && $("results")) renderList();
    // 주류 칩을 눌러 둘러볼 때도 해외 술이 다 보이게, 데이터 절약 모드가 아니면 잠시 뒤 나머지 목록도 받아 둔다(한 번 받으면 휴대폰에 보관)
    if (!(navigator.connection && navigator.connection.saveData)) setTimeout(loadAlcoholMore, 5000);
  } catch (_) { /* 주류 목록이 없어도 앱은 그대로 */ }
}
// 도수나 용량이 적혀 있지 않은 해외 술(data/alcohol_more.json, 약 3.7MB·전송은 압축되어 더 작음)은 앱을 켜고 잠시 뒤, 또는 처음 검색·바코드 때 한 번만 받는다
function loadAlcoholMore() {
  if (alcMoreP) return alcMoreP;
  return (alcMoreP = fetch("data/alcohol_more.json").then((res) => (res.ok ? res.json() : null)).then((data) => {
    if (!data || !Array.isArray(data.items)) return;
    alcMore = data.items; alcMemo = null;
    rebuildItems();
    if (state.view === "list" && $("results")) renderList();
  }).catch(() => { alcMoreP = null; }));
}
function rebuildItems() {
  const custom = loadJSON(STORE.custom, []);
  const names = new Set(custom.map((item) => item.name));
  // 외부(오픈푸드DB) 데이터 거름망: ① 열량·나트륨·당류·단백질이 모두 빈 껍데기 제외 ② 내장·내 제품과 바코드/이름이 겹치면 제외(덮어쓰지 않음)
  // ③ 같은 바코드가 여러 번이면 정보 완성도가 높고, 같으면 원본 수정 시각이 최신인 하나만 남김
  const ownCodes = new Set([...state.base.items, ...custom].map((i) => bcKey(i.barcode)).filter(Boolean));   // 12·13자리 표기 차이도 같은 제품으로 본다
  const baseNames = new Set(state.base.items.map((b) => b.name));
  const best = new Map(), noCode = [];
  const comp = (i) => (i.complete != null ? i.complete : [i.kcal, i.na, i.sugar, i.fat, i.pro].filter((v) => v != null).length);
  const packItems = Object.values(state.packs || {}).flat();   // 나라별 데이터 팩(선택한 나라) — 내장·내 제품과 겹치면 아래에서 버려진다
  const usedNames = new Set();
  // 데이터 팩의 라면은 내장 1,224개 DB와 같은 제품일 수 있다(예: 'Shin Ramyun (신라면)' ↔ '농심 신라면 (120g)'). 내장·내 제품의 이름에 한글 이름 조각이 들어 있으면 팩 쪽을 버려 내장 DB가 항상 이긴다.
  const nz = (s) => String(s || "").toLowerCase().replace(/\(?\d+(?:\.\d+)?\s*(?:g|ml)\)?/g, "").replace(/[^0-9a-z가-힣]/g, "");
  const ownBlob = packItems.length ? `|${[...state.base.items, ...custom].map((i) => nz(i.name)).join("|")}|` : "";
  const ramenTwin = (item) => item.pack && item.cat === "ramen" && String(item.name).split(/[()]/).concat(item.name).map(nz).some((tk) => tk.length >= 3 && /[가-힣]/.test(tk) && ownBlob.includes(tk));
  // 식약처 공식 DB(3순위): 내 제품·내장 1,224개와 같은 제품은 버리고, 오픈푸드DB(4·5순위)에 같은 제품이 있으면 그쪽을 버리되 바코드·사진만 물려받는다(식약처 자료에는 바코드가 없다)
  const Pk = window.RamenPacks, mfds = [], official = state.official = new Map();
  let mfdsTwin = null;
  if (Pk && Pk.twinIndex && ((state.mfds || []).length || (state.mfdsFound || []).length)) {
    const ownTwin = Pk.twinIndex([...custom, ...state.base.items]);
    const M = mfdsReady("core", state.mfds || NO_ITEMS), F = mfdsReady("found", state.mfdsFound || NO_ITEMS);
    for (const X of [M, F]) { X.off.clear(); for (const it of X.list) {
      it.barcode = it._bc; it.image = it._img; delete it.bc_from;   // 지난번에 물려받은 바코드·사진은 아래에서 다시 정한다
      let tw = null;
      if (!names.has(it.name) && !baseNames.has(it.name) && !(it.barcode && ownCodes.has(bcKey(it.barcode))) && !(X === F && (M.codes.has(it.code) || usedNames.has(it.name))) && !(tw = ownTwin(it))) { mfds.push(it); usedNames.add(it.name); }
      else X.off.add(it);
      // 내장 DB 제품과 같은 제품(용량까지 같은 것)의 식약처 값: 화면에서 나란히 대조한다(가장 최근 자료)
      if (tw && !tw.custom && !tw.fetched && tw.weight && Math.abs((it.pack_g || it.weight) - tw.weight) <= Math.max(1, tw.weight * 0.02) && (!official.has(tw.name) || (it.lmt || 0) > (official.get(tw.name).lmt || 0))) official.set(tw.name, it);
    } }
    if (F.list.length) mfds.sort((a, b) => koCmp(a.name, b.name));
    mfdsTwin = (item) => M.twin(item) || F.twin(item);
  }
  state.mfdsTwin = mfdsTwin;
  for (const item of [...packItems, ...(state.fetched || [])]) {
    if (names.has(item.name) || baseNames.has(item.name) || (item.pack && item.cat === "ramen" && ramenTwin(item))) continue;
    if (item.kcal == null && item.na == null && item.sugar == null && item.pro == null) continue;
    const code = bcKey(item.barcode);
    if (mfdsTwin && item.country === "한국" && !(code && ownCodes.has(code))) {
      const tw = mfdsTwin(item);
      if (tw) { if (!tw.barcode && code) { tw.barcode = item.barcode; tw.bc_from = "off"; } if (!tw.image && item.image) tw.image = item.image; continue; }
    }
    if (!code) { noCode.push(item); continue; }
    if (ownCodes.has(code)) continue;
    const ex = best.get(code);
    // 같은 바코드: 데이터 팩(4순위)이 실시간 API 캐시(5순위)보다 앞서고, 같은 순위끼리는 완성도 → 최신 수정 시각 순
    const rk = (i) => (i.pack ? 1 : 0);
    if (!ex || rk(item) > rk(ex) || (rk(item) === rk(ex) && (comp(item) > comp(ex) || (comp(item) === comp(ex) && (item.lmt || 0) > (ex.lmt || 0))))) best.set(code, item);
  }
  const water = waterItems().filter((i) => !names.has(i.name) && !baseNames.has(i.name) && !usedNames.has(i.name));   // 생수(식약처 DB에 없음)
  for (const i of water) usedNames.add(i.name);
  const dishes = dishItems().filter((i) => !names.has(i.name) && !usedNames.has(i.name));   // 흔한 음식(포장 없는 요리)
  for (const i of dishes) usedNames.add(i.name);
  const alc = alcoholItems().filter((i) => !names.has(i.name) && !baseNames.has(i.name) && !usedNames.has(i.name) && !(i.barcode && ownCodes.has(bcKey(i.barcode))));   // 주류(식약처 DB에 거의 없음)
  const alcBc = new Set();   // 같은 바코드의 오픈푸드DB 항목보다 도수·용량이 있는 주류 항목을 쓴다
  for (const i of alc) { usedNames.add(i.name); if (i.barcode) alcBc.add(bcKey(i.barcode)); }
  const fetched = [...best.values(), ...noCode].filter((i) => (usedNames.has(i.name) ? false : (usedNames.add(i.name), true)));   // 같은 이름은 하나만(식사 기록이 이름으로 찾으므로)
  state.items = [...state.base.items.filter((item) => !names.has(item.name)), ...custom, ...water, ...dishes, ...alc, ...(alcBc.size ? fetched.filter((i) => !(i.barcode && alcBc.has(bcKey(i.barcode)))) : fetched)].map(auditItem);
  const order = state.base.countries;
  const byCountryName = (a, b) => {
    const ca = order.indexOf(a.country) < 0 ? 99 : order.indexOf(a.country);
    const cb = order.indexOf(b.country) < 0 ? 99 : order.indexOf(b.country);
    return ca - cb || koCmp(a.name, b.name);
  };
  state.items.sort(byCountryName);
  if (mfds.length) {   // 식약처 목록은 이미 이름순(모두 한국)이라 두 줄을 차례로 합치기만 한다
    const rest = state.items, all = [];
    let i = 0, j = 0;
    while (i < rest.length && j < mfds.length) all.push(byCountryName(rest[i], mfds[j]) <= 0 ? rest[i++] : mfds[j++]);
    while (i < rest.length) all.push(rest[i++]);
    while (j < mfds.length) all.push(mfds[j++]);
    state.items = all;
  }
  const present = new Set(state.items.map((item) => item.country));
  // 국가 드롭다운: 주요 세계 국가를 항상 보여 주고(데이터가 없으면 선택 즉시 자동 수급), 그 밖에 내장 DB에만 있는 나라는 뒤에 붙인다.
  const MAIN = window.RamenWorld ? window.RamenWorld.COUNTRIES : ["한국", "일본", "미국", "베트남", "태국", "중국", "프랑스", "독일", "영국"];
  const listed = [...MAIN, ...order.filter((country) => present.has(country) && !MAIN.includes(country))];
  // 그 밖에 주류 목록 등에만 있는 나라(스위스·폴란드 등)도 제품이 많은 순으로 뒤에 붙인다
  const extra = new Map();
  for (const item of state.items) if (item.country && !listed.includes(item.country) && item.country !== "전체") extra.set(item.country, (extra.get(item.country) || 0) + 1);
  state.countries = [...listed, ...[...extra].filter(([, n]) => n >= 5).sort((a, b) => b[1] - a[1]).map(([c]) => c)];
  if (state.cat !== "all" && window.RamenCategories && !window.RamenCategories.present(state.items).some(([c]) => c === state.cat)) { state.cat = "all"; state.sub = "전체"; }   // 사라진 식품군 칩에 머물지 않게
}

/* ---------- 공통 ---------- */
function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
}
function toast(text) {
  const node = $("toast");
  node.hidden = false;
  node.textContent = text;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { node.hidden = true; }, 2600);
}
function levelClass(level) { return `lv-${level || "양호"}`; }
function hitsAllergy(item) {
  const mine = new Set(state.profile.allergies || []);
  return N.tags(item).filter((name) => mine.has(name));
}

/* ---------- 탭 · 머리 ---------- */
function renderNav() {
  const current = state.view === "detail" ? (state.prev || "list") : state.view;
  $("tabbar").innerHTML = window.RamenUI.navHtml(current);
  window.RamenUI.bindNav($("tabbar"));
}

/* 라이트(기본) ↔ 다크. index.html 이 첫 그리기 전에 저장값을 적용한다. */
const THEME_KEY = "ramen-theme";
function themeButton() { return window.RamenUI.menuButton(); }   // 언어·테마 버튼은 우측 ≡ 메뉴 안으로
function bindTopButtons() { window.RamenUI.bindMenu(); }
// 언어를 바꾸면 검증 사유 같은 파생 문구도 다시 만들고 지금 화면을 다시 그린다.
function toggleLang() {
  I.setLang(I.lang === "ko" ? "en" : "ko");
  if (state.base) rebuildItems();
  if (state.view === "detail" && state.report) {
    const top = $("main").scrollTop;
    openProduct(state.report.name, state.photoNote);
    $("main").scrollTop = top;
  } else render();
}
function toggleTheme() {
  const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = next;
  localStorage.setItem(THEME_KEY, next);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = next === "dark" ? "#14181c" : "#ffffff";
  renderTop();
}

// 끊겼을 때만 상단에 조용히 한 줄. 내장 DB 와 내 기록은 그대로 쓴다.
function paintOffline() {
  const bar = $("offbar");
  if (!bar) return;
  bar.hidden = navigator.onLine !== false;
  bar.textContent = bar.hidden ? "" : t("오프라인 모드 · 기기 저장 DB 사용 중");
  if (state.view === "list" && $("results")) renderResults();   // 결과 위 안내 줄도 함께 바꾼다
}
window.addEventListener("online", paintOffline);
window.addEventListener("offline", paintOffline);

function renderTop() {
  paintOffline();
  if (state.view === "detail" && state.report) {
    $("top").innerHTML = `
      <div class="brand">
        <button class="back" id="back">${A.icon("back")}${t({ rank: "랭킹", diary: "식단", settings: "기준" }[state.prev] || "목록")}</button>
        <span class="top-right"><span class="badge">${esc(tv(state.report.country))} · ${esc(formOrGroup(state.report))}</span>${themeButton()}</span>
      </div>`;
    $("back").onclick = () => { state.view = state.prev || "list"; render(); };
    bindTopButtons();
    return;
  }
  const p = state.profile;
  const ref = E.adjustedRef(p.sex, p.age, p.condition);
  const titles = { list: t("식단스캔"), rank: t("랭킹"), camera: t("스캔"), diary: t("식단"), settings: t("내 기준") };
  const badge = state.view === "camera"
    ? `<span class="badge ok">${t("API 0원")}</span>`
    : `<span class="badge">${esc(tv(p.sex))} · ${esc(tv(p.age.split(" ")[0]))}${p.condition !== "없음" ? ` · ${esc(tv(p.condition))}` : ""} · Na ${ref.na.toLocaleString((window.RamenRegion ? window.RamenRegion.numLocale() : "en-US"))}</span>`;
  $("top").innerHTML = `<div class="brand"><h1>${state.view === "list" ? `<i class="logo">${window.RamenUI.ic("scan")}</i>` : ""}${titles[state.view] || titles.list}</h1><span class="top-right">${badge}${themeButton()}</span></div>`;
  bindTopButtons();
}

/* ---------- 목록: 조회 도구형 ---------- */
const SORTS = [["na", "나트륨순"], ["kcal", "열량순"], ["name", "이름순"], ["score", "점수순"], ["mine", "내 별점순"], ["again", "재구매만"]];  // 라벨은 t() 로 표시

/* ---------- 모든 푸드: 식품군 자동 분류 · 동적 칩 · 오픈푸드DB 자동 연동 ---------- */
const isAll = () => state.cat === "all";
const ramenView = () => state.cat === "all" || state.cat === "ramen";   // 기본 열(열량·나트륨)·기본 요약을 쓰는 뷰
const listRule = () => (window.RamenCategories && (window.RamenCategories.LIST[state.cat] || window.RamenCategories.LIST.other)) || null;
const SORTS_ALL = [["na", "나트륨순"], ["kcal", "열량순"], ["sugar", "당류순"], ["name", "이름순"], ["score", "점수순"]];
const sortList = () => (isAll() ? SORTS_ALL : listRule().sorts).concat([["mine", "내 별점순"], ["again", "재구매만"]]);
const defaultSort = () => (isAll() ? "na" : listRule().sorts[0][0]);
// '저당·저염' 탭: 제품의 식품군에 맞는 기준(당류 중심 식품은 당류, 주류는 도수, 나머지는 나트륨)
function lowTest(item) {
  const c = window.RamenCategories ? window.RamenCategories.of(item) : "ramen";
  if (c === "alcohol") return item.abv != null && item.abv <= 5;
  if (["snack", "bakery", "drink", "dairy"].includes(c)) return item.sugar != null && item.sugar <= 5;
  return item.na != null && item.na <= (state.refNa || 2000) * 0.35;
}
const METRIC = { sugar: ["당류", "g"], kcal: ["열량", "kcal"], na: ["나트륨", "mg"], abv: ["도수", "%"], vol: ["용량", "ml"] };
function fmtMetric(item, key) {
  const v = item[key];
  return v == null ? `-<small>${METRIC[key][1]}</small>` : `${(Math.round(v * 10) / 10).toLocaleString((window.RamenRegion ? window.RamenRegion.numLocale() : "en-US"))}<small>${METRIC[key][1]}</small>`;
}
// 식품군 목록 행의 세 번째 칸(하루 기준 대비 %)
function rowPct(item) {
  const C2 = window.RamenCategories, c = C2.of(item);
  if (["snack", "bakery", "drink", "dairy"].includes(c)) return item.sugar == null ? null : Math.round((item.sugar / 50) * 100);
  if (c === "alcohol") { const al = C2.alcohol(item.vol, item.abv); return al ? Math.round((al.g / 20) * 100) : null; }
  return item.na == null ? null : Math.round((item.na / (state.refNa || 2000)) * 100);
}
// 요약 줄: 지금 목록의 성격에 맞는 평균(모두=열량·나트륨, 식품군별 핵심 지표)
function catSummaryHtml(items, keys) {
  const nf = (n) => n.toLocaleString((window.RamenRegion ? window.RamenRegion.numLocale() : "en-US"));
  const avg = (key) => { const v = items.filter((i) => i[key] != null).map((i) => i[key]); return v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 10) / 10 : 0; };
  const one = (key) => key === "count" ? `<span>${t("등록 <b>{n}</b>건", { n: nf(items.length) })}</span>`
    : key === "sugar" ? `<span>${t("평균 당류 <b>{n}</b>g", { n: nf(avg("sugar")) })}</span>`
    : key === "kcal" ? `<span>${t("평균 열량 <b>{n}</b>kcal", { n: nf(avg("kcal")) })}</span>`
    : key === "na" ? `<span>${t("평균 나트륨 <b>{n}</b>mg", { n: nf(avg("na")) })}</span>`
    : `<span>${t("평균 도수 <b>{n}</b>%", { n: nf(avg("abv")) })}</span>`;
  return (keys || listRule().sum).map(one).join("");
}
// 칩: 지금 기기에 있는 제품 안에 실제로 있는 식품군만 만든다(0개 탭 없음)
function groupsPresent() {
  const list = state.country === "전체" ? state.items : state.items.filter((i) => i.country === state.country);   // 칩 건수는 지금 고른 나라 기준으로 센다
  return window.RamenCategories ? window.RamenCategories.present(list) : [["ramen", list.length]];
}
const offCountry = () => {
  const home = (Region && Region.homeCountry()) || "한국";
  const c = state.country === "전체" ? home : state.country;
  return window.RamenCategories.COUNTRY_TAG[c] ? c : "한국";
};
const nextGroup = () => {   // '더 불러오기'가 받을 식품군: 식품군 칩을 보고 있으면 그것, 아니면 가장 적게 받은 식품군
  const C2 = window.RamenCategories, country = offCountry();
  if (C2.BROWSE.includes(state.cat)) return state.cat;
  const pages = (g) => ((state.offMeta || {})[`${g}|${country}`] || { page: 0 }).page;
  return C2.BROWSE.slice().sort((x, y) => pages(x) - pages(y))[0];
};
const offQuery = () => { const q = state.query.trim(); return q.length >= 2 ? q : ""; };
// 목록 위의 작은 바: 어디서 받았는지 + 더 불러오기 / 새로고침 (+ 검색어가 있으면 오픈푸드DB에서 찾기)
function offBar() {
  if (!window.RamenCategories) return "";
  const busy = !!state.offBusy, q = offQuery();
  if (navigator.onLine === false) return `<div class="off-bar"><span class="sub">${t("오프라인 모드 · 기기 저장 DB 사용 중")}</span></div>`;   // 오프라인: 안내만, 외부 호출 없음
  const qmeta = q ? (state.offMeta || {})[`q|${offCountry()}|${q.toLowerCase()}`] : null;
  return `<div class="off-bar"><span class="sub">${busy ? t("불러오는 중…") : t("오픈푸드DB · {c} · {n}개 보관", { c: tv(offCountry()), n: (state.fetched || []).length.toLocaleString("en-US") })}</span>
    <span>${q ? `<button type="button" class="linkbtn" id="off-find" ${busy ? "disabled" : ""}>${t(qmeta ? "‘{q}’ 더 찾기" : "‘{q}’ 오픈푸드DB에서 찾기", { q: q.length > 8 ? `${q.slice(0, 8)}…` : q })}</button> ` : ""}<button type="button" class="linkbtn" id="off-more" ${busy ? "disabled" : ""}>${t("더 불러오기")}</button> <button type="button" class="linkbtn" id="off-refresh" ${busy ? "disabled" : ""}>${t("새로고침")}</button></span></div>`;
}
let lastOff = 0;
function mergeFetched(list) {
  state.fetched = [...(state.fetched || []), ...list];
  rebuildItems();
  if (state.view === "list" && $("catchips")) $("catchips").innerHTML = catChips();
}
// 식품군(또는 순환) 불러오기: 식품군 칩을 보고 있으면 그 식품군을 깊게(최대 60개), '모든 푸드'에서는 주요 식품군 8개를 돌아가며 고르게 받는다.
// 식품군+국가별 기록(offMeta)을 남겨 다음에는 쪽수를 이어서 받고, 받은 것은 네트워크 없이 바로 열린다.
async function loadFromOFF(opts) {
  opts = opts || {};
  const C2 = window.RamenCategories;
  if (state.offBusy) return;   // 같은 요청 중복 방지
  if (navigator.onLine === false) return;   // 오프라인: 외부 호출 없이 저장된 DB 로만 동작
  if (!opts.auto && Date.now() - lastOff < 5000) { toast(t("잠시 뒤에 다시 눌러 주세요.")); return; }   // 무료 호출 제한(분당 10회) 보호
  const country = offCountry();
  const groups = C2.BROWSE.includes(state.cat) ? [state.cat] : C2.BROWSE.slice();
  const deep = groups.length === 1;
  state.offMeta = state.offMeta || {};
  lastOff = Date.now();
  let total = 0, busyCount = 0;
  for (const group of groups) {
    if (navigator.onLine === false || busyCount >= 2) break;   // 서버가 계속 바쁘면 남은 식품군은 다음에
    const key = `${group}|${country}`, meta = state.offMeta[key];
    const page = opts.refresh ? 1 : (meta ? meta.page + 1 : 1);
    state.offBusy = group;
    if (state.view === "list" && $("results")) renderResults();
    try {
      const list = await window.RamenSources.searchOFFCategory(group, country, page, state.items.map((i) => i.name), null, deep ? { max: 60, reqs: 3, size: 60 } : { max: 25, reqs: 2, size: 50 });
      if (!list.length && list.failed) { busyCount += 1; continue; }   // 기록하지 않아 다시 시도할 수 있다
      const next = { key, page: opts.refresh ? Math.max(1, (meta && meta.page) || 1) : page, n: ((meta && meta.n) || 0) + list.length };
      state.offMeta[key] = next;
      await C2.listPut(next);
      if (list.length) { await C2.itemsPut(list); mergeFetched(list); total += list.length; }
    } catch (error) { busyCount += 1; }
  }
  state.offBusy = "";
  if (total) toast(t("{n}개를 불러와 기기에 저장했습니다.", { n: total }));
  else if (busyCount) toast(t("오픈푸드DB 서버가 바쁩니다. 잠시 뒤 다시 눌러 주세요."));
  else toast(t("이 국가의 제품이 아직 오픈푸드DB에 많지 않습니다. 사진·바코드로 직접 등록해 보세요."));
  if (state.view === "list" && $("results")) renderResults();
}
// 검색어/바코드: 로컬 결과가 부족하면 오픈푸드DB 이름 검색(또는 바코드 조회)으로 보강한다.
async function searchOFFQuery(opts) {
  opts = opts || {};
  const C2 = window.RamenCategories, q = offQuery();
  if (!q || state.offBusy || navigator.onLine === false) return;
  if (!opts.auto && Date.now() - lastOff < 5000) { toast(t("잠시 뒤에 다시 눌러 주세요.")); return; }
  const country = offCountry(), key = `q|${country}|${q.toLowerCase()}`;
  state.offMeta = state.offMeta || {};
  const meta = state.offMeta[key];
  const page = meta ? meta.page + 1 : 1;
  state.offBusy = "q";
  lastOff = Date.now();
  if (state.view === "list" && $("results")) renderResults();
  let added = [];
  try {
    const known = state.items.map((i) => i.name);
    added = /^\d{8,14}$/.test(q)
      ? await window.RamenSources.lookupItemByBarcode(q, country, known)
      : await window.RamenSources.searchOFFText(q, country, page, known);
    if (!added.length && added.failed) toast(t("오픈푸드DB 서버가 바쁩니다. 잠시 뒤 다시 눌러 주세요."));
    else {
      const next = { key, page, n: ((meta && meta.n) || 0) + added.length, names: [...new Set([...((meta && meta.names) || []), ...added.map((i) => i.name)])].slice(-200) };   // 이 검색어로 찾은 제품(이름이 달라도 이 검색에서는 보이게)
      state.offMeta[key] = next;
      await C2.listPut(next);
      if (added.length) { await C2.itemsPut(added); mergeFetched(added); toast(t("{n}개를 불러와 기기에 저장했습니다.", { n: added.length })); }
      else if (!opts.auto) toast(t("오픈푸드DB에서도 찾지 못했습니다. 사진·바코드로 직접 등록해 보세요."));
    }
  } catch (error) {
    if (!opts.auto) toast(error.message || t("오픈푸드DB에 연결하지 못했습니다. 잠시 뒤 다시 시도해 주세요."));
  }
  state.offBusy = "";
  if (state.view !== "list" || !$("results")) return;
  // 새 결과가 지금 보는 식품군 칩에 하나도 없으면 전체로 돌아가 보이게 한다(입력 중이던 글자·커서는 유지)
  if (added.length && state.cat !== "all" && !added.some((i) => C2.of(i) === state.cat)) {
    state.cat = "all"; state.sub = "전체"; state.sort = defaultSort();
    const pos = $("q") ? $("q").selectionStart : null;
    renderList();
    if ($("q")) { $("q").focus(); if (pos != null) $("q").setSelectionRange(pos, pos); }
  } else renderResults();
}
let searchTimer = null;
// 입력을 멈추고 0.9초 뒤: 이 검색어를 이 국가에서 받은 적이 없고 로컬 결과가 3개 미만이면 자동으로 1회 조회한다(오프라인이면 건너뜀).
function maybeSearchOFF() {
  const q = offQuery();
  if (!q || !window.RamenCategories || state.offBusy || navigator.onLine === false) return;
  if ((state.offMeta || {})[`q|${offCountry()}|${q.toLowerCase()}`]) return;
  const ql = q.toLowerCase();
  const hit = wordHit(ql), local = state.items.filter((item) => `${item.name} ${item.brand} ${item.name_ko || ""} ${item.brand_ko || ""} ${item.barcode || ""}`.toLowerCase().includes(ql) || hit(item)).length;
  if (local >= 3) return;
  searchOFFQuery({ auto: true });
}
/* 식약처 전체 자료 검색: 기본 5만 건에 없는 제품을 검색어로 찾아 필요한 만큼만 받고, 받은 제품은 기기에 저장한다(다음부터 오프라인에서도 열림). */
const FULL_PAGE = 30;
const mfdsQ = () => (window.RamenPacks && window.RamenPacks.fullNorm ? window.RamenPacks.fullNorm(state.query) : "");
const mfdsFullOn = () => mfdsQ().length >= 2 && !/^\d+$/.test(mfdsQ()) && (state.country === "전체" || state.country === "한국");
async function searchMfdsFull(more) {
  const P = window.RamenPacks, q = mfdsQ(), query = state.query.trim();
  if (!P || !P.fullSearch || !mfdsFullOn()) return;
  let m = state.mfdsFull;
  if (m && m.q === q && (m.busy || (m.ids && !more && !m.err))) return;
  if (!m || m.q !== q) m = state.mfdsFull = { q, ids: null, done: 0, names: new Set() };
  m.busy = true; m.err = false; m.first = !P.fullReady();
  const draw = () => { if (state.mfdsFull === m && mfdsQ() === q && state.view === "list" && $("results")) { const n = state.listShown; renderResults(); if (n > state.listShown) { state.listShown = n - PAGE; renderResults(true); } } };
  draw();
  try {
    if (!m.ids) m.ids = await P.fullSearch(query);
    const ids = m.ids.slice(m.done, m.done + FULL_PAGE);
    if (ids.length) {
      const have = new Map((state.mfdsFound || []).map((i) => [i.code, i]));
      const got = await P.fullItems(ids, new Set([...state.items, ...(state.mfds || []), ...(state.mfdsFound || [])].map((i) => i.name)), have);
      const now = new Set((state.mfdsFound || []).map((i) => i.code)), add = got.filter((i) => !now.has(i.code));   // 그사이 다른 검색이 먼저 넣었을 수 있다
      const upd = new Map(got.filter((i) => now.has(i.code) && have.get(i.code) !== i).map((i) => [i.code, i]));   // 예전에 받은 제품에 수입·판매 업체가 새로 붙은 것
      if (upd.size) state.mfdsFound = state.mfdsFound.map((i) => upd.get(i.code) || i);
      got.forEach((i) => m.names.add(i.name));
      m.done += ids.length;
      if (add.length || upd.size) {
        state.mfdsFound = [...(state.mfdsFound || []), ...add].slice(-P.FOUND_MAX);
        rebuildItems();
        P.foundPut(state.mfdsFound).catch(() => 0);
        if (state.view === "list" && $("catchips")) $("catchips").innerHTML = catChips();
      }
    }
  } catch (_) { m.err = true; }
  m.busy = false;
  draw();
}
function mfdsBar() {
  if (!mfdsFullOn()) return "";
  const m = state.mfdsFull && state.mfdsFull.q === mfdsQ() ? state.mfdsFull : null, n = (x) => x.toLocaleString("en-US");
  const text = !m ? "" : m.busy ? t(m.first ? "식약처 전체 자료에서 찾는 중… (첫 검색만 약 3MB)" : "식약처 전체 자료에서 찾는 중…") : m.err ? t("식약처 전체 자료를 받지 못했습니다.") : m.ids.length ? t("식약처 전체 자료 {n}건 중 {m}건 불러옴", { n: n(m.ids.length), m: n(m.done) }) : t("식약처 전체 자료에 더 없음");
  const label = !m ? t("식약처 전체 자료에서 찾기") : m.busy ? "" : m.err ? t("다시 시도") : m.done < m.ids.length ? t("더 불러오기") : "";
  return `<div class="off-bar"><span class="sub">${text}</span>${label ? `<button type="button" class="linkbtn" id="mfds-more">${label}</button>` : ""}</div>`;
}
// 세계 푸드 증분 동기화 연결: 내장 DB·내가 등록/보정한 제품은 바코드나 이름이 겹치면 외부 데이터가 건드리지 못한다.
function worldProtected(item) {
  const own = state.items.filter((i) => !i.fetched || i.custom);
  const code = bcKey(item.barcode);
  if (own.some((i) => i.name === item.name || (code && bcKey(i.barcode) === code))) return true;
  const link = loadJSON(STORE.barcodes, {})[String(item.barcode || "")];
  return !!(link && own.some((i) => i.name === link));
}
function worldMerge(added, updated) {
  const byCode = new Map(updated.map((u) => [String(u.barcode), u]));
  state.fetched = [...(state.fetched || []).map((f) => byCode.get(String(f.barcode)) || f), ...added];
  rebuildItems();
  bgRefresh();
}
// 백그라운드 수급 결과 반영: 칩은 바로, 결과 목록은 사용자가 맨 위에서 가만히 있을 때만 다시 그린다(스크롤·입력을 방해하지 않게).
function bgRefresh() {
  if (state.view !== "list") return;
  if ($("catchips")) $("catchips").innerHTML = catChips();
  const ae = document.activeElement, typing = ae && /^(INPUT|SELECT|TEXTAREA)$/.test(ae.tagName);
  if ($("results") && !typing && !state.offBusy && ($("main") ? $("main").scrollTop < 40 : true)) renderResults();
}
// 외부 데이터 자가 정화: 껍데기(영양값 모두 빈 것)와 같은 바코드의 낡은 쪽은 저장소에서도 지운다. 내장·직접 등록 제품은 건드리지 않는다.
async function cleanFetched() {
  const keepNames = new Set(state.items.filter((i) => i.fetched).map((i) => i.name));
  const ownCodes = new Set(state.items.filter((i) => !i.fetched || i.custom).map((i) => String(i.barcode || "")).filter(Boolean));
  // 식약처 제품에 바코드를 물려준 원본(bc_from)은 지우지 않는다. 지우면 바코드 연결이 끊긴다.
  const drop = (state.fetched || []).filter((f) => !keepNames.has(f.name) && (f.kcal == null && f.na == null && f.sugar == null && f.pro == null || (f.barcode && (ownCodes.has(String(f.barcode)) || state.items.some((i) => i.fetched && i.bc_from !== "off" && String(i.barcode) === String(f.barcode))))));
  if (!drop.length || !window.RamenCategories || !window.RamenCategories.itemsDelete) return;
  const gone = new Set(drop.map((f) => f.name));
  state.fetched = state.fetched.filter((f) => !gone.has(f.name));
  await window.RamenCategories.itemsDelete([...gone]);
}
// 나라별 데이터 팩: 나라를 고르면 그 나라 파일을 1회만 받아 저장하고 바로 목록에 합친다(이미 저장돼 있으면 내려받지 않음).
async function loadPack(country) {
  const P = window.RamenPacks;
  if (!P || !P.has(country) || (state.packs && state.packs[country])) return 0;
  const first = !state.packTried || !state.packTried[country];
  state.packTried = Object.assign(state.packTried || {}, { [country]: 1 });
  if (first) toast(t("{c} 푸드 데이터를 불러오는 중…", { c: tv(country) }));
  const r = await P.ensure(country);
  if (r.from === "err") { toast(t("{c} 데이터를 불러오지 못했습니다. 인터넷 연결을 확인해 주세요.", { c: tv(country) })); delete state.packTried[country]; return 0; }
  state.packs = Object.assign(state.packs || {}, { [country]: r.items });
  rebuildItems();
  if (state.view === "list" && $("results")) { if (state.country === country) renderList(); else if (state.country === "전체") bgRefresh(); }
  return r.items.length;
}
// 영속 엔진이 한 칸(나라×식품군)을 채울 때 쓰는 수집기. 쪽수는 식품군+국가 기록(offMeta)을 이어서 쓴다.
async function evoFill(country, group) {
  const C2 = window.RamenCategories, key = `${group}|${country}`;
  state.offMeta = state.offMeta || {};
  const meta = state.offMeta[key], page = meta ? meta.page + 1 : 1;
  let list;
  try { list = await window.RamenSources.searchOFFCategory(group, country, page, state.items.map((i) => i.name), null, { max: 50, reqs: 2, size: 50 }); } catch (e) { return { n: 0, failed: true, reason: (e && (e.reason || e.message)) || "" }; }
  if (!list.length && list.failed) return { n: 0, failed: true, reason: list.reason || "" };
  const next = { key, page, n: ((meta && meta.n) || 0) + list.length };
  state.offMeta[key] = next;
  await C2.listPut(next);
  if (list.length) { await C2.itemsPut(list); state.fetched = [...(state.fetched || []), ...list]; rebuildItems(); bgRefresh(); }
  return { n: list.length, failed: false };
}
// 처음 열었을 때(받은 기록이 하나도 없을 때) 한 번만: 모든 푸드가 비어 보이지 않게 1회 자동으로 받는다.
const PRELOAD = ["snack", "drink", "porridge", "dairy", "bakery", "canned", "sauce", "alcohol"];   // 첫 실행 때 한 번 받는 식품군(각 최대 20개, 요청 2번까지)
async function maybeFirstLoad() {
  if (!window.RamenCategories || state.offBusy || navigator.onLine === false || state.view !== "list") return;
  const C2 = window.RamenCategories, country = offCountry(), flag = `preload2|${country}`;
  state.offMeta = state.offMeta || {};
  if (window.RamenPacks && window.RamenPacks.has(country)) await loadPack(country).catch(() => 0);   // 데이터 팩이 있는 나라는 먼저 팩으로 채운다
  if (state.offMeta[flag] || (state.packs && state.packs[country])) return;   // 이미 받았거나 그 나라 데이터 팩이 있으면 외부 요청 없이 시작
  state.offBusy = "preload";
  if (state.view === "list" && $("results")) renderResults();
  let got = 0;
  for (const g of PRELOAD) {
    if (state.country !== "전체" && state.country !== country) break;   // 사용자가 다른 나라를 골랐으면 그 나라의 자동 수급(영속 엔진)에 양보
    try {
      const list = await window.RamenSources.searchOFFCategory(g, country, 1, state.items.map((i) => i.name), null, { max: 20, reqs: 2, size: 50 });
      const next = { key: `${g}|${country}`, page: 1, n: list.length };
      if (list.length) { state.offMeta[next.key] = next; await C2.listPut(next); await C2.itemsPut(list); mergeFetched(list); got += list.length; }
    } catch (_) { /* 실패하면 로컬 DB만으로 그대로 동작하고, 다음에 다시 시도한다 */ }
    if (state.view === "list" && $("results")) renderResults();
  }
  if (got) { const f = { key: flag, page: 1, n: got }; state.offMeta[flag] = f; try { await C2.listPut(f); } catch (_) { /* 무시 */ } }
  state.offBusy = "";
  if (state.view === "list" && $("results")) renderResults();
}

const relSort = () => !!(state.query.trim() && !state.sortPicked && window.RamenPacks && window.RamenPacks.relevance);   // 검색 중에는 정렬을 직접 고르기 전까지 정확도순
const wordHit = (q) => (window.RamenPacks && window.RamenPacks.matcher ? window.RamenPacks.matcher(q) : () => false);
function filteredItems() {
  const hit = state.query.trim() ? wordHit(state.query) : null;
  const q = state.query.trim().toLowerCase();
  const mine = new Set(state.profile.allergies || []);
  const qm = q.length >= 2 ? (state.offMeta || {})[`q|${offCountry()}|${q}`] : null;
  const fm = q && state.mfdsFull && state.mfdsFull.q === mfdsQ() ? state.mfdsFull.names : null;   // 띄어쓰기가 달라도 전체 자료에서 찾은 제품은 보인다
  const qNames = (qm && qm.names) || fm ? new Set([...((qm && qm.names) || []), ...(fm || [])]) : null;
  const P = window.RamenPacks;
  const textOk = (item) => (q !== "cu" && `${item.name} ${item.brand} ${item.name_ko || ""} ${item.brand_ko || ""} ${item.barcode || ""}`.toLowerCase().includes(q)) || hit(item) || (qNames && qNames.has(item.name));
  const keep = (ok) => state.items.filter((item) => {
    if (state.country !== "전체" && item.country !== state.country) return false;
    if (state.cat === "ramen" && state.form !== "전체" && item.form !== state.form) return false;
    if (state.cat !== "all" && window.RamenCategories && window.RamenCategories.of(item) !== state.cat) return false;
    if (!ramenView() && state.sub !== "전체" && window.RamenCategories.subForm(item) !== state.sub) return false;   // 형태 필터는 식품군 안에서만
    if (state.lowNa && !lowTest(item)) return false;
    if (state.rated4 && !((N.reviews.get(item.name) || {}).stars >= 4)) return false;
    if (state.onlyAgain && !(N.reviews.get(item.name) || {}).again) return false;
    if (q && !ok(item)) return false;
    if (state.hideAllergy && N.tags(item).some((name) => mine.has(name))) return false;
    if (state.sort === "mine" && !N.reviews.get(item.name)) return false;
    if (state.sort === "again" && !(N.reviews.get(item.name) || {}).again) return false;
    return true;
  });
  let list = keep(textOk), fz = null;
  // 하나도 없으면 오타를 너그럽게 본 '비슷한 이름'으로 다시 찾는다(가장 비슷한 것부터)
  if (q && !list.length && P && P.fuzzy && (fz = P.fuzzy(q))) { const d = new Map(); list = keep((i) => { const v = fz(i); if (v < 0) return false; d.set(i, v); return true; });
    const min = Math.min(...d.values()); if (list.length) list = list.filter((i) => d.get(i) <= min + (min ? 0 : 1)); fz = d; }   // 가장 비슷한 것만(딱 맞는 게 있으면 한 글자 차이까지)
  state.fuzzyHit = !!(fz && list.length);
  // 값이 없는(null) 제품은 숫자 정렬에서 맨 뒤로 보낸다.
  const key = state.sort || "na";
  if (key === "name") { const cmp = new Intl.Collator(I.locale()).compare, nm = new Map(list.map((i) => [i, dn(i)])); list.sort((a, b) => cmp(nm.get(a), nm.get(b))); }
  else if (key === "score") {
    // 점수가 없거나 '확인 필요'인 값은 뒤로
    const val = new Map(list.map((item) => { const r = N.itemScore(item); const low = (item._audit && item._audit.check) || (item.weight && item.weight < 60) || (r && r.missing > 1);   // 소용량·값 부족은 뒤로(랭킹과 같은 기준)
      return [item, !r ? -1000 : r.score - r.missing / 10 - (low ? 200 : 0)]; }));
    list.sort((a, b) => val.get(b) - val.get(a) || (a.na || 0) - (b.na || 0));
  } else if (key === "mine" || key === "again") {
    const rv = (item) => N.reviews.get(item.name) || { stars: 0, upd: 0 };
    list.sort((a, b) => rv(b).stars - rv(a).stars || rv(b).upd - rv(a).upd);
  }
  else {
    const bad = (item) => (item[key] == null ? 2 : item._audit && item._audit.check ? 1 : 0);  // 확인 필요·빈 값은 뒤로
    list.sort((a, b) => bad(a) - bad(b) || (a[key] || 0) - (b[key] || 0) || (state.country === "전체" ? koCmp(a.name, b.name) : 0));   // 한 나라만 볼 때는 이미 이름순이라 값이 같으면 그 순서를 그대로 둔다
  }
  // 검색할 때는 정확도 순서(검증·내 DB → 같은 나라의 충실한 최신 데이터 → 타국가 폴백)를 먼저 보이고, 그 안에서 고른 정렬을 따른다.
  if (q && window.RamenWorld && window.RamenCategories) { const home = offCountry(); const rel0 = relSort() ? window.RamenPacks.relevance(q) : () => 0, rel = fz && relSort() ? (i) => fz.get(i) * 400 + Math.min(399, String(i.name).replace(/\s*\([^)]*\)\s*$/, "").length) : rel0, sc = new Map(list.map((i) => [i, window.RamenWorld.tier(i, home) * 10000 + rel(i)])); list.sort((a, b) => sc.get(a) - sc.get(b)); }
  return list;
}

// 출처 배지: 이 숫자를 얼마나 믿어도 되는지
/* 화면용 이름: KO 는 한글명(name_ko) 우선, EN 은 원래 이름(앞의 한글 제조사만 영어로). 저장·검색 키는 name 그대로. */
function dn(nameOrItem) {
  const item = typeof nameOrItem === "string" ? (findItem(nameOrItem) || { name: nameOrItem }) : (nameOrItem || {});
  if (I.lang === "ko") return item.name_ko || (/[A-Za-z]{2,}/.test(item.name || "") && window.RamenKo && !(item.cat && item.cat !== "ramen") ? window.RamenKo.name(item) : "")   /* 한글 변환은 라면 이름 전용 */ || item.name || "";
  if (item.dish && item.name_en) return item.name_en;
  return I.pname(item.name || "", item.brand);
}
window.RamenDisplayName = dn;
function dbrand(item) {
  const b = item.brand || "-";
  if (I.lang === "ko") return item.brand_ko || (window.RamenKo && window.RamenKo.brand(b)) || (/[가-힣]/.test(b) ? b.replace(/\s*\([^)]*\)\s*$/, "") : b === "-" ? b : t("해외 브랜드"));
  return tv(b);
}
function dingredients(item) {
  const raw = item.ingredients || "";
  if (I.lang !== "ko") return raw || "-";
  if (item.ingredients_ko) return item.ingredients_ko;
  if (!raw) return "-";
  const ko = !/[가-힣]/.test(raw) && window.RamenKo ? window.RamenKo.ingredients(raw) : "";
  if (ko) return ko;
  return /[가-힣]/.test(raw) ? raw : t("원재료 표기가 외국어라 번역하지 못했습니다.");
}

function catBadge(item) {
  const C = window.RamenCategories, c = C && C.of(item);
  return c ? `<span class="src cat">${t(C.LABEL[c])}</span>` : "";
}
function srcBadge(item) {
  return catBadge(item) + srcBadge0(item);
}
function srcBadge0(item) {
  if (isMine(item)) return `<span class="src mine">${t("내 기기 검증 완료")}</span>`;
  if (isAiEst(item)) return `<span class="src ai">${t("AI 추정치")}</span>`;
  if (item.source === "ai") return `<span class="src ai">${t("자동 판독")}</span>`;
  if (item.custom && item.userEdited) return `<span class="src mine">${t("내 DB")}</span>`;
  if (item.source === "off") return `<span class="src off">Open Food Facts</span>`;   // 식단에 기록하느라 내 기기에 복사된 제품도 출처는 그대로 보인다
  if (item.source === "mfds") return `<span class="src mfds">${t("식약처 공식 DB")}</span>`;
  if (item.custom) return `<span class="src mine">${t("내 DB")}</span>`;
  if (item.water) return `<span class="src manual">${t("먹는샘물 표시 기준")}</span>`;
  if (item.dish) return `<span class="src manual">${t(item.dishN ? "식약처 음식 자료(추정)" : "흔한 조리법 대략값(추정)")}</span>`;
  if (item.alc) return `<span class="src ${item.alcSrc === "off" ? "off" : "manual"}">${t(item.alcSrc === "off" ? "오픈푸드DB 주류" : item.alcSrc === "est" ? "주류 도수 추정" : "주류 라벨 기준")}</span>`;   // 생수는 실측이 아니라 표시 기준(열량·당·지방 0)으로 넣은 값
  return `<span class="src manual">${t("수동검증")}</span>`;
}

function auditBadges(item) {
  const a = item._audit || {};
  return `${a.converted ? `<span class="chk">${t("100g 환산")}</span>` : ""}${a.check ? `<span class="chk" title="${esc(a.reasons.join(" · "))}">${t((a.math || []).length ? "수치 오차 의심" : "확인 필요")}</span>` : ""}`;
}

// 포장 상품과 음식(요리 1인분)을 한눈에 가르는 꼬리표(음식에만 붙인다)
const kindTag = (item) => (item && item.dish ? `<span class="kindtag">${t("음식")}</span>` : "");
const sellerText = (item) => t("수입·판매 {b}", { b: tv(item.seller) });
function productRow(item) {
  const limit = state.refNa || 2000;
  const alt = !ramenView() && window.RamenCategories;
  const cols = alt ? window.RamenCategories.LIST[window.RamenCategories.of(item)] : null;
  const pct = alt && cols ? rowPct(item) : item.na == null ? null : Math.round((item.na / limit) * 100);
  const lv = pct == null ? "na" : pct > 100 ? "bad" : pct > 60 ? "warn" : "ok";
  const allergy = hitsAllergy(item);
  const weight = item.weight ? `${Math.round(item.weight)}${item.unit === "ml" ? "ml" : "g"}` : "";
  return `
    <button class="rowi${userThumbs.has(item.name) ? " has-th" : ""}" data-name="${esc(item.name)}">
      <span class="nm">${userThumbs.has(item.name) ? `<i class="rthumb" style="background-image:url('${userThumbs.get(item.name)}')"></i>` : ""}
        <b>${esc(dn(item).replace(/\s*\((?:[\d.]+g|100g당)\)\s*$/, ""))}</b>
        <span class="sub2">${kindTag(item)}${N.badge(N.itemScore(item))}${myMark(item.name)}${srcBadge(item)}${auditBadges(item)}${state.view === "list" && item.seller && window.RamenPacks.sellerHit(item, state.query) ? `<span>${esc(sellerText(item))}</span>` : ""}<span>${item.dish ? `${t("1인분")} ${weight}` : `${esc(dbrand(item))}${weight ? ` · ${weight}` : ""}`} · <span class="ctry">${esc(tv(item.country))}</span>${item.form === "컵라면" ? ` · ${t("컵")}` : ""}</span>${allergy.length ? `<span class="flag">${esc(allergy.map(tv).join(","))}</span>` : ""}</span>
      </span>
      ${alt && cols ? `<span class="num">${fmtMetric(item, cols.cols[0])}</span><span class="num">${fmtMetric(item, cols.cols[1])}</span>` : `<span class="num">${item.kcal == null ? "-" : Math.round(item.kcal)}<small>kcal</small></span>
      <span class="num">${item.na == null ? "-" : Math.round(item.na).toLocaleString((window.RamenRegion ? window.RamenRegion.numLocale() : "en-US"))}<small>mg</small></span>`}
      <span class="pct ${lv}">${pct == null ? "-" : `${pct}%`}</span>
      <span class="mini"><i class="${lv}" style="width:${pct == null ? 0 : Math.min(100, pct)}%"></i></span>
    </button>`;
}

const QUICK = [["lowNa", "저나트륨"], ["rated4", "내 별점 4+"], ["onlyAgain", "재구매"], ["hideAllergy", "내 기피성분 제외"]];
const catChips = () => { const gp = groupsPresent(), cnt = Object.fromEntries(gp), total = gp.reduce((s, [, n]) => s + n, 0), nf = (n) => n.toLocaleString(window.RamenRegion ? window.RamenRegion.numLocale() : "en-US");
  return [["all", "모든 푸드", total]].concat(gp.map(([c, n]) => [c, window.RamenCategories.LABEL[c], n]))
    .map(([key, label, n]) => `<button type="button" data-cat="${key}" class="${state.cat === key ? "on" : ""}" aria-pressed="${state.cat === key}">${t(label)} <small style="opacity:.6;font-weight:400">${nf(n)}</small></button>`).join(""); };
const quickChips = () => QUICK.filter(([key]) => ramenView() || key !== "lowNa").map(([key, label]) => `<button type="button" data-q="${key}" class="${state[key] ? "on" : ""}" aria-pressed="${!!state[key]}">${t(label)}</button>`).join("");

function renderList() {
  const p = state.profile;
  state.refNa = E.adjustedRef(p.sex, p.age, p.condition).na;
  const home = (Region && Region.homeCountry()) || "한국";
  const ltab = state.lowNa ? "low" : state.country === home ? "mine" : state.country === "전체" ? "all" : "";
  $("main").innerHTML = `
    <div class="lookup">
      ${window.RamenUI.underTabs("l-tabs", [["all", "전체"], ["mine", "내 국가"], ["low", isAll() ? "저당·저염" : listRule().low]], ltab)}
      <input class="search" id="q" placeholder="${t("제품명 · 제조사 · 바코드")}" value="${esc(state.query)}" enterkeyhint="search">
      <div class="qchips catchips" id="catchips" role="group" aria-label="${t("분류")}">${catChips()}</div>
      <div class="qchips" id="qchips">${quickChips()}</div>
      ${state.query ? "" : quickFoodsHtml()}
      <div class="filterbar" id="filters">
        <select id="f-country" aria-label="${t("국가")}">${["전체", ...state.countries].map((c) => `<option value="${esc(c)}" ${state.country === c ? "selected" : ""}>${c === "전체" ? t("전체 국가") : esc(tv(c))}</option>`).join("")}</select>
        ${ramenView() ? "" : (listRule().forms && listRule().forms.length ? `<select id="f-sub" aria-label="${t("형태")}">${[["전체", "전체 형태"]].concat(listRule().forms).map(([v, l]) => `<option value="${v}" ${state.sub === v ? "selected" : ""}>${t(l)}</option>`).join("")}</select>` : "")}
        <select id="f-form" ${state.cat === "ramen" ? "" : "hidden"} aria-label="${t("종류")}">${[["전체", "봉지·컵"], ["봉지라면", "봉지"], ["컵라면", "컵"]].map(([v, l]) => `<option value="${v}" ${state.form === v ? "selected" : ""}>${t(l)}</option>`).join("")}</select>
        <select id="f-sort" aria-label="${t("정렬")}"><option value="rel" hidden>${t("정확도순")}</option>${sortList().map(([v, l]) => `<option value="${v}" ${(state.sort || "na") === v ? "selected" : ""}>${t(l)}</option>`).join("")}</select>
      </div>
      <div id="results"></div>
    </div>`;
  // 검색창은 다시 만들지 않는다. 다시 만들면 한글 조합이 끊긴다.
  bindQuick();
  const onChip = document.querySelector("#catchips button.on"); if (onChip && state.cat !== "all") onChip.scrollIntoView({ inline: "center", block: "nearest" });   // 선택한 칩이 오른쪽에서 잘려 있으면 가운데로
  $("q").addEventListener("input", (event) => { state.query = event.target.value; if (state.query.trim().length >= 2) loadAlcoholMore(); if ($("qf")) $("qf").hidden = !!state.query; clearTimeout(window.__qDebounce); window.__qDebounce = setTimeout(() => renderResults(), 180); clearTimeout(searchTimer); searchTimer = setTimeout(() => { const save = navigator.connection && navigator.connection.saveData; (save ? Promise.resolve() : searchMfdsFull()).then(maybeSearchOFF); }, 700); });
  $("catchips").onclick = (event) => {
    const chip = event.target.closest("[data-cat]");
    if (!chip) return;
    state.cat = chip.dataset.cat;
    state.sub = "전체"; state.lowNa = false; state.form = "전체";
    state.sort = defaultSort();   // 이전 식품군의 정렬이 남아 있지 않게
    renderList();
  };
  $("qchips").onclick = (event) => {
    const chip = event.target.closest("[data-q]");
    if (!chip) return;
    const key = chip.dataset.q;
    if (key === "hideAllergy" && !(state.profile.allergies || []).length) { toast(t("기준 탭에서 기피 성분을 먼저 선택하세요.")); return; }
    state[key] = !state[key];
    renderList();
  };
  window.RamenUI.bindUnder("l-tabs", (v) => {
    state.lowNa = v === "low";
    if (v === "all") state.country = "전체";
    else if (v === "mine") state.country = state.countries.includes(home) ? home : "전체";
    if (Region && v !== "low") Region.setFilter(state.country);
    if (v === "low") { state.sort = defaultSort(); state.country = "전체"; }
    renderList();
  });
  $("f-country").onchange = (event) => { state.country = event.target.value; if (Region) Region.setFilter(state.country); renderList(); if (state.country !== "전체") { const c = state.country; loadPack(c).catch(() => 0).then(() => { if (window.RamenWorld && state.country === c) window.RamenWorld.prioritize(c).catch(() => {}); }); } };
  $("f-form").onchange = (event) => { state.form = event.target.value; renderResults(); };
  if ($("f-sub")) $("f-sub").onchange = (event) => { state.sub = event.target.value; renderResults(); };
  $("f-sort").onchange = (event) => { if (event.target.value === "rel") state.sortPicked = false; else { state.sort = event.target.value; state.sortPicked = true; } renderResults(); };
  renderResults();
}

// 수천 개도 가볍게: 60개씩 그리고 '더 보기'로 이어 붙인다. 필터·검색이 바뀌면 처음부터.
const PAGE = 60;
function renderResults(more) {
  if (!state.query.trim()) state.sortPicked = false;
  if ($("f-sort")) { $("f-sort").options[0].hidden = !state.query.trim(); $("f-sort").value = relSort() ? "rel" : state.sort || "na"; }
  const items = filteredItems();
  const key = `${relSort()}|${state.query}|${state.country}|${state.form}|${state.hideAllergy}|${state.sort}|${state.lowNa}|${state.rated4}|${state.onlyAgain}|${state.cat}|${state.sub}`;
  if (!more || state.listKey !== key) { state.listKey = key; state.listShown = PAGE; }
  else state.listShown += PAGE;
  const shown = items.slice(0, state.listShown);
  if (window.RamenGenesis) window.RamenGenesis.noteSearch(state.query, items.length);   // 결과 0건이 이어지면 '못 찾은 검색어'
  const withNa = items.filter((item) => item.na != null);
  const avgNa = withNa.length ? Math.round(withNa.reduce((s, item) => s + item.na, 0) / withNa.length) : 0;
  const checks = items.filter((item) => item._audit && item._audit.check).length;
  const hasAllergy = (state.profile.allergies || []).length;
  $("results").innerHTML = `
    ${offBar()}${mfdsBar()}
    <div class="summary">
      <span>${t("<b>{n}</b>개", { n: items.length.toLocaleString((window.RamenRegion ? window.RamenRegion.numLocale() : "en-US")) })}</span>
      ${state.cat === "ramen" ? `<span>${t("평균 Na <b>{n}</b>mg", { n: avgNa.toLocaleString((window.RamenRegion ? window.RamenRegion.numLocale() : "en-US")) })}</span>` : isAll() ? catSummaryHtml(items, ["kcal", "na"]) : catSummaryHtml(items)}
      ${checks ? `<span>${t("확인 필요")} <b>${checks}</b></span>` : ""}
      ${hasAllergy ? `<button class="tog r ${state.hideAllergy ? "on" : ""}" id="hide-allergy" style="height:22px;padding:0 7px;border:1px solid var(--line);border-radius:5px;background:transparent;font-size:11px;color:inherit">${t("알레르기 제외")}</button>` : ramenView() ? `<span class="r">${t("기준 {n}mg", { n: state.refNa.toLocaleString((window.RamenRegion ? window.RamenRegion.numLocale() : "en-US")) })}</span>` : ""}
    </div>
    ${window.RamenCharts && state.cat === "ramen" ? window.RamenCharts.dist(withNa.map((item) => item.na), state.refNa) : ""}
    <div class="colhead"><span>${t("제품")}</span>${ramenView() ? `<span>${t("열량")}</span><span>${t("나트륨")}</span>` : listRule().cols.map((k) => `<span>${t(METRIC[k][0])}</span>`).join("")}<span>${t("1일")}</span></div>
    ${state.fuzzyHit ? `<div class="tip" style="margin:6px 0">${esc(t("'{q}' · 똑같은 이름이 없어 비슷한 이름으로 찾았습니다.", { q: state.query.trim() }))}</div>` : ""}
    <div class="rows">${shown.map(productRow).join("") || `<div class="empty">${t("조건에 맞는 제품 없음")}
      <div class="empty-acts">
        ${offQuery() ? `<button type="button" class="primary" id="off-find2" ${state.offBusy ? "disabled" : ""}>${t("‘{q}’ 오픈푸드DB에서 찾기", { q: offQuery() })}</button>` : ""}
        <button type="button" class="primary" id="empty-again">${t("검색어·필터 지우고 다시 찾기")}</button>
        <button type="button" class="ghost" id="empty-register">${t("성분 직접 등록")}</button>
        <button type="button" class="ghost" id="empty-diary">${t("식단에 직접 추가")}</button>
      </div></div>`}</div>
    ${items.length > shown.length ? `<button class="ghost block" id="more" style="margin-top:10px">${t("더 보기 · {n}", { n: (items.length - shown.length).toLocaleString((window.RamenRegion ? window.RamenRegion.numLocale() : "en-US")) })}</button>` : ""}`;
  $("results").querySelectorAll(".rowi").forEach((button) => {
    button.onclick = () => openProduct(button.dataset.name);
  });
  if ($("more")) $("more").onclick = () => renderResults(true);
  if ($("mfds-more")) $("mfds-more").onclick = () => searchMfdsFull(true);
  if ($("off-find")) $("off-find").onclick = () => searchOFFQuery();
  if ($("off-find2")) $("off-find2").onclick = () => searchOFFQuery();
  if ($("off-more")) $("off-more").onclick = () => loadFromOFF();
  if ($("off-refresh")) $("off-refresh").onclick = () => loadFromOFF({ refresh: true });
  if ($("empty-again")) {
    const typed = state.query.trim(), code = /^\d{8,14}$/.test(typed) ? typed : "";
    $("empty-again").onclick = () => {
      Object.assign(state, { query: "", country: "전체", form: "전체", lowNa: false, rated4: false, onlyAgain: false, hideAllergy: false, sort: "na", cat: "all", sub: "전체" });
      renderList();
      $("q").focus();
    };
    $("empty-register").onclick = () => openReview(code || !typed ? {} : { name: typed }, { source: "manual", barcode: code, basis: t("포장 1개 전체 기준으로 입력") });
    $("empty-diary").onclick = () => {
      state.view = "diary"; state.diary = "add"; render();
      if (typed && !code) $("meal-title").value = typed;
    };
  }
  if ($("hide-allergy")) $("hide-allergy").onclick = () => { state.hideAllergy = !state.hideAllergy; $("qchips").innerHTML = quickChips(); renderResults(); };
}
/* ---------- 상세 분석 ---------- */
function metric(label, value, unit, percent, level) {
  if (value == null) { value = "-"; unit = ""; percent = ""; level = t("정보 없음"); }   // 0g 과 '정보 없음'을 구분
  return `
    <div class="card metric">
      <div class="k">${esc(t(label))}</div>
      <div class="v">${esc(value)}<small>${esc(unit)}</small></div>
      <div class="s ${levelClass(level)}">${esc(tv(level))}${percent === "" ? "" : ` · ${esc(percent)}%`}</div>
    </div>`;
}

// 오늘 '먹음' 처리된 식단 합계. 에이전트 브리핑의 출발점.
function todayTotals() {
  const today = todayStr();
  const list = meals().filter((meal) => meal.date === today);
  const done = list.filter((meal) => meal.status === "완료");
  return {
    done,
    waiting: list.filter((meal) => meal.status !== "완료"),
    na: done.reduce((sum, meal) => sum + (meal.na || 0), 0),
    kcal: done.reduce((sum, meal) => sum + (meal.kcal || 0), 0),
  };
}

function agentContext() {
  const p = state.profile;
  const ref = E.adjustedRef(p.sex, p.age, p.condition);
  // 진화 엔진: 내 최근 식단에서 뽑은 패턴(평균 나트륨·야식 빈도·국물 비중)을 브리핑·시뮬레이션에 넘긴다.
  const evo = window.RamenEvolution ? window.RamenEvolution.insights({ ref, diary: state.view === "diary" }) : null;
  return { profile: p, ref, mine: new Set(p.allergies || []), evo };
}

/* ---------- 최근 본 · 자주 먹는 식품 (빠른 기록) ---------- */
function trackView(name) {
  const list = loadJSON(STORE.recent, []).filter((n) => n !== name);
  list.unshift(name);
  saveJSON(STORE.recent, list.slice(0, 12));
}
function quickFoods() {
  const seen = new Set(), pick = (names, max) => { const out = []; for (const n of names) if (!seen.has(n) && findItem(n) && out.length < max) { seen.add(n); out.push(n); } return out; };
  const counts = new Map();
  for (const m of meals()) { const n = A.itemNameOf(m); if (n && m.status !== "취소") counts.set(n, (counts.get(n) || 0) + 1); }
  const freq = pick([...counts.entries()].filter(([, c]) => c >= 2).sort((a, b) => b[1] - a[1]).map(([n]) => n), 6);
  const recent = pick(loadJSON(STORE.recent, []), 6);
  return { freq, recent };
}
function quickFoodsHtml() {
  const q = quickFoods();
  const chip = (n) => `<span class="qf-chip"><button type="button" class="qf-open" data-qf-open="${esc(n)}">${esc(dn(findItem(n) || n).replace(/\s*\((?:[\d.,]+\s*(?:g|ml|kg|l)\b)[^)]*\)\s*/i, ""))}</button><button type="button" class="qf-add" data-qf-add="${esc(n)}" aria-label="${esc(t("오늘 식단에 추가"))}">+</button></span>`;
  const row = (label, list) => (list.length ? `<div class="qf-row"><span class="sub">${t(label)}</span><div class="qf-list">${list.map(chip).join("")}</div></div>` : "");
  const html = row("최근 본", q.recent) + row("자주 먹는", q.freq);
  return html ? `<div class="qf" id="qf">${html}</div>` : "";
}
function quickAdd(name) {
  const item = findItem(name);
  if (!item) return;
  const p = state.profile;
  const report = E.analyze(Object.assign({}, item, { allergy: N.tags(item) }), 1, p.sex, p.age, p.condition, "");
  saveAnalyzedMeal(report, p.meal || "점심");
  toast(t("오늘 식단에 추가: {n}", { n: dn(item) }));
  if (state.view === "diary") renderDiary();
}
function bindQuick() {
  const box = $("qf");
  if (!box) return;
  box.onclick = (event) => {
    const o = event.target.closest("[data-qf-open]"), a = event.target.closest("[data-qf-add]");
    if (o) openProduct(o.dataset.qfOpen);
    else if (a) { quickAdd(a.dataset.qfAdd); a.classList.add("done"); a.textContent = "✓"; }
  };
}

function openProduct(name, note, keepPortion) {
  const item = findItem(name);
  if (!item) {
    toast(t("목록에 없는 라면입니다."));
    return;
  }
  trackView(item.name);
  const p = state.profile;
  // 상세를 새로 열 때마다 섭취량은 x1.0(1개 총량)으로 시작해 찾기 목록 수치와 맞춘다. 슬라이더로 바꾼 직후 재계산은 keepPortion.
  if (!keepPortion && p.portion !== 1) { p.portion = 1; saveProfile(); }
  if (!keepPortion) state.keep = 1;   // 국물 섭취 선택도 새로 열 때는 100%
  if (window.RamenGenesis) window.RamenGenesis.view(name);   // 자주 본 제품일수록 '확인 필요' 보강 우선순위가 올라간다
  state.photoNote = note || null;
  state.report = E.analyze(Object.assign({}, item, { allergy: N.tags(item) }), p.portion, p.sex, p.age, p.condition, (note && note.spiciness) || "");
  if (state.view !== "detail") state.prev = state.view;   // 상세에서 돌아갈 화면(목록·랭킹·식단…)
  state.view = "detail";
  render();
  $("main").scrollTop = 0;
}

// 데이터에 저장된 출처 메모(한국어)를 영어 화면에서 읽을 수 있게 바꾼다. 못 바꾸는 설명문은 출처 이름만 보여 준다.
function noteText(note, item) {
  if (!note) return "";
  if (I.lang === "ko") return String(note).replace(/Open Food Facts/g, "오픈푸드DB");
  const parts = String(note).split(" · ").map((part) => {
    let m;
    if ((m = /^([\d.]+)회 제공량 ([\d.]+)g$/.exec(part))) return `per ${m[2]}g serving`;
    if ((m = /^([\d.]+)g당 값을 ([\d.]+)g으로 환산$/.exec(part))) return `per-${m[1]}g values scaled to ${m[2]}g`;
    if ((m = /^([\d.]+)g 기준\(포장 무게 모름\)$/.exec(part))) return `per ${m[1]}g (pack weight unknown)`;
    if ((m = /^국가 근거: (.+)$/.exec(part))) return `country by ${{ "바코드": "barcode prefix", "원산지": "origin", "브랜드": "brand" }[m[1]] || m[1]}`;
    if ((m = /^확인 후 저장 (.+)$/.exec(part))) return `${t("확인 후 저장")} ${m[1]}`;
    if ((m = /^자동 저장 (.+)$/.exec(part))) return `auto-saved ${m[1]}`;
    return t(part);
  });
  const out = parts.join(" · ");
  if (!/[가-힣]/.test(out)) return out;
  const src = (item && item.source) || "";
  return src === "off" ? t("오픈푸드DB") : src === "mfds" ? t("식약처 공식 DB") : src === "ai" ? t("보조 판독") : src ? t("직접 입력") : t("수동 검증 자료");
}

/* ---------- 제품 이미지 ---------- */
// 저작권 안전 3단계: ① 내가 찍어 이 기기에 저장한 사진 → ② OFF 이미지(CC BY-SA, 출처 라벨) → ③ 맛·형태별 자체 일러스트.
const notRamen = (src) => !!(window.RamenCategories && window.RamenCategories.of(src) !== "ramen");   // 라면 전용 문구(국물·비빔·맵기·봉지/컵)는 라면에서만
// 사진이 없거나 불러오지 못했을 때 식품군별로 보여 주는 단색 선 아이콘(깨진 이미지·alt 글자 대신)
const CAT_ICON = {
  snack: '<path d="M18 12h28l-3 42H21z"/><path d="M18 18l4-4 4 4 4-4 4 4 4-4 4 4"/><circle cx="32" cy="36" r="5"/>',
  bakery: '<path d="M10 40c0-13 10-22 22-22s22 9 22 22v8H10z"/><path d="M24 26l4 6M34 24l4 6M44 30l3 5"/>',
  drink: '<path d="M20 10h24v44a4 4 0 0 1-4 4H24a4 4 0 0 1-4-4z"/><path d="M20 22h24M20 42h24"/>',
  dairy: '<path d="M22 12h20l7 11v31H15V23z"/><path d="M15 23h34M26 34h12v10H26z"/>',
  porridge: '<path d="M8 30h48c0 15-10 24-24 24S8 45 8 30z"/><path d="M22 20c-3-4 3-6 0-10M32 20c-3-4 3-6 0-10M42 20c-3-4 3-6 0-10"/>',
  canned: '<ellipse cx="32" cy="16" rx="18" ry="6"/><path d="M14 16v32c0 3 8 6 18 6s18-3 18-6V16"/><path d="M14 32c0 3 8 6 18 6s18-3 18-6"/>',
  sauce: '<path d="M27 8h10v10l7 9v27H20V27l7-9z"/><path d="M20 38h24"/>',
  alcohol: '<path d="M18 10h28l-2 20c-1 7-6 11-12 11s-11-4-12-11z"/><path d="M32 41v14M22 55h20"/>',
  dish: '<path d="M6 36h52"/><path d="M10 36c0 10 10 16 22 16s22-6 22-16"/><path d="M22 28c2-6 18-6 20 0"/><path d="M44 10l-8 22M50 12l-10 20"/>',
  other: '<circle cx="32" cy="32" r="20"/><circle cx="32" cy="32" r="11"/><path d="M32 12v-4M32 56v-4"/>',
};
// 상세 '출처' 줄: 데이터 기준 국가 · 최종 수정일 · 정보 완성도 (360px 에서 줄바꿈으로 잘리지 않게)
function srcInfoHtml(src) {
  if (!src || !src.name || !window.RamenWorld) return "";
  const i = window.RamenWorld.info(src);
  const bits = [`${t("데이터 기준 국가")} ${tv(i.country || "-")}`, i.date ? `${t("최종 수정일")} ${i.date}` : "", `${t("정보 완성도")} ${t(i.quality)}`].filter(Boolean);
  return `<p class="srcinfo">${bits.map((b) => `<span>${esc(b)}</span>`).join("")}</p>`;
}
function productFigure(src, report) {
  const form = src.form || report.form || "봉지라면";
  let ill = window.RamenThumbs.illustration(Object.assign({ form, broth: report.cook === "국물", spiciness: report.spiciness, name: report.name }, src));
  if (notRamen(src)) {
    const cat = window.RamenCategories.of(src);
    ill = { svg: `<svg viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${CAT_ICON[cat] || CAT_ICON.other}</svg>`, label: "", style: { kind: "", hot: false, cup: false } };
  }
  const s = ill.style;
  const urls = imageCandidates(src);
  const offPage = src.barcode ? `https://world.openfoodfacts.org/product/${encodeURIComponent(src.barcode)}` : "https://world.openfoodfacts.org/";
  return `<figure class="pimg" id="pimg" data-form="${esc(form)}" data-kind="${s.kind}">
      <div class="pimg-ph">${ill.svg}<span>${esc(t("대표 이미지"))} · ${esc(tv(src.country || report.country || ""))} · ${notRamen(src) ? esc(t(window.RamenCategories.LABEL[window.RamenCategories.of(src)])) : `${esc(t(ill.label))} · ${esc(t(s.hot ? "매운맛" : "순한맛"))} · ${esc(t(s.cup ? "컵" : "봉지"))}`}</span></div>
      ${urls.length ? `<img class="remote" alt="${esc(dn(src))}" referrerpolicy="no-referrer" decoding="async" data-src="${esc(urls[0])}">` : ""}
      <a class="pimg-credit" href="${esc(offPage)}" target="_blank" rel="noopener" title="${esc(t("오픈푸드DB 이미지 · CC BY-SA 라이선스"))}">${esc(t("해외DB · CC BY-SA"))}</a>
      <span class="pimg-mine">${esc(t("내 사진"))}</span>
    </figure>`;
}
// 제품 사진 표(data/images.json): 바코드 → 오픈푸드DB 앞면 사진. 사진이 없는 식약처·오픈푸드DB 제품도 바코드가 이어져 있으면 사진을 보여 준다.
let imgMap = null, imgBcByName = null, imgBcFor = null;
fetch("data/images.json").then((r) => (r.ok ? r.json() : null)).then((d) => { if (d && d.bc) { d.nlSet = new Set(d.nl || []); imgMap = d; } }).catch(() => {});
function offImgPath(c) { const z = c.length <= 8 ? c : c.padStart(13, "0"); return z.length <= 8 ? z : `${z.slice(0, 3)}/${z.slice(3, 6)}/${z.slice(6, 9)}/${z.slice(9)}`; }
// 앱에 함께 올린 사진(data/img/<바코드>.jpg, 200px)을 먼저 쓰고, 없는 것("nl")만 오픈푸드DB 주소. want="off" 면 오픈푸드DB 주소.
function productImage(src, want) {
  if (!src) return "";
  if (typeof src.image === "string" && /^https:\/\//.test(src.image)) return src.image;
  if (!imgMap) return "";
  let code = src.barcode ? String(src.barcode).replace(/^0+/, "") : "";
  if (!code || !imgMap.bc[code]) {
    // 이름으로 이어진 바코드(내장 연결표·식약처 연결표)
    if (imgBcFor !== state.items.length) {
      imgBcFor = state.items.length; imgBcByName = new Map();
      try { for (const [c, n] of Object.entries(barcodeLinks())) if (imgMap.bc[c.replace(/^0+/, "")]) imgBcByName.set(n, c.replace(/^0+/, "")); } catch (_) { /* 연결표 없음 */ }
      try { for (const [c, n] of shopNames) if (imgMap.bc[String(c).replace(/^0+/, "")] && !imgBcByName.has(n)) imgBcByName.set(n, String(c).replace(/^0+/, "")); } catch (_) { /* 연결표 없음 */ }
    }
    code = imgBcByName.get(src.name) || "";
  }
  const v = code && imgMap.bc[code];
  if (!v) return "";
  const [key, rev] = v.split(".");
  const off = `${imgMap.base}${offImgPath(code)}/front${key === "_" ? "" : `_${key}`}.${rev}.200.jpg`;
  return want === "off" || !imgMap.loc || imgMap.nlSet.has(code) ? off : `${imgMap.loc}${code}.jpg`;
}
// 이미지 주소 후보: 카드에 맞는 OFF 400px → 앱에 올린 200px(오픈푸드DB가 안 될 때) → OFF 200px → 원본. 하나가 깨지면 다음 것을 쓴다.
function imageCandidates(src) {
  const url = productImage(src, "off");
  if (!url) return [];
  const list = [];
  if (/\.(200|100)\.jpg$/.test(url)) list.push(url.replace(/\.(200|100)\.jpg$/, ".400.jpg"));
  const local = productImage(src);
  if (local && local !== url) list.push(local);
  list.push(url);
  if (/\.(200|100|400)\.jpg$/.test(url)) list.push(url.replace(/\.(200|100|400)\.jpg$/, ".full.jpg"));
  return [...new Set(list)];
}
function bindProductFigure(src) {
  const fig = $("pimg");
  if (!fig) return;
  const urls = imageCandidates(src);
  const remote = fig.querySelector("img.remote");
  const loadRemote = () => {
    if (!remote || $("pimg") !== fig) return;
    remote.onload = () => { if (!remote.isConnected) return; if (remote.naturalWidth > 1) fig.classList.add("loaded", "is-off"); else fail(); };
    remote.onerror = () => fail();
    remote.src = remote.dataset.src;
  };
  const fail = () => {   // 다음 후보 주소 → 모두 실패하면 ③ 일러스트 그대로
    const next = urls[urls.indexOf(remote.getAttribute("src")) + 1];
    if (next) { remote.src = next; return; }
    remote.remove();
    fig.classList.remove("loaded", "is-off");
  };
  // ① 이 기기에 저장된 내 사진이 있으면 그것만 쓰고 OFF 이미지는 부르지 않는다.
  window.RamenThumbs.get(src.name || "").catch(() => null).then((mine) => {
    if ($("pimg") !== fig) return;
    if (!mine) { loadRemote(); return; }
    const img = document.createElement("img");
    img.alt = dn(src);
    img.className = "local";
    img.onload = () => { if (img.naturalWidth > 1) { if (remote) remote.remove(); fig.classList.remove("is-off"); fig.classList.add("loaded", "is-mine"); } else { img.remove(); loadRemote(); } };
    img.onerror = () => { img.remove(); loadRemote(); };
    img.src = mine;
    fig.appendChild(img);
  });
}
const THUMB_PREF = "ramen-thumb-opt";
const thumbPref = () => localStorage.getItem(THUMB_PREF) !== "off";
function thumbEndpoint() {
  if (CFG.thumbEndpoint) return CFG.thumbEndpoint;
  return aiConfigured() ? CFG.aiEndpoint.replace(/\/api\/analyze-ramen\/?$/, "/api/generate-product-image") : "";
}
// 없는 제품을 찍어 저장할 때 깔끔한 썸네일을 만든다. 저장은 기다리지 않고 뒤에서 처리한다.
async function makeThumb(name, img, form) {
  if (!img) return;
  const r = await window.RamenThumbs.make(img, { endpoint: thumbEndpoint(), name: name.replace(/\s*\([\d.]+g\)\s*$/, ""), form });
  await window.RamenThumbs.put(name, r.dataUrl);
  userThumbs.set(name, r.dataUrl);
  try { photoLearn(img, name); } catch (_) { /* 학습 실패는 무시 */ }   // 새로 등록한 제품의 사진도 학습 사진으로
  diagLog(r.via === "ai" ? t("썸네일: AI 스튜디오 이미지 저장") : t("썸네일: 기기에서 크롭·보정 저장{e}", { e: r.error ? ` (${r.error})` : "" }));
  toast(r.via === "ai" ? t("제품 썸네일 저장 · AI") : t("제품 썸네일 저장 · 기기 보정"));
  if (state.view === "detail" && state.report && state.report.name === name) {
    const fig = $("pimg");
    if (fig && !fig.classList.contains("is-mine")) bindProductFigure(findItem(name) || { name, thumb: true });   // 새로 찍은 내 사진이 OFF 이미지보다 우선
  }
}

/* ---------- 내 사진(대표 이미지) 등록 ----------
   사진은 이 기기(IndexedDB)에만 저장한다. 정사각형 크롭·대비 보정은 기기 안에서 한다(서버로 보내지 않음).
   이미 DB 에 있는 제품을 스캔·촬영하면, 사진이 없고 '다시 묻지 않기'도 아닐 때만 한 번 묻는다. */
const userThumbs = new Map();   // 제품명 → 내가 등록한 썸네일(목록 썸네일용 메모리 사본)
const NOASK_KEY = "ramen-photo-noask";
const noAskSet = () => new Set(loadJSON(NOASK_KEY, []));
function setNoAsk(name) { const s = noAskSet(); s.add(name); saveJSON(NOASK_KEY, [...s]); }
async function hasUserPhoto(name) {
  if (userThumbs.has(name)) return true;
  const v = await window.RamenThumbs.get(name).catch(() => null);
  if (v) userThumbs.set(name, v);
  return !!v;
}
async function savePhotoFor(name, dataUrl) {
  await window.RamenThumbs.put(name, dataUrl);
  userThumbs.set(name, dataUrl);
  learnPhotoUrl(dataUrl, name);   // 내가 등록한 대표 사진도 학습 사진으로(다음에 같은 포장을 찍으면 후보로)
}
function learnPhotoUrl(url, name) {
  if (!url || !name) return;
  const im = new Image();
  im.onload = () => { try { photoLearn(im, name); } catch (_) { /* 학습 실패는 무시 */ } };
  im.src = url;
}
// 백업·동기화 파일의 학습 사진 합치기: 모양이 맞는 것만, 같은 제품의 거의 같은 사진은 하나만, 최신 PM_MAX 개
function mergePhotoMem(list) {
  if (!Array.isArray(list)) return 0;
  const ok = (e) => e && typeof e.n === "string" && e.f && Array.isArray(e.f.h) && e.f.h.length === 28 && Array.isArray(e.f.g) && e.f.g.length === 64 && e.f.h.concat(e.f.g).every((v) => Number.isFinite(v));
  const cur = loadJSON(STORE.photoMem, []);
  let add = 0;
  for (const e of list) {
    if (!ok(e) || !findItem(e.n) || cur.some((c) => c.n === e.n && photoSim(c.f, e.f) > 0.97)) continue;
    cur.push({ n: e.n, f: { h: e.f.h, g: e.f.g }, t: Number(e.t) || 0 }); add += 1;
  }
  cur.sort((a, b) => (b.t || 0) - (a.t || 0));
  saveJSON(STORE.photoMem, cur.slice(0, PM_MAX));
  return add;
}
async function removePhotoFor(name) {
  await window.RamenThumbs.remove(name);
  userThumbs.delete(name);
}
async function openKnownProduct(name, note, source) {
  if (source && !noAskSet().has(name) && !(await hasUserPhoto(name))) {
    askRegisterPhoto(name, source, () => openProduct(name, note));
    return;
  }
  openProduct(name, note);
}
/* ---------- 주의 사항 안내 ----------
   처음 열 때(그리고 '오늘 하루 보지 않기'를 고르지 않았다면 열 때마다) 한 번 보여 준다.
   저장하는 것은 날짜 문자열 하나뿐이고, 동기화·백업 파일에는 넣지 않는다(기기마다 따로 동의). */
const NOTICE_KEY = "ramen-notice-day";
const NOTICE_SKIP = "ramen-notice-skip";
// 자동 새로고침 전에 부른다. 팝업이 아직 떠 있으면(못 읽었으면) 새로고침 뒤에 다시 띄운다.
function autoReload() {
  try { if (!document.getElementById("notice-modal")) sessionStorage.setItem(NOTICE_SKIP, "1"); } catch (_) {}
  location.reload();
}
const NOTICE_LINES = [
  "본 앱의 영양성분 및 나트륨·만성질환 분석 정보는 참고용이며, 의학적 진단·치료를 대신하지 않습니다.",
  "식약처·오픈푸드DB 및 OCR 인식 결과에는 오차가 있을 수 있으니, 섭취 전 실제 제품 포장의 영양정보와 알레르기 표시를 반드시 확인하세요.",
  "기저질환(고혈압·신장질환·당뇨 등)이나 알레르기가 있다면 전문의·영양사의 안내를 우선하세요.",
  "기록은 이 기기(브라우저)에만 저장됩니다. 브라우저 데이터를 지우면 초기화될 수 있으니 주기적으로 백업·동기화하세요.",
];
function noticeHiddenToday() {
  try { return localStorage.getItem(NOTICE_KEY) === todayStr(); } catch (_) { return false; }
}
function showNotice(force) {
  if ($("notice-modal")) return;
  if (!force && noticeHiddenToday()) return;
  // 앱이 스스로 새로고침한 직후(이미 닫은 팝업)만 한 번 건너뛴다. 사용자가 다시 열거나 새로고침하면 뜬다.
  try { if (!force && sessionStorage.getItem(NOTICE_SKIP)) { sessionStorage.removeItem(NOTICE_SKIP); return; } } catch (_) { /* 세션 저장 불가면 그대로 표시 */ }
  const lines = NOTICE_LINES;
  const wrap = document.createElement("div");
  wrap.className = "modal-back";
  wrap.id = "notice-modal";
  wrap.innerHTML = `
    <div class="modal notice" role="dialog" aria-modal="true" aria-labelledby="nt-title">
      <h3 id="nt-title">${esc(t("이용 전 주의 사항"))}</h3>
      <ul class="notice-list">${lines.map((l) => `<li>${esc(t(l))}</li>`).join("")}</ul>
      <label class="opt-row" style="margin-top:10px"><input type="checkbox" id="nt-hide"><span><b>${esc(t("오늘 하루 보지 않기"))}</b></span></label>
      <div class="actions" style="margin-top:10px"><button class="primary" id="nt-ok">${window.I18N && window.I18N.lang === "en" ? "OK" : "확인"}</button></div>
    </div>`;
  document.body.appendChild(wrap);
  const close = () => {
    try { if ($("nt-hide").checked) localStorage.setItem(NOTICE_KEY, todayStr()); } catch (_) {}
    wrap.remove();
    document.removeEventListener("keydown", onKey);
  };
  const onKey = (event) => { if (event.key === "Escape") close(); };
  document.addEventListener("keydown", onKey);
  $("nt-ok").onclick = close;
  $("nt-ok").focus();
}

function askRegisterPhoto(name, source, done) {
  let preview;
  try { preview = window.RamenThumbs.canvasThumb(source); } catch (_) { done(); return; }
  const wrap = document.createElement("div");
  wrap.className = "modal-back";
  wrap.id = "photo-modal";
  wrap.innerHTML = `
    <div class="modal" role="dialog" aria-modal="true" aria-labelledby="pm-title">
      <img class="modal-img" src="${preview}" alt="">
      <p id="pm-title"><b>${esc(t(findItem(name) && (findItem(name).cat || "ramen") !== "ramen" ? "이미 DB에 있는 식품입니다." : "이미 DB에 있는 라면입니다."))}</b><br>${esc(t("이 사진을 대표 이미지로 등록할까요?"))}</p>
      <div class="modal-name">${esc(dn(findItem(name) || { name }))}</div>
      <label class="opt-row" style="margin-top:8px"><input type="checkbox" id="pm-never"><span><b>${esc(t("이 제품은 다시 묻지 않기"))}</b></span></label>
      <div class="actions" style="margin-top:10px">
        <button class="primary" id="pm-yes">${esc(t("예"))}</button>
        <button class="ghost" id="pm-no">${esc(t("아니요"))}</button>
      </div>
    </div>`;
  document.body.appendChild(wrap);
  let finished = false;
  const finish = (fn) => { if (finished) return; finished = true; const never = $("pm-never").checked; wrap.remove(); document.removeEventListener("keydown", onKey); fn(never); done(); };
  const no = () => finish((never) => { if (never) setNoAsk(name); });
  const onKey = (event) => { if (event.key === "Escape") no(); };
  document.addEventListener("keydown", onKey);
  wrap.onclick = (event) => { if (event.target === wrap) no(); };
  $("pm-no").onclick = no;
  $("pm-yes").onclick = () => {
    savePhotoFor(name, preview).catch(() => {});
    toast(t("대표 이미지로 등록했습니다."));
    finish(() => {});
  };
  $("pm-yes").focus();
}
// 상세 화면 '사진 등록/변경': 촬영(후면 카메라)·앨범 → 정사각형 썸네일 → 즉시 반영
function photoButtons() {
  return `
    <div class="pimg-actions">
      <button class="ghost sm" id="ph-cam">${A.icon("camera")}${t("사진 등록/변경")}</button>
      <button class="ghost sm" id="ph-pick">${A.icon("image")}${t("앨범")}</button>
      <button class="ghost sm" id="ph-del" hidden>${t("사진 삭제")}</button>
      <input id="ph-in-cam" type="file" accept="image/*" capture="environment" hidden>
      <input id="ph-in-pick" type="file" accept="image/*" hidden>
    </div>`;
}
function bindPhotoButtons(name) {
  if (!$("ph-cam")) return;
  const refresh = () => { const top = $("main").scrollTop; renderDetail(); $("main").scrollTop = top; };
  const take = async (input) => {
    const file = input.files[0];
    input.value = "";
    if (!file) return;
    try {
      const img = await loadImage(file);
      await savePhotoFor(name, window.RamenThumbs.canvasThumb(img));
      toast(t("대표 이미지로 등록했습니다."));
      refresh();
    } catch (error) {
      toast(error.message || t("사진을 열지 못했습니다. JPG나 PNG로 찍어 주세요."));
    }
  };
  $("ph-cam").onclick = () => $("ph-in-cam").click();
  $("ph-pick").onclick = () => $("ph-in-pick").click();
  $("ph-in-cam").onchange = () => take($("ph-in-cam"));
  $("ph-in-pick").onchange = () => take($("ph-in-pick"));
  $("ph-del").onclick = async () => { await removePhotoFor(name); toast(t("내 사진을 삭제했습니다.")); refresh(); };
  hasUserPhoto(name).then((yes) => { if ($("ph-del")) $("ph-del").hidden = !yes; });
}

// 상세 게이지용 행: 값이 비어 있으면(null) 0%가 아니라 '-'로 둔다. 기준값은 값÷퍼센트로 되짚는다.
function gaugeRows(report, noNa, noKcal) {
  const v = report.values, pc = report.percents;
  const row = (label, key, unit, missing) => {
    const pct = pc[key] == null ? NaN : Number(pc[key]);
    const ok = !missing && Number.isFinite(pct);
    return { label, unit, value: ok ? v[key] : null, pct: ok ? pct : 0, ref: ok && pct > 0 ? (Number(v[key]) / pct) * 100 : null };
  };
  return [row("나트륨", "na", "mg", noNa), row("포화지방", "sat_fat", "g", false), row("당류", "sugar", "g", false), row("열량", "kcal", "kcal", noKcal)];
}

/* ---------- 점수 · 대체 추천 · 내 평가 화면 조각 ---------- */
function myMark(name) {
  const r = N.reviews.get(name);
  return r && (r.stars || r.again) ? `<span class="mystar">${r.stars ? `★${r.stars}` : ""}${r.again ? " ↻" : ""}</span>` : "";
}
/* 과자·죽·캔·주류 상세 옵션(섭취량 버튼 · 기름/국물 빼기 · 주류 알코올·열량 계산). 규칙은 categories.js 의 RULES. */
function catSummary(src) {
  const C = window.RamenCategories, al = C.of(src) === "alcohol" ? C.alcohol((src.vol || 0) * state.profile.portion, src.abv) : null;
  return al ? `${t("순수 알코올")} ${al.g}g` : t(C.LABEL[C.of(src)]);
}
// 카테고리별 핵심 영양소 강조 카드(선택한 섭취량 기준, 하루 기준 대비 막대)
function catFocus(src, report) {
  const C = window.RamenCategories, rule = C.rulesFor(src), f = state.profile.portion || 1;
  const keep = state.keep == null ? 1 : state.keep;
  const al = rule.alcohol ? C.alcohol((src.vol || 0) * f, src.abv) : null;
  const rows = (rule.focus || []).map((k) => {
    const def = C.FOCUS_DEF[k];
    let v = k === "alc" ? (al ? al.g : null) : src[k] == null ? (k === "kcal" && al ? al.kcal / f : null) : src[k];
    if (v == null) return k === "caffeine" ? "" : `<div class="fo"><span>${t(def[0])}</span><b>-</b><i></i></div>`;
    if (k !== "alc") v = v * f;
    if (rule.drain && keep < 1 && rule.drain[k] != null) v *= rule.drain[k];
    const ref = k === "na" && report.profile && report.profile.na_limit ? report.profile.na_limit : def[2];
    const pct = Math.round((v / ref) * 100);
    return `<div class="fo"><span>${t(def[0])}</span><b>${Math.round(v * 10) / 10}${def[1]} · ${pct}%</b><i><u style="width:${Math.min(100, pct)}%"></u></i></div>`;
  }).join("");
  return rows ? `<div class="focus">${rows}</div>` : "";
}
function catBody(src, report) {
  const C = window.RamenCategories, rule = C.rulesFor(src), p = state.profile.portion;
  const btns = (rule.portions || []).map(([label, f]) => {
    const x = C.portionFactor(f, src);
    return x == null ? "" : `<button type="button" data-pf="${x}" class="${Math.abs(p - x) < 0.05 ? "on" : ""}" aria-pressed="${Math.abs(p - x) < 0.05}">${esc(t(label))}</button>`;
  }).join("");
  let html = catFocus(src, report) + `<div class="seg-row" id="cat-pf">${btns}</div>`;
  if (rule.drain) {
    const keep = state.keep == null ? 1 : state.keep;
    html += `<div class="seg-row" id="cat-drain">${[[1, "그대로"], [0.5, "기름·국물 빼기"]].map(([k, l]) => `<button type="button" data-keep="${k}" class="${(keep < 1) === (k < 1) ? "on" : ""}">${t(l)}</button>`).join("")}</div><p class="sub">${t("기름·국물을 뺀 값은 추정입니다.")}</p>`;
  }
  if (rule.alcohol) {
    const al = C.alcohol((src.vol || 0) * p, src.abv);
    html += `<div class="alc-in"><label>${t("도수(%)")}<input id="alc-abv" type="number" inputmode="decimal" min="0" max="96" step="0.1" value="${src.abv || ""}"></label><label>${t("용량(ml)")}<input id="alc-vol" type="number" inputmode="numeric" min="0" max="5000" step="10" value="${src.vol || ""}"></label></div>
      <div class="kv"><span>${t("순수 알코올")}</span><b>${al ? `${al.g}g` : "-"}</b></div>
      <div class="kv"><span>${t(src.alc ? "알코올 열량" : "추정 열량")}</span><b>${al ? `${al.kcal}kcal` : "-"}</b></div>
      <p class="sub">${t("순수 알코올(g) = 용량 × 도수 × 0.789 · 열량은 알코올 1g당 7kcal로 추정")}</p>
      ${src.alcNote ? `<p class="sub">${t(src.alcNote)}${src.alcKcalNote ? ` ${t(src.alcKcalNote)}` : ""}</p>` : ""}
      <button type="button" class="ghost block" id="alc-log" ${al ? "" : "disabled"}>${t("기록하기")}</button>`;
  }
  return html;
}
function bindCat(src, report) {
  if (!$("cat-pf") && !$("alc-abv") && !$("cat-drain")) return;
  const reopen = () => { const top = $("main").scrollTop; openProduct(report.name, state.photoNote, true); $("main").scrollTop = top; };
  if ($("cat-pf")) $("cat-pf").onclick = (event) => {
    const b = event.target.closest("button[data-pf]");
    if (!b) return;
    state.profile.portion = Number(b.dataset.pf);
    saveProfile();
    reopen();
  };
  if ($("cat-drain")) $("cat-drain").onclick = (event) => {
    const b = event.target.closest("button[data-keep]");
    if (!b) return;
    state.keep = Number(b.dataset.keep);
    reopen();
  };
  if ($("alc-log")) $("alc-log").onclick = () => $("save-meal").click();
  if ($("alc-abv")) {
    const save = () => {
      const abv = Number($("alc-abv").value) || null, vol = Number($("alc-vol").value) || null;
      src.abv = abv; src.vol = vol;
      const list = loadJSON(STORE.custom, []);
      const hit = list.find((c) => c.name === src.name);
      if (hit) { hit.abv = abv; hit.vol = vol; saveJSON(STORE.custom, list); }
      reopen();
    };
    $("alc-abv").onchange = save; $("alc-vol").onchange = save;
  }
}
// 국물·소스 선택에 따라 점수에 넣을 나트륨 비율
function naRatio(report, sim) {
  const row = sim && sim.rows.find((r) => r.keep === (state.keep == null ? 1 : state.keep));
  return row && report.values.na ? { ratio: row.mg / report.values.na, mg: row.mg } : { ratio: 1, mg: report.values.na };
}
function scoreInner(src, report, sim) {
  const C = window.RamenCategories;
  if (C && C.of(src) !== "ramen") {
    const r = C.score(src, report.portion, state.keep == null ? 1 : state.keep);
    if (!r) return `<p class="sub">${t(C.of(src) === "alcohol" ? "종합 점수: 도수(%)와 용량(ml)을 입력하면 계산합니다." : "종합 점수: 영양 정보가 없어 계산할 수 없습니다.")}</p>`;
    return `
    <div class="sc-hd"><span class="sc-k">${t("종합 점수")}</span><b class="sc-v">${r.score}<small>/100</small></b><span class="sc ${r.cls}">${esc(N.gradeLabel(r.grade))}</span></div>
    <p class="sc-basis">${t(C.LABEL[C.of(src)])} · ${t(src.dish ? "1인분 기준" : "1개 총량 기준")}</p>
    <div class="sc-gauge"><i style="width:${r.score}%"></i></div>
    <p class="sub">x${report.portion.toFixed(1)}${r.missing ? ` · ${t("일부 값 없음")}` : ""}</p>`;
  }
  const n = naRatio(report, sim);
  const r = N.itemScore(src, report.portion, n.ratio);
  if (!r) return `<p class="sub">${t("종합 점수: 나트륨 정보가 없어 계산할 수 없습니다.")}</p>`;
  return `
    <div class="sc-hd"><span class="sc-k">${t("종합 점수")}</span><b class="sc-v">${r.score}<small>/100</small></b><span class="sc ${r.cls}">${esc(N.gradeLabel(r.grade))}</span></div>
    <p class="sc-basis" title="${esc(t("용량이 작은 제품일수록 점수가 높게 나올 수 있습니다."))}">${t("1개 총량 기준")} · ${t("용량이 작은 제품일수록 점수가 높게 나올 수 있습니다.")}</p>
    <div class="sc-gauge"><i style="width:${r.score}%"></i></div>
    <p class="sub">${t("x{p} · 나트륨 {n}mg 기준", { p: report.portion.toFixed(1), n: Math.round(n.mg) })}${r.missing ? ` · ${t("일부 값 없음")}` : ""}${src._audit && src._audit.check ? ` · ${t("확인 필요")}` : ""}</p>`;
}
function scoreCard(src, report, sim) {
  const keep = state.keep == null ? 1 : state.keep;
  return `<div class="scorebox">
    <div id="score-in">${scoreInner(src, report, sim)}</div>
    ${sim ? `<div class="seg-row" id="score-keep">${sim.rows.map((r) => `<button type="button" class="${r.keep === keep ? "on" : ""}" data-keep="${r.keep}" aria-pressed="${r.keep === keep}">${esc(r.label)}</button>`).join("")}</div>` : ""}
  </div>`;
}
function bindScore(src, report, sim) {
  if (!$("score-keep")) return;
  $("score-keep").onclick = (event) => {
    const button = event.target.closest("button");
    if (!button) return;
    state.keep = Number(button.dataset.keep);
    $("score-keep").querySelectorAll("button").forEach((b) => { b.classList.toggle("on", b === button); b.setAttribute("aria-pressed", String(b === button)); });
    $("score-in").innerHTML = scoreInner(src, report, sim);
  };
}
function altBody(alts) {
  if (!alts.length) return `<div class="empty">${t("같은 계열에서 더 나은 제품을 찾지 못했습니다.")}</div>`;
  const signed = (n) => `${n > 0 ? "+" : ""}${n}`;
  return alts.map((a) => `
    <button type="button" class="alt" data-name="${esc(a.item.name)}">
      <span class="alt-nm"><b>${esc(dn(a.item).replace(/\s*\((?:[\d.]+g|100g당)\)\s*$/, ""))}</b><small>${esc(dbrand(a.item))} · ${Math.round(a.item.na)}mg</small></span>
      <span class="alt-d"><span>${t("{n}mg 나트륨", { n: signed(a.dNa) })}</span><span>${t("{n}점", { n: signed(a.dScore) })}</span></span>
      ${N.badge(a.s)}
    </button>`).join("");
}
function myReviewBody(r) {
  const stars = r ? r.stars : 0;
  return `<div class="card review">
    <div class="stars" id="rv2-stars" role="group" aria-label="${t("별점")}" data-v="${stars}">${[1, 2, 3, 4, 5].map((i) => `<button type="button" class="${i <= stars ? "on" : ""}" data-s="${i}" aria-label="${i}">★</button>`).join("")}</div>
    <input class="search" id="rv2-memo" maxlength="80" placeholder="${esc(t("한 줄 맛 메모"))}" value="${esc(r ? r.memo : "")}">
    <label class="opt-row"><input type="checkbox" id="rv2-again" ${r && r.again ? "checked" : ""}><span><b>${t("다시 사 먹을래요")}</b></span></label>
    <div class="actions"><button type="button" class="primary" id="rv2-save">${t("평가 저장")}</button><button type="button" class="ghost danger" id="rv2-del" ${r ? "" : "disabled"}>${t("삭제")}</button></div>
  </div>`;
}
function bindReview2(name) {
  if (!$("rv2-save")) return;
  const rerender = () => { const top = $("main").scrollTop; renderDetail(); $("main").scrollTop = top; };
  $("rv2-stars").onclick = (event) => {
    const button = event.target.closest("button");
    if (!button) return;
    const v = Number(button.dataset.s) === Number($("rv2-stars").dataset.v) ? 0 : Number(button.dataset.s);   // 같은 별을 다시 누르면 해제
    $("rv2-stars").dataset.v = v;
    $("rv2-stars").querySelectorAll("button").forEach((b) => b.classList.toggle("on", Number(b.dataset.s) <= v));
  };
  $("rv2-save").onclick = async () => {
    const data = { stars: Number($("rv2-stars").dataset.v), memo: $("rv2-memo").value.trim(), again: $("rv2-again").checked };
    if (!data.stars && !data.memo && !data.again) { toast(t("별점·메모·재구매 중 하나는 입력하세요.")); return; }
    await N.reviews.save(name, data);
    toast(t("평가를 저장했습니다."));
    rerender();
  };
  $("rv2-del").onclick = async () => {
    if (!confirm(t("이 제품의 내 평가를 지울까요?"))) return;
    await N.reviews.remove(name);
    toast(t("평가를 지웠습니다."));
    rerender();
  };
}

// 대체 추천 후보: 라면은 정리된 라면 DB(1,224개)에서만 고른다(식약처 원재료 '면 사리'·생면 등을 라면 대신 권하지 않게)
function altPool(item) {
  const C = window.RamenCategories;
  return C && C.of(item) === "ramen" && state.base && state.base.items && state.base.items.length ? state.base.items : state.items;
}
function renderDetail() {
  const report = state.report;
  const p = state.profile;
  const na = report.percents.na;
  const color = na > 100 ? "var(--red)" : na > 50 ? "var(--amber)" : "var(--accent)";
  const total = report.macros.reduce((sum, item) => sum + item.kcal, 0) || 1;
  const note = state.photoNote;
  const day = todayTotals();
  const ctx = agentContext();
  const logged = state.justSaved && state.justSaved.name === report.name
    ? day.done.find((meal) => meal.id === state.justSaved.id) : null;
  const baseNa = day.na - (logged ? logged.na || 0 : 0);
  const baseKcal = day.kcal - (logged ? logged.kcal || 0 : 0);
  // 해외 OFF 제품은 열량·나트륨이 비어(null) 있을 수 있다. 0으로 계산하지 않고 '정보 없음'으로 보여 준다.
  const src = findItem(report.name) || {};
  const noNa = src.na == null;
  const noKcal = src.kcal == null;
  // 주류: 국물·소스 문장 대신 순수 알코올을 하루 기준 20g(목록 점수와 같은 기준)에 견준다
  const alcG = window.RamenCategories && window.RamenCategories.of(src) === "alcohol" ? (window.RamenCategories.alcohol((src.vol || 0) * report.portion, src.abv) || {}).g : null;
  const brief = alcG != null
    ? [{ level: alcG > 20 ? "bad" : alcG > 10 ? "warn" : "ok", text: t("순수 알코올 {g}g · 하루 기준 20g의 {pct}%.", { g: alcG, pct: Math.round((alcG / 20) * 100) }) + (alcG > 20 ? ` ${t("나눠 마시거나 물을 함께 드세요.")}` : "") }]
      .concat(A.allergyHits(report.allergy, ctx.mine).length ? [{ level: "bad", text: t("알레르기 주의: {list} 포함.", { list: A.allergyHits(report.allergy, ctx.mine).map(tv).join(", ") }) }] : [])
    : noNa
    ? [{ level: "warn", text: t("나트륨 정보 없음 · 포장 영양성분표를 찍어 보완하면 분석됩니다.") }]
      .concat(A.allergyHits(report.allergy, ctx.mine).length ? [{ level: "bad", text: t("알레르기 주의: {list} 포함.", { list: A.allergyHits(report.allergy, ctx.mine).map(tv).join(", ") }) }] : [])
    : src.dish
    ? dishBrief(src, report, ctx.ref.na, baseNa).concat(A.allergyHits(report.allergy, ctx.mine).length ? [{ level: "bad", text: t("알레르기 주의: {list} 포함.", { list: A.allergyHits(report.allergy, ctx.mine).map(tv).join(", ") }) }] : [])
    : A.briefDetail(report, Object.assign(ctx, { todayNa: baseNa, todayKcal: baseKcal }));
  const catX = window.RamenCategories && window.RamenCategories.of(src) !== "ramen";   // 과자·죽·캔·주류는 국물 시뮬레이션 대신 카테고리 옵션
  const sim = noNa || catX ? null : A.simulate(report, { ref: ctx.ref, todayNa: baseNa, evo: ctx.evo });
  const allergyHit = A.allergyHits(report.allergy, ctx.mine);
  const source = note && note.created ? t("새로 저장") : note && note.barcode ? t("바코드 {code}", { code: note.barcode }) : "";
  // 접기/펴기 섹션: 핵심(이미지·요약 링·먹음/공유)은 항상 펼침, 나머지는 제목 줄로 접는다. 접힌 상태에서는 한 줄 요약이 보인다.
  const nf = (n) => Math.round(Number(n) || 0).toLocaleString(window.RamenRegion ? window.RamenRegion.numLocale() : "en-US");
  const dRows = report.diseases.flatMap((g) => g.rows);
  const nBad = dRows.filter((r) => r.level === "위험").length;
  const nWarn = dRows.filter((r) => r.level === "주의").length;
  const diseaseSum = nBad || nWarn ? [nWarn ? t("주의 {n}", { n: nWarn }) : "", nBad ? t("위험 {n}", { n: nBad }) : ""].filter(Boolean).join(" · ") : t("모두 양호");
  const nutriSum = noNa ? t("나트륨 정보 없음") : `${t("나트륨")} ${nf(report.values.na)}mg · ${tv(report.levels.na)}`;
  const nutriBody = `
    ${basisBlock(src)}
    <div class="metrics">
      ${noKcal ? metric("열량", "-", "kcal", "", t("정보 없음")) : metric("열량", report.values.kcal, "kcal", report.percents.kcal, report.levels.kcal)}
      ${metric("탄수화물", report.values.carbo, "g", report.percents.carbo, report.levels.carbo)}
      ${metric("포화지방", report.values.sat_fat, "g", report.percents.sat_fat, report.levels.sat_fat)}
      ${metric("당류", report.values.sugar, "g", report.percents.sugar, report.levels.sugar)}
    </div>
    ${window.RamenCharts ? `
    <h3>${t("1일 권장량 대비")}</h3>
    <div class="card ch-card">${window.RamenCharts.gauges(gaugeRows(report, noNa, noKcal))}</div>` : ""}
    <h3>${t("열량 구성")}</h3>
    <div class="card ch-card">
      ${window.RamenCharts ? window.RamenCharts.donut(report.macros, noKcal ? null : report.values.kcal) : `
      <div class="stack">${report.macros.map((item) => `<i style="width:${(item.kcal / total) * 100}%"></i>`).join("")}</div>
      <div class="legend">${report.macros.map((item) => `<span>${esc(t(item.name))} ${item.kcal}</span>`).join("")}</div>`}
    </div>`;
  const diseaseBody = report.diseases.map((group) => `
      <section class="card">
        <b>${esc(t(group.title))}</b>
        ${group.rows.map((row) => `
          <div class="row">
            <div class="top"><span>${esc(t(row.label))} ${esc(row.amount)}${esc(row.unit)}</span><b class="${levelClass(row.level)}">${esc(row.text ? t(row.text) : `${tv(row.level)} ${row.percent}%`)}</b></div>
            <div class="bar"><i class="${levelClass(row.level)}" style="width:${Math.min(row.percent, 100)}%;background:currentColor"></i></div>
            <div class="desc">${esc(t(row.desc))}</div>
          </div>`).join("")}
        ${group.warnings.map((text) => `<div class="warnbox">${esc(t(text))}</div>`).join("")}
      </section>`).join("");
  const found = report.allergy || [];
  const noIng = !(src.ingredients || src.ingredients_ko || report.ingredients);
  const ingBody = `
    <div class="card">
      <div class="tagline">${found.map((name) => `<span class="tag${ctx.mine.has(name) ? " hit" : ""}">${esc(tv(name))}</span>`).join("") || (noIng ? "" : `<span class="sub">${t("검출된 주의 성분 없음")}</span>`)}</div>
      <p class="sub ing-note">${noIng ? t("원재료 정보 미등록 · 포장지 확인") : t("원재료 글자와 표기 알레르기에서 자동 검출 · 포장 표시를 꼭 확인하세요")}</p>
      <div class="kv"><span>${t("알레르기")}</span><b>${esc((report.allergy || []).map(tv).join(", ") || "-")}</b></div>
      ${noIng ? "" : `<div class="kv"><span>${t("원재료")}</span><b style="text-align:right;font-weight:500;max-width:70%">${esc(dingredients(src.name ? src : report))}</b></div>`}
      ${report.note ? `<div class="kv"><span>${t("출처")}</span><b style="text-align:right;font-weight:500;max-width:70%">${esc(noteText(report.note, src))}</b></div>` : ""}
    </div>`;
  const tipsBody = report.tips.map((tip) => `<div class="tip ${tip.level === "warn" ? "warn" : ""}">${esc(tip.text)}</div>`).join("");
  const W = (id, title, body, sum, def) => (window.RamenAcc ? window.RamenAcc.wrap(id, title, body, sum, def) : `<h3>${esc(title)}</h3>${body}`);
  const alts = src.name ? N.alternatives(altPool(src), src, ctx.mine, 3) : [];
  const review = N.reviews.get(report.name);
  const accAlt = src.name && !noNa ? W("x-alt", t("같은 계열 대체 라면"), altBody(alts), alts.length ? t("{n}건", { n: alts.length }) : t("없음"), true) : "";
  const accReview = W("x-review", t("내 평가"), myReviewBody(review), review ? `★${review.stars || "-"}${review.again ? ` · ${t("재구매")}` : ""}` : t("기록 없음"), true);
  const accIds = [...(brief.length ? [["x-brief", true]] : []), ...(sim ? [["x-sim", true]] : []), ["x-nutri", true], ["x-disease", false], ["x-ing", false], ["x-tips", false], ...(src.name && !noNa ? [["x-alt", true]] : []), ["x-review", true]];
  const accBar = window.RamenAcc ? window.RamenAcc.bar(accIds) : "";
  const accBrief = brief.length ? W("x-brief", t("오늘 요약"), A.render(brief, ""), brief[0].text, true) : "";
  const accSim = sim ? W("x-sim", t("국물 시뮬레이션"), A.renderSim(sim, true), `${t("권장")} · ${sim.pick.label} · ${nf(sim.pick.mg)}mg`, true) : "";
  const accCat = catX ? W("x-cat", t(window.RamenCategories.rulesFor(src).title), catBody(src, report), catSummary(src), true) : "";
  const accNutri = W("x-nutri", t("영양 성분"), nutriBody, nutriSum, true);
  const accDisease = W("x-disease", t("만성질환"), diseaseBody, diseaseSum, false);
  const accIng = W("x-ing", t("원재료 · 알레르기"), ingBody, (report.allergy || []).length ? `${(report.allergy || []).map(tv).join(", ")}${noIng ? ` · ${t("원재료 미등록")}` : ""}` : noIng ? t("원재료 정보 미등록 · 포장지 확인") : t("알레르기 없음"), false);
  const accTips = W("x-tips", t("조리"), tipsBody, t("{n}건", { n: report.tips.length }), false);
  $("main").innerHTML = `
    <article class="card">
      ${productFigure(src, report)}
      ${photoButtons()}
      <h2>${esc(dn(src.name ? src : report))}</h2>
      <div class="meta">
        <span class="pill">${esc(report.brand && report.brand !== "-" ? dbrand(src.name ? src : report) : tv(report.country))}</span>${src.seller ? `<span class="pill">${esc(sellerText(src))}</span>` : ""}
        ${notRamen(src) ? "" : `<span class="pill">${esc(tv(report.cook))}</span>`}
        ${notRamen(src) ? "" : `<span class="pill">${esc(tv(report.spiciness))}</span>`}
        ${source ? `<span class="badge ok">${esc(source)}</span>` : ""}
        ${logged ? `<span class="badge ok">${esc(t("{meal} 기록됨", { meal: tv(logged.category) }))}</span>` : ""}
        ${srcBadge(src)}${auditBadges(src)}
      </div>
      ${src.source === "off" && !(src.fetched && src.country === offCountry()) ? `<div class="src-warn">${t("해외판 기준 · 국내 제품과 다를 수 있음")}</div>` : ""}
      ${src._audit && src._audit.check ? `<div class="warnbox" style="margin:8px 0 0">${(src._audit.math || []).length ? `<b class="mathbad">${t("수치 오차 의심 (포장지 확인 필요)")}</b><br>` : `${t("확인 필요")} · `}${esc(src._audit.reasons.join(" · "))}${src.verified === false || (src._audit.math || []).length ? `<br><button type="button" class="linkbtn" id="fix-values">${t("값 수정·제보 (저장하면 확인 완료)")}</button>` : ""}</div>` : ""}
      ${src.verified === true && src.vsrc ? `<p class="vtag${isAiEst(src) ? " aiest" : ""}">${t(VSRC_TEXT[src.vsrc] || "검증됨")}</p>` : ""}
      ${officialHtml(src)}
      ${src._audit && src._audit.converted ? `<div class="tip" style="margin:8px 0 0">${t("100g 기준 값으로 보여 {w}g 1개 기준으로 환산했습니다.", { w: Math.round(src.weight) })}</div>` : ""}
      ${allergyHit.length ? `<div class="alert-bad">${A.icon("alert")}${t("알레르기 충돌")} · ${esc(allergyHit.map(tv).join(", "))}</div>` : ""}
      <div class="hero">
        <div class="ring" style="--p:${noNa ? 0 : Math.min(na, 100)};--c:${color}">
          <span><strong>${noNa ? "?" : `${na}%`}</strong><em>NA</em></span>
        </div>
        <div>
          <div class="big">${noNa ? t("정보 없음") : `${report.values.na.toLocaleString((window.RamenRegion ? window.RamenRegion.numLocale() : "en-US"))}<small>mg</small>`}</div>
          <p class="sub">${t("기준 {n}mg", { n: report.profile.na_limit.toLocaleString((window.RamenRegion ? window.RamenRegion.numLocale() : "en-US")) })} · ${esc(report.grams)}g · x${report.portion.toFixed(1)}${Math.abs(report.portion - 1) < 0.001 ? "" : ` · <button type="button" class="linkbtn" id="portion-reset-top">${t("1개로 되돌리기")}</button>`}</p>
          ${baseNa ? `<p class="sub">${t("오늘 누적 {n}mg", { n: Math.round(baseNa).toLocaleString((window.RamenRegion ? window.RamenRegion.numLocale() : "en-US")) })}${logged ? ` ${t("(이 기록 제외)")}` : ""}</p>` : ""}
        </div>
      </div>
      ${scoreCard(src, report, sim)}
    </article>
    ${accBar}
    ${accBrief}
    ${accSim}${accCat}
    <label class="field" id="portion-label">${t("섭취량")} · x${Number(p.portion).toFixed(1)}</label>
    <p class="portion-note" id="portion-note" ${Math.abs(p.portion - 1) < 0.001 ? "hidden" : ""}><span id="portion-note-t">${t("현재 x{n} 적용됨", { n: Number(p.portion).toFixed(1) })}</span> · <button type="button" class="linkbtn" id="portion-reset">${t("1개로 되돌리기")}</button></p>
    <input class="range" id="portion" type="range" min="0.3" max="1.5" step="0.1" value="${p.portion}">
    ${accNutri}
    ${accDisease}
    ${accIng}
    ${accTips}
    ${accAlt}
    ${accReview}
    ${src.name ? `<div class="actions fixrow"><button type="button" class="ghost" id="fix-photo">${A.icon("camera")}${t("포장지 사진으로 보정")}</button><button type="button" class="ghost" id="fix-num">${t("숫자 직접 수정")}</button></div>` : ""}
    ${srcInfoHtml(src)}
    <h3>${t("기록")}</h3>
    <div class="chips meals" id="meals">
      ${MEAL_NAMES.map((name) => `<button class="choice ${p.meal === name ? "on" : ""}" data-meal="${name}">${tv(name)}</button>`).join("")}
    </div>
    <div class="actions" style="margin-top:6px">
      <button class="primary" id="save-meal">${A.icon("check")}${t("먹음")}</button>
      <button class="ghost" id="share">${A.icon("share")}${t("공유")}</button>
    </div>
    ${src.name ? `<button type="button" class="ghost block" id="cmp-add" style="margin-top:8px">${t(C.has(src.name) ? "비교에서 빼기" : "비교 담기")}</button>` : ""}
    <p class="sub" style="margin-top:14px">${t("참고용 정보 · 질환이 있으면 의료진 안내가 우선입니다.")}</p>`;
  bindScore(src, report, sim);
  bindCat(src, report);
  if ($("cmp-add")) $("cmp-add").onclick = () => { const on = C.toggle(src.name); $("cmp-add").textContent = t(on ? "비교에서 빼기" : "비교 담기"); };
  bindReview2(report.name);
  $("main").querySelectorAll(".alt[data-name]").forEach((b) => { b.onclick = () => openProduct(b.dataset.name); });
  // 확인 화면을 현재 값으로 채워 연다. 저장하면 내 값이 우선(내 기기 검증 완료)이 되고 외부 데이터가 덮어쓰지 않는다.
  const fixNum = () => openReview(fixDraft(src, true), { source: "manual", barcode: src.barcode || "", basis: "", keepName: src.name, est: isAiEst(src) ? src.vsrc : "", pkg: !!src.ai_pkg });
  if ($("fix-values")) $("fix-values").onclick = fixNum;
  if ($("fix-num")) $("fix-num").onclick = fixNum;
  if ($("fix-photo")) $("fix-photo").onclick = () => { state.photoFor = { barcode: src.barcode || "", draft: fixDraft(src, false), ref: refOf(src), keepName: src.name }; pickLabelPhoto(); };
  $("portion").oninput = (event) => {
    state.profile.portion = Number(event.target.value);
    saveProfile();
    $("portion-label").textContent = `${t("섭취량")} · x${state.profile.portion.toFixed(1)}`;
    $("portion-note").hidden = Math.abs(state.profile.portion - 1) < 0.001;
    $("portion-note-t").textContent = t("현재 x{n} 적용됨", { n: state.profile.portion.toFixed(1) });
  };
  if ($("portion-reset-top")) $("portion-reset-top").onclick = () => $("portion-reset").click();
  $("portion-reset").onclick = () => {
    state.profile.portion = 1;
    saveProfile();
    const top = $("main").scrollTop;
    openProduct(report.name, state.photoNote, true);
    $("main").scrollTop = top;
  };
  $("portion").onchange = () => {
    const top = $("main").scrollTop;
    openProduct(report.name, state.photoNote, true);
    $("main").scrollTop = top;
  };
  $("meals").onclick = (event) => {
    const button = event.target.closest("button");
    if (!button) return;
    state.profile.meal = button.dataset.meal;
    saveProfile();
    $("meals").querySelectorAll("button").forEach((b) => b.classList.toggle("on", b === button));
  };
  bindProductFigure(src);
  bindPhotoButtons(report.name);
  $("save-meal").onclick = () => {
    let rep = report;
    const Cx = window.RamenCategories;
    if (Cx && Cx.of(src) === "alcohol" && report.values.kcal == null) {   // 영양성분이 없으면 도수·용량으로 계산한 열량을 기록
      const al = Cx.alcohol((src.vol || 0) * state.profile.portion, src.abv);
      if (al) rep = Object.assign({}, report, { values: Object.assign({}, report.values, { kcal: al.kcal }), percents: Object.assign({}, report.percents, { kcal: Math.round((al.kcal / (report.profile.kcal_limit || 2000)) * 100) }) });
    }
    const saved = saveAnalyzedMeal(rep, state.profile.meal);
    if (saved) state.justSaved = { name: report.name, id: saved.id };
    toast(t("{meal} 기록 · {time}", { meal: tv(state.profile.meal), time: nowTime() }));
    const top = $("main").scrollTop;
    renderDetail();
    $("main").scrollTop = top;
  };
  $("share").onclick = async () => {
    try {
      if (navigator.share) await navigator.share({ title: report.name, text: report.share });
      else {
        await navigator.clipboard.writeText(report.share);
        toast(t("분석 문구를 복사했습니다."));
      }
    } catch (error) {
      if (error && error.name === "AbortError") return;
      toast(t("공유하지 못했습니다."));
    }
  };
}

/* ---------- 식단 ---------- */
// 식단 기록에 남기는 분류·순수 알코올(g): 리포트가 주류를 영양 점수와 따로 요약하는 데 쓴다.
function mealCat(name) { const it = findItem(name), C2 = window.RamenCategories; return it && C2 ? C2.of(it) : "ramen"; }
function mealAlc(report) {
  const it = findItem(report.name), C2 = window.RamenCategories;
  if (!it || !C2 || C2.of(it) !== "alcohol") return undefined;
  const al = C2.alcohol((it.vol || 0) * report.portion, it.abv);
  return al ? al.g : undefined;
}
function saveAnalyzedMeal(report, meal) {
  // 불러오기로 받은 제품을 먹었다고 기록하면 '내 DB'로 승격해, 외부 캐시 정리와 상관없이 기록이 제품을 찾을 수 있게 한다.
  const src0 = findItem(report.name);
  if (src0 && src0.fetched && !src0.custom) {
    const mine = loadJSON(STORE.custom, []);
    if (!mine.some((c) => c.name === src0.name)) { mine.push(Object.assign({}, src0, { custom: true, fetched: false, note: `${t(src0.source === "mfds" ? "식약처 공식 DB" : "오픈푸드DB")} · ${todayStr()}` })); saveJSON(STORE.custom, mine); rebuildItems(); }
  }
  const v = report.values;
  const pc = report.percents;
  const list = meals();
  const entry = {
    id: Date.now(),
    title: `[${meal}] 식단 기록: ${report.name} (x${report.portion.toFixed(1)}배)`,
    item: report.name,
    cat: mealCat(report.name),
    alc: mealAlc(report),
    allergy: report.allergy || [],
    category: meal,
    date: todayStr(),
    time: nowTime(),
    status: "완료",
    description: [
      "[섭취 영양 정보]",
      v.kcal == null ? "- 열량: 정보 없음" : `- 열량: ${v.kcal} kcal (일일 권장량의 ${pc.kcal}%)`,
      v.na == null ? "- 나트륨: 정보 없음" : `- 나트륨: ${v.na} mg (일일 권장량의 ${pc.na}%)`,
      v.sat_fat == null ? "- 포화지방: 정보 없음" : `- 포화지방: ${v.sat_fat} g (일일 권장량의 ${pc.sat_fat}%)`,
      v.carbo == null ? "- 탄수화물: 정보 없음" : `- 탄수화물: ${v.carbo} g (일일 권장량의 ${pc.carbo}%)`,
      v.pro == null ? "- 단백질: 정보 없음" : `- 단백질: ${v.pro} g`,
    ].join("\n"),
    kcal: v.kcal == null ? 0 : v.kcal,   // 하루 합계용 숫자. 모르는 값이었다는 사실은 unk 에 남겨 화면에서 '정보 없음'으로 보인다
    na: v.na == null ? 0 : v.na,
  };
  for (const k of ["carbo", "pro", "fat"]) if (v[k] != null) entry[k] = v[k];   // 목표 카드(탄·단·지)용 숫자. 모르면 칸을 두지 않는다
  const unk = ["kcal", "na"].filter((k) => v[k] == null);
  if (unk.length) entry.unk = unk;
  list.push(entry);
  saveMeals(list);
  if (window.RamenEvolution) window.RamenEvolution.refreshProfile();   // 식단이 늘 때마다 내 패턴 갱신
  return entry;
}

function nutrientFrom(desc, keyword, unit) {
  const found = new RegExp(`${keyword}:\\s*([0-9.,]+)\\s*${unit}`).exec(desc || "");
  return found ? Number(found[1].replace(/,/g, "")) || 0 : 0;
}

function mealCatBadge(item) {   // 기록 카드의 작은 분류 배지: 탭하면 그 제품 상세로
  const C2 = window.RamenCategories;
  return C2 ? `<button type="button" class="src cat mcat" data-open-meal="${esc(item.name)}">${t(C2.LABEL[C2.of(item)])}</button> ` : "";
}
function mealCard(meal) {
  const name = A.itemNameOf(meal) || String(meal.title || "").replace(/^\[[^\]]+\]\s*/, "");
  const done = meal.status === "완료";
  const item = findItem(name);
  const hit = A.allergyHits(meal.allergy || (item && item.allergy) || [], new Set(state.profile.allergies || []));
  return `
    <article class="card meal">
      <div>
        <div class="t">${item ? mealCatBadge(item) : ""}${esc(dn(name))}${hit.length ? ` <span class="badge bad">${esc(hit.map(tv).join(", "))}</span>` : ""}</div>
        <div class="m">${esc(meal.time)} · ${esc(tv(meal.category || ""))}${meal.kcal || meal.na || meal.unk ? ` · ${(meal.unk || []).includes("kcal") ? "-" : Math.round(meal.kcal)} kcal · Na ${(meal.unk || []).includes("na") ? t("정보 없음") : `${Math.round(meal.na).toLocaleString((window.RamenRegion ? window.RamenRegion.numLocale() : "en-US"))}mg`}` : ""}</div>
      </div>
      <div class="ops">
        <span class="badge ${done ? "ok" : ""}">${done ? t("먹음") : t("대기")}</span>
        <button class="icon-btn" data-status="${meal.id}" aria-label="${done ? t("대기로") : t("먹음")}">${A.icon(done ? "undo" : "check")}</button>
        <button class="icon-btn danger" data-del="${meal.id}" aria-label="${t("삭제")}">${A.icon("trash")}</button>
      </div>
    </article>`;
}

// 최근에 기록한 서로 다른 라면 3개 (가장 최근 기록을 그대로 다시 쓴다: 분량·국물 선택 유지)
function recentMeals() {
  const seen = new Map();
  meals().slice().sort((a, b) => `${b.date} ${b.time}`.localeCompare(`${a.date} ${a.time}`) || b.id - a.id).forEach((meal) => {
    const name = A.itemNameOf(meal);
    if (name && findItem(name) && !seen.has(name) && seen.size < 3) seen.set(name, meal);
  });
  return [...seen.entries()];
}
function recentChips() {
  const list = recentMeals();
  if (!list.length) return "";
  return `<div class="recent"><span class="sub">${t("최근 먹은 라면 · 탭하면 오늘에 추가")}</span><div class="qchips" id="recent">${list.map(([name], i) => `<button type="button" data-recent="${i}">+ ${esc(dn(name).replace(/\s*\((?:[\d.]+g|100g당)\)\s*$/, ""))}</button>`).join("")}</div></div>`;
}
function addRecent(index) {
  const found = recentMeals()[index];
  if (!found) return;
  const [name, last] = found;
  const list = meals();
  const entry = Object.assign({}, last, { id: Date.now(), date: todayStr(), time: nowTime(), status: "완료" });
  delete entry.upd;
  list.push(entry);
  saveMeals(list);
  if (window.RamenEvolution) window.RamenEvolution.refreshProfile();
  renderDiary();
  toast(t("오늘 식단에 추가: {n}", { n: dn(name) }));
}

function renderDiary() {
  const list = meals().sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`));
  const today = todayStr();
  const done = list.filter((meal) => meal.date === today && meal.status === "완료");
  const kcal = done.reduce((sum, meal) => sum + (meal.kcal || 0), 0);
  const na = done.reduce((sum, meal) => sum + (meal.na || 0), 0);
  const ref = E.adjustedRef(state.profile.sex, state.profile.age, state.profile.condition);
  const tabs = [["today", "오늘"], ["cal", "달력"], ["add", "추가"]];
  let body = "";
  if (state.diary === "today") {
    const shown = list.filter((meal) => meal.date === today);
    const day = todayTotals();
    const naPct = Math.round((na / ref.na) * 100);
    const kcalPct = Math.round((kcal / ref.kcal) * 100);
    const avgNa = state.base.items.reduce((s, i) => s + i.na, 0) / state.base.items.length;
    const brief = A.briefDiary(Object.assign(agentContext(), { done: day.done, waiting: day.waiting, items: state.items, avgNa }));
    const cls = (pct) => (pct > 100 ? "lv-위험" : pct > 80 ? "lv-주의" : "lv-양호");
    body = `
      ${recentChips()}
      ${C.report()}
      ${C.weekly ? C.weekly() : ""}
      <div class="stat-row">
        <div><div class="k">NA mg</div><div class="v ${cls(naPct)}">${Math.round(na).toLocaleString((window.RamenRegion ? window.RamenRegion.numLocale() : "en-US"))}</div></div>
        <div><div class="k">NA %</div><div class="v ${cls(naPct)}">${naPct}</div></div>
        <div><div class="k">KCAL</div><div class="v ${cls(kcalPct)}">${Math.round(kcal).toLocaleString((window.RamenRegion ? window.RamenRegion.numLocale() : "en-US"))}</div></div>
        <div><div class="k">${t("끼니")}</div><div class="v">${done.length}<small class="sub">/${shown.length}</small></div></div>
      </div>
      <div class="bar" style="margin:0 0 10px"><i class="${naPct > 100 ? "over" : naPct > 80 ? "hot" : ""}" style="width:${Math.min(100, naPct)}%"></i></div>
      ${window.RamenGoals ? window.RamenGoals.cards(ref, done) : ""}
      ${A.render(brief, t("오늘 요약"))}
      ${window.RamenAcc ? window.RamenAcc.bar([["report", true], ["d-trend", true], ["d-type", false], ["d-time", false]]) : ""}
      ${window.RamenGenesis ? window.RamenGenesis.reportCard() : ""}
      ${window.RamenCharts ? window.RamenCharts.diaryPanel() : ""}
      <h3>${t("오늘")}</h3>
      ${shown.map(mealCard).join("") || `<div class="empty">${t("기록 없음")}</div>`}`;
  } else if (state.diary === "cal") {
    const cursor = state.day || today;
    const [year, month] = cursor.split("-").map(Number);
    const start = (new Date(year, month - 1, 1).getDay() + 6) % 7;
    const days = new Date(year, month, 0).getDate();
    const cells = [];
    for (let i = 0; i < start; i += 1) cells.push("<b></b>");
    for (let day = 1; day <= days; day += 1) {
      const key = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
      const has = list.some((meal) => meal.date === key);
      cells.push(`<button class="${has ? "has" : ""} ${cursor === key ? "on" : ""}" data-day="${key}">${day}</button>`);
    }
    const picked = list.filter((meal) => meal.date === cursor);
    body = `
      <div class="card">
        <div class="brand" style="margin-bottom:8px"><b>${year}.${String(month).padStart(2, "0")}</b>
          <span><button class="icon-btn" id="prev" aria-label="${t("이전 달")}">${A.icon("back")}</button> <button class="icon-btn" id="next" aria-label="${t("다음 달")}" style="transform:scaleX(-1)">${A.icon("back")}</button></span>
        </div>
        <div class="cal">${["월", "화", "수", "목", "금", "토", "일"].map((d) => `<b>${t(d)}</b>`).join("")}${cells.join("")}</div>
      </div>
      ${picked.map(mealCard).join("") || `<div class="empty">${t("기록 없음")}</div>`}`;
  } else {
    body = `
      ${quickFoodsHtml()}
      <label class="field">${t("식사")}</label>
      <div class="chips meals" id="add-meal">
        ${MEAL_NAMES.map((name) => `<button class="choice ${state.profile.meal === name ? "on" : ""}" data-meal="${name}">${tv(name)}</button>`).join("")}
      </div>
      <label class="field">${t("제목")}</label>
      <input class="input" id="meal-title" placeholder="${t("예: 닭가슴살 샐러드")}">
      <label class="field">${t("날짜")}</label>
      <input id="meal-date" type="date" value="${today}">
      <label class="field">${t("시간")}</label>
      <input id="meal-time" type="time" value="12:00">
      <label class="field">${t("메모")}</label>
      <textarea id="meal-desc" placeholder="${t("열량: 500 kcal, 나트륨: 800 mg")}"></textarea>
      <button class="primary block" id="add-btn" style="margin-top:12px">${A.icon("plus")}${t("추가")}</button>`;
  }
  $("main").innerHTML = `
    <div class="chips" id="diary-tabs">
      ${tabs.map(([id, label]) => `<button class="${state.diary === id ? "on" : ""}" data-diary="${id}">${t(label)}</button>`).join("")}
    </div>
    ${body}`;
  C.bindReport();
  if (C.bindWeekly) C.bindWeekly();
  bindQuick();
  if (window.RamenGoals) window.RamenGoals.bindCards(renderDiary, ref);   // 목표·체중 카드
  if ($("recent")) $("recent").onclick = (event) => { const chip = event.target.closest("[data-recent]"); if (chip) addRecent(Number(chip.dataset.recent)); };
  $("diary-tabs").onclick = (event) => {
    const button = event.target.closest("button");
    if (!button) return;
    state.diary = button.dataset.diary;
    renderDiary();
  };
  $("main").querySelectorAll("[data-status]").forEach((button) => {
    button.onclick = () => {
      const all = meals();
      const meal = all.find((m) => String(m.id) === button.dataset.status);
      if (meal) { meal.status = meal.status === "완료" ? "대기중" : "완료"; meal.upd = Date.now(); }   // upd: 동기화 병합에서 최신 쪽을 고르는 기준
      saveMeals(all);
      renderDiary();
    };
  });
  $("main").querySelectorAll("[data-open-meal]").forEach((button) => { button.onclick = () => openProduct(button.dataset.openMeal); });
  $("main").querySelectorAll("[data-del]").forEach((button) => {
    button.onclick = () => {
      if (!confirm(t("이 식단 기록을 지울까요?"))) return;
      saveMeals(meals().filter((m) => String(m.id) !== button.dataset.del));
      if (window.RamenGenesis) window.RamenGenesis.tomb(button.dataset.del);   // 동기화 때 다른 기기에서 되살아나지 않게 삭제 표시
      renderDiary();
    };
  });
  if ($("prev")) {
    const shift = (delta) => {
      const [year, month] = (state.day || today).split("-").map(Number);
      const next = new Date(year, month - 1 + delta, 1);
      state.day = todayStr(next);
      renderDiary();
    };
    $("prev").onclick = () => shift(-1);
    $("next").onclick = () => shift(1);
    $("main").querySelectorAll("[data-day]").forEach((button) => {
      button.onclick = () => { state.day = button.dataset.day; renderDiary(); };
    });
  }
  if ($("add-meal")) {
    $("add-meal").onclick = (event) => {
      const button = event.target.closest("button");
      if (!button) return;
      state.profile.meal = button.dataset.meal;
      saveProfile();
      $("add-meal").querySelectorAll("button").forEach((b) => b.classList.toggle("on", b === button));
    };
    $("add-btn").onclick = () => {
      const title = $("meal-title").value.trim();
      if (!title) {
        toast(t("식단 제목을 입력하세요."));
        return;
      }
      const desc = $("meal-desc").value;
      const all = meals();
      all.push({
        id: Date.now(),
        title: `[${state.profile.meal}] ${title}`,
        category: state.profile.meal,
        date: $("meal-date").value || today,
        time: $("meal-time").value || "12:00",
        status: "대기중",
        description: desc,
        kcal: nutrientFrom(desc, "(?:열량|Calories|kcal)", "kcal"),
        na: nutrientFrom(desc, "(?:나트륨|Sodium|Na)", "mg"),
      });
      saveMeals(all);
      toast(t("식단을 추가했습니다."));
      state.diary = "today";
      renderDiary();
    };
  }
}

/* ---------- 촬영: 실시간 바코드 + 사진 분석 ---------- */
const cam = { stream: null, timer: null, busy: false };

/* ---------- 진단 로그: 실물 바코드가 어디서 막히는지 보여 준다 ---------- */
const DIAG_KEY = "ramen-diag";
const diag = { on: localStorage.getItem(DIAG_KEY) === "1", tries: 0, last: null, lastReason: "", log: [] };

function diagLog(text) {
  const time = new Date().toTimeString().slice(0, 8);
  diag.log.unshift(`${time} ${text}`);
  if (diag.log.length > 12) diag.log.length = 12;
  paintDiag();
}

function diagBody() {
  const s = diag.last;
  const rows = [];
  if (s) {
    const digits = s.code ? `${s.code} · OK`
      : s.topCode ? t("{code} ({n}줄, 2줄 이상 필요)", { code: s.topCode, n: s.topVotes })
      : s.badCode ? `${s.badCode} · ${t("체크섬 불일치")}`
      : "-";
    rows.push(`<div>${t("시도")} #${diag.tries} · ${esc(t(s.area || ""))} ${esc(s.size || "")}</div>`);
    rows.push(`<div>${t("읽힌 숫자")}: <b>${esc(digits)}</b></div>`);
    rows.push(`<div>${t("대비 {c}/255 · 선명도 {s} · 반사 {g}% · 바코드 후보 {n}줄", { c: Math.round(s.contrast), s: (s.sharp || 0).toFixed(2), g: Math.round((s.glare || 0) * 100), n: s.barcodeLines })}</div>`);
    if (s.passes) rows.push(`<div>${t("전처리")}: <b>${esc(window.RamenEnhance.summary(s.passes))}</b></div>`);
    rows.push(`<div class="${s.code ? "lv-양호" : "lv-주의"}">${t("상태")}: ${esc(t(s.reason))}</div>`);
  } else {
    rows.push(`<div>${t("아직 스캔 시도가 없습니다.")}</div>`);
  }
  if (diag.log.length) rows.push(`<ol>${diag.log.map((line) => `<li>${esc(line)}</li>`).join("")}</ol>`);
  return rows.join("");
}

function paintDiag() {
  const node = $("diag-body");
  if (node) node.innerHTML = diagBody();
}

function diagPanel(live) {
  return `
    <div class="diag">
      <button class="diag-toggle" id="diag-toggle">${A.icon("pulse")}${diag.on ? t("진단 끄기") : t("진단")}</button>
      ${diag.on && !live ? `<div class="diag-body" id="diag-body">${diagBody()}</div>` : ""}
    </div>`;
}

/* ---------- 스캔 파이프라인 1줄 표시등: 로컬 DB → OFF → OCR → AI 서버리스 보조 ---------- */
// 진행 순서: ① 바코드 → ② 온디바이스 OCR → ③ 로컬 DB(바코드 연결·이름 퍼지) → ④ 오픈푸드DB → ⑤ 보조 판독. 칸마다 대기/진행/완료/건너뜀/없음/실패를 글자로도 구분한다.
const PIPE_STEPS = [["barcode", "바코드"], ["ocr", "온디바이스 OCR"], ["local", "로컬 DB"], ["off", "오픈푸드DB"], ["ai", "보조 판독"]];
const PIPE_WORD = { run: "진행", ok: "완료", skip: "건너뜀", miss: "없음", fail: "실패" };
const pipeBlank = () => ({ barcode: "", ocr: "", local: "", off: "", ai: "", note: "" });
state.pipe = Object.assign(pipeBlank(), { note: "대기" });

function pipeHtml() {
  return PIPE_STEPS.map(([key, label]) => `<span class="st ${state.pipe[key] || "wait"}">${t(label)}${PIPE_WORD[state.pipe[key]] ? `<em>${t(PIPE_WORD[state.pipe[key]])}</em>` : ""}</span>`).join(`<span class="sep">›</span>`)
    + `<span class="msg">${esc(t(state.pipe.note || ""))}</span>`;
}

function setPipe(update, reset) {
  if (reset) state.pipe = pipeBlank();
  Object.assign(state.pipe, update);
  if ($("pipe")) $("pipe").innerHTML = pipeHtml();
  if ($("pb-step")) $("pb-step").textContent = t(state.pipe.note || "");
}

function cameraSupported() {
  return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.isSecureContext);
}

function setCamMsg(text) {
  state.cameraMsg = text;
  const node = $("cam-msg");
  if (!node) return;
  node.textContent = text;
  node.hidden = !text;
  node.className = text ? "warnbox" : "";
  node.style.margin = "0 0 8px";
}

async function startCamera() {
  if (cam.stream) return;
  state.fail = null;
  state.cands = null;
  state.crop = null;
  state.photoFor = null;
  state.scan = null;
  state.qr = null;
  try {
    cam.stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } },
      audio: false,
    });
  } catch (error) {
    cam.stream = null;
    state.cameraMsg = error && error.name === "NotAllowedError"
      ? t("카메라 권한이 막혀 있습니다. 브라우저 설정에서 카메라를 허용하거나 사진을 고르세요.")
      : t("카메라를 찾지 못했습니다. 사진을 고르세요.");
    renderCamera();
    return;
  }
  // 전화가 오거나 권한이 바뀌어 카메라가 끊기면 정리한다.
  cam.stream.getTracks().forEach((track) => track.addEventListener("ended", () => {
    if (!cam.stream) return;
    stopCamera();
    state.cameraMsg = t("카메라가 꺼졌습니다. 다시 시작하세요.");
    if (state.view === "camera") renderCamera();
  }));
  state.cameraMsg = "";
  setPipe({ barcode: "run", note: "스캔 중" }, true);
  renderCamera();
  cam.timer = setInterval(scanFrame, 450);
}

function stopCamera() {
  clearInterval(cam.timer);
  cam.timer = null;
  if (cam.stream) cam.stream.getTracks().forEach((track) => track.stop());
  cam.stream = null;
  cam.busy = false;
}

function scanFrame() {
  const video = $("video");
  if (cam.busy || !video || !video.videoWidth) return;
  cam.busy = true;
  cam.tick = (cam.tick || 0) + 1;
  try {
    // 번갈아 읽는다: 가운데 띠는 원래 해상도로(작은 바코드), 전체 화면은 줄여서(삐뚤어진 위치).
    const info = diag.on ? {} : null;
    const code = cam.tick % 2
      ? window.RamenBarcode.readFrom(video, 1280, { x: 0.04, y: 0.28, w: 0.92, h: 0.44 }, info)
      : window.RamenBarcode.readFrom(video, 1280, null, info);
    if (info) {
      diag.tries += 1;
      info.area = cam.tick % 2 ? "가운데 띠" : "전체 화면";
      diag.last = info;
      if (info.reason !== diag.lastReason) {
        diag.lastReason = info.reason;
        diagLog(`${t("스캔")}: ${t(info.reason)} · ${Math.round(info.ms || 0)}ms`);
      } else paintDiag();
      if (code && info.used !== "원본") diagLog(`${t("전처리")}: ${window.RamenEnhance.summary(info.passes)}`);
    }
    if (!code && cam.tick % 3 === 0 && !cam.qrBusy && window.RamenQR) {
      // QR: 바코드 번호가 든 QR 이면 바코드처럼 찾고, 주소 QR 은 카드만 보여 주고 계속 스캔한다
      cam.qrBusy = true;
      window.RamenQR.read(video, 960).then((raw) => {
        const p = raw ? window.RamenQR.parse(raw) : null;
        if (!p || !cam.stream) return;
        if (p.gtin) { stopCamera(); handleBarcode(p.gtin, null); return; }
        if (!state.qr || state.qr.raw !== p.raw) { state.qr = p; paintQr(); diagLog(`QR: ${p.raw.slice(0, 80)}`); }
      }).catch(() => {}).finally(() => { cam.qrBusy = false; });
    }
    if (code) {
      // 카메라를 끄기 전에 지금 화면을 한 장 잡아 둔다(이미 DB에 있는 제품이면 대표 사진 후보로 쓴다).
      let snap = null;
      try {
        snap = document.createElement("canvas");
        const k = Math.min(1, 1280 / Math.max(video.videoWidth, video.videoHeight));
        snap.width = Math.round(video.videoWidth * k);
        snap.height = Math.round(video.videoHeight * k);
        snap.getContext("2d").drawImage(video, 0, 0, snap.width, snap.height);
      } catch (_) { snap = null; }
      stopCamera();
      handleBarcode(code, snap);
    }
  } finally {
    cam.busy = false;
  }
}

/* ---------- 바코드: 읽힌 숫자·찾은 곳 표시 / 12·13자리 정규화 ---------- */
const bcKey = (c) => String(c || "").replace(/\D/g, "").replace(/^0+/, "");   // UPC-A(12)와 EAN-13(앞에 0)을 같은 키로
let bcIdx = null, bcRef = null;
function barcodeIndex() {
  if (bcRef !== state.items) {
    bcRef = state.items; bcIdx = new Map();
    const rank = (i) => (isMine(i) ? 4 : i.mfds && !i.custom ? 2 : i.pack ? 1 : i.fetched ? 0 : 3);   // 내 기기 검증 완료 > 내 등록·내장 > 식약처 > 데이터 팩 > 실시간 조회 저장본
    for (const it of state.items) { const k = bcKey(it.barcode); if (k && (!bcIdx.has(k) || rank(it) > rank(bcIdx.get(k)))) bcIdx.set(k, it); }
  }
  return bcIdx;
}
// 로컬에서 바코드 찾기: ① 연결표(내 연결·내장) ② 항목의 바코드(내장·내 DB·foods_*.json·실시간 조회 저장본). 12/13자리 표기 차이는 무시한다.
const shopNames = new Map();   // 바코드 → 제품 이름(연결표로 찾아 둔 것)
// 바코드를 찾기 전에 연결표를 본다. 기본 목록에 없는 제품은 조각 파일 하나만 받아 '찾은 제품'에 넣는다. 실패하면 하던 대로(오픈푸드DB) 진행한다.
async function primeBarcode(code) {
  const P = window.RamenPacks, k = bcKey(code);
  if (!P || !P.shopItem || !k || shopNames.has(k)) return;
  const old = barcodeIndex().get(k);
  if (old && (!old.fetched || old.custom)) return;
  const work = (async () => {
    const all = [...(state.mfds || []), ...(state.mfdsFound || [])];
    const it = await P.shopItem(code, (c) => all.find((i) => i.code === c) || null, new Set([...state.items, ...all].map((i) => i.name)));
    if (!it) return;
    const own = P.twinIndex(state.items.filter((i) => !i.fetched || i.custom))(it);   // 내장 라면·내 제품과 같은 제품이면 그쪽을 쓴다
    if (own) { shopNames.set(k, own.name); return; }
    if (!(state.mfds || []).some((i) => i.code === it.code) && !(state.mfdsFound || []).some((i) => i.code === it.code)) {
      state.mfdsFound = [...(state.mfdsFound || []), it].slice(-P.FOUND_MAX);
      rebuildItems();
      P.foundPut(state.mfdsFound).catch(() => 0);
    }
    if (findItem(it.name)) shopNames.set(k, it.name);
  })();
  try { await Promise.race([work, new Promise((r) => setTimeout(r, 4000))]); } catch (_) { /* 연결 실패: 다음 순서로 */ }
}
/* 바코드 앞 7자리(한국 880…: 회사 번호) → 회사 이름. DB에 이미 있는 바코드들로 만든다(데이터 파일 없음).
   바코드가 DB에 없어도 '농심 제품'인 줄은 알 수 있다: 8801043… → 농심, 8801047… → 동원, 8801045… → 오뚜기 */
let gs1For = null, gs1Map = null;
// 영문·하위 브랜드 → 회사 이름(제품 DB의 회사 이름 칸에 들어 있는 낱말)
const GS1_CO = { ottogi: "오뚜기", otoki: "오뚜기", nongshim: "농심", samyang: "삼양", buldak: "삼양", paldo: "팔도", orion: "오리온", dryou: "오리온", lotte: "롯데", haitai: "해태", crown: "크라운",
  cj: "씨제이", bibigo: "씨제이", beksul: "씨제이", cjcheiljedang: "씨제이", hetbahn: "씨제이", pulmuone: "풀무원", pulmone: "풀무원", binggrae: "빙그레", maeil: "매일", namyang: "남양",
  daesang: "대상", chungjungone: "대상", ofood: "대상", sajo: "사조", sempio: "샘표", dongwon: "동원", yangban: "동원", samlip: "삼립", spc삼립: "삼립", seoulmilk: "서울우유", seouldairy: "서울우유",
  harim: "하림", yonsei: "연세우유", yonseimilk: "연세우유", ourhome: "아워홈", dongsuh: "동서", kwangdong: "광동", woongjin: "웅진", hitejinro: "하이트진로", hite: "하이트진로", jinro: "하이트진로" };
const GS1_KO = [...new Set(Object.values(GS1_CO))];
function gs1Co(brand) {
  const raw = String(brand || "");
  const k = raw.toLowerCase().replace(/[^a-z가-힣]/g, "");
  if (!k) return "";
  if (GS1_CO[k]) return GS1_CO[k];
  const ko = GS1_KO.find((x) => raw.replace(/\s+/g, "").includes(x));   // '(주)농심'·'동원F&B'·'씨제이제일제당(주)'
  if (ko) return ko;
  const kw = Object.keys(GS1_CO).find((x) => x.length >= 4 && k.startsWith(x));   // 'lottechilsungbeverage' → 롯데
  if (kw) return GS1_CO[kw];
  return /^[가-힣]{2,}/.test(k) ? k.replace(/(주식회사|농업회사법인|유한회사)/g, "").replace(/(공장|센터).*$/, "") : "";
}
function gs1Brand(code) {
  const c = String(code || "").replace(/\D/g, "");
  if (!/^880\d{10}$/.test(c)) return "";
  if (gs1For !== state.items) {
    gs1For = state.items;
    const cnt = new Map();
    for (const it of state.items) {
      const b = String(it.barcode || "");
      if (!/^880\d{10}$/.test(b) || !it.brand) continue;
      const co = gs1Co(it.brand_ko) || gs1Co(it.brand);
      if (!co || co.length < 2) continue;
      const k = b.slice(0, 7);
      let m = cnt.get(k);
      if (!m) cnt.set(k, (m = new Map()));
      m.set(co, (m.get(co) || 0) + 1);
    }
    gs1Map = new Map();
    for (const [k, m] of cnt) {
      const arr = [...m].sort((x, y) => y[1] - x[1]), tot = arr.reduce((n, x) => n + x[1], 0);
      if (arr[0][1] >= 2 && arr[0][1] / tot >= 0.6) gs1Map.set(k, arr[0][0]);   // 한 회사가 대부분일 때만(위탁 생산이 섞인 번호는 버린다)
    }
  }
  return gs1Map.get(c.slice(0, 7)) || "";
}
// 그 회사 제품인가(회사 이름 칸·이름에 그 회사 낱말)
const gs1Of = (it, b) => `${it.brand || ""}${it.brand_ko || ""}${it.name || ""}`.replace(/\s+/g, "").includes(b) || gs1Co(it.brand) === b;
// 바코드 앞자리로 회사를 알면: 그 회사 제품 중 읽힌 한글 낱말(2자+)이 이름에 든 것을 후보로 올리고, 다른 회사 후보는 낮춘다('멸치' + 농심 바코드 → 농심 멸치칼국수)
function gs1Rescue(hits, text, code) {
  const b = gs1Brand(code);
  if (!b) return hits;
  const K = (window.RamenFuzzy && window.RamenFuzzy.kinds) || new Set();
  const runs = [...new Set((String(text || "").match(/[가-힣]{2,}/g) || []).filter((w) => w !== b && !b.includes(w) && !K.has(w) && !/^(매운|순한|얼큰|진한|오리지널|매운맛|순한맛|얼큰한맛|고소한|달콤한|새로운|신제품|맛있는|한국|국산)$/.test(w)))];   // 맛·꾸밈 말은 이름 근거가 아니다
  const out = new Map();
  for (const h of hits || []) out.set(h.item.name, gs1Of(h.item, b) ? h : Object.assign({}, h, { score: h.score * 0.8 }));
  if (runs.length) {
    for (const it of gs1Items(code, 2000)) {
      const core = String(it.name).replace(/\([^)]*\)/g, "").replace(/\s+/g, "").replace(b, "");
      if (!core) continue;
      let best = 0;
      for (const w of runs) if (core.includes(w) && w.length > best) best = w.length;
      if (best < 2) continue;
      const sc = 0.5 + 0.35 * Math.min(1, best / Math.max(3, core.length));
      const cur = out.get(it.name);
      if (!cur || cur.score < sc) out.set(it.name, { item: it, name: it.name, score: sc, hit: [], gs1: true });
    }
  }
  return [...out.values()].sort((x, y) => y.score - x.score).slice(0, 8);
}
// 바코드는 읽혔는데 DB에 없을 때: 그 회사 이름을 읽은 글자 앞에 붙여 찾는다('멸치' + 바코드 8801043… → '농심 멸치' → 농심 멸치칼국수)
function withGs1(text, code) {
  const b = gs1Brand(code);
  return b && !String(text || "").replace(/\s+/g, "").includes(b) ? `${b}\n${text || ""}` : String(text || "");
}
// 그 회사 제품(바코드 연결 목록의 기본 목록)
function gs1Items(code, limit) {
  const b = gs1Brand(code);
  if (!b) return [];
  const B = b.replace(/\s+/g, "");
  return packItems().filter((it) => gs1Of(it, B))
    .sort((x, y) => (x.source === "off") - (y.source === "off") || String(x.name).localeCompare(String(y.name), "ko")).slice(0, limit || 60);
}
function resolveLocalBarcode(code) {
  const S = window.RamenSources, vars = S && S.barcodeVariants ? S.barcodeVariants(code) : [String(code)];
  const mine = barcodeIndex().get(bcKey(code));
  if (isMine(mine)) return { item: mine, from: "내 기기 검증 완료" };   // 예전 연결보다 내가 검증한 값이 먼저
  const links = barcodeLinks();
  for (const v of vars) { const name = links[v]; const it = name && findItem(name); if (it) return { item: it, from: "로컬 DB" }; }
  const hit = barcodeIndex().get(bcKey(code));
  // 이름·용량·제조사로 이은 식약처 제품: 내장·내 제품 다음, 오픈푸드DB 보다 먼저
  const shop = !(hit && (!hit.fetched || hit.custom)) && shopNames.has(bcKey(code)) ? findItem(shopNames.get(bcKey(code))) : null;
  if (shop) return { item: shop, from: shop.mfds ? "식약처 공식 DB" : "로컬 DB" };
  if (!hit) return null;
  const P = window.RamenPacks;
  return { item: hit, from: hit.mfds && !hit.custom ? "식약처 공식 DB" : hit.pack ? `foods_${(P && P.FILE[hit.country]) || "xx"}.json` : hit.fetched ? "실시간 Open Food Facts (저장본)" : "로컬 DB" };
}
/* ---------- QR · 촬영 안내 ---------- */
// 바코드(EAN)를 못 읽었을 때 QR 을 본다. 바코드 번호(GTIN)가 든 QR 이면 그 번호를 돌려주고, 주소·글 QR 은 카드로만 보여 준다.
async function qrCode(img) {
  if (!window.RamenQR) return "";
  let p = null;
  try { p = window.RamenQR.parse(await window.RamenQR.read(img, 1200)); } catch (_) { p = null; }
  if (!p) return "";
  diagLog(`QR: ${p.raw.slice(0, 80)}`);
  if (p.gtin) return p.gtin;
  state.qr = p;
  paintQr();
  return "";
}
function qrHtml() {
  const q = state.qr;
  if (!q) return "";
  const url = q.url && /^https?:\/\//i.test(q.url) ? q.url : "";
  let host = "";
  try { host = url ? new URL(url).hostname : ""; } catch (_) { host = ""; }
  return `<div class="qrbox" role="status">
    <div><b>${t("QR 코드")}</b><span>${t(url ? "제품 홈페이지 주소입니다. 영양정보는 포장 글자나 바코드로 찾습니다." : "QR 안에 든 글입니다.")}</span><code>${esc(url ? host || url : q.text)}</code></div>
    ${url ? `<a class="ghost qr-open" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${t("열기")}</a>` : ""}
  </div>`;
}
function paintQr() { if ($("qrbox")) $("qrbox").innerHTML = qrHtml(); }
// 찍은 사진이 너무 어둡거나 밝거나, 빛 반사·흔들림이 크면 다시 찍기를 권한다(분석은 그대로 진행)
function photoQuality(src) {
  try {
    const sw = src.naturalWidth || src.width, sh = src.naturalHeight || src.height;
    if (!sw || !sh) return "";
    const k = Math.min(1, 400 / Math.max(sw, sh)), w = Math.max(8, Math.round(sw * k)), h = Math.max(8, Math.round(sh * k));
    const cv = document.createElement("canvas"); cv.width = w; cv.height = h;
    const ctx = cv.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(src, 0, 0, w, h);
    const px = ctx.getImageData(0, 0, w, h).data, g = new Float32Array(w * h);
    let sum = 0, hot = 0;
    for (let i = 0; i < w * h; i += 1) { const v = (px[i * 4] * 77 + px[i * 4 + 1] * 150 + px[i * 4 + 2] * 29) >> 8; g[i] = v; sum += v; if (v >= 250) hot += 1; }
    const mean = sum / (w * h);
    if (mean < 50) return "사진이 어둡습니다. 밝은 곳에서 다시 찍으면 더 정확합니다.";
    if (mean > 235) return "사진이 너무 밝습니다. 빛을 조금 피해서 찍으면 더 정확합니다.";
    if (hot / (w * h) > 0.08 && mean < 200) return "빛 반사가 있습니다. 비스듬히 기울여 반사를 피하면 더 정확합니다.";
    let s = 0, s2 = 0, n = 0;
    for (let y = 1; y < h - 1; y += 1) for (let x = 1; x < w - 1; x += 1) {
      const i = y * w + x, l = 4 * g[i] - g[i - 1] - g[i + 1] - g[i - w] - g[i + w];
      s += l; s2 += l * l; n += 1;
    }
    const varL = s2 / n - (s / n) * (s / n);
    if (varL < 25) return "사진이 흐리거나 흔들렸습니다. 잠깐 멈추고 초점이 맞은 뒤 찍으면 더 정확합니다.";
  } catch (_) { /* 검사 실패는 무시 */ }
  return "";
}
const SHOT_N = "ramen-shot-n";   // 찍은 사진 수(처음 몇 번은 촬영 안내를 펼쳐 둔다)
function shootTipsHtml(open) {
  const tips = [
    ["제품 이름", "앞면 이름이 화면 가운데에 크게 오게 찍기"],
    ["영양정보 표", "표 전체가 들어오고 숫자가 읽힐 만큼 가까이"],
    ["바코드 · QR", "가로로 놓고 한 뼘 거리에서 화면 가운데에"],
    ["빛과 흔들림", "반사·그림자를 피하고, 잠깐 멈춘 뒤 찍기"],
  ];
  return `<details class="shoot-tips" ${open ? "open" : ""}>
    <summary>${t("잘 찍는 법")}<small>${t("정확도가 올라갑니다")}</small></summary>
    <ol>${tips.map(([k, v]) => `<li><b>${t(k)}</b><span>${t(v)}</span></li>`).join("")}</ol>
  </details>`;
}

function scanInfoHtml() {
  const s = state.scan;
  if (!s || !s.code) return "";
  const from = s.from === "없음" ? t("없음") : s.from === "조회 중" ? t("조회 중…") : s.from === "오류" ? t("조회 실패") : t(s.from);
  return `<div class="scaninfo" role="status" style="margin:0 0 8px;padding:8px 10px;border:1px solid var(--line);border-radius:8px;font-size:12.5px;line-height:1.5;word-break:break-all">
    ${t("읽힌 바코드")} <b style="font-weight:600;letter-spacing:.3px">${esc(s.code)}</b>${s.via && s.via !== s.code ? ` <span style="opacity:.7">(${esc(s.via)})</span>` : ""}<br>
    ${t("찾은 곳")} <b style="font-weight:600">${esc(from)}</b>${s.err ? `<br><span style="color:var(--bad,#c0392b)">${esc(s.err)}</span>` : ""}</div>`;
}
function setScan(code, from, extra) {
  state.scan = Object.assign({ code, from }, extra || {});
  const node = $("scaninfo"); if (node) node.innerHTML = scanInfoHtml();
}
/* ---------- 영양성분 기준 비교: 원본 100g ↔ 총내용량 ↔ 1회 ↔ 앱 환산 ---------- */
// 포장지 보정용 초안: 이름·분류 같은 정보는 이어받고, 숫자는 withNumbers 일 때만 채운다.
function fixDraft(src, withNumbers) {
  const d = {};
  for (const k of ["name", "brand", "form", "country", "spiciness", "ingredients", "image", "cat", "cats", "abv", "vol", "serving", "caffeine"]) d[k] = src[k];
  d.allergy = src.allergy || [];
  if (withNumbers) {
    d.weight = src.weight; d.fiber = src.fiber;
    for (const k of NUTRI_KEYS) d[k] = src[k] == null ? null : src[k];
    for (const k of ["n100", "pack_g", "serving_g", "ref100", "ref_name"]) if (src[k] != null) d[k] = src[k];
  }
  return d;
}
const N100_KEYS = ["kcal", "na", "carbo", "sugar", "fat", "sat_fat", "pro"];
function per100Of(v) {   // 1개(포장·1회) 값 → 100g 값
  const w = Number(v && v.weight);
  if (!(w > 0)) return null;
  const o = {};
  for (const k of N100_KEYS) { const x = present(v[k]) ? num(v[k]) : null; o[k] = x == null ? null : k === "kcal" || k === "na" ? Math.round(x * 100 / w) : Math.round(x * 1000 / w) / 10; }
  return o;
}
// 교차 검증 상대(오픈푸드DB·데이터 팩·내장 DB 값). 이미 내가 검증한 제품이면 그때 남겨 둔 원래 DB 값을 쓴다.
function refOf(src) {
  if (!src) return null;
  if (isMine(src)) return src.ref100 ? { name: src.ref_name || "DB", n100: src.ref100 } : null;
  const n100 = src.n100 || per100Of(src);
  return n100 ? { name: src.source === "mfds" ? "식약처 공식 DB" : src.pack || src.source === "off" || src.fetched ? "오픈푸드DB" : "내장 DB", n100, pack_g: src.pack_g || null } : null;
}
// 표 사진 고르기: 카메라 화면으로 옮긴 뒤(파일 입력이 거기 있다) 바로 촬영/앨범 선택창을 띄운다.
function pickLabelPhoto() {
  state.review = null; state.linking = null; state.crop = null; state.fail = null; state.cands = null;
  state.view = "camera";
  render();
  $("file").click();
}
// 포장지(확인 중인 값) ↔ DB 대조표. 100g 기준과 총내용량 기준을 눌러 바꾼다. 10% 넘게 다르면 표시.
const CMP_ROWS = [["kcal", "열량", "kcal", 0], ["na", "나트륨", "mg", 0], ["carbo", "탄수화물", "g", 1], ["sugar", "당류", "g", 1], ["fat", "지방", "g", 1], ["sat_fat", "포화지방", "g", 1], ["pro", "단백질", "g", 1]];
function compareBlock(mine100, ref, packG, on) {
  if (!mine100 || !ref || !ref.n100 || !CMP_ROWS.some(([k]) => mine100[k] != null && ref.n100[k] != null)) return "";
  const opts = [[100, t("100g 기준")]];
  if (packG > 0 && Math.abs(packG - 100) > 0.5) opts.push([packG, t("총내용량(1봉·1캔) {g}g 기준", { g: Math.round(packG) })]);
  const cur = Math.min(on || 0, opts.length - 1);
  const f = (v, d) => (v == null ? "-" : (d ? Math.round(v * 10) / 10 : Math.round(v)).toLocaleString("en-US"));
  let off = 0;
  const tabs = opts.map(([g], i) => `<table class="bsw-t cmp-t" data-bsw-t="${i}" ${i === cur ? "" : "hidden"}><tr><th></th><th>${t("포장지")}</th><th>${esc(t(ref.name))}</th><th>${t("차이")}</th></tr>${CMP_ROWS.map(([k, label, unit, d]) => {
    const a = mine100[k], b = ref.n100[k], gap = a == null || b == null ? null : Math.round((Math.abs(a - b) / Math.max(1, Math.abs(b), Math.abs(a))) * 100);
    const bad = gap != null && gap >= 10 && Math.abs(a - b) >= (d ? 1 : 15);
    if (bad && i === 0) off += 1;
    return `<tr class="${bad ? "bad" : ""}"><td>${t(label)} <small>${unit}</small></td><td>${f(a == null ? null : a * g / 100, d)}</td><td>${f(b == null ? null : b * g / 100, d)}</td><td>${gap == null ? "-" : bad ? `${gap}%` : t("일치")}</td></tr>`;
  }).join("")}</table>`).join("");
  return `<div class="bsw cmp"><div class="cmp-h"><b>${t("포장지 ↔ {db} 대조", { db: t(ref.name) })}</b><span class="badge ${off ? "warn" : "ok"}">${off ? t("{n}개 다름", { n: off }) : t("일치")}</span></div>
    <div class="qchips" style="flex-wrap:wrap;padding:0">${opts.map(([, label], i) => `<button type="button" data-bsw="${i}" class="${i === cur ? "on" : ""}" aria-pressed="${i === cur}">${esc(label)}</button>`).join("")}</div>${tabs}
    <div class="cmp-n">${t("저장하면 포장지 값이 이 바코드의 최우선 값이 됩니다.")}</div></div>`;
}
function basisBlock(it) {
  if (it && isMine(it) && it.ref100) { const c = compareBlock(it.n100 || per100Of(it), refOf(it), it.pack_g || it.weight, 0); if (c) return c; }
  const n = it && (it.n100 || per100Of(it));   // 내장 1,224개처럼 1개 값만 있는 제품은 무게로 100g 값을 계산
  if (!n || !Object.values(n).some((v) => v != null)) return "";
  const u = it.unit === "ml" || /\d\s*ml\)/i.test(it.name || "") ? "ml" : "g", opts = [];
  const add = (g, label, app) => {
    g = Number(g);
    if (!(g > 0) || Math.abs(g - 100) < 0.5) return;
    const ex = opts.find((o) => Math.abs(o.g - g) < 0.5);
    if (ex) { if (app) ex.app = true; } else opts.push({ g, label, app: !!app });
  };
  const pack = it.pack_g || (it.n100 ? null : it.weight);
  add(pack, it.dish ? t("1인분 {g}", { g: `${Math.round(pack || 0)}${u}` }) : t("총내용량(1봉·1캔) {g}", { g: `${Math.round(pack || 0)}${u}` }));
  add(it.serving_g, t("1회 {g}", { g: `${Math.round(it.serving_g || 0)}${u}` }));
  add(it.weight, t("앱 표시량 {g}", { g: `${Math.round(it.weight || 0)}${u}` }), true);
  if (!opts.length) opts.push({ g: 100, label: t("100{u} 기준", { u }), app: true });
  const cur = Math.max(0, opts.findIndex((o) => o.app));
  // 정보 없음(null)과 0 을 구분해 적는다. 앱에 저장된 1개 값이 있으면 환산 반올림 대신 그 값을 그대로 쓴다.
  const f = (v, d, unit) => (v == null ? `<span class="nov">${t("정보 없음")}</span>` : `${(d ? Math.round(v * 10) / 10 : Math.round(v)).toLocaleString("en-US")} ${unit}`);
  const at = (o, k) => (o.app && it[k] != null && Math.abs(Number(it.weight) - o.g) < 0.5 ? it[k] : n[k] == null ? null : n[k] * o.g / 100);
  const tabs = opts.map((o, i) => `<table class="bsw-t cmp-t" data-bsw-t="${i}" ${i === cur ? "" : "hidden"}><tr><th></th><th>${t("100{u} 기준", { u })}</th>${o.g === 100 ? "" : `<th>${esc(o.label)}</th>`}</tr>${CMP_ROWS.map(([k, label, unit, d]) => `<tr><td>${t(label)}</td><td>${f(n[k], d, unit)}</td>${o.g === 100 ? "" : `<td>${f(at(o, k), d, unit)}</td>`}</tr>`).join("")}</table>`).join("");
  return `<div class="bsw cmp basis"><div class="cmp-h"><b>${t("영양성분 기준 비교")}</b></div>
    ${opts.length > 1 ? `<div class="qchips" style="flex-wrap:wrap;padding:0">${opts.map((o, i) => `<button type="button" data-bsw="${i}" class="${i === cur ? "on" : ""}" aria-pressed="${i === cur}">${esc(o.label)}</button>`).join("")}</div>` : ""}${tabs}
    <div class="cmp-n">${pack ? "" : `${t("총내용량 미제공")} · `}${t("포장지의 '100g당' 또는 '1회 제공량' 표시와 맞는 줄을 비교해 보세요.")}</div></div>`;
}
document.addEventListener("click", (e) => {
  const b = e.target.closest && e.target.closest("[data-bsw]");
  if (!b) return;
  const box = b.closest(".bsw");
  if (!box) return;
  box.querySelectorAll("[data-bsw]").forEach((x) => { x.classList.toggle("on", x === b); x.setAttribute("aria-pressed", String(x === b)); });
  box.querySelectorAll("[data-bsw-t]").forEach((x) => { x.hidden = x.dataset.bswT !== b.dataset.bsw; });
});
function offErrText(error) { return error && error.status ? `HTTP ${error.status}` : String((error && error.message) || error || ""); }

/* 바코드 순서: 이 휴대폰 DB → Open Food Facts(무료) → 성분표 사진 OCR(무료, 기기 안) → AI 서버리스 보조(없는 것만) */
async function handleBarcode(code, snap) {
  await Promise.all([primeBarcode(code), Promise.race([loadAlcoholMore(), new Promise((r) => setTimeout(r, 2500))])]);
  const local = resolveLocalBarcode(code);
  const name = local && local.item.name;
  setScan(code, local ? local.from : "조회 중");
  diagLog(t("바코드 {code} 판독", { code }));
  diagLog(name && findItem(name) ? t("1순위 로컬 DB: 있음 → {name}", { name }) : t("1순위 로컬 DB: 미등록"));
  setPipe(name && findItem(name)
    ? { barcode: "ok", ocr: "skip", local: "ok", off: "skip", ai: "skip", note: code }
    : { barcode: "ok", local: "miss", off: "run", note: code }, true);
  if (name && findItem(name)) {
    if (navigator.vibrate) navigator.vibrate(60);
    toast(`${code} · ${t(local.from)}`);   // 상세 화면으로 바로 넘어가므로, 읽힌 숫자와 찾은 곳을 알림으로 남긴다
    openKnownProduct(name, { source: "barcode", barcode: code }, snap);   // 사진 미등록 제품이면 대표 이미지 등록을 한 번 묻는다
    return;
  }
  if (navigator.vibrate) navigator.vibrate(30);
  state.view = "camera";
  state.review = null;
  state.linking = null;
  state.cands = null; state.fail = null; state.crop = null;   // 앞 사진의 후보·실패 화면이 남으면 새 바코드 화면이 깨진다
  state.cameraMsg = "";
  render();
  let off = null;
  let note = "";
  try {
    off = await window.RamenSources.lookupOFF(code);
    setScan(code, off.found ? "실시간 Open Food Facts" : "없음", { via: off.via && off.via.code, err: off.found ? "" : `Open Food Facts · HTTP ${(off.via && off.via.status) || 404} (${t("미등록")})` });
    if (!off.found) note = t("오픈푸드DB 미등록");
    if (!(off.found && off.hasNumbers) && window.RamenGenesis) window.RamenGenesis.miss("barcode", code, code);   // DB 확장 제안 후보
    setPipe({ off: off.found && off.hasNumbers ? "ok" : "miss", note: off.found && off.hasNumbers ? code : `${code} · ${t("성분표 촬영 필요")}` });
    diagLog(!off.found ? t("2순위 오픈푸드DB: 없음 → 3순위 성분표 사진으로")
      : off.hasNumbers ? t("2순위 오픈푸드DB: 찾음 ({basis})", { basis: off.basis })
      : t("2순위 오픈푸드DB: 제품만 있고 영양성분 없음 → 3순위 성분표 사진으로"));
  } catch (error) {
    note = `${t("오픈푸드DB 조회 실패")}: ${offErrText(error)}`;
    setScan(code, "오류", { err: `Open Food Facts · ${offErrText(error)}` });
    setPipe({ off: "fail", note: `${code} · ${offErrText(error)}` });
    diagLog(t("2순위 오픈푸드DB: 연결 실패 ({e})", { e: error.message || error.name }));
  }
  if (state.view !== "camera") return;
  if (off && off.found && off.hasNumbers) {
    // 같은 브랜드·무게의 국내 검증 제품이 있으면 해외판(수출용) 값 대신 먼저 보여 준다(사진 경로와 같은 규칙: 신라면 바코드가 해외판 나트륨으로 나오던 원인).
    const alts = krAlternatives(off.draft.name, off.draft.brand, off.draft.weight, off.draft.form, originCountry("", code));
    if (alts.length) {
      setPipe({ local: "ok", note: "국내판 후보 찾음" });
      showCandidates(alts, { img: snap, code, pendingBarcode: null, base: null, parsed: null, ocrText: "", ocrError: "", ocrPasses: [], krNote: true, skipKr: true });
      return;
    }
    const same = await krByName(off, code);
    if (state.view !== "camera") return;
    if (same.length) {
      setPipe({ local: "ok", note: "국내판 후보 찾음" });
      showCandidates(same, { img: snap, code, pendingBarcode: null, base: null, parsed: null, ocrText: "", ocrError: "", ocrPasses: [], krNote: true, sameName: true, skipKr: true });
      return;
    }
    openReview(off.draft, { source: "off", barcode: code, basis: off.basis, error: off.warn || "" });
    return;
  }
  // 오픈푸드DB에 이름만 있고 영양성분이 없으면: 그 이름(+제조사)으로 기본 DB·식약처 전체 자료에서 후보를 찾는다. 고르면 이 바코드가 그 제품에 이어진다
  const offName = off && off.found && off.draft ? `${off.draft.brand || ""} ${off.draft.name || ""}`.trim() : "";
  if (offName && /[가-힣]{2}/.test(offName) && window.RamenFuzzy) {
    setPipe({ local: "run", note: "제품/영양성분 매칭 중" });
    let hits = [];
    try { hits = await withFullMfds(window.RamenFuzzy.search(packItems(), offName, { aliases: aliasList(), limit: 6, kr: regionIsKr(), country: originCountry(offName, code, true) }), offName, code); } catch (_) { hits = []; }
    if (state.view !== "camera") return;
    if (hits.length && hits[0].score >= FUZZY_OK) {
      setPipe({ local: "ok", note: "후보 찾음" });
      diagLog(`${t("오픈푸드DB 이름으로 찾은 후보")}: ${hits.slice(0, 3).map((h) => `${dn(h.item)} ${Math.round(h.score * 100)}%`).join(", ")}`);
      showCandidates(hits, { img: snap, code, pendingBarcode: null, base: null, parsed: null, ocrText: offName, ocrError: "", ocrPasses: [] });
      return;
    }
  }
  if (off && off.found) note = `${t("오픈푸드DB")}: ${off.draft.name || t("이름 없음")} · ${t("영양성분 없음")}`;
  state.linking = { barcode: code, query: "", note, draft: off && off.found ? off.draft : null };
  state.cameraMsg = "";
  renderCamera();
}

function frameToBlob(video) {
  const canvas = document.createElement("canvas");
  const scale = Math.min(1, 2000 / Math.max(video.videoWidth, video.videoHeight));
  canvas.width = Math.round(video.videoWidth * scale);
  canvas.height = Math.round(video.videoHeight * scale);
  canvas.getContext("2d").drawImage(video, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.92));
}

async function snapPhoto() {
  const video = $("video");
  if (!video || !video.videoWidth) {
    setCamMsg(t("카메라 화면이 아직 준비되지 않았습니다."));
    return;
  }
  const blob = await frameToBlob(video);
  stopCamera();
  analyzePhoto(blob);
}

function loadImage(blob) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error(t("사진을 열지 못했습니다. JPG나 PNG로 찍어 주세요."))); };
    img.src = url;
  });
}

function imageToBase64(img, maxSide) {
  const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(img.naturalWidth * scale);
  canvas.height = Math.round(img.naturalHeight * scale);
  canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.88).split(",")[1];
}

/* ---------- AI 서버리스 보조 ----------
   앱은 키를 모른다. config.js 의 Worker 주소로 사진/OCR 글자만 보내고 표준 영양성분 JSON 을 받는다.
   한 번 받은 결과는 내 DB·바코드·AI 캐시에 영구 저장해서 같은 라면은 다시 부르지 않는다. */
function aiConfigured() { return /^(https:\/\/|http:\/\/(127\.0\.0\.1|localhost)[:/])/.test(CFG.aiEndpoint || ""); }
function aiUsage() {
  const use = loadJSON(STORE.aiUse, {});
  return use.day === todayStr() ? use.count || 0 : 0;
}
function aiCount() {
  saveJSON(STORE.aiUse, { day: todayStr(), count: aiUsage() + 1 });
}
function aiCacheGet(keys) {
  const cache = loadJSON(STORE.aiCache, {});
  for (const key of keys) if (key && cache[key] && findItem(cache[key])) return cache[key];
  return null;
}
function aiCachePut(keys, name) {
  const cache = loadJSON(STORE.aiCache, {});
  for (const key of keys) if (key) cache[key] = name;
  saveJSON(STORE.aiCache, cache);
}
// 같은 사진을 다시 고르면 알아보도록 16×16 밝기 지문(dHash)을 만든다.
function imageHash(img) {
  const c = document.createElement("canvas");
  c.width = 17; c.height = 16;
  const g = c.getContext("2d", { willReadFrequently: true });
  g.drawImage(img, 0, 0, 17, 16);
  const d = g.getImageData(0, 0, 17, 16).data;
  let bits = "";
  for (let y = 0; y < 16; y += 1) for (let x = 0; x < 16; x += 1) {
    const a = (y * 17 + x) * 4, b = a + 4;
    bits += d[a] + d[a + 1] + d[a + 2] > d[b] + d[b + 1] + d[b + 2] ? "1" : "0";
  }
  let hex = "";
  for (let i = 0; i < bits.length; i += 4) hex += parseInt(bits.slice(i, i + 4), 2).toString(16);
  return hex;
}
function aiKeys(code, img) { return [code ? `bc:${code}` : "", img ? `img:${imageHash(img)}` : ""]; }

const AI_ERRORS = {
  daily_limit: "오늘 AI 보조 사용량을 다 썼습니다. 숫자를 직접 확인해 저장해 주세요.",
  upstream_limit: "AI 서버가 잠시 바쁩니다. 잠시 뒤 다시 시도해 주세요.",
  origin_not_allowed: "이 주소에서는 AI 보조를 쓸 수 없습니다.",
  too_large: "사진이 너무 큽니다.",
};
async function askAI(img, text, barcode) {
  if (!aiConfigured()) throw new Error(t("AI 보조 서버가 아직 연결되지 않았습니다."));
  if (aiUsage() >= (CFG.aiDailyLimit || 20)) throw new Error(t(AI_ERRORS.daily_limit));
  const body = { barcode: barcode || "", text: (text || "").slice(0, 4000) };
  if (img) body.image = imageToBase64(img, 1280);
  aiCount();
  let res;
  try {
    res = await fetch(CFG.aiEndpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  } catch (_) {
    throw new Error(t("인터넷에 연결되지 않아 AI 보조를 쓰지 못했습니다."));
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) throw new Error(AI_ERRORS[data.error] ? t(AI_ERRORS[data.error]) : t("AI 보조 실패 ({e})", { e: data.error || res.status }));
  return data.result;
}

// AI 결과를 확인 화면 초안에 합친다(값이 있는 것만 덮어씀).
function mergeAI(draft, result) {
  const d = Object.assign({}, draft);
  if (result.name) d.name = result.name;
  if (result.brand) d.brand = result.brand;
  if (result.country && state.base.countries.includes(result.country)) d.country = result.country;
  if (result.form) d.form = result.form;
  for (const key of ["weight", "kcal", "na", "carbo", "pro", "fat", "sugar", "sat_fat"]) if (result[key] != null) d[key] = result[key];
  if (Array.isArray(result.allergy) && result.allergy.length) d.allergy = result.allergy;
  return d;
}

// 열량·나트륨이 모두 정상 범위면 바로 내 DB 에 저장하고 상세로 간다. 아니면 확인 화면으로.
function saveAIResult(result, meta) {
  const keys = aiKeys(meta.barcode, meta.img);
  const form = result.form === "컵라면" ? "컵라면" : "봉지라면";
  const ok = result.kcal != null && result.na != null && !rangeIssues(result).length && result.name;
  if (!ok) return false;
  // 이미 목록에 있는 제품이면 새로 만들지 않고 연결만 한다.
  const { match } = E.matchName(state.items, result.name, form);
  let name = match;
  if (!name) {
    name = result.weight > 0 ? `${result.name} (${result.weight}g)` : result.name;
    registerItem({
      name, brand: result.brand || "AI 분석",
      country: state.base.countries.includes(result.country) ? result.country : "한국",
      form, broth: !/볶음|비빔|짜장|짜파|yakisoba|goreng/i.test(name),
      spiciness: "보통맛", note: t("보조 판독 · 자동 저장 {d} · {b}", { d: todayStr(), b: result.basis || t("1개 전체") }),
      ingredients: "", allergy: result.allergy || [],
      weight: num(result.weight), kcal: num(result.kcal), na: num(result.na), carbo: num(result.carbo), sugar: num(result.sugar),
      fat: num(result.fat), sat_fat: num(result.sat_fat), trans: 0, chol: 0, pro: num(result.pro), fiber: 0,
      source: "ai", barcode: meta.barcode || "", saved_at: new Date().toISOString(), custom: true,
      thumb: !!(meta.img && thumbPref()),
    });
    if (meta.img && thumbPref()) makeThumb(name, meta.img, form);
  }
  if (meta.barcode) linkBarcode(meta.barcode, name);
  aiCachePut(keys, name);
  diagLog(t("4순위 AI 보조: {what} → {name} · 다음부터 API 호출 없음", { what: match ? t("기존 제품과 연결") : t("새 제품 저장"), name }));
  toast(match ? t("AI 판독 · 목록 제품과 연결") : t("AI 판독 · 내 DB에 저장"));
  openProduct(name, { source: "ai", created: !match, barcode: meta.barcode });
  return true;
}

function num(value) {
  if (value == null || value === "") return 0;
  const n = Number(String(value).replace(/,/g, "").replace(/[^0-9.\-]/g, ""));
  return Number.isFinite(n) ? n : 0;
}
const nv = (v) => (present(v) ? num(v) : null);   // 0 과 정보 없음을 구분하는 비교용
function present(value) {
  return value != null && !(typeof value === "string" && ["", "null", "none"].includes(value.trim().toLowerCase()));
}
function cleanBarcode(code) {
  const digits = String(code || "").replace(/\D/g, "");
  return [8, 12, 13].includes(digits.length) ? digits : "";
}
function normalizeSpice(text) {
  text = text || "";
  if (text.includes("아주")) return "아주 매운맛";
  if (text.includes("순한")) return "순한맛";
  if (text.includes("보통") || text.includes("약간")) return "보통맛";
  if (text.includes("매운") || text.includes("매콤")) return "매운맛";
  return "";
}

function registerItem(item) {
  const custom = loadJSON(STORE.custom, []).filter((c) => c.name !== item.name);
  custom.push(item);
  saveJSON(STORE.custom, custom);
  if (window.RamenGenesis && !isAiEst(item)) window.RamenGenesis.onRegister(item);   // 공용 DB 에 없는 새 라면이면 기여 큐에 자동 기록
  rebuildItems();
  // 브라우저가 공간이 모자랄 때 지우지 않도록 영구 저장을 부탁한다.
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
}

// 사진: 바코드가 보이면 바코드 순서를 먼저, 그래도 숫자가 없으면 기기 안 OCR로 성분표를 읽는다.
/* 사진 한 장의 전체 흐름: ① 즉시 미리보기 + "이미지 분석 중..." ② 최대 1280px·품질 0.85 로 줄이기 ③ 바코드/OCR/AI 분석
   ④ 확인 화면 또는 이미 있는 제품. 어느 단계가 실패하거나 아무것도 못 찾아도 미리보기와 [다시 촬영 / 직접 입력 / DB에서 찾기] 화면으로 끝난다. */
const PHOTO_MAX = 1280;
function setPhotoUrl(url) {
  if (state.photoUrl && state.photoUrl !== url) { try { URL.revokeObjectURL(state.photoUrl); } catch (_) { /* 무시 */ } }
  state.photoUrl = url || "";
}
// 큰 원본(수 MB)도 멈추지 않게: 긴 변 1280px, JPEG 0.85 로 줄여서 이후 단계에 넘긴다.
async function prepareImage(file) {
  const raw = await loadImage(file);
  const longest = Math.max(raw.naturalWidth, raw.naturalHeight);
  if (!longest) throw new Error(t("사진을 열지 못했습니다. JPG나 PNG로 찍어 주세요."));
  if (longest <= PHOTO_MAX && (file.size || 0) <= 1.5 * 1024 * 1024) return { img: raw, raw, blob: file };
  const scale = Math.min(1, PHOTO_MAX / longest);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(raw.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(raw.naturalHeight * scale));
  canvas.getContext("2d").drawImage(raw, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
  if (!blob) throw new Error(t("사진을 줄이지 못했습니다. 다시 찍어 주세요."));
  return { img: await loadImage(blob), raw, blob };   // raw: 영양표 자르기는 줄이지 않은 원본에서
}
function photoFail(message, extra) {
  if (state.view !== "camera") return;
  state.review = null;
  state.linking = null;
  state.busy = false;
  state.fail = Object.assign({ message: message || "", barcode: "", draft: null }, extra || {});
  setPipe({ note: "" });
  render();
}
async function analyzePhoto(file) {
  if (!file) return;
  loadPhotoPrints();   // 포장 사진 지문은 글자를 읽는 동안 받아 둔다
  const pendingBarcode = state.photoFor;
  state.photoFor = null;
  state.linking = null;
  state.review = null;
  state.fail = null;
  state.cands = null;
  state.crop = null;
  state.qr = null;
  state.dishGroup = null; state.dishOpen = false;   // 새 사진은 '사진과 비슷한 색' 칸부터
  state.view = "camera";
  state.cameraMsg = "";
  try { localStorage.setItem(SHOT_N, String((Number(localStorage.getItem(SHOT_N)) || 0) + 1)); } catch (_) { /* 무시 */ }
  if (window.RamenPacks && window.RamenPacks.fullWarm && navigator.onLine !== false) window.RamenPacks.fullWarm();   // 사진 판독하는 동안 식약처 전체 이름 색인을 미리 받아 둔다(한 번 받으면 저장)
  try { setPhotoUrl(URL.createObjectURL(file)); } catch (_) { setPhotoUrl(""); }   // 고르자마자 미리보기부터
  state.busy = true;
  if (!pendingBarcode) setPipe({ barcode: "run", note: "바코드 먼저 찾는 중" }, true);
  render();
  try {
    await new Promise((resolve) => setTimeout(resolve, 30));   // 로딩 화면이 먼저 그려지게
    setPipe({ note: "이미지 보정 중" });
    if (window.RamenSources.warmOCR) window.RamenSources.warmOCR("");   // 글자 인식 엔진·데이터를 미리 받아 둔다(최초 1회)
    const { img, raw, blob } = await prepareImage(file);
    if (state.view !== "camera") return;
    if (blob !== file) setPhotoUrl(URL.createObjectURL(blob));
    // 바로 인식하지 않고, 영양성분표 부분만 맞추는 가벼운 단계를 먼저 보여 준다(전체 인식도 고를 수 있다).
    stopCamera();
    const crop = { img, raw, pending: pendingBarcode, box: { x: 0.08, y: 0.22, w: 0.84, h: 0.56 }, warn: photoQuality(raw || img) };
    if (crop.warn) diagLog(`${t("사진 품질")}: ${t(crop.warn)}`);
    // Gemini 키가 있으면 AI 가 먼저 본다(포장지 숫자 보정은 표를 직접 맞추는 화면이 먼저). 안 되면 이유와 함께 아래 기본 인식으로.
    // QR 은 자르기 전에 먼저 본다: 바코드 번호가 든 QR 이면 바로 제품 찾기, 주소 QR 이면 카드를 띄워 두고 계속
    if (!pendingBarcode) { const g = await qrCode(img); if (g) { state.busy = false; handleBarcode(g, null); return; } }
    // 바코드가 읽혔어도 DB에 없는 제품이면 AI가 본다(전에는 바코드가 있으면 AI를 건너뛰어 기기 글자 인식만 돌았다)
    if (Vis && Vis.hasKey() && !(pendingBarcode && resolveLocalBarcode(pendingBarcode.barcode))) { if (crop.warn) toast(t(crop.warn)); await runVision(crop, true); return; }
    // 사진에 아는 바코드가 있으면 자르기 화면 없이 바로 그 제품(AI 키가 없을 때도). 빠른 판독만 하므로 앞면 사진은 늦어지지 않는다
    if (!pendingBarcode) {
      const quick = window.RamenBarcode.readFrom(img, 1400) || "";
      if (quick) { await primeBarcode(quick); if (resolveLocalBarcode(quick)) { render(); await analyzeImage(img, null); return; } }
    }
    // 앞면으로 제품을 찾는 사진은 영양표 자르기 화면을 거치지 않는다(기다리기 싫으면 이름 검색 단추)
    if (pendingBarcode && pendingBarcode.front) { render(); await analyzeImage(img, pendingBarcode); return; }
    showCrop(crop, Vis && !Vis.hasKey() ? Vis.REASON.no_key : "");
  } catch (error) {
    photoFail((error && error.message) || t("사진을 분석하지 못했습니다."), pendingBarcode ? { barcode: pendingBarcode.barcode, draft: pendingBarcode.draft } : null);
  } finally {
    state.busy = false;
  }
}

/* ---------- Vision AI(Gemini, 내 키가 있을 때만) ---------- */
const Vis = window.RamenVision || null;
let visionSeq = 0;
if (Vis) Vis.onCall = () => aiCount();
function showCrop(crop, note) {
  if (state.view !== "camera") return;
  state.busy = false;
  state.cands = null; state.review = null; state.fail = null;
  state.crop = Object.assign(crop, { note: note || "" });
  setPipe({ note: "" }, true);
  render();
}
// 순서: 바코드(있으면 DB·오픈푸드DB 값이 AI 보다 정확) → AI 인식 → 제품명으로 DB 대조 → 없으면 AI 추정치 확인 화면
async function runVision(crop, withBarcode) {
  const seq = (visionSeq += 1), live = () => seq === visionSeq && state.view === "camera", img = crop.img, pending = crop.pending;
  state.crop = null; state.cands = null; state.review = null; state.fail = null;
  state.busy = true;
  setPipe({ barcode: withBarcode ? "run" : "skip", note: "바코드 찾는 중" }, true);
  render();
  try {
    await new Promise((resolve) => setTimeout(resolve, 30));
    let code = (pending && pending.barcode) || "";
    if (withBarcode && !code) {
      const info = {};
      code = window.RamenBarcode.readFrom(img, 1400, null, info) || (window.RamenBarcode.readDeep ? window.RamenBarcode.readDeep(img, info).code : "") || "";
      if (!code) code = await qrCode(img);   // 바코드가 없으면 QR(바코드 번호가 든 QR 만 제품 찾기에 쓴다)
      if (code) {
        await primeBarcode(code);
        if (resolveLocalBarcode(code)) { await analyzeImage(img, null); return; }   // DB 에 있는 바코드: AI 를 부르지 않는다
        setScan(code, "조회 중");
        try {
          const off = await Promise.race([window.RamenSources.lookupOFF(code), new Promise((_, no) => setTimeout(() => no(new Error("timeout")), 6000))]);
          if (!live()) return;
          setScan(code, off.found ? "실시간 Open Food Facts" : "없음", { via: off.via && off.via.code });
          const same = off.found ? await krByName(off, code) : [];
          if (!live()) return;
          if (same.length) { setPipe({ local: "ok", note: "국내판 후보 찾음" }); showCandidates(same, { img, code, pendingBarcode: null, base: null, parsed: null, ocrText: "", ocrError: "", ocrPasses: [], krNote: true, sameName: true, skipKr: true }); return; }
          if (off.found && off.hasNumbers) { openReview(off.draft, { source: "off", barcode: code, basis: off.basis, img, error: off.warn || "" }); return; }
        } catch (error) { setScan(code, "오류", { err: `Open Food Facts · ${offErrText(error)}` }); }
      }
    }
    if (!live()) return;
    crop.code = code;
    const cached = !pending && aiCacheGet(aiKeys("", img));
    if (cached) { diagLog(t("AI 캐시: {name} (API 호출 없음)", { name: cached })); openKnownProduct(cached, { source: "photo" }, img); return; }
    setPipe({ barcode: code ? "ok" : "miss", ocr: "skip", ai: "run", note: "AI가 사진을 보는 중" });
    let ai;
    try { ai = await Vis.analyze(imageToBase64(crop.raw || img, 1536), I.lang); }
    catch (error) {
      if (!live()) return;
      const why = t(error && error.code ? error.message : Vis.REASON.busy);
      diagLog(`Vision AI: ${why}${error && error.status ? ` · HTTP ${error.status}` : ""}${error && error.detail ? ` · ${error.detail}` : ""}`);
      toast(why);
      showCrop(crop, why);
      return;
    }
    if (!live()) return;
    diagLog(`Vision AI: ${ai.name || "-"} · ${t(`신뢰도 ${ai.confidence}`)}`);
    setPipe({ ai: "ok", local: "run", note: "실제 DB와 대조하는 중" });
    await visionMatch({ img, code, pending, ai, tier: 0, live });
  } catch (error) {
    if (live()) showCrop(crop, (error && error.message) || t("사진을 분석하지 못했습니다."));
  } finally { if (seq === visionSeq && !state.crop) state.busy = false; }
}
// AI 가 말한 제품명을 ① 내장·내 DB ② 나라별 데이터 팩 ③ 오픈푸드DB 순서로 찾는다. 앞 단계에서 찾으면 뒤는 보지 않는다.
async function visionMatch(ctx) {
  const { ai, img, code, pending, live } = ctx;
  const readLabel = ai.kind === "label";
  // AI가 회사를 못 읽었으면 바코드 앞자리로 안 회사(8801043… → 농심)를 쓴다
  if (code && !ai.brand) { const gb = gs1Brand(code); if (gb) ai.brand = gb; }
  // DB에 없는 바코드라도 AI가 읽은 이름으로 DB에서 찾는다(고르면 그 바코드가 제품에 이어진다)
  if (ai.name) {
    // 요리는 이름이 똑같을 때만(‘김치찌개’ 사진을 ‘김치찌개라면’ 으로 보지 않게), 시판 제품 DB 는 보지 않는다
    const min = ai.kind === "dish" ? 0.99 : 0.66;
    const TIERS = [
      ["내장 DB", async () => state.items.filter((i) => !i.pack && (!i.fetched || i.custom) && (ai.kind === "dish" || (!isAiEst(i) && !i.dish)))],
      ["식약처 공식 DB", async () => state.items.filter((i) => i.mfds && !i.custom)],
      ["나라별 데이터", async () => {
        const c = Vis.country(ai.code);
        if (c && window.RamenPacks && window.RamenPacks.has(c)) await C.within(loadPack(c), 15000, 0).catch(() => 0);
        return state.items.filter((i) => i.pack);
      }],
      ["오픈푸드DB", async () => {
        const kept = state.items.filter((i) => i.fetched && !i.pack && !i.mfds);
        if (Vis.match(kept, ai, min).length) return kept;
        setPipe({ off: "run" });
        try {
          const term = `${ai.brand && !ai.name.includes(ai.brand) ? `${ai.brand} ` : ""}${ai.name}`;
          const got = await C.within(window.RamenSources.searchOFFText(term, Vis.country(ai.code), 1, []), 9000);
          return kept.concat(got || []);
        } catch (error) { diagLog(`Open Food Facts: ${offErrText(error)}`); return kept; }
      }],
    ];
    TIERS.push(["내 DB", async () => state.items.filter(isAiEst)]);   // 내가 저장한 AI 추정치는 실제 DB 를 다 본 뒤에만
    if (ai.kind === "dish") TIERS.length = 1;   // 접시에 담긴 요리를 시판 포장 제품과 잇지 않는다(내 DB·내장 DB 에 같은 이름이 있을 때만)
    for (let k = ctx.tier; k < TIERS.length; k += 1) {
      const [label, load] = TIERS[k];
      const pool = await load();
      if (!live()) return;
      const hits = byPackWeight(Vis.match(pool, ai, min).filter((h) => h.item.kcal != null || h.item.na != null), ai.pack_g);
      diagLog(`Vision AI → ${t(label)}: ${hits.length ? hits.slice(0, 3).map((h) => `${dn(h.item)} ${Math.round(h.score * 100)}%`).join(", ") : t("없음")}`);
      if (!hits.length) continue;
      setPipe({ local: label !== "오픈푸드DB" ? "ok" : "miss", off: label === "오픈푸드DB" ? "ok" : "skip", note: "실제 DB에서 찾음" });
      const c2 = Object.assign({}, ctx, { tier: k + 1, src: hits[0].item.custom ? "내 DB" : label });
      // 이름이 똑같고 후보가 하나뿐이면 바로, 봉지/컵·매운맛/순한맛처럼 갈리면 고르게 한다
      if (!readLabel && ai.kind !== "dish" && ai.confidence === "높음" && hits[0].score >= 0.97 && hits[0].brandOk && !(hits[1] && hits[1].score >= 0.8)) { visionPick(hits[0].item, c2); return; }
      showCandidates(hits, { img, code, ocrText: [ai.brand, ai.name].filter(Boolean).join(" "), vision: c2 });
      return;
    }
  }
  setPipe({ local: "miss", off: ctx.tier > 3 || ai.kind !== "dish" ? "miss" : "skip", note: "AI 결과 확인" });
  visionReview(ctx);
}
// DB 제품을 골랐을 때: 실제 DB 값으로 연다(AI 추정 숫자는 버린다)
async function visionPick(item, ctx) {
  state.cands = null; state.busy = false;
  if (!findItem(item.name) && item.fetched) {
    mergeFetched([item]);
    try { await window.RamenCategories.itemsPut([item]); } catch (_) { /* 이번 실행 동안만 보관 */ }
  }
  if (!findItem(item.name)) { openReview(fixDraft(item, true), { source: "off", barcode: item.barcode || ctx.code || "", basis: "", img: ctx.img }); return; }
  if (ctx.code && !barcodeLinks()[ctx.code]) linkBarcode(ctx.code, item.name);
  aiCachePut(aiKeys(ctx.code, ctx.img), item.name);
  toast(t("AI가 알아본 제품 · {db} 값으로 표시", { db: t(ctx.src) }));
  openKnownProduct(item.name, { source: "photo" }, ctx.img);
}
function visionReview(ctx) {
  const { ai, img, code, pending } = ctx, v = ai.values, base = (pending && pending.draft) || {};
  const BASIS = { whole: ai.kind === "dish" ? "사진 속 음식 전체 기준" : "포장 1개 전체 기준", per100x: "100g당 값을 내용량으로 환산", per100: "100g당 값 그대로 (내용량을 못 읽음)", serving: "1회 제공량 기준" };
  const draft = Object.assign({}, base, {
    name: base.name || ai.name, brand: base.brand || ai.brand, country: base.country || Vis.country(ai.code) || undefined, cat: base.cat || ai.cat,
    weight: ai.weight, n100: ai.n100, pack_g: ai.pack_g || (ai.basis === "whole" ? ai.weight : null), serving_g: ai.serving_g,
  }, v);
  openReview(draft, {
    source: "ai", barcode: code, img, ai, ref: (pending && pending.ref) || null, keepName: (pending && pending.keepName) || "",
    est: ai.kind === "label" ? "" : "ai", pkg: ai.kind === "package", basis: BASIS[ai.basis],
    error: ai.confidence === "낮음" ? t("AI 신뢰도가 낮습니다. 이름과 숫자를 꼭 확인해 주세요.") : "",
  });
}
// 확인·후보 화면 위에 보이는 AI 인식 요약
function aiCard(ai, est) {
  const bits = [ai.brand, Vis.country(ai.code) ? tv(Vis.country(ai.code)) : "", window.RamenCategories ? t(window.RamenCategories.LABEL[ai.cat]) : "", ai.serving].filter(Boolean);
  return `<div class="aicard"><div class="cmp-h"><b>${t("AI 인식")} · ${esc(ai.name || t("이름 없음"))}</b><span class="badge ${ai.confidence === "높음" ? "ok" : ai.confidence === "낮음" ? "warn" : ""}">${t(`신뢰도 ${ai.confidence}`)}</span></div>
    ${bits.length ? `<p>${esc(bits.join(" · "))}</p>` : ""}
    ${est === "ai" ? `<span class="aiest">${t("AI 추정치 (실제 조리법·양에 따라 다를 수 있음)")}</span>` : ai.kind === "label" && est === "" ? `<span class="aiest read">${t("AI가 영양표에서 읽은 값 · 포장지와 맞는지 확인")}</span>` : ""}</div>`;
}
// ≡ 메뉴의 키 칸. 저장된 키는 끝 4자리만 보인다.
function aiKeyPanel() {
  if (!Vis) return "";
  const on = Vis.hasKey();
  return `<div class="aikey">
    <label for="gk-in">${t("AI 이미지 인식 API 키(Gemini 또는 Groq)")}</label>
    <p class="upd-st" id="gk-st">${on ? `${t("저장됨")} ${esc(Vis.masked())} · ${t("오늘 {n}회 사용", { n: aiUsage() })}` : t("키가 없으면 바코드·글자 인식만 사용합니다.")}</p>
    ${on ? `<p class="upd-st" id="gk-last">${esc(aiLastText())}</p>` : ""}
    <input class="input" id="gk-in" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="${esc(on ? t("새 키로 바꾸기") : t("API 키 붙여넣기"))}">
    <div class="actions"><button type="button" class="ghost" id="gk-save">${t("키 저장")}</button><button type="button" class="ghost" id="gk-del" ${on ? "" : "disabled"}>${t("키 삭제")}</button></div>
    <p class="upd-st">${t("키는 이 브라우저에만 저장되고 백업·동기화에 들어가지 않습니다. 켜 두면 고른 사진이 구글 Gemini 또는 Groq(키에 따라)로 전송되며, 무료 등급에서는 그 회사의 서비스 개선에 쓰일 수 있으니 얼굴·개인정보가 있는 사진은 피하세요. 결제가 연결된 키는 요금이 나올 수 있습니다.")}</p>
    <a class="linkbtn" href="https://aistudio.google.com/apikey" target="_blank" rel="noopener noreferrer">${t("무료 키 만들기 (Google AI Studio)")}</a>
    <a class="linkbtn" href="https://console.groq.com/keys" target="_blank" rel="noopener noreferrer">${t("무료 키 만들기 (Groq)")}</a>
  </div>`;
}
// 마지막 AI 호출이 성공했는지, 실패했다면 왜인지(메뉴의 키 칸 아래)
function aiLastText() {
  const l = Vis && Vis.last ? Vis.last() : null;
  if (!l) return t("마지막 AI 호출: 아직 없음");
  const d = new Date(l.at), at = `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  const s = (l.ms / 1000).toFixed(1);
  if (l.ok) return t("마지막 AI 호출 {at}: 성공 · {s}초 · {m}", { at, s, m: l.model || "" });
  const why = t(Vis.REASON[l.code] || Vis.REASON.busy);
  return `${t("마지막 AI 호출 {at}: 실패 · {s}초", { at, s })} · ${why}${l.status ? ` (HTTP ${l.status})` : ""}${l.detail ? ` · ${l.detail}` : ""}`;
}
function aiKeyBind(repaint) {
  if (!Vis || !$("gk-save")) return;
  $("gk-save").onclick = async () => {
    const v = $("gk-in").value;
    if (!Vis.setKey(v)) { toast(t("API 키 형식이 아닙니다. 다시 붙여 넣어 주세요.")); return; }
    repaint();
    toast(t("키를 이 기기에 저장했습니다. 확인하는 중…"));
    const r = await Vis.check();
    toast(t(r === "ok" ? "AI 연결 확인 · 이제 사진을 AI가 먼저 봅니다" : r === "bad_key" ? "이 키가 거절되었습니다. 키를 확인해 주세요." : "키는 저장했지만 연결은 확인하지 못했습니다."));
  };
  $("gk-del").onclick = () => { Vis.removeKey(); repaint(); toast(t("이 기기에서 키를 지웠습니다.")); };
}

/* ---------- 영양성분표 자르기 ---------- */
function cropBody() {
  const b = state.crop.box, pc = (v) => `${(v * 100).toFixed(2)}%`;
  return `<div class="crop">
    ${state.crop.warn ? `<div class="warnbox crop-warn" role="status">${esc(t(state.crop.warn))}</div>` : ""}
    ${state.crop.note ? `<div class="tip crop-note" role="status">${esc(t(state.crop.note))}</div>` : ""}
    <b>${t("영양성분표에 네모를 맞춰 주세요")}</b>
    <p>${t("표만 잘라 읽으면 훨씬 정확합니다. 제품명이나 바코드 사진이면 전체 인식을 누르세요.")}</p>
    <div class="crop-wrap"><div class="crop-stage" id="crop-stage"><img src="${esc(state.photoUrl)}" alt="${esc(t("찍은 사진"))}" draggable="false">
      <div class="crop-box" id="crop-box" tabindex="0" role="group" aria-label="${esc(t("자를 영역 · 끌어서 옮기기"))}" style="left:${pc(b.x)};top:${pc(b.y)};width:${pc(b.w)};height:${pc(b.h)}"><i data-h="nw"></i><i data-h="ne"></i><i data-h="sw"></i><i data-h="se"></i></div></div></div>
    <button class="primary block" id="crop-ok">${A.icon("scan")}${t("이 영역 인식")}</button>
    ${Vis && Vis.hasKey() ? `<button class="ghost block" id="crop-ai">${A.icon("agent")}${t("AI로 인식")}</button>` : ""}
    <button class="ghost block" id="crop-name">${A.icon("search")}${t("이름으로 바로 찾기")}</button>
    <div class="actions"><button class="ghost" id="crop-all">${t("전체 인식")}</button><button class="ghost" id="crop-again">${A.icon("camera")}${t("다시 찍기")}</button></div>
  </div>`;
}
function bindCrop() {
  const c = state.crop, box = $("crop-box"), stage = $("crop-stage"), MIN = 0.08;
  const paint = () => { const b = c.box; box.style.left = `${b.x * 100}%`; box.style.top = `${b.y * 100}%`; box.style.width = `${b.w * 100}%`; box.style.height = `${b.h * 100}%`; };
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  let drag = null;
  box.onpointerdown = (e) => {
    const r = stage.getBoundingClientRect();
    drag = { h: (e.target.dataset && e.target.dataset.h) || "", x: e.clientX, y: e.clientY, W: r.width || 1, H: r.height || 1, b: Object.assign({}, c.box) };
    try { box.setPointerCapture(e.pointerId); } catch (_) { /* 캡처가 안 돼도 끌기는 된다 */ }
    e.preventDefault();
  };
  box.onpointermove = (e) => {
    if (!drag) return;
    const dx = (e.clientX - drag.x) / drag.W, dy = (e.clientY - drag.y) / drag.H, o = drag.b;
    if (!drag.h) c.box = { x: clamp(o.x + dx, 0, 1 - o.w), y: clamp(o.y + dy, 0, 1 - o.h), w: o.w, h: o.h };
    else {
      let l = o.x, tp = o.y, r = o.x + o.w, bt = o.y + o.h;
      if (drag.h.includes("w")) l = clamp(l + dx, 0, r - MIN); else r = clamp(r + dx, l + MIN, 1);
      if (drag.h.includes("n")) tp = clamp(tp + dy, 0, bt - MIN); else bt = clamp(bt + dy, tp + MIN, 1);
      c.box = { x: l, y: tp, w: r - l, h: bt - tp };
    }
    paint();
  };
  box.onpointerup = box.onpointercancel = () => { drag = null; };
  box.onkeydown = (e) => {   // 키보드: 화살표로 옮기고 Shift+화살표로 크기 조절
    const d = { ArrowLeft: [-0.02, 0], ArrowRight: [0.02, 0], ArrowUp: [0, -0.02], ArrowDown: [0, 0.02] }[e.key];
    if (!d) return;
    e.preventDefault();
    const b = c.box;
    if (e.shiftKey) { b.w = clamp(b.w + d[0], MIN, 1 - b.x); b.h = clamp(b.h + d[1], MIN, 1 - b.y); } else { b.x = clamp(b.x + d[0], 0, 1 - b.w); b.y = clamp(b.y + d[1], 0, 1 - b.h); }
    paint();
  };
  const go = (work) => async () => {
    state.crop = null; state.busy = true; setPipe({ note: "바코드 찾는 중" }, !c.pending); renderCamera(); $("main").scrollTop = 0;
    await new Promise((resolve) => setTimeout(resolve, 30));
    try { await work(); }
    catch (error) { photoFail((error && error.message) || t("사진을 분석하지 못했습니다."), c.pending ? { barcode: c.pending.barcode, draft: c.pending.draft } : null); }
    finally { state.busy = false; }
  };
  $("crop-ok").onclick = go(() => analyzeTable(c));
  $("crop-all").onclick = go(() => analyzeImage(c.img, c.pending));
  if ($("crop-ai")) $("crop-ai").onclick = () => runVision(c, false);
  $("crop-again").onclick = () => { state.photoFor = c.pending || null; $("file-cam").click(); };
  $("crop-name").onclick = () => toNameSearch((c.pending && c.pending.barcode) || c.code || "", c.pending && c.pending.draft);
}
// 원본 해상도에서 고른 네모만 잘라 낸다(글자 인식기가 다시 가로 1300px 로 맞춘다).
function cutTable(raw, b, max) {
  const W = raw.naturalWidth || raw.width, H = raw.naturalHeight || raw.height;
  const sw = Math.max(1, Math.round(W * b.w)), sh = Math.max(1, Math.round(H * b.h)), k = Math.min(1, max / Math.max(sw, sh));
  const cv = document.createElement("canvas");
  cv.width = Math.max(1, Math.round(sw * k)); cv.height = Math.max(1, Math.round(sh * k));
  const x = cv.getContext("2d"); x.imageSmoothingQuality = "high";
  x.drawImage(raw, Math.round(W * b.x), Math.round(H * b.y), sw, sh, 0, 0, cv.width, cv.height);
  return cv;
}
// 자른 영양표 인식: 바코드는 사진 전체에서 찾고, 숫자는 잘라 낸 표에서만 읽는다. 바코드 제품의 DB 값이 있으면 나란히 대조한다.
// 너무 작은 사진(썸네일·캡처 등): 글자가 몇 픽셀뿐이라 읽을 수 없다. 원본 크기로 다시 찍도록 바로 알린다.
// 글자 인식을 기다리지 않고 이름 검색으로. 바코드를 알면 고른 제품에 이어 준다
function toNameSearch(code, draft, why) {
  if (state.view !== "camera") return;
  state.busy = false; state.crop = null; state.review = null; state.cands = null;
  if (code) { state.fail = null; state.linking = { barcode: code, query: "", note: "", draft: draft || null }; render(); }
  else photoFail(why || t("아래에 제품 이름 일부를 써서 찾아 주세요."));
}
// 글자 인식 중에 '기다리지 않고 이름으로 찾기' 단추를 누를 수 있게 한다
function skippable() {
  const s = { skipped: false };
  s.wait = new Promise((_, reject) => { state.ocrSkip = () => { s.skipped = true; reject(new Error("skip")); }; });
  if ($("ocr-skip")) $("ocr-skip").hidden = false;
  s.end = () => { state.ocrSkip = null; if ($("ocr-skip")) $("ocr-skip").hidden = true; };
  return s;
}
function smallPhotoNote(img) {
  const w = img && (img.naturalWidth || img.width), h = img && (img.naturalHeight || img.height);
  if (!w || !h || Math.max(w, h) >= 500) return "";
  const msg = t("사진이 너무 작습니다({w}×{h}). 글자를 읽으려면 카메라로 원본 크기로 찍어 주세요.", { w, h });
  toast(msg);
  diagLog(msg);
  return msg;
}
// 이어 찍는 사진이 특정 제품에 묶여 있는지(바코드·기준 제품·고정 이름). 확인 화면의 "다시 찍기"처럼 빈 초안만 넘어온 것은 묶이지 않은 새 사진으로 보고 제품 찾기를 한다.
function tiedPhoto(p) { return !!(p && !p.front && (p.barcode || p.ref || p.keepName)); }
async function analyzeTable(c) {
  const pending = c.pending, S = window.RamenSources;
  const tiny = smallPhotoNote(c.raw || c.img);
  let code = (pending && pending.barcode) || "";
  if (!pending) {
    const info = {};
    code = window.RamenBarcode.readFrom(c.img, 1400, null, info) || (window.RamenBarcode.readDeep ? window.RamenBarcode.readDeep(c.img, info).code : "") || "";
    if (!code) code = await qrCode(c.img);
  }
  let base = (pending && pending.draft) || null, ref = (pending && pending.ref) || null, keepName = (pending && pending.keepName) || "";
  if (code && !ref) {
    await primeBarcode(code);
    const hit = resolveLocalBarcode(code);
    if (hit) { base = base || fixDraft(hit.item, false); ref = refOf(hit.item); keepName = keepName || hit.item.name; if (!pending) setScan(code, hit.from); }
    else if (!pending) {
      try {
        const off = await Promise.race([S.lookupOFF(code), new Promise((_, no) => setTimeout(() => no(new Error("timeout")), 6000))]);
        setScan(code, off.found ? "실시간 Open Food Facts" : "없음", { via: off.via && off.via.code });
        if (off.found) { base = fixDraft(off.draft, false); if (off.hasNumbers) ref = refOf(Object.assign({ source: "off" }, off.draft)); }
      } catch (error) { setScan(code, "오류", { err: `Open Food Facts · ${offErrText(error)}` }); }
    }
  }
  if (state.view !== "camera") return;
  setPipe({ barcode: code ? "ok" : "miss", ocr: "run", note: "글자 인식 중" });
  const cut = cutTable(c.raw || c.img, c.box, 2600), lang = ocrExtraLang(code), learned = loadJSON(STORE.learn, null);
  let got = null, err = "";
  const skip = skippable();
  try {
    got = await Promise.race([
      skip.wait,
      S.recognizeTable(cut, (msg) => { if (!skip.skipped) setPipe({ note: msg }); }, { lang, learned }),
      new Promise((_, reject) => setTimeout(() => reject(new Error(t("글자 인식이 너무 오래 걸립니다. 네트워크를 확인하거나 직접 입력해 주세요."))), S.ocrReady(lang) ? 40000 : OCR_FIRST_MS)),
    ]);
    diagLog(`${t("영양표 인식")}: ${got.passes.map((x) => `${t(x.label)} ${x.score}`).join(" → ")} · ${Math.round(got.passes.reduce((n, x) => n + x.ms, 0))}ms`);
  } catch (error) { err = (error && error.message) || t("글자를 읽지 못했습니다."); }
  skip.end();
  if (skip.skipped) { toNameSearch(code, base); return; }
  if (tiny) err = err ? `${tiny} · ${err}` : tiny;
  if (state.view !== "camera") return;
  // 숫자를 거의 못 읽었고 바코드 제품도 없으면, 표가 아니라 앞면을 찍은 것일 수 있다: 사진 전체에서 제품명을 찾아 후보 카드를 먼저 보인다
  if (!ref && !tiedPhoto(pending) && !((got && got.parsed && got.parsed.found) >= 3) && window.RamenFuzzy) {
    setPipe({ local: "run", note: "제품/영양성분 매칭 중" });
    let hits = [], ocrText = (got && got.text) || "";
    try {
      const front = await Promise.race([
        S.recognize(c.raw || c.img, (msg) => setPipe({ note: msg }), { score: (tx) => (fuzzySure(tx) ? 5 : 0), enough: 5, maxPasses: 1, deadline: 11000, title: true }),   // 누운 사진은 90°·270°와 누운 쪽 반전판까지 가야 해서 11초
        new Promise((_, no) => setTimeout(() => no(new Error("timeout")), 20000)),
      ]);
      ocrText = enName([front.fuzzyText || front.text, ocrText].join("\n"));
      hits = keepEvidence(withFamily(withPhotoMem(await withFullMfds(window.RamenFuzzy.search(packItems(), ocrText, { aliases: aliasList(), limit: 6, kr: regionIsKr(), country: originCountry(ocrText, code, true) }), ocrText, code), c.img, ocrText)), ocrText);
      diagLog(`${t("2순위 로컬 DB 이름 검색")}: ${hits.length ? hits.slice(0, 3).map((h) => `${dn(h.item)} ${Math.round(h.score * 100)}%`).join(", ") : t("없음")}`);
    } catch (_) { hits = []; }
    if (state.view !== "camera") return;
    if (hits.length && hits[0].score >= FUZZY_LOW && pickCands(hits, hits[0].score >= FUZZY_OK ? 0.5 : FUZZY_LOW).length) {
      setPipe({ ocr: "ok", local: "ok", off: "skip", ai: "skip", note: "후보 찾음" });
      showCandidates(hits, { img: c.img, code, pendingBarcode: null, base, parsed: got && got.parsed, ocrText, ocrError: err, ocrPasses: got ? got.passes : [] });
      return;
    }
    setPipe({ local: "miss" });
    // 이름도 숫자도 못 읽었으면(붓글씨 앞면 등) 뜻 없는 글자가 든 빈 입력 폼 대신 이름 검색으로 간다
    if (!base && !((got && got.parsed && got.parsed.found) >= 2)) {
      toNameSearch(code, null, t("글자를 읽지 못했어요. 제품 이름 일부를 써서 찾거나 바코드를 찍어 주세요."));
      return;
    }
  }
  const parsed = got && got.parsed, draft = Object.assign({}, base || {});
  if (parsed) {
    for (const [k, v] of Object.entries(parsed.nutrition)) if (v != null) draft[k] = v;
    Object.assign(draft, { n100: parsed.n100, pack_g: parsed.pack_g, serving_g: parsed.serving_g });
  }
  setPipe({ ocr: parsed && parsed.found >= 2 ? "ok" : "miss", local: "skip", off: ref ? "ok" : "skip", ai: "skip", note: parsed ? t("숫자 {n}개", { n: parsed.found }) : "OCR 실패" });
  let cropUrl = "";
  try { cropUrl = cutTable(c.raw || c.img, c.box, 900).toDataURL("image/jpeg", 0.8); } catch (_) { /* 미리보기 없이 진행 */ }
  openReview(draft, {
    source: "ocr", barcode: code, img: c.img, cropUrl, ref, keepName,
    ocrText: got ? got.text : "", ocrParsed: parsed, basis: parsed ? parsed.basis : "", applied: parsed ? parsed.applied : [], passes: got ? got.passes : [],
    error: err || (!parsed || parsed.found < 3 ? t("숫자를 거의 못 읽음 · 네모를 표에 더 바짝 맞추거나 밝은 곳에서 다시 찍어 주세요") : ""),
    doubtful: parsed ? parsed.doubtful : [],
  });
}

/* ---------- 앞면 사진: 로컬 DB 후보 ---------- */
const OCR_LIMIT_MS = 30000;   // 휴대폰에서 여러 판(반사 지움 등)을 읽으면 20초를 넘기곤 한다(멸치칼국수 24.5초)   // 인식 엔진이 준비된 뒤의 OCR 전체 상한
const OCR_FIRST_MS = 75000;   // 처음 한 번은 엔진·언어 데이터를 내려받으므로(느린 망에서 수십 초) 넉넉히 기다린다
const NA_OK = [100, 4500];    // 라면 1개 나트륨(mg) 정상 범위
const FUZZY_OK = 0.55;
const FUZZY_LOW = 0.4;    // 이 이상 FUZZY_OK 미만이면 "확신 낮음" 후보 카드(2~3개)와 재촬영·검색 안내를 보여 준다   // 이 일치도 이상이면 외부 조회 전에 후보 카드를 먼저 보여 준다
// 국가 설정이 한국이면 true, 아니면 undefined(글자의 한글 비중으로 자동 판단)
// 포장지 국가: 바코드 앞자리 → 글자 문자 → (판별 못 하면) 앱 국가 설정. DB 의 국가명을 돌려준다(없으면 "").
function originCountry(text, code, strict) {
  try { const d = window.RamenFuzzy.detectCountry(text, code); if (d.country) return d.country; } catch (_) { /* 판별 실패는 앱 국가로 */ }
  if (strict) return "";   // 이름 검색: 영문뿐이라 판별 못 하면 나라를 정하지 않는다
  try { return window.RamenRegion ? window.RamenRegion.homeCountry() : ""; } catch (_) { return ""; }
}
function ocrExtraLang(code) {
  try {
    const d = window.RamenFuzzy.detectCountry("", code);
    if (d.by !== "barcode") return "";
    return { 일본: "jpn", 태국: "tha", 중국: "chi_sim", 대만: "chi_tra", 베트남: "vie" }[d.country] || "";
  } catch (_) { return ""; }
}
function regionIsKr() { try { return Region && Region.current().code === "KR" ? true : undefined; } catch (_) { return undefined; } }
// 사진 글자 별칭: 사용자가 가르친 것 + 술 라벨의 영문·로마자 이름(Chamisul Fresh → 참이슬 후레쉬). 모두 기기 안에서만 비교한다(API 아님).
let alcAliasMemo = null, alcAliasFor = null;
function alcoholAliases() {
  const list = alcoholItems();
  if (alcAliasFor === list) return alcAliasMemo;
  const seen = new Set(), out = [];
  for (const it of list) {
    if (!it.alcAlias) continue;
    const base = it.name.replace(/\s*\(\d+ml\)$/, "");
    if (seen.has(base)) continue;   // 같은 술의 여러 용량 중 첫 번째(작은 병)로 연결, 용량은 상세에서 고친다
    seen.add(base);
    for (const k of it.alcAlias.split("|")) if (k.trim().length >= 3) out.push({ k: k.trim(), to: it.name });
  }
  alcAliasFor = list; alcAliasMemo = out;
  return out;
}
// 영문 포장 이름표(data/aliases_en.json): 사진 글자에 'Shin Ramyun'·'NongShim'이 있으면 '신라면'·'농심'을 덧붙여 기기 안 목록에서 찾는다(API 아님)
let enPairs = null;
fetch("data/aliases_en.json").then((r) => (r.ok ? r.json() : null)).then((d) => { if (d && Array.isArray(d.pairs)) enPairs = d.pairs; }).catch(() => {});
function enName(text) {
  if (!enPairs || !text || !/[A-Za-z]{4}/.test(text)) return text;
  const n = String(text).normalize("NFKC").toLowerCase().replace(/[^0-9a-z가-힣]/g, "");
  const add = [];
  for (const [k, ko] of enPairs) {   // 긴 영문부터: 'shinramyunblack'을 맞추면 그 안의 'shinramyun'은 다시 붙이지 않는다
    if (n.includes(k) && !add.some((a) => a.k.includes(k))) add.push({ k, ko });
    if (add.length >= 6) break;
  }
  if (!add.length) return text;
  // 한글 이름으로 바꾼 영문 단어는 원문에서 뺀다: 남겨 두면 '맞지 않은 단어'로 쳐져 'Chapagetti'만 읽혀도 짜파게티가 44%에 그친다
  const used = (w) => { const c = w.normalize("NFKC").toLowerCase().replace(/[^a-z0-9]/g, ""); return c.length >= 3 && /[a-z]/.test(c) && add.some((a) => a.k.includes(c)); };
  const rest = String(text).split("\n").map((ln) => ln.split(/\s+/).filter((w) => w && !used(w)).join(" ")).filter(Boolean).join("\n");
  return `${rest ? `${rest}\n` : ""}${add.map((a) => a.ko).join(" ")}`;
}
function aliasList() { let own = []; try { own = window.RamenEvolution ? window.RamenEvolution.aliases() : []; } catch (_) { own = []; } return own.concat(alcoholAliases()); }
// 앞면 판독을 일찍 멈춰도 될 만큼 확실한가(75%+). 55%짜리 일치에서 멈추면 '새우탕'만 읽고 '큰사발면'을 못 읽은 채 끝난다.
/* 사진 글자 → 식약처 전체 자료(약 30만)에서도 후보 찾기: 기본 5만 건에서 또렷한 일치(85%+)가 없을 때만.
   이름 색인으로 후보를 좁혀(packs.fullPool) 상위 10개만 받아 같은 점수로 견주고, 후보에 든 제품은 기기에 저장한다(고르면 바로 열리게). */
const FULL_PHOTO_SURE = 0.85;
async function withFullMfds(hits, ocrText, code) {
  const P = window.RamenPacks, F = window.RamenFuzzy;
  if (!P || !P.fullPool || !F || !ocrText || (hits[0] && hits[0].score >= FULL_PHOTO_SURE)) return hits;
  if (!(state.country === "전체" || state.country === "한국") || (String(ocrText).match(/[가-힣]/g) || []).length < 2) return hits;
  const late = (ms) => new Promise((_, no) => setTimeout(() => no(new Error("timeout")), ms));
  try {
    const pool = await Promise.race([P.fullPool(ocrText, 400), late(P.fullReady() ? 5000 : 12000)]);
    if (!pool.length) return hits;
    const pre = F.search(pool, ocrText, { limit: 10, kr: true, country: "한국" }).filter((h) => h.score >= FUZZY_LOW * 0.8);
    if (!pre.length) return hits;
    const have = new Map((state.mfdsFound || []).map((i) => [i.code, i]));
    const real = await Promise.race([P.fullItems(pre.map((h) => h.item._fid), new Set([...state.items, ...(state.mfdsFound || [])].map((i) => i.name)), have), late(8000)]);
    const known = new Set(state.items.map((i) => i.code).filter(Boolean));
    const fresh = real.filter((i) => !known.has(i.code));
    if (!fresh.length) return hits;
    const extra = F.search(fresh, ocrText, { aliases: [], limit: 6, kr: regionIsKr(), country: originCountry(ocrText, code, true) });
    const seen = new Set();
    // 거의 같은 점수면 기본 자료(검증·사진 기억이 붙은 쪽)를 앞세운다
    const merged = [...hits, ...extra.map((h) => Object.assign({}, h, { full: true, score: Math.max(0, h.score - 0.01) }))].sort((a, b) => b.score - a.score)
      .filter((h) => (seen.has(h.name) ? false : (seen.add(h.name), true))).slice(0, 6);
    const add = merged.filter((h) => h.full).map((h) => h.item);
    if (add.length) {
      const now = new Set((state.mfdsFound || []).map((i) => i.code));
      state.mfdsFound = [...(state.mfdsFound || []), ...add.filter((i) => !now.has(i.code))].slice(-P.FOUND_MAX);
      rebuildItems();
      P.foundPut(state.mfdsFound).catch(() => 0);
      diagLog(`${t("식약처 전체 자료 후보")}: ${add.slice(0, 3).map((i) => dn(i)).join(", ")}`);
    }
    return merged;
  } catch (_) { return hits; }
}
// 촬영·바코드로 찾는 것은 포장 푸드(상품)뿐: 요리(음식 1인분)는 사용자가 '포장 없는 요리'를 눌러 직접 고를 때만
let packMemo = null, packFor = null;
/* 이름 검색 칸(사진 실패 화면·바코드 연결): 사진 판독과 같은 이름 맞추기(점수순) → 글자 그대로 든 것 → 낱말이 모두 든 것(종류 말 '맥주'·'빵' 등은 빼고) 순으로 찾는다 */
function findByQuery(q, limit) {
  const Q = String(q || "").trim().toLowerCase();
  if (!Q) return [];
  const out = [], seen = new Set();
  const add = (it) => { if (it && out.length < limit && !seen.has(it.name)) { seen.add(it.name); out.push(it); } };
  const hay = (it) => `${it.name} ${it.brand} ${it.name_ko || ""} ${it.brand_ko || ""}`.toLowerCase();
  // 사진 판독과 같은 이름 맞추기(점수순)를 먼저: '하이트 맥주' → 하이트 엑스트라 콜드(회사 이름 '하이트진로'만 든 매화수·석수보다 앞)
  if (Q.length >= 2 && window.RamenFuzzy) {
    try { for (const h of RamenFuzzy.search(packItems(), Q, { aliases: aliasList(), limit, kr: regionIsKr(), min: 0.5 })) add(h.item); } catch (_) { /* 무시 */ }
  }
  for (const it of state.items) { if (out.length >= limit) break; if (hay(it).includes(Q)) add(it); }
  const K = (window.RamenFuzzy && window.RamenFuzzy.kinds) || new Set();
  const cut = (w) => { if (K.has(w)) return ""; for (const k of K) if (k.length >= 2 && w.length - k.length >= 2 && w.endsWith(k)) return w.slice(0, -k.length); return w; };
  const ws = Q.split(/\s+/).map(cut).filter(Boolean);
  if (out.length < limit && ws.length && (ws.length > 1 || ws[0] !== Q)) for (const it of state.items) { if (out.length >= limit) break; const h = hay(it).replace(/\s+/g, ""); if (ws.every((w) => h.includes(w))) add(it); }
  return out;
}
function packItems() { if (packFor !== state.items) { packFor = state.items; packMemo = state.items.filter((i) => !i.dish); } return packMemo; }
function fuzzySure(text) {
  text = enName(text);
  try {
    const top = window.RamenFuzzy && window.RamenFuzzy.search(packItems(), text, { aliases: aliasList(), limit: 1, kr: regionIsKr(), country: originCountry(text, "", true) })[0];
    return !!top && top.score >= 0.75;
  } catch (_) { return false; }
}
function fuzzyConfident(text) {
  text = enName(text);
  try {
    const top = window.RamenFuzzy && window.RamenFuzzy.search(packItems(), text, { aliases: aliasList(), limit: 1, kr: regionIsKr(), country: originCountry(text, "", true) })[0];
    return !!top && top.score >= FUZZY_OK;
  } catch (_) { return false; }
}
// 사용자가 고른 제품과 글자를 비교해, 잘못 읽힌 조각이 있으면 진화 엔진에 별칭으로 가르친다.
function learnFrom(text, name) {
  try {
    if (!text || !name || !window.RamenFuzzy || !window.RamenEvolution) return false;
    const ev = window.RamenFuzzy.evidence(state.items, text, name);
    if (ev && ev.inexact > 0 && window.RamenEvolution.learnAlias(ev.from, name)) { toast(t("글자 오인식을 배웠습니다. 다음엔 바로 찾아요.")); return true; }
  } catch (_) { /* 학습 실패는 흐름을 막지 않는다 */ }
  return false;
}
// 사진 기억: 사진으로 찾아 고른 제품의 작은 색·모양 지문(약 100개 숫자)을 이 기기에만 남겨,
// 다음에 비슷한 사진이 오면 후보로 먼저 보인다. 로고가 한자·붓글씨라 글자로는 못 찾는 포장용(서버·키 없음).
STORE.photoMem = "ramen-photo-mem";
const PM_MAX = 500, PM_MIN = 0.65;   // 같은 포장 다른 사진 76~91%, 다른 포장 38% 이하(시험)
function photoPrint(img, crop) {
  try {
    const W = img && (img.naturalWidth || img.width), H = img && (img.naturalHeight || img.height);
    if (!W || !H) return null;
    const N = 24, cv = document.createElement("canvas");
    cv.width = N; cv.height = N;
    const x = cv.getContext("2d", { willReadFrequently: true });
    const c = crop || 0.76, m = (1 - c) / 2;   // 기본은 가운데 76%만 본다(바탕·손가락을 덜 보게)
    // 큰 사진을 한 번에 24칸으로 줄이면 일부 점만 뽑혀(계단 현상) 지문이 흔들린다: 96칸으로 먼저 줄인 뒤 24칸으로
    const mid = document.createElement("canvas"); mid.width = 96; mid.height = 96;
    const mx2 = mid.getContext("2d"); mx2.imageSmoothingQuality = "high";
    mx2.drawImage(img, W * m, H * m, W * c, H * c, 0, 0, 96, 96);
    x.imageSmoothingQuality = "high";
    x.drawImage(mid, 0, 0, 96, 96, 0, 0, N, N);
    const p = x.getImageData(0, 0, N, N).data;
    const hist = new Array(28).fill(0), lum = new Array(64).fill(0), cnt = new Array(64).fill(0);
    for (let i = 0, k = 0; i < p.length; i += 4, k++) {
      const r = p[i] / 255, g = p[i + 1] / 255, b = p[i + 2] / 255, mx = Math.max(r, g, b), d = mx - Math.min(r, g, b), s = mx ? d / mx : 0;
      if (s > 0.25 && mx > 0.2) {   // 색 있는 칸: 색상 12칸 × 진하기 2칸
        const h = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
        hist[Math.min(11, Math.floor(h * 2)) * 2 + (s > 0.6 ? 1 : 0)]++;
      } else hist[24 + Math.min(3, Math.floor(mx * 4))]++;   // 무채색: 밝기 4칸
      const gi = Math.floor(Math.floor(k / N) / 3) * 8 + Math.floor((k % N) / 3);
      lum[gi] += 0.299 * r + 0.587 * g + 0.114 * b; cnt[gi]++;
    }
    return { h: hist.map((v) => Math.round((v / (N * N)) * 1000)), g: lum.map((v, i) => Math.round((v / cnt[i]) * 255)) };
  } catch (_) { return null; }
}
function pmCorr(a, b) {
  const n = a.length, ma = a.reduce((s, v) => s + v, 0) / n, mb = b.reduce((s, v) => s + v, 0) / n;
  let sab = 0, sa = 0, sb = 0;
  for (let i = 0; i < n; i++) { const x = a[i] - ma, y = b[i] - mb; sab += x * y; sa += x * x; sb += y * y; }
  return sa && sb ? sab / Math.sqrt(sa * sb) : 0;
}
function pmRot(g) { const o = new Array(64); for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) o[y * 8 + x] = g[(7 - x) * 8 + y]; return o; }
// 0~1: 색 분포 겹침 60% + 밝기 배치 상관 40%(휴대폰을 돌려 찍어도 되게 4방향 중 가장 비슷한 쪽)
function photoSim(a, b) {
  if (!a || !b || !a.h || !b.h) return 0;
  let inter = 0;
  for (let i = 0; i < 28; i++) inter += Math.min(a.h[i] || 0, b.h[i] || 0);
  let g = b.g, best = -1;
  for (let k = 0; k < 4; k++) { best = Math.max(best, pmCorr(a.g, g)); g = pmRot(g); }
  return 0.6 * (inter / 1000) + 0.4 * Math.max(0, best);
}
function photoLearn(img, name) {
  const fp = name && photoPrint(img);
  if (!fp || !findItem(name)) return;
  // 거의 같은 사진은 하나만 · 같은 사진에 다른 제품을 고르면(예: 봉지 → 큰사발면) 예전 기억을 고친다
  const list = loadJSON(STORE.photoMem, []).filter((e) => { const s = photoSim(e.f, fp); return e.n === name ? s <= 0.97 : s < 0.85; });
  list.unshift({ n: name, f: fp, t: Date.now() });
  saveJSON(STORE.photoMem, list.slice(0, PM_MAX));
}
// "이 중에 없어요": 이 사진으로 보인 사진 기억 후보는 틀린 것이므로, 이 사진과 비슷한 그 제품의 기억을 지운다
function photoForget(img, names) {
  const fp = names && names.length && photoPrint(img);
  if (!fp) return 0;
  const list = loadJSON(STORE.photoMem, []);
  const keep = list.filter((e) => !(names.includes(e.n) && photoSim(e.f, fp) >= 0.85));
  if (keep.length !== list.length) saveJSON(STORE.photoMem, keep);
  return list.length - keep.length;
}
// 포장 사진 지문(data/photo_prints.json): 오픈푸드DB 앞면 사진 약 2,400장의 지문. 사진을 찍을 때 한 번만 받아 기기 안에서 비교한다(API 아님).
// 촬영 흉내 시험(배경·기울기·밝기·색온도·흐림, 2,434개 중): 가운데 76%만 보면 1등 8% → 5가지 크기(90·76·60·50·40%)로 잘라 보면 1등 69%.
// '70% 이상이면서 2등보다 6%p 이상 높을 때'만 후보: 지문 있는 제품 47%에서 후보, 그중 96% 맞음 · 지문 없는 제품에 엉뚱한 후보 1%.
const PM_BUILTIN = 0.7, PM_MARGIN = 0.06, PM_CROPS = [0.9, 0.76, 0.6, 0.5, 0.4];
let pmBuiltin = null, pmBuiltinP = null;
function loadPhotoPrints() {
  if (pmBuiltinP) return pmBuiltinP;
  return (pmBuiltinP = fetch("data/photo_prints.json").then((r) => (r.ok ? r.json() : null)).then((d) => {
    if (!d || !Array.isArray(d.r)) return;
    pmBuiltin = d.r.map(([c, b64]) => { const s = atob(b64), h = [], g = []; for (let i = 0; i < 28; i++) h.push(s.charCodeAt(i) * 4); for (let i = 28; i < 92; i++) g.push(s.charCodeAt(i)); return { c, f: { h, g } }; });
  }).catch(() => { pmBuiltinP = null; }));
}
function photoRecall(img) {
  const list = loadJSON(STORE.photoMem, []);
  const fp = photoPrint(img);
  if (!fp) return [];
  const best = new Map();
  if (Array.isArray(list)) for (const e of list) { const s = photoSim(e.f, fp); if (s >= PM_MIN && !(best.get(e.n) >= s)) best.set(e.n, s); }
  const out = [...best].sort((a, b) => b[1] - a[1]).map(([n, s]) => ({ item: findItem(n), name: n, s })).filter((m) => m.item && !m.item.dish).slice(0, 2);   // 요리 기억은 요리 메뉴에서만(dishRecall)
  if (pmBuiltin) {   // 내가 고른 사진 기억이 먼저, 포장 사진 지문은 가장 닮은 1개만(앱에 있는 제품일 때)
    const fps = PM_CROPS.map((c) => (c === 0.76 ? fp : photoPrint(img, c))).filter(Boolean);
    let top = null, second = 0;
    for (const e of pmBuiltin) {
      let s = 0;
      for (const q of fps) s = Math.max(s, photoSim(e.f, q));
      if (!top || s > top.s) { if (top) second = Math.max(second, top.s); top = { c: e.c, s }; } else if (s > second) second = s;
    }
    if (top && !(top.s >= PM_BUILTIN && top.s - second >= PM_MARGIN)) top = null;
    const hit = top && resolveLocalBarcode(top.c);
    if (hit && hit.item && !out.some((m) => m.name === hit.item.name)) out.push({ item: hit.item, name: hit.item.name, s: top.s, pack: true });
  }
  return out;
}
// 글자 후보에 사진 기억을 더한다: 기억과 같은 제품은 점수를 올리고, 없던 제품은 후보로 넣는다(최대 75% · 자동으로 열지 않음)
// 요리 메뉴용: 이 사진과 비슷한 사진으로 예전에 고른 요리(가장 닮은 순)
function dishRecall(img) {
  const fp = img && photoPrint(img);
  if (!fp) return [];
  const best = new Map();
  for (const e of loadJSON(STORE.photoMem, [])) { const it = findItem(e.n); if (!it || !it.dish) continue; const s = photoSim(e.f, fp); if (s >= PM_MIN && !(best.get(e.n) >= s)) best.set(e.n, s); }
  return [...best].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([n]) => findItem(n));
}
// 포장에 또렷이 읽힌 큰 회사 이름(포장 사진 지문 후보가 다른 회사 제품이면 버린다: 검정 포장 '삼양' → 'Kimchi' 지문 같은 경우)
const PACK_BRANDS = ["농심", "오뚜기", "삼양", "팔도", "오리온", "롯데", "해태", "크라운", "비비고", "동원", "풀무원", "빙그레", "매일", "남양", "서울우유", "하이트", "진로", "오비", "청정원", "대상", "사조", "샘표"];
function withPhotoMem(hits, img, text) {
  let mem = [];
  try { mem = photoRecall(img); } catch (_) { mem = []; }
  const readB = PACK_BRANDS.filter((b) => String(text || "").includes(b));
  if (readB.length) mem = mem.filter((m) => !m.pack || readB.some((b) => `${m.item.brand || ""} ${m.item.name}`.includes(b)));
  if (!mem.length) return hits || [];
  diagLog(`${t("사진 기억")}: ${mem.map((m) => `${dn(m.item)} ${Math.round(m.s * 100)}%`).join(", ")}`);
  const sc = (m) => (m.pack ? 0.72 : m.s >= 0.95 ? 0.9 : Math.max(0.6, Math.min(0.75, m.s - 0.15)));   // 포장 사진 지문은 후보로만(최대 72%)   // 거의 같은 사진(95%+)은 90%로 맨 앞
  const out = (hits || []).map((h) => { const m = mem.find((x) => x.name === h.name); return m ? Object.assign({}, h, { score: Math.max(h.score, sc(m)), photo: true, pack: !!m.pack }) : h; });
  for (const m of mem) if (!out.some((h) => h.name === m.name)) out.push({ item: m.item, name: m.name, score: sc(m), hit: [], photo: true, pack: !!m.pack });
  out.sort((a, b) => b.score - a.score);
  // 글자 후보가 앞 3칸을 다 채워도 사진 기억 후보 하나는 카드에 보이게(3번째 칸, 점수도 그 칸에 맞춘다)
  const pi = out.findIndex((h) => h.photo);
  if (pi > 2) { const [p] = out.splice(pi, 1); out.splice(2, 0, Object.assign({}, p, { score: Math.max(p.score, out[0].score - 0.2) })); }
  return out.slice(0, 6);
}
// 약한 단서(사진 기억·포장 문구)로 찾은 후보는 같은 이름 계열(봉지·컵·큰사발면…)을 기본 DB에서 함께 보여, 사용자가 형태를 고르게 한다
function withFamily(hits) {
  const top = hits && hits[0];
  if (!top || !(top.photo || top.hint) || !top.item) return hits || [];
  const it = top.item, brand = String(it.brand || "").trim();
  const toks = String(it.name || "").replace(/\([^)]*\)/g, " ").split(/\s+/).filter((w) => w && w !== brand);
  const core = toks[0] || "";
  if (!/^[가-힣]{2,}$/.test(core)) return hits;
  const fam = state.items.filter((x) => !x.fetched && (!x.cat || x.cat === "ramen") && x.brand === it.brand && x.name !== it.name && x.name.replace(/\([^)]*\)/g, " ").split(/\s+/).includes(core) && !hits.some((h) => h.name === x.name))
    .sort((a, b) => Math.abs((a.weight || 0) - (it.weight || 0)) - Math.abs((b.weight || 0) - (it.weight || 0)) || a.name.length - b.name.length);   // 무게가 비슷한 것부터(봉지 120g ↔ 큰사발면 114g)
  const add = [], seen = new Set([it.form]);
  for (const x of fam) if (!seen.has(x.form)) { seen.add(x.form); add.push(x); }   // 다른 형태(봉지↔컵)부터 하나씩
  for (const x of fam) if (add.length < 2 && !add.includes(x)) add.push(x);
  const out = hits.slice();
  out.splice(1, 0, ...add.slice(0, 2).map((x, i) => ({ item: x, name: x.name, score: Math.max(FUZZY_LOW, top.score - 0.04 - i * 0.02), hit: [], family: true })));
  return out.slice(0, 6);
}
// 확신 낮은(55% 미만) 글자 후보는 사진 글자에 근거가 있을 때만 남긴다: 이름의 한글 두 글자가 이어서 읽혔거나 5글자 이상 영문 단어가 그대로 읽혔을 때
// (사진 기억·포장 사진·별칭·RAMYUN 단서는 그대로). 흐린 사진의 잡글자('Ts'·'개 는')로 엉뚱한 제품이 50%로 뜨지 않게 한다.
// 줄별 다시 찾기: 여러 판독을 합친 글자는 잡글자가 많아 점수가 깎인다(' 오리온 카칩 … Kl 0 ln …' 32%).
// 전체로 찾은 1등이 약하면, 한글이 많은 줄(최대 4줄)만 따로 찾아 더 나은 후보를 합친다(조금 낮춰서: 줄 하나만 본 것이므로).
function lineRescue(hits, text) {
  if (hits.length && hits[0].score >= FUZZY_OK) return hits;
  const seen = new Set();
  // 회사 이름과 제품 이름이 다른 줄로 갈라져 읽히곤 한다('오리온' ⏎ '카칩'): 읽힌 회사 이름을 다른 줄 앞에 붙인 줄도 만든다
  const raw = String(text || "").split(/\n+/).map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean);
  const brand = PACK_BRANDS.find((b) => raw.some((l) => l.includes(b)));
  const cand = [];
  for (const l of raw) {
    const hg = (l.match(/[가-힣]{2,}/g) || []).join("");
    if (hg.length >= 3) cand.push(l);
    if (brand && !l.includes(brand) && hg.length >= 2) cand.push(`${brand} ${l}`);
  }
  const lines = cand.filter((l) => !seen.has(l) && seen.add(l));
  if (!lines.length) return hits;
  const pick = lines.map((l) => [l, (l.match(/[가-힣]/g) || []).length / Math.max(4, l.length)]).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([l]) => l);
  const byName = new Map(hits.map((h) => [h.item.name, h]));
  for (const l of pick) {
    let got = [];
    try { got = window.RamenFuzzy.search(packItems(), l, { aliases: aliasList(), limit: 4, kr: regionIsKr(), country: originCountry(l, "", true) }); } catch (_) { got = []; }
    for (const h of got) {
      // 회사 이름만 맞은 것('오리온' 줄 → 오리온 카스타드)은 줄별 찾기로 올리지 않는다
      const toks = (h.hit || []).map((x) => String(x).replace(/\s+/g, ""));
      if (!toks.length || toks.every((x) => PACK_BRANDS.some((b) => x === b || x.startsWith(b)) || (h.item.brand && String(h.item.brand).replace(/\s+/g, "").includes(x)))) continue;
      const sc = h.score * 0.97, old = byName.get(h.item.name);
      if (!old || sc > old.score) byName.set(h.item.name, Object.assign({}, h, { score: sc, line: l }));
    }
  }
  return [...byName.values()].sort((a, b) => b.score - a.score).slice(0, 8);
}
// 반사가 사진의 3% 넘게 하얗게 날아갔으면 찍는 법을 먼저 알려 준다
function glareHint(img) {
  const g = window.RamenSources && window.RamenSources.glareRatio ? window.RamenSources.glareRatio(img) : 0;
  return g >= 0.03 ? t("빛 반사가 많아요({p}%). 형광등 바로 아래를 피해 봉지를 살짝 기울이거나 창가에서 다시 찍어 보세요. ", { p: Math.round(g * 100) }) : "";
}
function candEvidence(h, text) {
  // 회사 이름만 맞은 후보('오뚜기' → 오뚜기 깐메추리알, '오리온' + 잡글자 → 오리온 카스타드)는 근거로 치지 않는다: 아무 제품이나 고르는 셈
  // (주류는 회사 이름이 곧 제품 이름이라 예외: '진로' → 진로 is back·진로 골드)
  if (h && h.item && !h.photo && !h.pack && !h.learned && !h.hint && h.score < 0.7 && !(window.RamenCategories && window.RamenCategories.of(h.item) === "alcohol")) {
    const toks = (h.hit || []).map((x) => String(x).replace(/\s+/g, ""));
    const core = String(h.item.name).replace(/\([^)]*\)/g, "").replace(/\s+/g, "");
    if (toks.length && toks.every((x) => PACK_BRANDS.includes(x) && core !== x && !core.startsWith(x + "오리지널"))) return false;   // 이름이 회사 이름 그 자체인 제품('하이트'·'진로')은 예외
  }
  if (!h || !h.item || h.score >= FUZZY_OK || h.photo || h.pack || h.learned || h.hint || h.gs1) return true;   // gs1: 바코드 회사 + 이름에 든 읽힌 낱말이 근거
  const raw = String(text || "").normalize("NFKC").toLowerCase();
  const name = `${h.item.name} ${h.item.name_ko || ""} ${dn(h.item)}`.normalize("NFKC").toLowerCase().replace(/\([^)]*\)/g, " ");
  // 약한 후보(일치 낮음)의 근거: 글자의 한글 3자 이상이 이름에 그대로 있거나, 두 글자가 이름 낱말의 '앞부분'(육개 → 육개장)일 때만.
  // 잡글자 두 글자가 이름 가운데와 우연히 겹친 것('트로' → 듀트로·시트로, '아비' → 끙아비)은 근거로 치지 않는다. 두 글자 낱말은 브랜드도 읽혀야 한다.
  const words2 = name.match(/[가-힣]{2,}/g) || [], brandK = String(h.item.brand || "").normalize("NFKC").toLowerCase().replace(/[^가-힣a-z0-9]/g, "");
  // 그 제품의 회사 이름이 글자에 또렷이 있고 이름 조각도 맞았으면(자모 한두 개 오독: '농심 내우깜' → 새우깡) 근거로 친다
  if (brandK.length >= 2 && /[가-힣]/.test(brandK) && raw.replace(/[^가-힣a-z0-9]/g, "").includes(brandK) && (h.hit || []).length) return true;
  const runsAll = raw.match(/[가-힣]{2,}/g) || [], brandRead = brandK.length >= 2 && raw.replace(/[^가-힣a-z0-9]/g, "").includes(brandK);
  // 반사에 가려 첫·끝 글자 하나가 빠진 이름('롯데 깔콘' → 꼬깔콘): 그 회사 이름(앞 두 글자)이 읽혔을 때만
  const rawN = raw.replace(/[^가-힣a-z0-9]/g, ""), brand2 = /^[가-힣]{2}/.test(brandK) ? brandK.slice(0, 2) : "";
  if (brand2 && rawN.includes(brand2) && runsAll.some((run) => run !== brand2 && words2.some((w) => w.length >= 3 && w.length <= 6 && (w.slice(1) === run || w.slice(0, -1) === run)))) return true;
  for (const run of runsAll) {
    for (let i = 0; i + 3 <= run.length; i += 1) if (name.includes(run.slice(i, i + 3))) return true;
    for (let i = 0; i + 2 <= run.length; i += 1) {
      const bg = run.slice(i, i + 2);
      // 잘려 읽힌 이름('육개' → 육개장)은 덩어리 맨 앞에서 시작한다. 낱말 가운데 두 글자('세가지맛'의 '가지' → 가지찜)나,
      // 문구 속 흔한 두 글자 낱말('즐거운 하루 되세요'의 '하루' → 하루결)은 근거로 치지 않는다.
      const cut = i === 0 && !(run.length === 2 && runsAll.length >= 3);
      if (words2.some((w) => w.startsWith(bg) && ((w.length >= 3 && cut) || run === w || brandRead))) return true;   // 두 글자 이름('카스'·'햇반')은 그 낱말이 따로 읽혔을 때
    }
  }
  const words = new Set(name.match(/[a-z]{5,}/g) || []);
  for (const w of raw.match(/[a-z]{5,}/g) || []) if (words.has(w)) return true;
  return false;
}
function keepEvidence(hits, text) { return (hits || []).filter((h) => candEvidence(h, text)); }
const ABROAD = /\((미국|중국|일본|베트남|태국|수출[^)]*|코스트코[^)]*)\)/;
const plainName = (n) => String(n || "").replace(/\([^)]*\)/g, "").replace(/\s+/g, "");
function pickCands(hits, min) {
  const top = hits && hits[0] ? hits[0].score : 0;
  let list = (hits || []).filter((h) => h.score >= (min || 0.5) && h.score >= top - 0.25);
  // 국내에서 쓰는 중이고 같은 이름의 국내판이 함께 있으면 해외판은 뺀다(직접 검색에는 그대로 나온다)
  if (regionIsKr()) {
    const home = new Set(list.filter((h) => !ABROAD.test(h.name)).map((h) => plainName(h.name)));
    list = list.filter((h) => !(ABROAD.test(h.name) && home.has(plainName(h.name))));
  }
  return list.slice(0, 3);
}
// AI가 포장에서 총내용량을 읽었으면, 점수가 거의 같은 후보 중 용량이 가까운 것을 앞에 둔다(285g · 287.5g)
function byPackWeight(hits, grams) {
  if (!grams) return hits;
  const gap = (h) => (h.item.weight ? Math.abs(h.item.weight - grams) : 1e9);
  const band = (h) => Math.round(h.score * 20);
  return hits.slice().sort((a, b) => band(b) - band(a) || gap(a) - gap(b) || b.score - a.score);
}
function candCards(list, vision) {
  return list.map((h, i) => {
    const it = h.item;
    const im = productImage(it);
    return `<button type="button" class="cand" data-i="${i}">
      ${im ? `<img class="cd-th" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" src="${esc(im)}" onerror="this.remove()">` : ""}
      <span class="cd-nm"><b>${esc(dn(it).replace(/\s*\((?:[\d.]+g|100g당)\)\s*$/, ""))}</b>
        <small>${kindTag(it)}${it.dish ? `${t("1인분")} ${Math.round(it.weight)}g` : `${esc(dbrand(it))}${it.weight ? ` · ${Math.round(it.weight)}g` : ""}`} · ${esc(tv(it.country))}${it.form === "컵라면" ? ` · ${t("컵")}` : ""}${h.learned ? ` · ${t("학습한 글자")}` : ""}${h.photo ? ` · ${t(h.pack ? "포장 사진" : "사진 기억")}` : ""}${vision ? `<br>${it.kcal == null ? "-" : Math.round(it.kcal)} kcal · Na ${it.na == null ? "-" : Math.round(it.na).toLocaleString("en-US")} mg` : ""}</small></span>
      <span class="cd-pct">${t("일치 {n}%", { n: Math.round(h.score * 100) })}</span>
    </button>`;
  }).join("");
}
// 음식별 대표 색(앞쪽일수록 많이 보이는 색): 사진 가운데의 색 분포와 견주어 '사진과 비슷한 음식'을 먼저 추린다(자동 확정 아님, 고를 후보만)
// 색 7가지: r 빨강·주황 국물/양념 · y 노랑(계란·카레) · t 밝은 황갈색(튀김옷·노릇한 겉면) · b 진한 갈색(구이·간장·된장·조림) · d 검정·아주 어두움(짜장·김·족발) · w 흰색·뽀얀 국물·밥 · g 초록(나물·채소)
const DISH_COLOR = {
  김치찌개: "r", 된장찌개: "bg", 순두부찌개: "rw", 부대찌개: "rb", 미역국: "db", 육개장: "r", 갈비탕: "wb", 설렁탕: "w", 삼계탕: "wy", 감자탕: "rb",
  콩나물국밥: "wy", 순대국: "wb", 곰탕: "w", 북엇국: "wy",
  떡국: "wy", 돈부리: "yt", 돈까스: "ty", 냉면: "bw", 칼국수: "wy", 쫄면: "ry", 스파게티: "ry",
  비빔밥: "wgry", 김치볶음밥: "ry", 볶음밥: "yb", 제육덮밥: "rw", 카레라이스: "yb", 오므라이스: "yr", 김밥: "dgw", 참치김밥: "dwg", 유부초밥: "tb", 주먹밥: "wd",
  불고기덮밥: "bw", 쌀밥: "w",
  제육볶음: "r", 불고기: "bd", 닭갈비: "r", 삼겹살: "bw", 갈비찜: "bd", 닭볶음탕: "rb", 오징어볶음: "r", 잡채: "bdg", 계란말이: "y", 계란찜: "y",
  고등어구이: "bd", 떡갈비: "bd", 족발: "db", 보쌈: "wb",
  짜장면: "d", 짬뽕: "r", 물냉면: "bw", 비빔냉면: "rb", 잔치국수: "wy", 비빔국수: "r", 우동: "wb", 라볶이: "r", 콩국수: "w",
  떡볶이: "rw", 순대: "d", 만두: "w", 군만두: "ty", 어묵: "tb", 후라이드치킨: "ty", 양념치킨: "rt", 피자: "yr", 햄버거: "bg", 토스트: "ty",
  샌드위치: "wgy", 핫도그: "ty", 호떡: "tb", 김치전: "rt", 파전: "tyg", 튀김: "ty", 닭강정: "rt", 탕수육: "ty",
};
const DISH_FAM = "rytbdwg";
// 사진 가운데 60%를 32칸으로 줄여 각 점을 6가지 색으로 나눈다(채도 낮은 회색·그릇 테두리는 빼고). 한 사진에 한 번만 센다.
function plateColors(img) {
  if (!img) return null;
  if (img.__plate) return img.__plate;
  try {
    const W = img.naturalWidth || img.width, H = img.naturalHeight || img.height;
    if (!W || !H) return null;
    const N = 32, cv = document.createElement("canvas"); cv.width = N; cv.height = N;
    const x = cv.getContext("2d", { willReadFrequently: true });
    x.drawImage(img, W * 0.2, H * 0.2, W * 0.6, H * 0.6, 0, 0, N, N);
    const px = x.getImageData(0, 0, N, N).data, cnt = { r: 0, y: 0, t: 0, b: 0, d: 0, w: 0, g: 0 };
    let total = 0;
    for (let i = 0; i < px.length; i += 4) {
      const R = px[i] / 255, G = px[i + 1] / 255, B = px[i + 2] / 255, mx = Math.max(R, G, B), mn = Math.min(R, G, B), v = mx, sat = mx ? (mx - mn) / mx : 0;
      let h = 0;
      if (mx !== mn) h = mx === R ? (60 * ((G - B) / (mx - mn)) + 360) % 360 : mx === G ? 60 * ((B - R) / (mx - mn)) + 120 : 60 * ((R - G) / (mx - mn)) + 240;
      let f = "";
      if (v < 0.2) f = "d";
      else if ((sat < 0.14 && v > 0.72) || (sat < 0.26 && v > 0.82)) f = "w";   // 아주 밝은 크림색(밥·떡·뽀얀 국물)도 흰색
      else if (sat < 0.18) f = v < 0.35 ? "d" : "";              // 회색(그릇·식탁)은 세지 않는다
      else if (h < 18 || h >= 335) f = v < 0.32 ? "d" : sat > 0.5 ? "r" : "b";
      else if (h < 40) f = v < 0.32 ? "d" : h < 26 && sat > 0.7 && v > 0.7 ? "r" : "b";   // 주황빛 양념은 빨강, 황갈색 튀김·구이는 갈색
      else if (h < 68) f = v > 0.55 && sat > 0.35 ? "y" : "b";
      else if (h < 170) f = "g";
      if (f === "b" && v > 0.62 && sat >= 0.3 && sat < 0.8) f = "t";   // 밝은 갈색 = 노릇한 튀김옷·부침
      if (f) { cnt[f] += 1; total += 1; }
    }
    if (total < N * N * 0.15) return (img.__plate = null);
    for (const k of DISH_FAM) cnt[k] /= total;
    return (img.__plate = cnt);
  } catch (_) { return null; }
}
// 0~1: 음식 대표 색(앞쪽 1 · 0.6 · 0.35)과 사진 색 분포의 코사인 유사도
function dishColorSim(name, pc) {
  const code = DISH_COLOR[name];
  if (!code || !pc) return 0;
  const w = { r: 0, y: 0, t: 0, b: 0, d: 0, w: 0, g: 0 };
  [...code].forEach((c, i) => { w[c] = [1, 0.6, 0.35][i] || 0.2; });
  let ab = 0, aa = 0, bb = 0;
  for (const k of DISH_FAM) { ab += w[k] * pc[k]; aa += w[k] * w[k]; bb += pc[k] * pc[k]; }
  const cos = aa && bb ? ab / Math.sqrt(aa * bb) : 0;
  // 여러 색이 고루 섞인 사진(비빔밥·김밥·샌드위치)은 대표 색이 셋인 음식에, 한 색뿐인 사진은 한 색 음식에 조금 더
  const many = [...DISH_FAM].filter((k) => pc[k] >= 0.07).length;
  return Math.min(1, cos + (code.length >= 3 && many >= 4 ? 0.12 : code.length >= 3 && many >= 3 ? 0.06 : 0));
}
function dishPickImg() { return (state.fail && state.fail.img) || (state.cands && state.cands.ctx && state.cands.ctx.img) || (state.review && state.review.img) || null; }
// 포장 없는 음식 고르기(사진에서 글자·바코드를 못 찾았을 때). 사진 색과 비슷한 음식 → 최근 먹은 음식 → 종류별 칸 순서로 연다.
function dishPickHtml() {
  const list = dishItems();
  if (!list.length) return "";
  const recent = [...new Set(meals().slice().reverse().map((m) => A.itemNameOf(m)))].map((n) => findItem(n)).filter((i) => i && i.dish).slice(0, 8);
  if (!state.dishOpen) return `<div class="dish-pick" id="dish-pick"><button type="button" class="ghost" id="dish-open">${t("포장 없는 요리(음식)예요 · 메뉴에서 고르기")}</button></div>`;
  const pimg = dishPickImg(), pc = plateColors(pimg);
  let mem = [];
  try { mem = dishRecall(pimg); } catch (_) { mem = []; }
  const byColor = pc ? list.map((i) => ({ i, s: dishColorSim(i.dishName, pc) })).filter((x) => x.s >= 0.5).sort((a, b) => b.s - a.s).map((x) => x.i) : [];
  const looks = [...new Set([...mem, ...(byColor.length >= 3 ? byColor : [])])].slice(0, 12);
  const groups = (looks.length >= 3 || mem.length ? [["looks", mem.length ? "이 사진과 비슷한 요리" : "사진과 비슷한 색"]] : []).concat(recent.length ? [["recent", "최근 먹은 음식"]] : [], DISH_GROUPS);
  const g = groups.some(([k]) => k === state.dishGroup) ? state.dishGroup : groups[0][0];
  const shown = g === "looks" ? looks : g === "recent" ? recent : list.filter((i) => i.dishGroup === g);
  return `<div class="dish-pick" id="dish-pick">
    <div class="sub" style="margin:0">${t("포장 없는 요리(음식) 고르기")} · ${t("포장 푸드가 아니라 직접 만든·식당 요리일 때")}</div>
    <div class="qchips" id="dish-grp">${groups.map(([k, l]) => `<button type="button" data-g="${k}" class="${k === g ? "on" : ""}">${t(l)}</button>`).join("")}</div>
    <div class="dish-grid">${shown.map((i) => `<button type="button" data-dish="${esc(i.name)}"><b>${esc(dn(i).replace(/\s*\((?:1인분|1 serving)\)$/, ""))}</b><small>${i.kcal}kcal · ${t("나트륨")} ${i.na}mg</small></button>`).join("")}</div>
    ${g === "looks" ? `<p class="sub">${t("사진 색으로 추린 후보입니다. 맞는 음식이 없으면 아래 칸에서 고르세요.")}</p>` : ""}
    <p class="sub">${t("식약처 음식 자료 중간값")} · ${t("1인분 무게는 흔한 양(추정)")} · ${t("고른 사진은 기억해 두었다가 다음에 비슷한 사진이면 후보로 보여 줍니다.")}</p>
  </div>`;
}
function bindDishPick() {
  const box = $("dish-pick");
  if (!box) return;
  const op = $("dish-open");
  if (op) { op.onclick = () => { state.dishOpen = true; box.outerHTML = dishPickHtml(); bindDishPick(); }; return; }
  box.querySelectorAll("#dish-grp button").forEach((b) => { b.onclick = () => { state.dishGroup = b.dataset.g; box.outerHTML = dishPickHtml(); bindDishPick(); }; });
  box.querySelectorAll("[data-dish]").forEach((b) => {
    b.onclick = () => {
      const name = b.dataset.dish, img = dishPickImg();
      if (!findItem(name)) return;
      state.fail = null; state.cands = null; state.review = null;
      if (img) photoLearn(img, name);   // 글자 학습(learnFrom)은 하지 않는다: 요리 사진의 잡글자가 이 음식으로 잘못 이어지지 않게
      openKnownProduct(name, { source: "photo" }, img);
    };
  });
}
function ocrTextBox(text, code) {
  const shown = String(text || "").replace(/\s+/g, " ").trim().slice(0, 500);
  const line = `<p class="ocr-line">${t("읽힌 텍스트")}: ${esc(shown.slice(0, 60) || t("없음"))}${shown.length > 60 ? "…" : ""} · ${code ? `${t("바코드 번호")} ${esc(code)}` : t("바코드 미감지")}</p>`;
  return line + `<details class="ocr-raw"><summary>${t("인식된 텍스트")}</summary><pre>${esc(shown || t("인식된 글자가 없습니다."))}</pre></details>`;
}
// 국내 모드에서 해외DB(수출용) 값이 나오려 할 때: 같은 브랜드·무게·형태의 국내 검증 제품을 후보로 먼저 보여 준다.
function krAlternatives(name, brand, weight, form, country) {
  country = country || originCountry("", "");
  if (!country || !weight || !window.RamenFuzzy) return [];
  const F = window.RamenFuzzy;
  const label = `${brand || ""} ${name || ""}`.toLowerCase();
  const koBrand = F.brandKo(label);
  // 같은 브랜드 · 비슷한 무게(±3g) · 같은 형태의 국내 검증 제품(수출용 해외DB·내 항목 제외)
  const pool = state.items.filter((it) => it.country === country && it.source !== "off" && !it.custom && it.brand && (label.includes(String(it.brand).toLowerCase()) || koBrand === it.brand) && (!form || it.form === form) && Math.abs((it.weight || 0) - weight) <= 3);
  if (!pool.length) return [];
  // 이름 비교: 공통 정규화(F.core) 뒤 글자 2개 조각(bigram) 겹침
  const grams = (s) => { const set = new Set(); for (let i = 0; i + 1 < s.length; i += 1) set.add(s.slice(i, i + 2)); if (s.length === 1) set.add(s); return set; };
  const want = grams(F.core(name, brand));
  const dice = (it) => { const g = grams(F.core(it.name, it.brand)); if (!g.size || !want.size) return 0; let k = 0; g.forEach((x) => { if (want.has(x)) k += 1; }); return (2 * k) / (g.size + want.size); };
  // 이름이 어느 정도 겹쳐야 같은 제품의 국내판이다(회사·무게만 같은 '남문통닭 소스'가 전복죽의 국내판으로 나오던 것)
  return pool.map((it) => ({ it, d: dice(it) })).filter((x) => x.d >= 0.34).map(({ it, d }) => ({ item: it, name: it.name, score: Math.min(0.9, 0.6 + d * 0.3), hit: [], learned: false })).sort((a, b) => b.score - a.score).slice(0, 3);
}
// 오픈푸드DB에 이름이 있는 국내 바코드: 같은 회사의 국내(식약처) 같은 이름 제품을 먼저 보여 준다.
// 회사·무게가 비어 있거나 값이 포장과 다른 경우가 있다(오뚜기 계란야채죽 · 'Rice Porridge with Abalone' → 양반 전복죽)
async function krByName(off, code) {
  if (!/^880\d{10}$/.test(String(code || "")) || !window.RamenFuzzy || !off || !off.draft || !off.draft.name) return [];
  const co = gs1Brand(code) || gs1Co(off.draft.brand);
  if (!co) return [];
  const raw = `${co} ${off.draft.name}`, text = enName(raw);
  if (!/[가-힣]{2}/.test(String(off.draft.name)) && text === raw) return [];
  let hits = [];
  try { hits = await withFullMfds(window.RamenFuzzy.search(packItems(), text, { aliases: aliasList(), limit: 8, kr: true, country: "한국" }), text, code); }
  catch (_) { return []; }
  return hits.filter((h) => h.score >= FUZZY_OK && gs1Of(h.item, co) && !/\((미국|중국|일본|베트남|수출|코스트코)/.test(h.name)).slice(0, 3);
}
function showCandidates(hits, ctx) {
  state.busy = false;
  state.review = null;
  state.linking = null;
  state.fail = null;
  const low = !hits[0] || hits[0].score < FUZZY_OK;
  state.cands = { hits, list: ctx.krNote ? hits.slice(0, 3) : pickCands(hits, low ? FUZZY_LOW : 0.5), ctx, text: ctx.ocrText, low: low && !ctx.krNote };
  render();
  $("main").scrollTop = 0;
}
// 후보를 눌렀을 때: 글자 학습 → (바코드가 있었다면 연결) → 제품 열기(사진 등록 질문은 openKnownProduct 가 한다)
function chooseCandidate(name, text, ctx) {
  if (ctx && ctx.vision) {
    const h = ((state.cands && state.cands.list) || []).find((x) => x.name === name);
    if (h) { visionPick(h.item, ctx.vision); return; }
  }
  learnFrom(text, name);
  if (ctx && ctx.img) photoLearn(ctx.img, name);   // 사진 기억(다음에 비슷한 사진이면 후보로)
  if (ctx && ctx.code && !barcodeLinks()[ctx.code]) linkBarcode(ctx.code, name);
  state.cands = null;
  openKnownProduct(name, ctx && ctx.code ? { source: "barcode", barcode: ctx.code } : { source: "photo" }, ctx && ctx.img);
}

async function analyzeImage(img, pendingBarcode) {
  const photoInfo = {};
  const tiny = smallPhotoNote(img);
  // ① 바코드 최우선(OCR 보다 먼저): 전체 → 아래·가운데 크롭 → 90° 회전, 각 영역마다 대비 보정본까지
  let code = (pendingBarcode && pendingBarcode.barcode) || window.RamenBarcode.readFrom(img, 1400, null, photoInfo) || "";
  if (!code && !pendingBarcode && window.RamenBarcode.readDeep) {
    setPipe({ barcode: "run", note: "바코드 찾는 중" });
    const deep = window.RamenBarcode.readDeep(img, photoInfo);
    if (deep.code) { code = deep.code; photoInfo.reason = `성공 (${deep.used})`; }
    diagLog(`${t("바코드 영역 탐색")}: ${deep.tried.map((x) => `${t(x.label)} ${x.ok ? "✓" : "–"}`).join(" ")}`);
    if (!code) { code = await qrCode(img); if (code) photoInfo.reason = "성공 (QR)"; }
  }
  if (!pendingBarcode) {
    photoInfo.area = "사진";
    diag.last = photoInfo;
    diagLog(`${t("사진 바코드")}: ${t(photoInfo.reason || "판독 안 함")}`);
    if (photoInfo.passes) diagLog(`${t("바코드 전처리")}: ${window.RamenEnhance.summary(photoInfo.passes)}`);
  }
  if (code) await primeBarcode(code);
  const localHit = code ? resolveLocalBarcode(code) : null;
  if (code && !pendingBarcode) setScan(code, localHit ? localHit.from : "조회 중");
  const cached = aiCacheGet(aiKeys(code, img));
  if (cached && !localHit) {
    setPipe({ barcode: code ? "ok" : "miss", ocr: "skip", local: "ok", off: "skip", ai: "skip", note: "AI 캐시" });
    diagLog(t("AI 캐시: {name} (API 호출 없음)", { name: cached }));
    openKnownProduct(cached, { source: "barcode", barcode: code }, img);
    return;
  }
  const linked = localHit ? localHit.item.name : "";
  if (linked && findItem(linked) && findItem(linked).source === "off" && !pendingBarcode) {
    const li = findItem(linked);
    const alts = krAlternatives(li.name, li.brand, li.weight, li.form, originCountry("", code)).filter((h) => h.name !== linked);
    if (alts.length) { showCandidates(alts, { img, code, pendingBarcode, base: null, parsed: null, ocrText: "", ocrError: "", ocrPasses: [], krNote: true, skipKr: true, linked }); return; }
  }
  if (linked && findItem(linked)) {
    setPipe({ barcode: "ok", ocr: "skip", local: "ok", off: "skip", ai: "skip", note: code });
    toast(`${code} · ${t(localHit ? localHit.from : "로컬 DB")}`);
    openKnownProduct(linked, { source: "barcode", barcode: code }, img);
    return;
  }
  let base = (pendingBarcode && pendingBarcode.draft) || null;
  if (!pendingBarcode) setPipe({ barcode: code ? "ok" : "miss", note: code ? `${code} · ${t("로컬 DB에 없음")}` : "바코드 없음 → 글자 인식" });
  setPipe({ ocr: "run", note: "글자 인식 중" });
  let parsed = null;
  let ocrText = "";
  let ocrError = "";
  let ocrPasses = [];
  const skip = skippable();
  try {
    const learned = loadJSON(STORE.learn, null);
    // 숫자를 5개 이상 읽으면 충분, 아니면 보정본으로 최대 1회만 다시 읽는다.
    // 글자 인식 도구를 못 받거나 너무 오래 걸리면(느린 망) 12초 뒤 안내 화면으로 넘어간다.
    const ocr = await Promise.race([
      skip.wait,
      window.RamenSources.recognize(img, (msg) => { if (!skip.skipped) setPipe({ note: msg }); }, {
        // 숫자를 충분히 읽었거나, 글자가 로컬 DB 제품과 또렷이 맞으면 더 돌리지 않는다.
        score: (text) => Math.max(window.RamenSources.parseNutrition(text, learned).found, fuzzySure(text) ? 5 : 0),
        enough: 5,
        lang: ocrExtraLang(code),   // 바코드로 일본·태국·중국·대만·베트남이 확인될 때만 해당 언어 추가(최초 1회 내려받기)
        maxPasses: 2,        // 처음 1회 + 재시도 최대 1회
        title: true,         // 앞면의 큰 제품명을 작게 줄여 따로 몇 번 더 읽는다(빠름)
        deadline: 10000,     // 10초가 넘으면 재시도를 건너뛴다(누운 쪽 반전판까지)
      }),
      new Promise((_, reject) => setTimeout(() => reject(new Error(t("글자 인식이 너무 오래 걸립니다. 네트워크를 확인하거나 직접 입력해 주세요."))), window.RamenSources.ocrReady(ocrExtraLang(code)) ? OCR_LIMIT_MS : OCR_FIRST_MS)),
    ]);
    ocrText = enName(ocr.fuzzyText || ocr.text);   // 제품 찾기에는 큰 글씨 판독까지 합친 글자를 쓴다
    ocrPasses = ocr.passes;
    diagLog(`${t("OCR 전처리")}: ${ocr.passes.map((x) => `${t(x.label)} ${x.score}`).join(" → ")} · ${Math.round(ocr.passes.reduce((s, x) => s + x.ms, 0))}ms · ${t("{v} 채택", { v: t(ocr.used) })}`);
    parsed = window.RamenSources.parseNutrition(ocr.text, learned);   // 숫자는 원래 크기로 읽은 글자에서만
    if (parsed.applied.length) diagLog(`${t("학습 보정 적용")}: ${parsed.applied.join(", ")}`);
    setPipe({ ocr: parsed.found >= 2 || String(ocrText).replace(/\s+/g, "").length >= 3 ? "ok" : "miss", note: t("숫자 {n}개", { n: parsed.found }) + (parsed.applied.length ? ` · ${t("보정 {n}", { n: parsed.applied.length })}` : "") });
    const got = Object.entries(parsed.nutrition).filter(([, v]) => v != null).map(([k, v]) => `${k} ${v}`);
    diagLog(`${t("3순위 OCR")}: ${t("숫자 {n}개", { n: got.length })} · ${got.join(", ") || t("없음")}`);
  } catch (error) {
    ocrError = error.message || t("글자를 읽지 못했습니다.");
    setPipe({ ocr: "fail", note: "OCR 실패" });
    diagLog(`${t("3순위 OCR 실패")}: ${ocrError}`);
  }
  skip.end();
  if (skip.skipped) { toNameSearch(code, base); return; }
  if (tiny) ocrError = ocrError ? `${tiny} · ${ocrError}` : tiny;
  if (state.view !== "camera") return;
  // ② 로컬 DB 퍼지 이름 검색: 외부(OFF·AI) 호출보다 먼저. 맞는 후보가 있으면 "이 제품이 맞나요?" 카드부터 보여 준다.
  let hits = [];
  if (window.RamenFuzzy && ocrText) {
    setPipe({ local: "run", note: "제품/영양성분 매칭 중" });
    const sq = code && !localHit ? withGs1(ocrText, code) : ocrText;   // DB에 없는 바코드: 앞자리로 안 회사 이름을 붙여 찾는다
    if (sq !== ocrText) diagLog(`${t("바코드 앞자리 회사")}: ${gs1Brand(code)}`);
    try { hits = window.RamenFuzzy.search(packItems(), sq, { aliases: aliasList(), limit: 6, kr: regionIsKr(), country: originCountry(sq, code, true) }); } catch (_) { hits = []; }
    // 바코드가 없거나, 읽힌 바코드가 어디에도 없는 제품이면 식약처 전체 자료에서도 찾는다(고르면 그 바코드를 이 제품에 잇는다)
    if (!tiedPhoto(pendingBarcode) && (!code || !localHit)) hits = await withFullMfds(hits, sq, code);
    try { hits = lineRescue(hits, sq); } catch (_) { /* 줄별 찾기 실패는 무시 */ }
    if (sq !== ocrText) { try { hits = gs1Rescue(hits, ocrText, code); } catch (_) { /* 무시 */ } }
    diagLog(`${t("2순위 로컬 DB 이름 검색")}: ${hits.length ? hits.slice(0, 3).map((h) => `${dn(h.item)} ${Math.round(h.score * 100)}%`).join(", ") : t("없음")}`);
  }
  if (!tiedPhoto(pendingBarcode) && !code) hits = withFamily(withPhotoMem(hits, img, ocrText));   // 글자로 못 찾아도 예전에 고른 사진과 비슷하면 후보로
  hits = keepEvidence(hits, code && !localHit ? withGs1(ocrText, code) : ocrText);
  // 영양표만 찍어 숫자가 3개 이상 읽혔는데 이름 일치가 약하면(제품명이 안 찍힌 사진), 엉뚱한 후보 카드 대신 읽은 숫자가 채워진 입력 폼으로 바로 간다.
  const tableOnly = parsed && parsed.found >= 4 && (!hits.length || hits[0].score < 0.75);   // 영양표 숫자(예: 250kcal)가 이름과 우연히 겹친 약한 일치는 무시
  if (!tiedPhoto(pendingBarcode) && !tableOnly && hits.length && hits[0].score >= FUZZY_LOW && pickCands(hits, hits[0].score >= FUZZY_OK ? 0.5 : FUZZY_LOW).length) {
    setPipe({ local: "ok", off: "skip", ai: "skip", note: "후보 찾음" });
    showCandidates(hits, { img, code, pendingBarcode, base, parsed, ocrText, ocrError, ocrPasses });
    return;
  }
  return analyzeRest({ img, code, pendingBarcode, base, parsed, ocrText, ocrError, ocrPasses, hits });
}

// 후보가 없거나 "이 중에 없어요"를 누른 뒤: ③ 오픈푸드DB(바코드가 있을 때) → ④ 숫자 읽기·AI 보조 → 확인 화면
async function analyzeRest(ctx) {
  const { img, code, pendingBarcode, parsed, ocrText, ocrError, ocrPasses, hits } = ctx;
  let base = ctx.base;
  setPipe({ local: "miss", off: code ? "run" : "skip", note: "제품/영양성분 매칭 중" });
  if (code && !pendingBarcode) {
    try {
      const off = await window.RamenSources.lookupOFF(code);
      setScan(code, off.found ? "실시간 Open Food Facts" : "없음", { via: off.via && off.via.code, err: off.found ? "" : `Open Food Facts · HTTP ${(off.via && off.via.status) || 404} (${t("미등록")})` });
      setPipe({ off: off.found && off.hasNumbers ? "ok" : "miss" });
      if (!(off.found && off.hasNumbers) && window.RamenGenesis) window.RamenGenesis.miss("barcode", code, code);
      if (off.found && off.hasNumbers && !ctx.skipKr) {
        const alts = krAlternatives(off.draft.name, off.draft.brand, off.draft.weight, off.draft.form, originCountry(ocrText, code));
        if (alts.length) { setPipe({ local: "ok", note: "국내판 후보 찾음" }); showCandidates(alts, Object.assign({}, ctx, { code, base, krNote: true, skipKr: true })); return; }
        const same = await krByName(off, code);
        if (same.length) { setPipe({ local: "ok", note: "국내판 후보 찾음" }); showCandidates(same, Object.assign({}, ctx, { code, base, krNote: true, sameName: true, skipKr: true })); return; }
      }
      if (off.found && off.hasNumbers) {
        openReview(off.draft, { source: "off", barcode: code, basis: off.basis, img, error: [off.warn, t("해외판 기준 · 국내 제품과 다를 수 있음")].filter(Boolean).join(" · ") });
        return;
      }
      if (off.found) base = off.draft;
    } catch (error) {
      setScan(code, "오류", { err: `Open Food Facts · ${offErrText(error)}` });
      setPipe({ off: "fail", note: offErrText(error) }); // 인터넷이 없으면 OCR로 넘어간다
    }
  }
  if (state.view !== "camera") return;
  let draft = Object.assign({}, base || {});
  if (window.RamenCategories && ocrText) {   // 글자로 주류로 보이면 도수(%)·용량(ml)도 읽어 둔다
    const C = window.RamenCategories;
    if (!draft.cat) draft.cat = C.classify({ name: draft.name, text: ocrText });
    if (draft.cat === "alcohol") { const al = C.parseAlcohol(ocrText); if (al.abv && !draft.abv) draft.abv = al.abv; if (al.vol && !draft.vol) draft.vol = al.vol; }
  }
  let dropNote = "";
  if (parsed) for (const [key, value] of Object.entries(parsed.nutrition)) {
    if (value == null) continue;
    // 정상 범위를 크게 벗어난 값(예: 나트륨 7)은 칸에 채우지 않고 비워 둔다.
    // (라면으로 확인된 제품에만 적용. 음료·과자는 나트륨 100mg 미만이 정상이다)
    if (key === "na" && draft.cat === "ramen" && (value < NA_OK[0] || value > NA_OK[1])) { dropNote = t("나트륨 {n}은 비정상 값이라 비워 두었습니다.", { n: value }); continue; }
    draft[key] = value;
  }
  if (parsed) Object.assign(draft, { n100: parsed.n100, pack_g: parsed.pack_g, serving_g: parsed.serving_g });
  // 4순위: OCR 로 열량·나트륨을 못 채웠을 때만 AI 서버리스 보조를 한 번 부른다.
  let aiError = "";
  let aiUsed = false;
  if (!present(draft.kcal) || !present(draft.na)) {
    if (aiConfigured()) {
      setPipe({ ai: "run", note: "AI 보조" });
      try {
        const result = await askAI(img, ocrText, code);
        aiUsed = true;
        setPipe({ ai: "ok", note: "AI 완료" });
        if (state.view !== "camera") return;
        if (saveAIResult(result, { barcode: code, img })) return;
        draft = mergeAI(draft, result);
      } catch (error) {
        aiError = error.message;
        setPipe({ ai: "fail", note: "AI 실패" });
        diagLog(`${t("4순위 AI 보조 실패")}: ${aiError}`);
      }
    } else {
      setPipe({ ai: "miss" });
      diagLog(t("4순위 AI 보조: 서버 미연결 → 확인 화면"));
    }
  } else {
    setPipe({ ai: "skip" });
  }
  if (state.view !== "camera") return;
  // 열량·나트륨을 하나도 못 읽고 AI 도 못 썼다면 빈 폼 대신 안내 화면(미리보기 + 다시 촬영 / 직접 입력 / DB에서 찾기)
  // 글자는 읽혔는데 숫자만 못 찾았고 비슷한 제품 후보도 없으면, 막다른 안내 화면 대신 읽힌 원문과 함께 입력 폼을 열어 숫자만 고쳐 저장하게 한다.
  // '읽힌 글자'는 뜻이 있는 글자만 친다: 한글 두 글자+ 덩어리 합 4자+, 영어 낱말(4자+) 2개+, 또는 영양표 낱말.
  // 'L Co wi) Y oy. NI 기 ve' 같은 잡글자만 읽혔으면 빈 입력 폼 대신 검색·바코드·다시 찍기 안내로 간다.
  const ocrS = String(ocrText || "");
  const hasText = ((ocrS.match(/[가-힣]{2,}/g) || []).join("").length >= 4 || (ocrS.match(/[A-Za-z]{4,}/g) || []).length >= 2 || /열량|나트륨|탄수화물|단백질|kcal|sodium|calories/i.test(ocrS));
  const nearBy = (hits || []).some((h) => h.score >= 0.45);
  if (!present(draft.kcal) && !present(draft.na) && !aiUsed && (!hasText || nearBy)) {
    photoFail(dropNote || aiError || ocrError || (!hasText && ocrS.replace(/\s+/g, "").length >= 3 ? (glareHint(img) + t("포장 글자를 거의 읽지 못했어요. 과자·캔디처럼 반짝이는 포장은 뒷면 바코드를 찍으면 가장 정확해요. 아니면 제품명을 검색해 주세요.")) : String(ocrText || "").replace(/\s+/g, "").length >= 3 ? t("제품명을 DB에서 확신할 수 없습니다. 읽힌 글자를 확인하고 직접 검색해 주세요.") : t("바코드와 영양성분을 찾지 못했습니다. 표가 크고 반듯하게 보이도록 다시 찍어 주세요.")), { barcode: code, draft: Object.keys(draft).length ? draft : null, text: ocrText, hits, img });
    return;
  }
  setPipe({ note: "완료" });
  openReview(draft, {
    ref: (pendingBarcode && pendingBarcode.ref) || null, keepName: (pendingBarcode && pendingBarcode.keepName) || "",
    source: aiUsed ? "ai" : "ocr", barcode: code, img, ocrText, ocrParsed: parsed,
    basis: parsed ? parsed.basis : "",
    applied: parsed ? parsed.applied : [],
    passes: ocrPasses,
    error: dropNote || aiError || ocrError || (!aiUsed && (!parsed || parsed.found < 2) ? t("숫자를 거의 못 읽음 · 아래 읽힌 원문을 보고 숫자만 고쳐 저장하거나, 표를 크고 반듯하게 다시 찍어 주세요") : ""),
    doubtful: parsed ? parsed.doubtful : [],
  });
}

/* ---------- 확인 · 수정 화면 ---------- */
const REVIEW_FIELDS = [
  ["weight", "내용량", "g"], ["kcal", "열량", "kcal"], ["na", "나트륨", "mg"], ["carbo", "탄수화물", "g"],
  ["sugar", "당류", "g"], ["fat", "지방", "g"], ["sat_fat", "포화지방", "g"], ["trans", "트랜스지방", "g"],
  ["chol", "콜레스테롤", "mg"], ["pro", "단백질", "g"],
];
const SOURCE_LABEL = {
  off: "오픈푸드DB",
  mfds: "식약처 공식 DB",
  ocr: "온디바이스 OCR",
  ai: "보조 판독",
  manual: "직접 입력",
};

function openReview(draft, meta) {
  stopCamera();
  state.fail = null;
  state.cands = null;
  state.crop = null;
  state.busy = false;
  state.linking = null;
  if (state.profile.portion !== 1) { state.profile.portion = 1; saveProfile(); }   // 새 사진 결과는 항상 x1.0·국물 100%로 시작
  state.keep = 1;
  if (window.RamenCategories && !draft.cat) draft = Object.assign({}, draft, { cat: window.RamenCategories.classify({ name: draft.name, brand: draft.brand, text: draft.ingredients, tags: draft.cats }) });   // 분류 자동 추천
  state.review = Object.assign({ draft: Object.assign({}, draft), orig: Object.assign({}, draft) }, meta);   // orig: 이상치 학습에서 '처음 값'과 비교
  if (!state.review.ref && state.review.source !== "manual" && state.mfdsTwin && draft.name) {   // 식약처 공식 DB 에 같은 제품이 있으면 그 값과 대조
    const tw = state.mfdsTwin(draft);
    if (tw) state.review.ref = refOf(tw);
  }
  state.cameraMsg = "";
  state.view = "camera";
  render();
  $("main").scrollTop = 0;
}

function readReviewForm() {
  const r = state.review;
  const d = r.draft;
  d.name = $("rv-name").value.trim();
  d.brand = $("rv-brand").value.trim();
  d.form = $("rv-form").value;
  d.country = $("rv-country").value;
  d.spiciness = $("rv-spice").value;
  d.cat = d.cat || "ramen";
  d.abv = $("rv-abv") && $("rv-abv").value ? Number($("rv-abv").value) || null : null;
  d.vol = $("rv-vol") && $("rv-vol").value ? Number($("rv-vol").value) || null : null;
  d.allergy = $("rv-allergy").value.split(/[,\s·]+/).map((a) => a.trim()).filter(Boolean);
  d.ingredients = $("rv-ingredients").value.trim();
  for (const [key] of REVIEW_FIELDS) {
    const raw = $(`rv-${key}`).value.trim();
    d[key] = raw === "" ? null : num(raw);
  }
  return d;
}

function reviewMatches(name, form) {
  if (!name) return [];
  const { match, options } = E.matchName(state.items, name, form || "");
  return match ? [match] : options.slice(0, 4);
}

function saveReview() {
  const r = state.review;
  const d = readReviewForm();
  if (!d.name) { toast(t("제품명을 입력하세요.")); return; }
  if (!present(d.kcal) && !present(d.na)) { toast(t("열량이나 나트륨 중 하나는 있어야 분석할 수 있습니다.")); return; }
  const math = mathIssues(d);
  if (math.length && !r.sureSave) {   // 검산이 안 맞으면 한 번 더 묻는다
    r.sureSave = true;
    toast(t("수치 오차 의심 · 포장지와 같다면 저장을 한 번 더 누르세요"));
    const bad = $(`rv-${math[0].keys[0]}`);
    if (bad) { bad.scrollIntoView({ block: "center" }); bad.focus({ preventScroll: true }); }
    return;
  }
  // 이미 있던 제품을 고치는 경우 이름을 그대로 두어 식사 기록·바코드 연결이 끊기지 않게 한다.
  let name = r.keepName && d.name === String((r.orig || {}).name || "").trim() ? r.keepName : d.name;
  if (name !== r.keepName && d.weight > 0 && !/\(\s*\d/.test(name)) name = `${name} (${d.weight}g)`;
  const item = {
    name,
    brand: d.brand || t("직접 등록"),
    country: state.base.countries.includes(d.country) || (state.countries || []).includes(d.country) ? d.country : "한국",
    form: d.form === "컵라면" ? "컵라면" : "봉지라면",
    broth: !/볶음|비빔|짜장|짜파/.test(name),
    spiciness: d.spiciness || "보통맛",
    note: `${t(SOURCE_LABEL[r.source] || "직접 입력")} · ${t("확인 후 저장")} ${todayStr()}`,
    ingredients: d.ingredients || "",
    allergy: d.allergy || [],
    // 못 읽은 칸은 0 이 아니라 '모름'으로 남긴다
    ...Object.fromEntries(["weight", ...NUTRI_KEYS].map((k) => [k, present(d[k]) ? num(d[k]) : null])),
    source: r.source, barcode: r.barcode || "", saved_at: new Date().toISOString(),
    custom: true,
    cat: window.RamenCategories ? window.RamenCategories.classify({ name, brand: d.brand, tags: (r.orig || {}).cats, text: d.ingredients, cat: d.cat || (r.orig || {}).cat }) : "ramen",
    cats: (r.orig || {}).cats || undefined, abv: d.abv || undefined, vol: d.vol || undefined, serving: (r.orig || {}).serving || undefined, caffeine: (r.orig || {}).caffeine || undefined,
    userEdited: true, verified: true, vsrc: "user",   // 내가 확인하고 저장한 값: 확인 필요 표시를 끄고 자동 업데이트가 건드리지 않는다
  };
  // 100g·총내용량 환산과, 대조했던 원래 DB 값을 함께 남긴다(내 기기 검증 완료 제품의 상세 화면에서 다시 볼 수 있게).
  const o = r.orig || {}, edited = ["weight", ...N100_KEYS].some((k) => nv(o[k]) !== nv(d[k]));
  // 포장 제품은 포장지 숫자로 한 번 고치면 바로 검증 완료. 접시에 담긴 요리는 대조할 포장지가 없어 추정치로 남는다.
  if (r.est && r.pkg && edited) r.est = "";
  if (r.est) item.ai_pkg = !!r.pkg || undefined;
  if (r.est) item.vsrc = edited ? "user-ai" : r.est;   // 사진만 본 추정치는 고쳐도 '내 기기 검증 완료'가 아니다(영양표를 읽은 값만 승격)
  if (r.est) item.source = "ai";
  item.n100 = (!edited && d.n100) || per100Of(d) || undefined;
  item.pack_g = (num(o.weight) !== num(d.weight) && num(o.weight) === num(d.pack_g) ? d.weight : d.pack_g) || d.weight || undefined;
  item.serving_g = d.serving_g || undefined;
  const ref = r.ref || (d.ref100 ? { n100: d.ref100, name: d.ref_name } : r.source === "off" || (r.source === "manual" && r.keepName && edited) ? refOf(Object.assign({ source: r.source }, findItem(r.keepName) || o)) : null);
  if (ref && ref.n100) { item.ref100 = ref.n100; item.ref_name = ref.name; }
  if (math.length) item.confirmed = true;
  // 진화 엔진: 처음 값에서 이상치로 잡힌 항목을 사용자가 고쳤는지/그대로 뒀는지 학습하고, 확인 후 저장한 항목은 배지를 다시 띄우지 않는다.
  const Evo = window.RamenEvolution;
  if (Evo) {
    const flagged = Evo.anomalies(r.orig || {}, { basis: r.basis });
    if (flagged.length) { Evo.anomalyOutcome(r.orig, d, { basis: r.basis }); item.confirmed = true; }
  }
  // 창세: 사용자가 고친 값은 기여 큐에 '보정값'으로 남긴다(바코드가 있는 제품만 공용 DB 보정에 쓸 수 있다).
  if (window.RamenGenesis && r.barcode && !r.est) window.RamenGenesis.onFix(r.orig, d, { name: item.name, barcode: r.barcode });
  const wantThumb = !!(r.img && $("rv-thumb") && $("rv-thumb").checked);
  if (d.image && /^https:\/\//.test(d.image)) item.image = d.image;
  if (wantThumb) item.thumb = true;
  registerItem(item);
  if (wantThumb) makeThumb(item.name, r.img, item.form);
  if (r.barcode) linkBarcode(r.barcode, item.name);
  if (r.source === "ai") aiCachePut(aiKeys(r.barcode, r.img), item.name);
  // 오차 자가 학습: OCR이 읽은 값과 사용자가 확인한 값의 차이를 다음 파싱 규칙으로 남긴다.
  let learnedNotes = [];
  if (r.ocrParsed && r.ocrText) {
    const before = loadJSON(STORE.learn, null);
    const result = window.RamenSources.learnFromCorrection(r.ocrText, r.ocrParsed, d, before);
    saveJSON(STORE.learn, result.learned);
    // 진화 엔진: 적용된 규칙의 성공/실패 + 새로 가르친 규칙 기록(신뢰도·적용 횟수)
    if (Evo) Evo.afterSave({ parsed: r.ocrParsed, saved: d, learnedBefore: before, learnedAfter: result.learned });
    learnedNotes = result.notes;
    learnedNotes.forEach((note) => diagLog(`${t("학습")}: ${note}`));
  }
  state.review = null;
  toast(learnedNotes.length ? t("내 기기 검증 완료 · OCR 보정 {n}건 학습", { n: learnedNotes.length }) : t(r.est ? "AI 추정치로 저장했습니다" : "내 기기 검증 완료로 저장했습니다"));
  openProduct(item.name, { source: r.source, created: true, barcode: r.barcode });
  return true;
}

async function reviewWithAI() {
  const r = state.review;
  readReviewForm();
  if (!r.img) { toast(t("보조 판독에 보낼 사진이 없습니다.")); return; }
  r.busy = t("보조 판독 중");
  setPipe({ ai: "run", note: "AI 보조" });
  renderCamera();
  try {
    const result = await askAI(r.img, r.ocrText, r.barcode);
    r.draft = mergeAI(r.draft, result);
    r.source = "ai";
    r.error = "";
    r.doubtful = [];
    r.basis = result.basis || t("1개 전체");
    setPipe({ ai: "ok", note: "AI 완료" });
  } catch (error) {
    r.error = error.message;
    setPipe({ ai: "fail", note: "AI 실패" });
  }
  r.busy = "";
  renderCamera();
}
/* 자동 검산 표시: 의심되면 경고 배지 + 원인, 맞으면 '검산 통과' 한 줄 */
const mathKeys = (d) => new Set(mathIssues(d).flatMap((x) => x.keys));
function mathBox(d) {
  const S = window.RamenSources, list = mathIssues(d);
  if (list.length) return `<div class="warnbox"><b class="mathbad">${t("수치 오차 의심 (포장지 확인 필요)")}</b><br>${list.map((x) => esc(x.text)).join("<br>")}</div>`;
  const chk = S.checkNutrition(d, { alcohol: d.cat === "alcohol" });
  return chk.ok ? `<p class="mathok">${t("검산 통과 · 이론 열량 {a}kcal (차이 {d}%)", { a: chk.theory, d: chk.diff || 0 })}</p>` : "";
}
const refHint = (ref, key, w) => (ref && ref.n100 && ref.n100[key] != null && Number(w) > 0 ? esc(`DB ${Math.round(ref.n100[key] * w / 10) / 10}`) : "-");
// 확인 화면의 기준 비교: DB 값이 있으면 포장지↔DB 대조, 없으면 100g·총내용량 환산. 숫자를 고치면 고친 값으로 다시 계산한다.
function reviewBasis(d, on) {
  const r = state.review, o = r.orig || {};
  const same = ["weight", ...N100_KEYS].every((k) => nv(d[k]) === nv(o[k]));
  const n100 = (same && d.n100) || per100Of(d) || d.n100;
  const pack = d.pack_g && !(num(o.weight) !== num(d.weight) && num(o.weight) === num(d.pack_g)) ? d.pack_g : d.weight;
  return (r.ref && compareBlock(n100, r.ref, pack, on)) || basisBlock(Object.assign({}, d, { n100, pack_g: pack }));
}
function liveCheck() {   // 입력하는 동안 검산·강조·대조를 바로 갱신
  const r = state.review;
  if (!r || !$("rv-math")) return;
  const d = readReviewForm(), keys = mathKeys(d);
  $("rv-math").innerHTML = mathBox(d);
  for (const [key] of REVIEW_FIELDS) if ($(`rv-${key}`)) $(`rv-${key}`).classList.toggle("bad", keys.has(key));
  const cur = $("rv-basis").querySelector("[data-bsw].on");
  $("rv-basis").innerHTML = reviewBasis(d, cur ? Number(cur.dataset.bsw) : 0);
  r.sureSave = false;
}

function reviewBody() {
  const r = state.review;
  const d = r.draft;
  const doubtful = new Set(r.doubtful || []);
  for (const key of Object.keys(RANGE)) if (rangeIssues({ [key]: d[key] }).length) doubtful.add(key);
  // 진화 엔진 이상치 감지: 100g 혼동·열량 계산값 불일치·포화지방/당류 역전 등 → '확인' 표시 + 사유
  const notRm = (d.cat || "ramen") !== "ramen";   // 라면용 정상 범위는 라면에만 적용
  if (notRm) for (const key of ["kcal", "na"]) if (!(r.doubtful || []).includes(key)) doubtful.delete(key);
  const anomalies = (window.RamenEvolution ? window.RamenEvolution.anomalies(d, { basis: r.basis }) : []).filter((a) => !a.math && !(notRm && (a.code === "range" || a.code === "low_na" || (a.code === "per100" && a.key === "kcal"))));
  anomalies.forEach((a) => doubtful.add(a.key));
  const matches = reviewMatches(d.name, d.form);
  const val = (v) => (v == null ? "" : esc(v));
  const countries = [...new Set([...state.base.countries, ...(state.countries || []), ...(d.country ? [d.country] : [])])];
  // 사진에서 숫자를 하나도 못 읽었고 바코드도 없으면(요리 사진일 수 있음) 빈 폼 위에 음식 고르기를 먼저 보여 준다
  const dishFirst = r.source === "ocr" && !r.barcode && r.img && !present(d.kcal) && !present(d.na);
  return `${dishFirst ? `<div class="card">${dishPickHtml()}</div>` : ""}
    <div class="card">
      <div class="brand"><b>${t("확인 후 저장")}</b><span class="badge ok">${esc(t(SOURCE_LABEL[r.source] || ""))}</span></div>
      <div class="meta">
        ${r.barcode ? `<span class="pill">${esc(r.barcode)}</span>` : ""}
        ${r.basis ? `<span class="pill">${esc(t(r.basis))}</span>` : ""}
        ${(r.applied || []).length ? `<span class="badge ok">${t("학습 보정")} ${r.applied.length}</span>` : ""}
        ${(r.passes || []).length > 1 ? `<span class="badge">${esc(r.passes[r.passes.length - 1].ok ? `${t("{n}회 재시도", { n: r.passes.length - 1 })} · ${t(r.passes.find((x) => x.ok)?.label || "")}` : t("재시도 {n}회", { n: r.passes.length - 1 }))} · ${Math.round(r.passes.reduce((s, x) => s + x.ms, 0))}ms</span>` : ""}
      </div>
    </div>
    ${r.ai ? aiCard(r.ai, r.est || "") : r.est ? `<p class="vtag aiest">${t(VSRC_TEXT[r.est])}</p>` : ""}
    ${r.error ? `<div class="warnbox">${esc(r.error)}</div>` : ""}
    ${anomalies.length ? `<div class="warnbox">${esc(t("확인 필요"))} · ${esc([...new Set(anomalies.map((a) => a.text))].join(" · "))}</div>` : ""}
    ${r.busy ? `<div class="tip">${esc(r.busy)}</div>` : ""}
    <div id="rv-math" aria-live="polite">${mathBox(d)}</div>
    ${r.cropUrl ? `<img class="rv-crop" src="${r.cropUrl}" alt="${esc(t("잘라 낸 영양성분표"))}">` : ""}
    <div id="rv-basis">${reviewBasis(d, 0)}</div>
    ${r.source !== "ocr" ? `<button type="button" class="ghost block" id="rv-photo">${A.icon("camera")}${t("포장지 사진으로 보정")}</button>` : ""}
    ${r.ocrText !== undefined ? ocrTextBox(r.ocrText, r.barcode) : ""}
    ${matches.length ? `
      <h3>${t("목록에 있는 제품")}</h3>
      ${matches.map((name) => `<button class="card product rv-match" data-name="${esc(name)}"><b>${esc(dn(name))}</b></button>`).join("")}` : ""}
    <label class="field">${t("분류")} <span class="sub">${t("자동 추천 · 바꿀 수 있어요")}</span></label>
    <div class="qchips catpick" id="rv-cat" role="group" aria-label="${t("분류")}">${window.RamenCategories ? window.RamenCategories.CATS.map((c) => `<button type="button" data-rcat="${c}" class="${(d.cat || "ramen") === c ? "on" : ""}" aria-pressed="${(d.cat || "ramen") === c}">${t(window.RamenCategories.LABEL[c])}</button>`).join("") : ""}</div>
    <label class="field">${t("제품명")}</label>
    <input class="input" id="rv-name" value="${val(d.name)}" placeholder="${t("예: 신라면")}">
    <label class="field">${t("제조사")}</label>
    <input class="input" id="rv-brand" value="${val(d.brand)}" placeholder="${t("예: 농심")}">
    <div class="grid2">
      <div><label class="field">${t("종류")}</label>
        <select id="rv-form">${["봉지라면", "컵라면"].map((f) => `<option value="${f}" ${d.form === f ? "selected" : ""}>${tv(f)}</option>`).join("")}</select></div>
      <div><label class="field">${t("제조국")}</label>
        <select id="rv-country">${countries.map((c) => `<option value="${esc(c)}" ${(d.country || "한국") === c ? "selected" : ""}>${esc(tv(c))}</option>`).join("")}</select></div>
    </div>
    <div id="rv-alc" class="alc-in" ${(d.cat || "ramen") === "alcohol" ? "" : "hidden"}>
      <label>${t("도수(%)")}<input class="input" id="rv-abv" type="number" inputmode="decimal" min="0" max="96" step="0.1" value="${val(d.abv)}"></label>
      <label>${t("용량(ml)")}<input class="input" id="rv-vol" type="number" inputmode="numeric" min="0" max="5000" step="10" value="${val(d.vol)}"></label>
    </div>
    <div id="rv-spice-wrap" ${(d.cat || "ramen") === "ramen" ? "" : "hidden"}><label class="field">${t("맵기")}</label>
    <select id="rv-spice">${["아주 매운맛", "매운맛", "보통맛", "순한맛"].map((s) => `<option value="${s}" ${(d.spiciness || "보통맛") === s ? "selected" : ""}>${tv(s)}</option>`).join("")}</select></div>
    <div class="grid2">
      ${REVIEW_FIELDS.map(([key, label, unit]) => `
        <div><label class="field" for="rv-${key}">${t(label)} <span class="sub">${unit}</span>${doubtful.has(key) ? ` <span class="lv-위험">${t("확인")}</span>` : ""}</label>
          <input class="input${mathKeys(d).has(key) ? " bad" : ""}" id="rv-${key}" inputmode="decimal" value="${val(d[key])}" placeholder="${refHint(r.ref, key, d.weight)}"></div>`).join("")}
    </div>
    <label class="field">${t("알레르기 (쉼표로 구분)")}</label>
    <input class="input" id="rv-allergy" value="${esc((d.allergy || []).join(", "))}" placeholder="${t("밀, 대두")}">
    <label class="field">${t("원재료")}</label>
    <textarea id="rv-ingredients" placeholder="${t("선택")}">${esc(d.ingredients || "")}</textarea>
    ${r.img && !d.image ? `
      <label class="opt-row"><input type="checkbox" id="rv-thumb" ${thumbPref() && !r.cropUrl ? "checked" : ""}>
        <span><b>${t("깔끔한 제품 썸네일로 만들기")}</b><em>${thumbEndpoint() ? t("AI 스튜디오 이미지 · 실패하면 기기에서 정사각형 크롭·보정") : t("기기에서 정사각형 크롭·대비 보정")}</em></span></label>` : ""}
    <button class="primary block" id="rv-save" style="margin-top:12px" ${r.busy ? "disabled" : ""}>${A.icon("save")}${t("저장 · 분석")}</button>
    ${r.ai ? `<button class="ghost block" id="rv-log" style="margin-top:8px">${A.icon("check")}${t("저장하고 식단에 기록")}</button>` : ""}
    <div class="actions" style="margin-top:8px">
      <button class="ghost" id="rv-retake">${A.icon("camera")}${t("다시 찍기")}</button>
      <button class="ghost" id="rv-cancel">${t("취소")}</button>
    </div>
    ${r.barcode ? `<button class="ghost block" id="rv-link" style="margin-top:8px">${t("목록 제품과 연결")}</button>` : ""}
    ${aiConfigured() && r.img && r.source !== "ai" ? `
      <button class="ghost block" id="rv-ai" style="margin-top:8px" ${r.busy ? "disabled" : ""}>${A.icon("agent")}${t("AI 보조로 다시 읽기")}</button>` : ""}
    ${r.ocrText ? `<details class="card" style="margin-top:10px"><summary class="sub">${t("OCR 원문")}</summary><pre class="ocr">${esc(r.ocrText)}</pre></details>` : ""}`;
}

function bindReview() {
  const r = state.review;
  $("main").querySelectorAll(".rv-match").forEach((button) => {
    button.onclick = () => {
      if (r.barcode) linkBarcode(r.barcode, button.dataset.name);
      state.review = null;
      if (r.barcode) toast(t("바코드 연결"));
      openKnownProduct(button.dataset.name, { source: "barcode", barcode: r.barcode }, r.img);
    };
  });
  if ($("rv-cat")) $("rv-cat").onclick = (event) => {   // 분류 원탭 변경: 주류면 도수·용량, 라면이면 맵기 칸을 보인다
    const b = event.target.closest("button[data-rcat]");
    if (!b) return;
    r.draft.cat = b.dataset.rcat;
    $("rv-cat").querySelectorAll("button").forEach((x) => { x.classList.toggle("on", x === b); x.setAttribute("aria-pressed", String(x === b)); });
    $("rv-alc").hidden = r.draft.cat !== "alcohol";
    $("rv-spice-wrap").hidden = r.draft.cat !== "ramen";
    liveCheck();
  };
  for (const [key] of REVIEW_FIELDS) if ($(`rv-${key}`)) $(`rv-${key}`).addEventListener("input", liveCheck);
  for (const id of ["rv-abv", "rv-vol"]) if ($(id)) $(id).addEventListener("input", liveCheck);
  if ($("rv-photo")) $("rv-photo").onclick = () => { const d = readReviewForm(); state.photoFor = { barcode: r.barcode, draft: fixDraft(d, false), ref: r.ref || refOf(Object.assign({ source: r.source }, r.orig)), keepName: r.keepName || "" }; $("file").click(); };
  $("rv-save").onclick = () => saveReview();
  if ($("rv-log")) $("rv-log").onclick = () => { if (saveReview() && $("save-meal")) $("save-meal").click(); };
  if ($("rv-thumb")) $("rv-thumb").onchange = (e) => localStorage.setItem(THUMB_PREF, e.target.checked ? "on" : "off");
  $("rv-cancel").onclick = () => { state.review = null; renderCamera(); };
  $("rv-retake").onclick = () => {
    const d = readReviewForm();
    state.photoFor = { barcode: r.barcode, draft: { name: d.name, brand: d.brand, form: d.form, country: d.country, spiciness: d.spiciness, allergy: d.allergy, ingredients: d.ingredients, cat: d.cat, abv: d.abv, vol: d.vol, image: d.image, cats: d.cats }, ref: r.ref || null, keepName: r.keepName || "" };
    $("file").click();
  };
  if ($("rv-ai")) $("rv-ai").onclick = reviewWithAI;
  if ($("rv-link")) $("rv-link").onclick = () => {
    const d = readReviewForm();
    state.review = null;
    state.linking = { barcode: r.barcode, query: "", note: d.name ? t("저장 전 이름: {name}", { name: d.name }) : "", draft: d };
    renderCamera();
  };
}

function renderLinking() {
  const link = state.linking;
  const q = (link.query || "").trim().toLowerCase();
  const gi = !q && link.barcode ? gs1Items(link.barcode, 60) : [];
  let items = q ? findByQuery(q, 30) : gi.length ? gi : state.items;
  // 이름을 써도 바코드 회사 제품을 먼저('멸치' + 농심 바코드 → 농심 멸치칼국수가 중국산 '멸치'보다 앞)
  if (q && link.barcode && gs1Brand(link.barcode)) {
    const Q = q.replace(/\s+/g, "");
    const mine = gs1Items(link.barcode, 3000).filter((it) => `${it.name}${it.name_ko || ""}`.toLowerCase().replace(/\s+/g, "").includes(Q)).slice(0, 20);
    items = [...mine, ...items.filter((it) => !mine.includes(it))];
  }
  const gHead = gi.length ? `<p class="sub">${esc(t("바코드 앞자리로 보면 {b} 제품이에요. 아래에서 고르거나 이름을 써 보세요.", { b: gs1Brand(link.barcode) }))}</p>` : "";
  $("link-list").innerHTML = gHead + items.slice(0, gi.length ? 60 : 30).map((item) => `
    <button class="card product link-pick" data-name="${esc(item.name)}">
      <b>${esc(dn(item))}</b>
      <div class="meta"><span class="pill">${esc(tv(item.country))}</span><span class="pill">${esc(tv(item.form))}</span></div>
    </button>`).join("") || `<div class="empty">${t("이름 일부만 써 보세요(예: '하이트', '새우깡'). 그래도 없을 때만 영양성분표를 찍어 저장하세요.")}</div>`;
  $("link-list").querySelectorAll(".link-pick").forEach((button) => {
    button.onclick = () => {
      if (link.barcode) { linkBarcode(link.barcode, button.dataset.name); toast(t("바코드 연결")); }
      if (link.ocrText) learnFrom(link.ocrText, button.dataset.name);   // 직접 고른 제품으로 글자 오인식을 배운다
      if (link.img) photoLearn(link.img, button.dataset.name);         // 사진 기억
      state.linking = null;
      openProduct(button.dataset.name, { source: "barcode", barcode: link.barcode });
    };
  });
}

function renderCamera() {
  const link = state.linking;
  const review = state.review;
  const live = !!cam.stream;
  let body;
  if (review) {
    body = reviewBody();
  } else if (state.busy && state.photoUrl) {
    body = `
      <button type="button" class="ghost block" id="ocr-skip" ${state.ocrSkip ? "" : "hidden"}>${t("기다리지 않고 이름으로 찾기")}</button>
      <div class="photo-busy" role="status" aria-live="polite">
        <img src="${esc(state.photoUrl)}" alt="">
        <div class="pb-msg"><i class="spin" aria-hidden="true"></i><b>${t("이미지 분석 중...")}</b><span id="pb-step">${esc(t(state.pipe.note || ""))}</span></div>
      </div>`;
  } else if (state.crop) {
    body = cropBody();
  } else if (state.cands) {
    const c = state.cands;
    body = `
      <div class="photo-fail photo-cands">
        ${state.photoUrl ? `<img src="${esc(state.photoUrl)}" alt="">` : ""}
        <b>${t("이 제품이 맞나요?")}</b>
        ${c.ctx && c.ctx.vision ? `${aiCard(c.ctx.vision.ai)}<p>${c.ctx.vision.src === "내 DB" ? t("내가 전에 저장한 값입니다. 고르면 저장한 값으로 열립니다.") : t("{db}에서 찾은 실제 제품입니다. 고르면 AI 추정 대신 DB 값을 보여 줍니다.", { db: t(c.ctx.vision.src) })}</p>` : ""}
        ${c.ctx && c.ctx.krNote ? `<p>${t(c.ctx.sameName ? "같은 이름의 국내 제품이에요. 맞는 것을 고르면 이 바코드가 연결됩니다." : "해외판(수출용) 값이 검색되었습니다. 국내에서 파는 제품이라면 아래 국내판을 선택해 주세요.")}</p>` : ""}
        ${c.ctx && /사진이 너무 작습니다|Photo is too small/.test(c.ctx.ocrError || "") ? `<div class="warnbox">${esc(String(c.ctx.ocrError).split(" · ")[0])}</div>` : ""}
        ${c.low ? `<p>${t("글자가 짧거나 흐려 확신이 낮습니다. 맞는 제품이 없으면 제품명이 보이게 다시 촬영하거나 직접 검색해 주세요.")}</p>` : ""}
        <div class="cand-list">${candCards(c.list, !!(c.ctx && c.ctx.vision))}</div>
        <button class="ghost block" id="cd-none">${t("이 중에 없어요")}</button>
        <button class="ghost block" id="cd-find">${A.icon("list")}${t("직접 검색하기")}</button>
        <div class="actions shoot-row" style="margin-top:8px">
          <button class="ghost" id="cd-shoot">${A.icon("camera")}${t("다시 찍기")}</button>
          <button class="ghost" id="cd-pick">${A.icon("image")}${t("앨범/파일 선택")}</button>
        </div>
        ${c.low && !(c.ctx && (c.ctx.code || c.ctx.vision)) ? dishPickHtml() : ""}
        ${c.ctx && c.ctx.vision ? "" : ocrTextBox(c.text, c.ctx && c.ctx.code)}
      </div>`;
  } else if (state.fail) {
    const f = state.fail;
    const near = pickCands(f.hits, 0.45);
    body = `
      <div class="photo-fail">
        ${state.photoUrl ? `<img src="${esc(state.photoUrl)}" alt="">` : ""}
        <b>${t("사진에서 정보를 찾지 못했습니다")}</b>
        <p>${esc(f.message)}</p>
        <input class="search" id="pf-q" type="search" autocomplete="off" placeholder="${esc(t("제품명 · 제조사 검색"))}" aria-label="${esc(t("제품명 · 제조사 검색"))}">
        <div id="pf-list" class="cand-list"></div>
        ${near.length ? `<div class="sub" style="margin:0">${t("비슷한 후보")}</div><div class="cand-list" id="fail-cands">${candCards(near)}</div>` : ""}
        <div class="actions">
          <button class="primary" id="pf-scan" ${cameraSupported() ? "" : "disabled"}>${A.icon("scan")}${t("실시간 바코드 스캔")}</button>
          <button class="ghost" id="pf-retake">${A.icon("camera")}${t("영양표만 가까이 찍기")}</button>
        </div>
        <button class="ghost block" id="pf-manual" style="margin-top:8px">${t("직접 입력")}</button>
        <div class="actions shoot-row" style="margin-top:8px">
          <button class="ghost" id="cd-shoot">${A.icon("camera")}${t("다시 찍기")}</button>
          <button class="ghost" id="cd-pick">${A.icon("image")}${t("앨범/파일 선택")}</button>
        </div>
        ${f.barcode ? "" : dishPickHtml()}
        ${shootTipsHtml(true)}
        ${ocrTextBox(f.text, f.barcode)}
      </div>`;
  } else if (link) {
    body = `
      <div class="card">
        <div class="brand"><b>${esc(link.barcode || "-")}</b><span class="badge warn">${t("미등록")}</span></div>
        ${link.note ? `<div class="meta"><span class="pill">${esc(link.note)}</span></div>` : ""}
      </div>
      <p class="sub">${t("① 앞면의 제품 이름을 크게 찍기 → ② 목록에 없으면 영양성분표 찍기. 고르면 이 바코드가 그 제품에 연결됩니다.")}</p>
      <button class="primary block" id="link-front">${A.icon("camera")}${t("앞면 찍어 제품 찾기")}</button>
      <button class="ghost block" id="link-photo" style="margin-top:8px">${A.icon("camera")}${t("영양성분표 OCR")}</button>
      <div class="actions" style="margin-top:8px">
        <button class="ghost" id="link-manual">${t("직접 입력")}</button>
        <button class="ghost" id="link-cancel">${A.icon("scan")}${t("다시 스캔")}</button>
      </div>
      <h3>${t("목록 제품과 연결")}</h3>
      <input class="search" id="link-q" placeholder="${t("이름 검색")}" value="${esc(link.query)}">
      <div id="link-list"></div>`;
  } else {
    body = `
      ${live ? `
        <div class="viewfinder">
          <video id="video" autoplay playsinline muted></video>
          <div class="guide"><i></i></div>
          <div class="vf-hint">${t("바코드·QR을 가운데 띠에 맞추세요")}</div>
          ${diag.on ? `<div class="diag-body diag-overlay" id="diag-body">${diagBody()}</div>` : ""}
        </div>
        <div class="actions" style="margin-top:8px">
          <button class="primary" id="snap">${A.icon("camera")}${t("성분표 OCR")}</button>
          <button class="ghost" id="cam-off">${A.icon("power")}${t("끄기")}</button>
        </div>
      ` : `
        <button class="shot" id="cam-on" ${cameraSupported() ? "" : "disabled"}>${A.icon("scan")}${t("바코드 스캔")}<span class="sub">${cameraSupported() ? "" : t("HTTPS에서만 카메라 사용 가능")}</span></button>
      `}
      <div class="actions shoot-row" style="margin-top:8px">
        <button class="primary" id="shoot">${A.icon("camera")}${t("카메라 촬영")}</button>
        <button class="ghost" id="pick-file">${A.icon("image")}${t("앨범/파일 선택")}</button>
      </div>
      <p class="sub shoot-hint">${t("기기 설정에 따라 카메라·갤러리 선택창이 열립니다")}</p>
      <p class="sub" style="margin:6px 2px 0">${t("바코드·성분표·포장 사진을 찍으면 자동으로 찾아 줍니다.")}</p>
      ${shootTipsHtml((Number(localStorage.getItem(SHOT_N)) || 0) < 3)}
      ${(() => {
        const learned = window.RamenSources.learnedCount(loadJSON(STORE.learn, null));
        const mine = loadJSON(STORE.custom, []).length;
        return `<div class="meta" style="margin-top:10px">
          <span class="badge">${t("내 DB")} ${mine}</span>
          <span class="badge">${t("바코드")} ${Object.keys(loadJSON(STORE.barcodes, {})).length}</span>
          <span class="badge ${learned ? "ok" : ""}">${t("OCR 학습")} ${learned}</span>
          <span class="badge">${t("AI 캐시")} ${Object.keys(loadJSON(STORE.aiCache, {})).length}</span>
        </div>`;
      })()}`;
  }
  $("main").innerHTML = `
    <input id="file" type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif" hidden>
    <input id="file-cam" type="file" accept="image/*" capture="environment" hidden>
    <div class="pipe" id="pipe">${pipeHtml()}</div>
    <div id="scaninfo">${scanInfoHtml()}</div>
    <div id="qrbox">${qrHtml()}</div>
    ${state.cameraMsg ? `<div class="warnbox" id="cam-msg" style="margin:0 0 8px">${esc(state.cameraMsg)}</div>` : `<div id="cam-msg" hidden></div>`}
    ${diagPanel(live && !review && !link)}
    ${body}`;
  if ($("ocr-skip")) $("ocr-skip").onclick = () => { if (state.ocrSkip) state.ocrSkip(); };
  $("diag-toggle").onclick = () => {
    diag.on = !diag.on;
    if (diag.on) localStorage.setItem(DIAG_KEY, "1");
    else localStorage.removeItem(DIAG_KEY);
    renderCamera();
  };
  // 앨범(#file)·카메라 촬영(#file-cam) 둘 다 같은 분석 흐름. 같은 사진을 다시 골라도 동작하도록 값을 비운다.
  for (const id of ["file", "file-cam"]) {
    $(id).onchange = () => {
      const file = $(id).files && $(id).files[0];
      try { $(id).value = ""; } catch (_) { /* 같은 사진 다시 고르기용 초기화 */ }
      if (!file) { state.photoFor = null; return; }
      analyzePhoto(file).catch((error) => photoFail((error && error.message) || t("사진을 분석하지 못했습니다.")));
    };
  }
  if ($("shoot")) $("shoot").onclick = () => { stopCamera(); $("file-cam").click(); };
  if (live) {
    $("video").srcObject = cam.stream;
    $("snap").onclick = snapPhoto;
    $("cam-off").onclick = () => { stopCamera(); state.cameraMsg = ""; renderCamera(); };
  }
  if ($("cam-on")) $("cam-on").onclick = startCamera;
  if ($("pick-file")) $("pick-file").onclick = () => $("file").click();
  // 후보·실패 화면에서 새 사진: 이전 결과는 새 사진을 고른 뒤에 비운다(취소하면 그대로 남는다)
  if ($("cd-shoot")) $("cd-shoot").onclick = () => { state.photoFor = null; $("file-cam").click(); };
  if ($("cd-pick")) $("cd-pick").onclick = () => { state.photoFor = null; $("file").click(); };
  if ($("pf-retake")) $("pf-retake").onclick = () => { const f = state.fail; state.photoFor = f && f.barcode ? { barcode: f.barcode, draft: f.draft } : null; $("file-cam").click(); };
  if ($("pf-manual")) $("pf-manual").onclick = () => { const f = state.fail; state.fail = null; openReview((f && f.draft) || {}, { source: "manual", barcode: (f && f.barcode) || "", basis: t("포장 1개 전체 기준으로 입력") }); };
  if ($("pf-scan")) $("pf-scan").onclick = startCamera;
  bindDishPick();
  if ($("pf-q")) {
    const f = state.fail;
    const paint = () => {
      const q = $("pf-q").value.trim().toLowerCase();
      const list = $("pf-list");
      if (!q) { list.innerHTML = ""; return; }
      const found = findByQuery(q, 8);
      list.innerHTML = found.map((it, i) => `<button type="button" class="cand" data-i="${i}"><span class="cd-nm"><b>${esc(dn(it))}</b><small>${esc(dbrand(it))} · ${esc(tv(it.country))}</small></span></button>`).join("") || `<div class="empty">${t("이름 일부만 써 보세요(예: '하이트', '새우깡'). 그래도 없을 때만 영양성분표를 찍어 저장하세요.")}</div>`;
      list.querySelectorAll(".cand").forEach((b) => {
        b.onclick = () => { const it = found[Number(b.dataset.i)]; state.fail = null; if (it) chooseCandidate(it.name, f.text, { img: f.img, code: f.barcode }); };
      });
    };
    let pfT = 0;
    $("pf-q").addEventListener("input", () => { clearTimeout(pfT); pfT = setTimeout(paint, 180); });   // 이름 맞추기는 무거워서 타자가 멈춘 뒤에
    setTimeout(() => { try { $("pf-q") && $("pf-q").focus({ preventScroll: true }); } catch (_) { /* 무시 */ } }, 50);
  }
  if ($("fail-cands")) $("fail-cands").querySelectorAll(".cand").forEach((b) => {
    b.onclick = () => { const f = state.fail; const near = pickCands(f.hits, 0.45); const h = near[Number(b.dataset.i)]; state.fail = null; if (h) chooseCandidate(h.name, f.text, { img: f.img, code: f.barcode }); };
  });
  if (state.cands) {
    const c = state.cands;
    document.querySelectorAll(".cand-list .cand").forEach((b) => {
      b.onclick = () => { const h = c.list[Number(b.dataset.i)]; if (h) chooseCandidate(h.name, c.text, c.ctx); };
    });
    if ($("cd-none")) $("cd-none").onclick = async () => {
      const wrong = (c.list || []).filter((h) => h.photo).map((h) => h.name);
      if (wrong.length && c.ctx && c.ctx.img && photoForget(c.ctx.img, wrong)) toast(t("틀린 사진 기억을 지웠습니다."));
      if (c.ctx.vision) {   // 이 단계에 없으면 다음 DB → 끝까지 없으면 AI 추정치
        const v = c.ctx.vision, seq = visionSeq;
        state.cands = null; state.busy = true; setPipe({ note: "실제 DB와 대조하는 중" }); renderCamera();
        try { await visionMatch(Object.assign({}, v, { live: () => seq === visionSeq && state.view === "camera" })); }
        catch (_) { visionReview(v); }
        finally { state.busy = false; }
        return;
      }
      if (c.ctx.linked) { state.cands = null; openKnownProduct(c.ctx.linked, { source: "barcode", barcode: c.ctx.code }, c.ctx.img); return; }
      state.cands = null; state.busy = true; setPipe({ note: "계속 찾는 중" }); renderCamera();
      try { await analyzeRest(Object.assign({}, c.ctx, { hits: c.hits })); }
      catch (error) { photoFail((error && error.message) || t("사진을 분석하지 못했습니다."), { text: c.text, hits: c.hits, img: c.ctx.img, barcode: c.ctx.code }); }
      finally { state.busy = false; }
    };
    if ($("cd-find")) $("cd-find").onclick = () => { state.cands = null; state.linking = { barcode: c.ctx.code || "", query: "", note: "", draft: c.ctx.base || null, ocrText: c.text, img: c.ctx.img }; renderCamera(); };
  }
  if (review) bindReview();
  else if (state.crop && $("crop-box")) bindCrop();
  if (link) {
    let lkT = 0;
    $("link-q").addEventListener("input", (event) => { link.query = event.target.value; clearTimeout(lkT); lkT = setTimeout(renderLinking, 180); });
    renderLinking();
    $("link-front").onclick = () => { state.photoFor = { barcode: link.barcode, draft: link.draft, front: true }; $("file-cam").click(); };
    $("link-photo").onclick = () => { state.photoFor = { barcode: link.barcode, draft: link.draft }; $("file").click(); };
    $("link-manual").onclick = () => openReview(link.draft || {}, { source: "manual", barcode: link.barcode, basis: t("포장 1개 전체 기준으로 입력") });
    $("link-cancel").onclick = () => { state.linking = null; startCamera(); };
  }
}

/* ---------- 설정 ---------- */
// 기기 지역 설정 줄: 현재 지역(자동/직접), 직접 고르기, 기기 지역으로 다시 맞추기
function regionBlock() {
  if (!Region) return "";
  const rec = Region.current();
  const info = Region.info(rec.code);
  const naNow = E.adjustedRef(state.profile.sex, state.profile.age, state.profile.condition).na;
  const opts = Region.list().map((c) => `<option value="${c.code}" ${rec.code === c.code ? "selected" : ""}>${esc(tv(c.ko))}</option>`).join("");
  return `
    <label class="field">${t("기준 지역")}</label>
    <select id="region">${rec.code === "ZZ" ? `<option value="ZZ" selected>${t("기본값")}</option>` : ""}${opts}</select>
    <p class="sub region-sub">${esc(rec.source === "manual" ? t("직접 선택") : t("기기에서 자동 감지"))} · ${t("1일 나트륨 기준 {n}mg", { n: naNow.toLocaleString(Region.numLocale()) })}
      <button class="linkbtn" id="region-redetect">${t("기기 지역으로 다시 맞추기")}</button></p>`;
}

// 기기 지역으로 다시 맞추기(기준 탭 버튼과 ≡ 메뉴가 같이 쓴다)
function redetectRegion() {
  if (!Region) return;
  const rec = Region.redetect();
  I.applyAuto(rec.lang);
  if (state.base) rebuildItems();
  state.lowNa = false;
  applyRegionCountry();
  toast(t("기기 지역으로 다시 맞췄습니다."));
  render();
}
/* ---------- 로컬 데이터 항목별 초기화 ----------
   모든 삭제는 확인 모달을 거친다(전체 초기화는 2단계). 내장 ramen.json 은 어떤 경우에도 건드리지 않는다. */
function dmCounts() {
  const S = window.RamenSources;
  return {
    meals: meals().length,
    mine: loadJSON(STORE.custom, []).length,
    photos: userThumbs.size,
    barcodes: Object.keys(loadJSON(STORE.barcodes, {})).length,
    ocr: S ? S.learnedCount(loadJSON(STORE.learn, null)) : 0,
    reviews: N.reviews.list().length,
  };
}
function askConfirm(title, body, okLabel) {
  return new Promise((resolve) => {
    if ($("dm-modal")) $("dm-modal").remove();
    const wrap = document.createElement("div");
    wrap.className = "modal-back";
    wrap.id = "dm-modal";
    wrap.innerHTML = `
      <div class="modal" role="alertdialog" aria-modal="true" aria-labelledby="dm-t">
        <p id="dm-t"><b>${esc(title)}</b></p>
        <p class="dm-body">${esc(body)}</p>
        <div class="actions" style="margin-top:12px">
          <button class="ghost" id="dm-no">${esc(t("취소"))}</button>
          <button class="danger" id="dm-yes">${esc(okLabel)}</button>
        </div>
      </div>`;
    document.body.appendChild(wrap);
    const done = (v) => { document.removeEventListener("keydown", onKey); wrap.remove(); resolve(v); };
    const onKey = (event) => { if (event.key === "Escape") done(false); };
    document.addEventListener("keydown", onKey);
    wrap.onclick = (event) => { if (event.target === wrap) done(false); };
    $("dm-no").onclick = () => done(false);
    $("dm-yes").onclick = () => done(true);
    $("dm-no").focus();
  });
}
async function dmClearPhotos() {
  try {
    const all = (await window.RamenThumbs.all()) || {};
    for (const key of new Set([...Object.keys(all), ...userThumbs.keys()])) await window.RamenThumbs.remove(key);
  } catch (_) { /* 저장소를 못 열어도 메모리 사본은 비운다 */ }
  userThumbs.clear();
  try { localStorage.removeItem(NOASK_KEY); } catch (_) { /* 무시 */ }
}
async function dmResetAll() {
  await V.wipe();
  await dmClearPhotos();
  await N.reviews.wipe();
  if (window.RamenCategories) await window.RamenCategories.cacheClear();   // 외부(OFF) 캐시
  if (window.RamenAutoUpdate && window.RamenAutoUpdate.reset) await window.RamenAutoUpdate.reset();
  try {
    const keys = [];
    for (let i = 0; i < localStorage.length; i += 1) { const k = localStorage.key(i); if (k && k.startsWith("ramen-")) keys.push(k); }
    keys.forEach((k) => localStorage.removeItem(k));
    sessionStorage.removeItem(NOTICE_SKIP);
  } catch (_) { /* 무시 */ }
  V.markErased();
  toast(t("모든 로컬 데이터를 초기화했습니다. 잠시 후 처음 상태로 다시 시작합니다."));
  setTimeout(() => location.reload(), 1200);
}
// kind: meals | mine | barcodes | ocr | all
async function dmRun(kind) {
  const c = dmCounts();
  const sure = t("되돌릴 수 없습니다.");
  if (kind === "meals") {
    if (!(await askConfirm(t("식단 기록 지우기"), t("식단 기록 {n}건을 모두 지웁니다.", { n: c.meals }) + " " + sure, t("지우기")))) return;
    if (window.RamenGenesis) meals().forEach((m) => window.RamenGenesis.tomb(m.id));   // 동기화 때 다른 기기에서 되살아나지 않게
    saveMeals([]);
    toast(t("식단 기록을 지웠습니다."));
  } else if (kind === "mine") {
    if (!(await askConfirm(t("내 등록 DB / 사진 지우기"), t("직접 등록한 라면 {a}개와 내 사진 {p}장을 지웁니다. 기본 내장 DB는 그대로 유지됩니다.", { a: c.mine, p: c.photos }) + " " + sure, t("지우기")))) return;
    saveJSON(STORE.custom, []);
    await dmClearPhotos();
    toast(t("내 등록 DB와 사진을 지웠습니다."));
  } else if (kind === "barcodes") {
    if (!(await askConfirm(t("바코드 연결 초기화"), t("직접 연결한 바코드 {n}건을 지웁니다. 기본 바코드 목록은 그대로 유지됩니다.", { n: c.barcodes }) + " " + sure, t("초기화")))) return;
    try { localStorage.removeItem(STORE.barcodes); } catch (_) { /* 무시 */ }
    toast(t("바코드 연결을 초기화했습니다."));
  } else if (kind === "ocr") {
    if (!(await askConfirm(t("OCR 학습 규칙 초기화"), t("학습된 OCR 규칙 {n}개와 앞면 사진 별칭을 지우고 진화 레벨을 다시 계산합니다.", { n: c.ocr }) + " " + sure, t("초기화")))) return;
    try { localStorage.removeItem(STORE.learn); } catch (_) { /* 무시 */ }
    if (window.RamenEvolution) window.RamenEvolution.resetLearning();
    toast(t("OCR 학습을 초기화했습니다."));
  } else if (kind === "reviews") {
    if (!(await askConfirm(t("내 별점·메모 지우기"), t("내 별점·메모 {n}건을 지웁니다.", { n: c.reviews }) + " " + sure, t("지우기")))) return;
    await N.reviews.removeAll();
    toast(t("내 별점·메모를 지웠습니다."));
  } else if (kind === "all") {
    if (!(await askConfirm(t("전체 로컬 데이터 초기화"), t("식단·내 DB·사진·바코드 연결·OCR 학습·별점·메모·자동 업데이트 캐시·앱 설정을 모두 지우고 처음 상태로 되돌립니다.") + " " + sure, t("계속")))) return;
    if (!(await askConfirm(t("정말 모두 지울까요?"), t("마지막 확인입니다. 이 기기의 모든 라면 앱 데이터가 사라집니다."), t("모두 초기화")))) return;
    await dmResetAll();
    return;
  }
  await V.flush();
  rebuildItems();
  if (state.view !== "camera") render();
}
const DM_ROWS = [
  ["meals", "식단 기록 지우기", (c) => t("{n}건", { n: c.meals }), (c) => c.meals],
  ["mine", "내 등록 DB / 사진 지우기", (c) => t("내 DB {a} · 사진 {p}", { a: c.mine, p: c.photos }), (c) => c.mine + c.photos],
  ["barcodes", "바코드 연결 초기화", (c) => t("{n}건", { n: c.barcodes }), (c) => c.barcodes],
  ["ocr", "OCR 학습 규칙 초기화", (c) => t("{n}건", { n: c.ocr }), (c) => c.ocr],
  ["reviews", "내 별점·메모 지우기", (c) => t("{n}건", { n: c.reviews }), (c) => c.reviews],
];
function dataPanel(p) {
  const c = dmCounts();
  return `<div class="dm-wrap">
    ${DM_ROWS.map(([k, label, sum, cnt]) => `
      <div class="dm-row"><div class="dm-t"><b>${esc(t(label))}</b><span>${esc(sum(c))}</span></div>
        <button type="button" class="ghost danger sm" id="${p}-${k}" ${cnt(c) ? "" : "disabled"}>${esc(t("지우기"))}</button></div>`).join("")}
    <div class="dm-row"><div class="dm-t"><b>${esc(t("전체 로컬 데이터 초기화"))}</b><span>${esc(t("내장 DB는 유지 · 2단계 확인"))}</span></div>
      <button type="button" class="danger sm" id="${p}-all">${esc(t("전체 초기화"))}</button></div>
  </div>`;
}
function dataBind(p) {
  [...DM_ROWS.map((r) => r[0]), "all"].forEach((k) => {
    const b = $(`${p}-${k}`);
    if (b) b.onclick = () => { dmRun(k).catch(() => toast(t("처리하지 못했습니다. 다시 시도해 주세요."))); };
  });
}
function renderSettings() {
  const allergies = [...new Set([...state.items.flatMap((item) => item.allergy || []), ...N.ADDITIVES])].sort((a, b) => a.localeCompare(b, "ko"));
  const selected = new Set(state.profile.allergies || []);
  const customCount = loadJSON(STORE.custom, []).length;
  const linkCount = Object.keys(loadJSON(STORE.barcodes, {})).length;
  const learnCount = window.RamenSources.learnedCount(loadJSON(STORE.learn, null));
  const Wd = (id, title, body, sum, def) => (window.RamenAcc ? window.RamenAcc.wrap(id, title, body, sum, def) : `<h3>${esc(title)}</h3>${body}`);
  const evoStats = window.RamenEvolution ? window.RamenEvolution.stats(learnCount) : null;
  const accEvo = window.RamenEvolution ? Wd("s-evo", t("학습 상태"), window.RamenEvolution.card(learnCount), `Lv.${evoStats.level} · ${t("학습 규칙 {n}개", { n: learnCount })}`, true) : "";
  const syncBody = `
    <div class="actions">
      <button class="ghost" id="sync-export">${A.icon("share")}${t("내보내기")}</button>
      <button class="ghost" id="sync-import">${A.icon("download")}${t("가져오기")}</button>
    </div>
    <p class="sub" style="margin-top:6px">${window.RamenGenesis ? window.RamenGenesis.summary({ a: customCount, b: linkCount, c: learnCount }) : t("내 DB {a} · 바코드 {b} · 학습 {c} → JSON 1개", { a: customCount, b: linkCount, c: learnCount })} → JSON</p>
    <input id="sync-file" type="file" accept="application/json,.json" hidden>
    ${window.RamenGenesis ? window.RamenGenesis.suggestCard() : ""}`;
  const accUpd = window.RamenAutoUpdate ? Wd("s-upd", t("DB 자동 업데이트"), window.RamenAutoUpdate.panel("st-upd"), window.RamenAutoUpdate.statusLine(), true) : "";
  const accWorld = window.RamenWorld ? Wd("s-world", t("영속 DB 자동 진화 현황"), window.RamenWorld.panel("st-world"), t("{n}건", { n: state.fetched.length.toLocaleString("en-US") }), false) : "";
  const accSync = Wd("s-sync", t("통합 동기화"), syncBody, `${t("식단")} ${meals().length} · ${t("내 DB")} ${customCount}`, true);
  const accData = Wd("s-data", t("데이터 관리"), dataPanel("dm"), `${t("식단")} ${meals().length} · ${t("내 DB")} ${customCount} · ${t("바코드")} ${linkCount}`, false);
  const noticeBody = `<ul class="notice-list">${NOTICE_LINES.map((l) => `<li>${esc(t(l))}</li>`).join("")}</ul><p class="notice-link"><button class="linkbtn" id="notice-open">${t("주의 사항 다시 보기")}</button></p>`;
  const accNotice = Wd("s-notice", t("주의 사항"), noticeBody, t("참고용 정보 · 의학적 진단 대체 불가"), false);
  const settingsBar = window.RamenAcc ? window.RamenAcc.bar([["s-evo", true], ["report", true], ["s-upd", true], ["s-sync", true], ["s-data", false], ["s-notice", false]]) : "";
  $("main").innerHTML = `
    ${C.backupNote()}
    ${window.RamenUI.summaryBox(learnCount)}
    <label class="field">${t("성별")}</label>
    <div class="chips" id="sex">
      ${["남성", "여성"].map((name) => `<button class="${state.profile.sex === name ? "on" : ""}" data-sex="${name}">${tv(name)}</button>`).join("")}
    </div>
    <label class="field">${t("연령")}</label>
    <select id="age">${E.AGES.map((name) => `<option value="${esc(name)}" ${state.profile.age === name ? "selected" : ""}>${esc(tv(name))}</option>`).join("")}</select>
    <label class="field">${t("기저질환")}</label>
    <select id="condition">${E.CONDITIONS.map((name) => `<option value="${esc(name)}" ${state.profile.condition === name ? "selected" : ""}>${esc(tv(name))}</option>`).join("")}</select>
    ${regionBlock()}
    <label class="field">${t("피하는 알레르기")}</label>
    <div class="chips wrap" id="allergy">
      ${allergies.map((name) => `<button class="${selected.has(name) ? "on" : ""}" data-allergy="${esc(name)}">${esc(tv(name))}</button>`).join("")}
    </div>
    ${settingsBar}
    ${accEvo}
    ${window.RamenGenesis ? window.RamenGenesis.reportCard() : ""}

    <h3>${t("로컬 데이터")}</h3>
    <div class="stat-row">
      <div><div class="k">${t("식단")}</div><div class="v">${meals().length}</div></div>
      <div><div class="k">${t("내 DB")}</div><div class="v">${customCount}</div></div>
      <div><div class="k">${t("바코드")}</div><div class="v">${linkCount}</div></div>
      <button class="stat-btn" id="learn-open"><div class="k">${t("OCR 학습")} ›</div><div class="v">${learnCount}</div></button>
    </div>
    <div class="actions">
      <button class="ghost" id="backup">${t("백업")}</button>
      <button class="ghost" id="restore">${t("복원")}</button>
    </div>
    <input id="restore-file" type="file" accept="application/json,.json" hidden>
    ${accUpd}
    ${accWorld}
    ${accSync}
    ${accData}

    <div class="section-hd"><h3>${t("자동 보조")}</h3><span class="badge ok">${t("사용 중")}</span></div>
    <div class="agent-status">
      <div><span class="dot on"></span>${t("OCR 수정 패턴 자가 학습")}<b>${t("{n}건", { n: learnCount })}</b></div>
      <div><span class="dot on"></span>${t("식단·알레르기 실시간 브리핑")}<b>${t("활성")}</b></div>
      <div><span class="dot on"></span>${t("국물 나트륨 시뮬레이션")}<b>${t("활성")}</b></div>
      <div><span class="dot ${aiConfigured() ? "on" : ""}"></span>${t("보조 판독 (없는 제품만)")}<b>${aiConfigured() ? t("오늘 {a}/{b}", { a: aiUsage(), b: CFG.aiDailyLimit || 20 }) : t("대기")}</b></div>
      <div><span class="dot on"></span>${t("AI 결과 누적 캐시")}<b>${t("{n}건", { n: Object.keys(loadJSON(STORE.aiCache, {})).length })}</b></div>
    </div>
    ${accNotice}`;
  $("notice-open").onclick = () => showNotice(true);
  C.bindBackupNote(exportSync);
  if (window.RamenAutoUpdate) window.RamenAutoUpdate.bindPanel("st-upd", (r) => { if (!r) renderSettings(); });
  if (window.RamenWorld) window.RamenWorld.bindPanel("st-world", (r) => { if (r && r.state === "done") renderSettings(); });
  if ($("region")) $("region").onchange = (event) => {
    if (Region) Region.setCode(event.target.value);
    applyRegionCountry();
    renderTop();
    toast(t("기준 지역을 바꿨습니다."));
    renderSettings();
  };
  if ($("region-redetect")) $("region-redetect").onclick = redetectRegion;
  $("sex").onclick = (event) => {
    const button = event.target.closest("button");
    if (!button) return;
    state.profile.sex = button.dataset.sex;
    saveProfile();
    renderTop();
    renderSettings();
  };
  $("age").onchange = (event) => { state.profile.age = event.target.value; saveProfile(); renderTop(); };
  $("condition").onchange = (event) => { state.profile.condition = event.target.value; saveProfile(); renderTop(); };
  $("learn-open").onclick = openLearnDrawer;
  if ($("evo-rules")) $("evo-rules").onclick = openLearnDrawer;
  dataBind("dm");
  if (window.RamenEvolution) window.RamenEvolution.refreshProfile();   // 최근 식단에서 내 패턴을 다시 학습해 저장
  $("sync-export").onclick = exportSync;
  $("sync-import").onclick = () => $("sync-file").click();
  $("sync-file").onchange = async () => {
    const file = $("sync-file").files[0];
    $("sync-file").value = "";
    if (file) importSync(file);
  };
  $("allergy").onclick = (event) => {
    const button = event.target.closest("button");
    if (!button) return;
    const list = new Set(state.profile.allergies || []);
    const name = button.dataset.allergy;
    if (list.has(name)) list.delete(name);
    else list.add(name);
    state.profile.allergies = [...list];
    saveProfile();
    button.classList.toggle("on", list.has(name));
  };
  $("backup").onclick = () => {
    const data = {
      app: "ramen-health", saved: new Date().toISOString(),
      profile: state.profile, meals: meals(), custom: loadJSON(STORE.custom, []), barcodes: loadJSON(STORE.barcodes, {}), ocrLearn: loadJSON(STORE.learn, null),
      evo: window.RamenEvolution ? window.RamenEvolution.exportData() : null,
      reviews: N.reviews.exportData(),
    };
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 1)], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `ramen-backup-${todayStr()}.json`;
    a.click();
    C.markBackup();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  $("restore").onclick = () => $("restore-file").click();
  $("restore-file").onchange = async () => {
    const file = $("restore-file").files[0];
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      if (!data || data.app !== "ramen-health") throw new Error();
      const { data: safe, skipped } = C.cleanBackup(data);
      if (!Object.keys(safe).length) { toast(t("백업에서 불러올 수 있는 항목이 없습니다. 지금 기록은 그대로입니다.")); return; }
      if (!confirm(t("지금 기록을 백업 내용으로 바꿀까요?"))) return;
      // 파일에 있는 항목만 바꾼다. 빠진 항목은 지금 기록을 지우지 않는다.
      if (safe.profile) { state.profile = Object.assign({}, state.profile, safe.profile); saveProfile(); }
      if (safe.meals) saveMeals(safe.meals);
      if (safe.custom) saveJSON(STORE.custom, safe.custom);
      if (safe.barcodes) saveJSON(STORE.barcodes, safe.barcodes);
      if (safe.ocrLearn) saveJSON(STORE.learn, window.RamenSources.mergeLearned(null, safe.ocrLearn));
      if (safe.evo && window.RamenEvolution) window.RamenEvolution.importData(safe.evo);
      if (safe.reviews) await N.reviews.merge(safe.reviews);
      rebuildItems();
      const partial = skipped || ["meals", "custom", "barcodes", "profile"].some((k) => !safe[k]);
      toast(partial ? t("일부만 복원했습니다 · 건너뛴 값 {n}개, 없는 항목은 그대로 두었습니다.", { n: skipped }) : t("백업을 불러왔습니다."));
      renderSettings();
    } catch (error) {
      toast(t("라면 앱 백업 파일이 아닙니다."));
    }
  };
}

/* ---------- OCR 학습 규칙 드로어 ---------- */
function openLearnDrawer() {
  closeDrawer();
  const node = document.createElement("div");
  node.className = "drawer-wrap";
  node.id = "drawer";
  document.body.appendChild(node);
  paintLearnDrawer();
  requestAnimationFrame(() => node.classList.add("open"));
}

function closeDrawer() {
  const node = $("drawer");
  if (node) node.remove();
}

function paintLearnDrawer() {
  const node = $("drawer");
  if (!node) return;
  const learned = loadJSON(STORE.learn, null);
  const Evo = window.RamenEvolution;
  const rules = window.RamenSources.listRules(learned).map((r) => Object.assign(r, { info: Evo ? Evo.ruleInfo(r.id) : null }));
  rules.sort((a, b) => ((b.info && b.info.conf) || 0) - ((a.info && a.info.conf) || 0));   // 신뢰도 높은 규칙부터
  const history = (learned && learned.history) || [];
  node.innerHTML = `
    <div class="drawer-bg" data-close="1"></div>
    <section class="drawer" role="dialog" aria-label="${t("OCR 학습 규칙")}">
      <div class="drawer-hd">
        <b>${t("OCR 학습 규칙")}</b><span class="badge ${rules.length ? "ok" : ""}">${rules.length}</span>
        <button class="icon-btn" data-close="1" aria-label="${t("닫기")}">${A.icon("close")}</button>
      </div>
      <div class="drawer-body">
        ${rules.length ? rules.map((r) => `
          <div class="rule">
            <div>
              <div class="rule-t"><span class="pill">${esc(t(r.type))}</span>${esc(r.text)}</div>
              <div class="rule-m">${r.example ? `${esc(r.example)} · ` : ""}${r.info ? `${esc(t("신뢰도"))} ${r.info.conf}% · ${esc(t("적용"))} ${r.info.applied}${esc(t("회"))}${r.info.hold ? ` · <b class="lv-주의">${esc(t("보류"))}</b>` : ""}` : ""}</div>
            </div>
            <button class="icon-btn danger" data-forget="${esc(r.id)}" aria-label="${t("삭제")}">${A.icon("trash")}</button>
          </div>`).join("") : `<div class="empty">${t("학습된 규칙 없음 · OCR 값을 고쳐 저장하면 쌓입니다")}</div>`}
        ${history.length ? `
          <h3>${t("수정 기록")}</h3>
          ${history.slice(0, 12).map((h) => `<div class="kv"><span>${esc(h.at)} · ${esc(t((REVIEW_FIELDS.find(([k]) => k === h.key) || [0, h.key])[1]))}</span><b>${esc(h.raw || (h.got == null ? t("못 읽음") : h.got))} → ${esc(h.fixed)}</b></div>`).join("")}` : ""}
        ${rules.length ? `<button class="ghost block danger" id="learn-reset" style="margin-top:12px">${t("전체 초기화")}</button>` : ""}
      </div>
    </section>`;
  node.onclick = (event) => {
    if (event.target.closest("[data-close]")) { closeDrawer(); renderSettings(); return; }
    const forget = event.target.closest("[data-forget]");
    if (forget) {
      saveJSON(STORE.learn, window.RamenSources.forgetRule(loadJSON(STORE.learn, null), forget.dataset.forget));
      if (Evo) Evo.dropRule(forget.dataset.forget);
      toast(t("규칙 삭제"));
      paintLearnDrawer();
      return;
    }
    if (event.target.closest("#learn-reset")) {
      if (!confirm(t("OCR 학습을 모두 지울까요?"))) return;
      localStorage.removeItem(STORE.learn);
      if (Evo) Evo.resetRules();
      toast(t("OCR 학습 초기화"));
      paintLearnDrawer();
    }
  };
}

/* ---------- 기기 간 동기화: 내 DB · 바코드 · OCR 학습만, 병합 방식 ---------- */
async function exportSync() {
  const data = {
    app: "ramen-sync", v: 1, saved: new Date().toISOString(),
    custom: loadJSON(STORE.custom, []), barcodes: loadJSON(STORE.barcodes, {}), ocrLearn: loadJSON(STORE.learn, null),
  };
  // 통합 동기화(v2): 식단 · 내 사진 · 진화 상태 · 기여 큐까지 한 파일로
  if (window.RamenGenesis) Object.assign(data, await window.RamenGenesis.buildExtra());
  const name = `ramen-sync-${todayStr()}.json`;
  const blob = new Blob([JSON.stringify(data, null, 1)], { type: "application/json" });
  // 휴대폰은 공유 시트(카톡·드라이브·메일)로, PC는 파일 저장으로 보낸다.
  try {
    const file = new File([blob], name, { type: "application/json" });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: name });
      C.markBackup();
      return;
    }
  } catch (error) {
    if (error && error.name === "AbortError") return;
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  C.markBackup();
  toast(t("동기화 파일 저장"));
}

// 가져온 파일을 지금 데이터에 합친다. 같은 이름의 라면은 더 최근에 저장한 쪽, 바코드 충돌은 내 연결을 유지한다.
function mergeSync(data) {
  const result = { items: 0, updated: 0, barcodes: 0, conflicts: 0, rules: 0 };
  const mine = loadJSON(STORE.custom, []);
  const byName = new Map(mine.map((item) => [item.name, item]));
  for (const item of Array.isArray(data.custom) ? data.custom : []) {
    if (!item || !item.name) continue;
    const have = byName.get(item.name);
    if (!have) { byName.set(item.name, item); result.items += 1; }
    else if ((item.saved_at || "") > (have.saved_at || "")) { byName.set(item.name, item); result.updated += 1; }
  }
  saveJSON(STORE.custom, [...byName.values()]);
  const links = loadJSON(STORE.barcodes, {});
  for (const [code, name] of Object.entries(data.barcodes || {})) {
    if (!/^\d{8,14}$/.test(code) || typeof name !== "string") continue;
    if (!links[code]) { links[code] = name; result.barcodes += 1; }
    else if (links[code] !== name) result.conflicts += 1;
  }
  saveJSON(STORE.barcodes, links);
  if (data.ocrLearn) {
    const S = window.RamenSources;
    const before = S.learnedCount(loadJSON(STORE.learn, null));
    const merged = S.mergeLearned(loadJSON(STORE.learn, null), data.ocrLearn);
    saveJSON(STORE.learn, merged);
    result.rules = S.learnedCount(merged) - before;
  }
  rebuildItems();
  return result;
}

// 내 데이터 백업(드로어): 직접 등록·OCR 보정 상품, 식단, 별점·메모, 기피성분·기준 설정. 사진·외부(OFF) 캐시는 빼서 파일을 작게 둔다.
async function backupMine() {
  const x = window.RamenGenesis ? await window.RamenGenesis.buildExtra() : { meals: meals() };
  const data = {
    app: "ramen-sync", v: 2, kind: "mine", saved: new Date().toISOString(),
    profile: state.profile, custom: loadJSON(STORE.custom, []), barcodes: loadJSON(STORE.barcodes, {}), ocrLearn: loadJSON(STORE.learn, null),
    meals: x.meals, tombs: x.tombs, reviews: x.reviews || (N.reviews.exportData ? N.reviews.exportData() : []), evo: x.evo,
    photoMem: loadJSON(STORE.photoMem, []),   // 학습 사진(색·밝기 지문만, 사진 자체는 아님)
  };
  const url = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url; a.download = `foodscan-backup-${todayStr()}.json`; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  C.markBackup();
  toast(t("백업 파일을 저장했습니다. 식단 {m} · 내 DB {a} · 별점·메모 {r}", { m: (data.meals || []).length, a: data.custom.length, r: (data.reviews || []).length }));
}
function restoreMine() {
  const input = document.createElement("input");
  input.type = "file"; input.accept = "application/json,.json";
  input.onchange = () => { if (input.files[0]) importSync(input.files[0], { confirm: true, profile: true }); };
  input.click();
}
async function importSync(file, opts) {
  opts = opts || {};
  try {
    const data = JSON.parse(await file.text());
    // 동기화 파일과 전체 백업 파일 둘 다 받는다(백업이면 식단·프로필은 건드리지 않는다).
    if (!data || (data.app !== "ramen-sync" && data.app !== "ramen-health")) throw new Error();
    const { data: safe, skipped } = C.cleanBackup(data);
    if (opts.confirm && !confirm(t("백업 파일을 지금 기록에 합칠까요?\n식단 {m} · 내 DB {a} · 별점·메모 {r}\n같은 항목은 중복 없이 합치고, 겹치면 더 최근 것만 갱신합니다. 지금 기록은 지우지 않습니다.", { m: (safe.meals || []).length, a: (safe.custom || []).length, r: (safe.reviews || []).length }))) return;
    if (opts.profile && safe.profile) {
      const mine = state.profile, bp = safe.profile;
      mine.allergies = [...new Set([...(mine.allergies || []), ...(bp.allergies || [])])];   // 기피성분은 합집합
      const diff = ["sex", "age", "condition", "meal"].some((k) => bp[k] && bp[k] !== mine[k]);
      if (diff && confirm(t("기준 설정(성별·나이·건강 상태)도 백업 값으로 바꿀까요? 취소하면 지금 설정을 유지합니다."))) for (const k of ["sex", "age", "condition", "meal"]) if (bp[k]) mine[k] = bp[k];
      saveProfile();
    }
    const merged = Object.assign({}, data, { meals: safe.meals, custom: safe.custom, reviews: safe.reviews, barcodes: safe.barcodes, ocrLearn: safe.ocrLearn, evo: safe.evo });
    const r = mergeSync(merged);
    try { mergePhotoMem(data.photoMem); } catch (_) { /* 학습 사진은 없어도 된다 */ }
    const g = window.RamenGenesis ? await window.RamenGenesis.mergeExtra(merged) : { meals: 0, photos: 0 };
    const conflicts = r.conflicts + (g.photoConflicts || 0);
    toast(`${t("식단")} +${g.meals}${g.mealsUpdated ? ` (${t("갱신")} ${g.mealsUpdated})` : ""} · ${t("내 DB")} +${r.items}${r.updated ? ` (${t("갱신")} ${r.updated})` : ""} · ${t("사진")} +${g.photos} · ${t("바코드")} +${r.barcodes} · ${t("학습")} +${r.rules}${conflicts ? ` · ${t("충돌")} ${conflicts}` : ""}${skipped ? ` · ${t("건너뜀")} ${skipped}` : ""}`);
    rebuildItems();
    if (state.view === "diary") renderDiary(); else renderSettings();
  } catch (error) {
    toast(t("식단스캔 백업·동기화 파일이 아닙니다."));
  }
}

/* ---------- 시작 ---------- */
function render() {
  if (state.view !== "camera" && cam.stream) stopCamera();
  if (state.view !== "camera") { state.fail = null; state.busy = false; state.cands = null; state.crop = null; }
  closeDrawer();
  V.close();
  C.closeSheet();
  C.showBar(["list", "detail", "rank"].includes(state.view));
  if (window.RamenUI) window.RamenUI.closeAll();
  renderTop();
  renderNav();
  if (!state.base) {
    $("main").innerHTML = `<div class="empty">${t("라면 목록을 불러오는 중입니다.")}</div>`;
    return;
  }
  if (state.view === "detail" && !state.report) state.view = "list";
  if (state.view === "list") renderList();
  else if (state.view === "detail") renderDetail();
  else if (state.view === "camera") renderCamera();
  else if (state.view === "rank") window.RamenUI.renderRank();
  else if (state.view === "diary") renderDiary();
  else renderSettings();
}

/* ---------- 새 껍데기(ui.js) 연결 ---------- */
window.RamenUI.bind({
  t, tv, dn, findItem, meals, brand: dbrand,
  health: () => V.openHealth(),
  versionLine: () => `v${(CACHE_NO / 10).toFixed(1)} · DB ${(state.base ? state.base.items.length : 0).toLocaleString("en-US")}`,
  updPanel: () => (window.RamenAutoUpdate ? window.RamenAutoUpdate.panel("sd-upd") : ""),
  worldPanel: () => (window.RamenWorld ? window.RamenWorld.panel("sd-world") : ""),
  worldBind: (onDone) => (window.RamenWorld ? window.RamenWorld.bindPanel("sd-world", onDone) : null),
  updBind: (onChange) => (window.RamenAutoUpdate ? window.RamenAutoUpdate.bindPanel("sd-upd", onChange) : null),
  go: (view) => { state.view = view; render(); },
  open: (name) => openProduct(name),
  items: () => state.items,
  mealName: (m) => A.itemNameOf(m),
  today: () => todayStr(),
  lang: () => I.lang,
  cameraOk: () => cameraSupported(),
  aiPanel: () => aiKeyPanel(),
  aiBind: (repaint) => aiKeyBind(repaint),
  dataPanel: () => dataPanel("sd-dm"),
  dataBind: () => dataBind("sd-dm"),
  backup: () => backupMine().catch(() => toast(t("처리하지 못했습니다. 다시 시도해 주세요."))),
  restore: restoreMine,
  toggleLang, toggleTheme,
  notice: () => showNotice(true),
  redetect: redetectRegion,
  // 가운데 + 시트: 스캔 화면으로 가서 해당 버튼을 바로 누른다(사용자 터치 직후라 파일 선택창도 열린다).
  // 스캔 첫 화면일 때만 true. 결과(후보·실패·저장 확인) 화면에서는 시트를 띄워 새로 찍거나 고를 수 있게 한다.
  isCamera: () => state.view === "camera" && !state.cands && !state.fail && !state.review && !state.crop && !state.linking && !state.busy,
  quick: (act) => {
    if (state.busy) { toast(t("이미지 분석 중...")); return; }
    state.view = "camera";
    // 결과 화면에는 촬영·앨범 버튼이 없으므로 파일 입력(어느 화면에나 있음)을 직접 연다. 새 사진을 고르면 analyzePhoto 가 이전 결과를 비운다.
    if (act !== "scan") {
      render();
      state.photoFor = null;
      const input = $(act === "shoot" ? "file-cam" : "file");
      if (input) { stopCamera(); input.click(); }
      return;
    }
    state.cands = null; state.fail = null; state.review = null; state.crop = null; state.linking = null;
    render();
    const btn = $("cam-on");
    if (btn && !btn.disabled) btn.click();
  },
});

async function boot() {
  render();
  try {
    const res = await fetch("data/ramen.json", { cache: "no-cache" });
    if (!res.ok) throw new Error("http " + res.status);
    state.base = await res.json();
    if (!state.base || !Array.isArray(state.base.items)) throw new Error("bad json");
  } catch (error) {
    // 내려받기 실패/깨진 파일: 캐시된 사본을 한 번 더 시도하고, 그래도 안 되면 내 기록만으로 계속 동작한다.
    let cached = null;
    try { const r2 = await fetch("data/ramen.json"); if (r2.ok) cached = await r2.json(); } catch (_) {}
    if (cached && Array.isArray(cached.items)) state.base = cached;
    else {
      state.base = { items: [], barcodes: {}, countries: [] };
      setTimeout(() => toast(t("라면 목록을 불러오지 못했습니다.")), 300);
    }
  }
  state.base = V.normalizeBase(state.base);
  if (window.RamenAutoUpdate) {
    window.RamenAutoUpdate.bind({
      base: () => state.base,
      items: () => state.items,
      customNames: () => new Set(loadJSON(STORE.custom, []).map((c) => c.name)),   // 내가 저장·수정한 제품은 업데이트가 덮어쓰지 않는다
      lookupOFF: (code) => window.RamenSources.lookupOFF(code),
      apply: () => { rebuildItems(); if (state.view !== "camera" && !state.busy && !document.querySelector(".ov-bg, .sd-panel, .modal")) render(); },
    });
    try { state.base = await C.within(window.RamenAutoUpdate.applyAtBoot(state.base), 4000, state.base); } catch (_) { /* 저장본이 깨져도 번들 DB 로 계속 */ }
  }
  if (window.RamenEvolution) window.RamenEvolution.bind({ meals: () => meals(), lookup: (name) => findItem(name) });
  if (window.RamenGoals) window.RamenGoals.bind({ toast: (m) => toast(m) });
  loadAlcohol();   // 주류 목록(기다리지 않는다)
  loadDishes();    // 흔한 음식 목록(포장 없는 요리 고르기용, 기다리지 않는다)
  if (window.RamenGenesis) {
    window.RamenGenesis.bind({
      meals: () => meals(), saveMeals, lookup: (name) => findItem(name), items: () => state.items, baseItems: () => state.base.items,
      baseBarcodes: () => state.base.barcodes, barcodeLinks, ref: () => E.adjustedRef(state.profile.sex, state.profile.age, state.profile.condition),
      display: (name) => dn(name), userThumbs, loadJSON, saveJSON,
      open: (name) => { if (findItem(name)) openProduct(name); },
    });
  }
  if (window.RamenCharts) {
    window.RamenCharts.bind({ meals: () => meals(), lookup: (name) => findItem(name), ref: () => E.adjustedRef(state.profile.sex, state.profile.age, state.profile.condition) });
  }
  try { state.fetched = window.RamenCategories ? await C.within(window.RamenCategories.itemsAll(), 2500, []) : []; } catch (_) { state.fetched = []; }
  try { state.offMeta = Object.fromEntries((window.RamenCategories ? await C.within(window.RamenCategories.listsAll(), 2500, []) : []).map((m) => [m.key, m])); } catch (_) { state.offMeta = {}; }   // 불러오기로 받아 둔 제품(오프라인에서도 바로)
  try { state.packs = window.RamenPacks ? await C.within(window.RamenPacks.cached(), 3000, {}) : {}; } catch (_) { state.packs = {}; }   // 지난번에 고른 나라의 저장본(내려받기 없음)
  try { const rec = window.RamenPacks && window.RamenPacks.mfdsCached ? await C.within(window.RamenPacks.mfdsCached(), 3000, null) : null; state.mfds = rec ? rec.items : []; state.mfdsFound = window.RamenPacks && window.RamenPacks.foundCached ? await C.within(window.RamenPacks.foundCached(), 2000, []) : []; } catch (_) { state.mfds = state.mfds || []; }   // 식약처 공식 DB 저장본
  rebuildItems();
  C.bind({ meals: () => meals(), mealName: (m) => A.itemNameOf(m), findItem: (name) => findItem(name), items: () => state.items, altPool: (item) => altPool(item), ref: () => E.adjustedRef(state.profile.sex, state.profile.age, state.profile.condition), mine: () => new Set(state.profile.allergies || []), dn: (item) => dn(item), brand: (item) => dbrand(item), open: (name) => openProduct(name), today: () => todayStr(), reviewCount: () => N.reviews.list().length });
  V.bind({ base: () => state.base, cacheNo: CACHE_NO, version: APP_VERSION, files: [...APP_FILES, "manifest.webmanifest", "icons/icon-192.png", "icons/icon-512.png", "icons/icon-192-maskable.png", "icons/icon-512-maskable.png"], toast: (m) => toast(m), reload: () => autoReload() });
  let restored = null;
  try { await C.within(N.reviews.load(), 4000); } catch (_) { /* 평가 없이 계속 */ }
  try {
    restored = await V.heal(hadKeys, defaultProfile());
    if (restored.profile) state.profile = loadJSON(STORE.profile, null) || state.profile;
    if (restored.custom) rebuildItems();   // 복구된 내 제품을 목록·카테고리 칩에 바로 반영
  } catch (error) { V.logError(error.message); }
  try { await N.reviews.migrate((name) => { const it = findItem(name); return it ? it.name : ""; }); } catch (_) { /* 평가 없이 계속 */ }
  applyRegionCountry();
  render();
  if (window.RamenAutoUpdate) window.RamenAutoUpdate.autoStart();
  // 내가 등록한 사진을 불러와 목록에도 보여 준다.
  window.RamenThumbs.all().then((all) => {
    const keys = Object.keys(all || {});
    keys.forEach((k) => userThumbs.set(k, all[k]));
    if (keys.length && state.view === "list" && $("results")) renderResults();
  }).catch(() => {});
  if (restored && (restored.meals || restored.profile || restored.custom)) toast(t("저장본에서 내 기록을 복구했습니다."));
  else if (brokenKeys.length) toast(t("손상된 저장 데이터를 발견해 안전한 기본값으로 시작했습니다."));
  showNotice(false);
  registerWorker();
  // 오래된 외부(OFF) 캐시만 가볍게 정리한다. 내 기록·별점·메모·직접 등록 제품은 건드리지 않는다.
  setTimeout(() => { if (window.RamenCategories) window.RamenCategories.prune().catch(() => {}); }, 6000);
  loadPack("한국").catch(() => 0).then(() => { if (state.country && state.country !== "전체" && state.country !== "한국") return loadPack(state.country); }).catch(() => 0);   // 시작: 한국 팩(저장본이면 내려받기 없음) 우선, 저장된 다른 국가 필터가 있으면 그 나라도
  if (window.RamenPacks && window.RamenPacks.shopBars) setTimeout(() => window.RamenPacks.shopBars().catch(() => 0), 6000);   // 바코드 연결표를 미리 받아 둔다(약 18KB)
  if (window.RamenPacks && window.RamenPacks.mfdsRefresh) window.RamenPacks.mfdsRefresh().then((items) => {   // 파일이 새로 생겼거나 바뀌었을 때만 내려받는다
    if (!items || (!items.length && !(state.mfds || []).length)) return;
    state.mfds = items;
    rebuildItems();
    bgRefresh();
    if (items.length) toast(t("식약처 공식 DB {n}건을 불러왔습니다.", { n: items.length.toLocaleString("en-US") }));
  }).catch(() => 0);
  setTimeout(maybeFirstLoad, 1500);
  if (window.RamenWorld) {
    window.RamenWorld.bind({
      T: (s, v) => t(s, v), tv, fetched: () => state.fetched || [], items: () => state.items, protect: worldProtected, merge: worldMerge,
      groupOf: (it) => (window.RamenCategories ? window.RamenCategories.of(it) : "ramen"), label: (g) => (window.RamenCategories ? window.RamenCategories.LABEL[g] : g),
      busy: () => !!state.offBusy, fill: evoFill, clean: cleanFetched,
    });
    window.RamenWorld.autoStart(15000);   // 영속 엔진: 결핍 보충은 40초 간격, 신규·수정본 확인은 18시간마다
  }   // 받은 기록이 없으면 한 번만 모든 푸드를 채운다
  checkVersion();
}

document.addEventListener("visibilitychange", () => {
  if (document.hidden && cam.stream) {
    stopCamera();
    if (state.view === "camera") renderCamera();
  }
});

boot().catch((error) => {
  $("main").innerHTML = `<div class="empty">${esc(error.message)}</div>`;
});

/* ---------- 배포 갱신 ----------
   1) 서비스 워커는 HTTP 캐시를 거치지 않고(updateViaCache: none) 확인하고, 새 워커가 자리 잡으면 한 번 새로고침.
   2) version.json 을 캐시 없이 받아 APP_VERSION 과 다르면 앱 파일을 강제로 다시 받고 새로고침. */
const APP_FILES = ["./", "index.html", "app.css", "js/config.js", "js/i18n-en.js", "js/region.js", "js/i18n.js", "js/ko-data.js", "js/ko.js", "js/thumbs.js", "js/engine.js", "js/enhance.js", "js/barcode.js", "js/sources.js", "js/agent.js", "js/evolution.js", "js/genesis.js", "js/charts.js", "js/acc.js", "js/ui.js", "js/fuzzy.js", "js/autoupdate.js", "js/categories.js", "js/worldsync.js", "js/packs.js", "js/vision.js", "js/insight.js", "js/coach.js", "js/goals.js", "js/qr.js", "js/vault.js", "js/app.js", "data/ramen.json", "data/alcohol.json", "data/dishes_kr.json", "data/aliases_en.json", "data/images.json", "data/db-version.json"];
let waitingWorker = null;
function registerWorker() {
  if (!("serviceWorker" in navigator)) return;
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register("sw.js", { updateViaCache: "none" }).then((reg) => {
    // 새 워커는 설치만 하고 기다린다. 안내 토스트를 누르면 적용한다.
    const offer = (worker) => { if (worker && navigator.serviceWorker.controller) { waitingWorker = worker; showUpdateToast(); } };
    offer(reg.waiting);
    reg.addEventListener("updatefound", () => {
      const next = reg.installing;
      if (next) next.addEventListener("statechange", () => { if (next.state === "installed") offer(next); });
    });
    document.addEventListener("visibilitychange", () => { if (!document.hidden) { reg.update().catch(() => {}); checkVersion(); } });
  }).catch(() => {});
  let reloaded = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!hadController || reloaded) return;   // 첫 설치 때는 새로고침하지 않는다
    reloaded = true;
    autoReload();
  });
}
function showUpdateToast() {
  if ($("upd-toast")) return;
  const box = document.createElement("div");
  box.id = "upd-toast";
  box.setAttribute("role", "status");
  box.innerHTML = `<button type="button" id="upd-go">${t("새 버전이 있습니다 · 새로고침")}</button><button type="button" id="upd-x" aria-label="${t("닫기")}">✕</button>`;
  document.body.appendChild(box);
  $("upd-x").onclick = () => box.remove();
  $("upd-go").onclick = applyUpdate;
}
async function applyUpdate() {
  const go = $("upd-go");
  if (go) go.disabled = true;
  await Promise.all(APP_FILES.map((f) => fetch(f, { cache: "reload" }).catch(() => {})));
  if (waitingWorker && waitingWorker.state === "installed") {
    waitingWorker.postMessage("SKIP_WAITING");   // 적용되면 controllerchange 에서 새로고침
    setTimeout(autoReload, 3000);                // 신호가 오지 않아도 새 파일로 다시 연다
  } else autoReload();
}
async function checkVersion() {
  try {
    const res = await fetch(`version.json?t=${Date.now()}`, { cache: "no-store" });
    if (!res.ok) return;
    const { version } = await res.json();
    if (version && version !== APP_VERSION) showUpdateToast();
  } catch (_) { /* 오프라인이면 다음에 */ }
}