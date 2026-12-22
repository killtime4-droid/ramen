/* 화면 언어(ko / en).
   - t("한국어 문장 {변수}", {변수}) : 한국어 문장이 그대로 키다. ko 면 그대로, en 이면 EN 사전에서 찾는다.
   - tv(값) : 데이터 값(국가·봉지/컵·맵기·위험도·알레르기·성별 등)을 화면용으로 바꾼다. 저장값은 바꾸지 않는다.
   - 첫 접속은 navigator.language 로 정하고, 헤더의 KO/EN 버튼으로 바꾸면 localStorage 에 남는다. */
(function () {
  const KEY = "ramen-lang";
  let saved = null;
  try { saved = localStorage.getItem(KEY); } catch (_) { /* 저장소 접근 불가 */ }
  // 저장된 선택(헤더 버튼) > 기기 지역 감지 > 브라우저 언어
  let auto = null;
  try { auto = window.RamenRegion ? window.RamenRegion.initialLang() : null; } catch (_) { auto = null; }
  let lang = saved === "ko" || saved === "en" ? saved
    : auto ? auto
    : /^ko\b/i.test((navigator.languages && navigator.languages[0]) || navigator.language || "") ? "ko" : "en";
  document.documentElement.lang = lang;

  // 데이터 값 → 영어 표시
  const VALUES = {
    "전체": "All", "기타": "Other",
    "한국": "Korea", "일본": "Japan", "중국": "China", "대만": "Taiwan", "태국": "Thailand", "베트남": "Vietnam",
    "싱가포르": "Singapore", "말레이시아": "Malaysia", "인도네시아": "Indonesia", "인도": "India", "미국": "USA", "프랑스": "France", "독일": "Germany", "영국": "UK",
    "봉지라면": "Bag", "컵라면": "Cup",
    "아주 매운맛": "Extra hot", "매운맛": "Hot", "보통맛": "Medium", "순한맛": "Mild",
    "위험": "High", "주의": "Caution", "양호": "Good",
    "남성": "Male", "여성": "Female",
    "성인 (19~64세)": "Adult (19–64)", "노인 (65세 이상)": "Senior (65+)", "청소년 (12~18세)": "Teen (12–18)",
    "성인": "Adult", "노인": "Senior", "청소년": "Teen",
    "없음": "None", "고혈압": "Hypertension", "당뇨": "Diabetes", "고지혈증": "Hyperlipidemia", "간 질환": "Liver disease",
    "아침": "Breakfast", "점심": "Lunch", "저녁": "Dinner", "간식": "Snack", "야식": "Late night",
    "국물": "Soup", "볶음·비빔": "Dry",
    // 제조사(데이터 값)
    "닛신": "Nissin", "닛신 (Nissin)": "Nissin", "마루짱": "Maruchan", "농심": "Nongshim", "인도미": "Indomie", "인도미 (Indomie)": "Indomie",
    "매기": "Maggi", "묘조": "Myojo", "삼양": "Samyang", "삿포로이치방": "Sapporo Ichiban", "에이스쿡": "Acecook", "오뚜기": "Ottogi",
    "얌얌": "Yum Yum", "팔도": "Paldo", "마루타이": "Marutai", "와이와이": "Wai Wai", "마미": "Mamee", "마마": "Mama", "마마 (MAMA)": "MAMA",
    "풀무원": "Pulmuone", "이치란": "Ichiran", "캉스푸": "Master Kong", "웨이리": "Wei Lih", "하림": "Harim", "직접 등록": "Manual", "AI 분석": "AI",
    "밀": "Wheat", "대두": "Soy", "우유": "Milk", "계란": "Egg", "달걀": "Egg", "참깨": "Sesame", "갑각류": "Crustaceans",
    "어류": "Fish", "연체동물류": "Molluscs", "쇠고기": "Beef", "돼지고기": "Pork", "땅콩": "Peanut", "닭고기": "Chicken",
    "견과류": "Tree nuts", "새우": "Shrimp", "조개류": "Shellfish", "조개류(굴 포함)": "Shellfish (incl. oyster)",
    "오징어": "Squid", "게": "Crab", "고등어": "Mackerel", "토마토": "Tomato", "메밀": "Buckwheat", "복숭아": "Peach",
    "아황산류": "Sulfites", "호두": "Walnut", "잣": "Pine nut", "굴": "Oyster", "전복": "Abalone", "홍합": "Mussel",
  };

  const EN = window.RAMEN_EN || {};
  const missing = new Set();

  function fill(text, vars) {
    return vars ? text.replace(/\{(\w+)\}/g, (m, k) => (vars[k] == null ? "" : String(vars[k]))) : text;
  }
  function t(ko, vars) {
    if (!ko) return "";
    if (lang === "ko") return fill(ko, vars);
    const en = EN[ko];
    if (en == null) { missing.add(ko); return fill(ko, vars); }
    return fill(en, vars);
  }
  function tv(value) {
    if (lang === "ko" || value == null) return value == null ? "" : String(value);
    return VALUES[value] || EN[value] || String(value);
  }
  // 제품명은 원래 이름을 그대로 쓰되, 앞에 붙인 한글 제조사명과 "(100g당)" 표시만 영어로 바꾼다.
  function pname(name, brand) {
    let n = name == null ? "" : String(name);
    if (lang === "ko") return n;
    if (brand && /[가-힣]/.test(brand) && n.startsWith(brand + " ")) n = tv(brand) + n.slice(brand.length);
    else { const first = n.split(" ")[0]; if (/[가-힣]/.test(first) && VALUES[first] && n.length > first.length) n = VALUES[first] + n.slice(first.length); }
    return n.replace("(100g당)", "(per 100g)");
  }
  // 기기 지역 재감지 결과를 적용한다(사용자 선택으로 저장하지 않는다).
  function applyAuto(next) {
    lang = next === "ko" ? "ko" : "en";
    try { localStorage.removeItem(KEY); } catch (_) { /* 무시 */ }
    document.documentElement.lang = lang;
    applyTitle();
  }
  function setLang(next) {
    lang = next === "en" ? "en" : "ko";
    try { localStorage.setItem(KEY, lang); } catch (_) { /* 이번 실행에서만 유지 */ }
    document.documentElement.lang = lang;
    applyTitle();
  }
  function applyTitle() { document.title = lang === "ko" ? "식단스캔 · 식품 건강 분석" : "FoodScan · Food Health"; }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", applyTitle); else applyTitle();
  // 한국어 조사: 마지막 글자 받침에 맞춰 고른다(숫자 포함). 영어에서는 쓰지 않는다.
  function josa(word, a, b) {
    const ch = String(word || "").trim().slice(-1);
    if (/[0-9]/.test(ch)) return "2459".includes(ch) ? b : a === "으로" && "178".includes(ch) ? b : a;
    const code = ch.charCodeAt(0) - 0xac00;
    if (code < 0 || code > 11171) return a;
    const jong = code % 28;
    if (!jong) return b;
    if (a === "으로" && jong === 8) return b;
    return a;
  }

  window.I18N = {
    get lang() { return lang; },
    t, tv, pname, setLang, applyAuto, josa,
    locale: () => (lang === "ko" ? "ko-KR" : "en-US"),
    missing: () => [...missing],
  };
})();
