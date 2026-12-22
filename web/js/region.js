/* 기기 지역 감지 → 국가별 초기 설정.
   - navigator.languages / navigator.language / Intl 시간대를 조합해 국가 코드(KR·JP·US …)를 정한다.
   - 처음 한 번만 자동으로 정하고(ramen-region), 사용자가 바꾼 값(언어 버튼·국가 선택·찾기 필터)은 항상 우선한다.
   - 감지에 실패하거나 지원하지 않는 지역이면 ZZ(언어가 ko 면 KR)로 폴백한다. localStorage 가 막혀도 메모리로 동작한다.
   - 언어(ui)는 지역과 따로 정한다: 주 언어가 한국어면 KO, 영어면 EN, 그 밖의 언어는 KR 일 때만 KO. */
(function () {
  const KEY = "ramen-region";
  const LANG_KEY = "ramen-lang";
  // code: { ko: 데이터의 국가명, locale: 숫자 표기, na: 1일 나트륨 기준(mg; 성별별 가능) }
  const COUNTRIES = {
    KR: { ko: "한국", locale: "ko-KR", na: null },
    JP: { ko: "일본", locale: "ja-JP", na: { 남성: 2950, 여성: 2560 } },   // 식염 7.5g / 6.5g 목표량
    CN: { ko: "중국", locale: "zh-CN", na: null },
    TW: { ko: "대만", locale: "zh-TW", na: null },
    TH: { ko: "태국", locale: "th-TH", na: null },
    VN: { ko: "베트남", locale: "vi-VN", na: null },
    SG: { ko: "싱가포르", locale: "en-SG", na: null },
    MY: { ko: "말레이시아", locale: "ms-MY", na: null },
    ID: { ko: "인도네시아", locale: "id-ID", na: null },
    IN: { ko: "인도", locale: "en-IN", na: null },
    FR: { ko: "프랑스", locale: "fr-FR", na: null },
    DE: { ko: "독일", locale: "de-DE", na: null },
    GB: { ko: "영국", locale: "en-GB", na: null },
    US: { ko: "미국", locale: "en-US", na: 2300 },                        // 미국 식생활지침 상한
  };
  const FALLBACK = { ko: "", locale: "en-US", na: null };
  const LANG_REGION = { ko: "KR", ja: "JP", vi: "VN", th: "TH", id: "ID", in: "ID", ms: "MY", hi: "IN" };
  const TZ = {
    "Asia/Seoul": "KR", "Asia/Tokyo": "JP", "Asia/Taipei": "TW", "Asia/Ho_Chi_Minh": "VN", "Asia/Saigon": "VN",
    "Asia/Bangkok": "TH", "Asia/Kuala_Lumpur": "MY", "Asia/Kuching": "MY", "Asia/Singapore": "SG",
    "Asia/Jakarta": "ID", "Asia/Makassar": "ID", "Asia/Jayapura": "ID", "Asia/Pontianak": "ID",
    "Asia/Kolkata": "IN", "Asia/Calcutta": "IN", "Asia/Shanghai": "CN", "Asia/Chongqing": "CN", "Asia/Harbin": "CN", "Asia/Urumqi": "CN",
  };
  const US_TZ = /^(America\/(New_York|Chicago|Denver|Los_Angeles|Phoenix|Anchorage|Detroit|Boise|Indiana\/|Kentucky\/|Menominee|North_Dakota\/|Juneau|Adak)|Pacific\/Honolulu|US\/)/;

  let mem = null;   // localStorage 를 못 쓸 때의 임시 저장
  function readRaw(key) { try { return localStorage.getItem(key); } catch (_) { return null; } }
  function writeRaw(key, value) { try { localStorage.setItem(key, value); return true; } catch (_) { return false; } }
  function removeRaw(key) { try { localStorage.removeItem(key); } catch (_) { /* 무시 */ } }
  function load() {
    if (mem) return mem;
    try { const v = JSON.parse(readRaw(KEY)); return v && typeof v === "object" ? v : null; } catch (_) { return null; }
  }
  function save(rec) { mem = rec; writeRaw(KEY, JSON.stringify(rec)); }

  function tzCountry(tz) {
    if (!tz || typeof tz !== "string") return null;
    if (TZ[tz]) return TZ[tz];
    return US_TZ.test(tz) ? "US" : null;
  }
  function parseTag(tag) {
    const m = /^([a-z]{2,3})(?:[-_]([A-Za-z]{4}))?(?:[-_]([A-Za-z]{2}|\d{3}))?/i.exec(String(tag || "").trim());
    if (!m) return null;
    return { lang: m[1].toLowerCase(), script: m[2] ? m[2].toLowerCase() : "", region: m[3] ? m[3].toUpperCase() : "" };
  }

  // 순수 함수: 입력만으로 판별한다(시험하기 쉽다).
  function detect(input) {
    const nav = input || {};
    let langs = Array.isArray(nav.languages) ? nav.languages.slice() : [];
    if (nav.language) langs.push(nav.language);
    langs = langs.filter((x) => typeof x === "string" && x);
    const tags = langs.map(parseTag).filter(Boolean);
    const first = tags[0] || null;
    const tzC = tzCountry(nav.timeZone);
    let langC = null;
    for (const tg of tags) {
      if (tg.region && COUNTRIES[tg.region]) { langC = tg.region; break; }
      if (tg.lang === "zh") { langC = tg.script === "hant" ? "TW" : tg.script === "hans" ? "CN" : (tzC === "TW" ? "TW" : "CN"); break; }
      if (LANG_REGION[tg.lang] && !tg.region) { langC = LANG_REGION[tg.lang]; break; }
    }
    let code = null, source = "";
    if (first && first.lang === "en" && tzC) { code = tzC; source = "timezone"; }            // 영어 기기: 실제 있는 곳(시간대)을 따른다
    else if (langC) { code = langC; source = "language"; }
    else if (tzC) { code = tzC; source = "timezone"; }
    if (!code) { code = "ZZ"; source = "fallback"; }
    // 화면 언어
    const primary = first ? first.lang : "";
    const lang = primary === "ko" ? "ko" : primary === "en" ? "en" : code === "KR" ? "ko" : "en";
    return { code, lang, source, tz: typeof nav.timeZone === "string" ? nav.timeZone : "" };
  }

  function sniff() {
    let timeZone = "";
    try { timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch (_) { /* 알 수 없음 */ }
    let out;
    try { out = detect({ languages: navigator.languages ? Array.from(navigator.languages) : [], language: navigator.language, timeZone }); }
    catch (_) { out = { code: "ZZ", lang: "en", source: "fallback", tz: "" }; }
    return out;
  }

  function info(code) { return COUNTRIES[code] || FALLBACK; }
  // 저장된 기록(없으면 지금 감지한 값)
  function current() {
    const rec = load();
    if (rec && rec.code) return rec;
    const d = sniff();
    return { code: d.code, source: "auto", lang: d.lang, tz: d.tz, filter: null };
  }
  // 첫 실행에서만 감지해 저장한다. 이미 기록이 있으면 그대로 둔다.
  function init(fresh) {
    let rec = load();
    if (rec && rec.code) return rec;
    const d = sniff();
    // 이미 쓰던 기기(프로필·식단 기록이 있음)는 예전처럼 전체 보기를 유지한다.
    const used = !fresh && (readRaw("ramen-profile") != null || readRaw("ramen-meals") != null);
    rec = { code: d.code, source: "auto", lang: d.lang, tz: d.tz, filter: used ? "전체" : null, at: Date.now() };
    save(rec);
    return rec;
  }
  function initialLang() {
    const saved = readRaw(LANG_KEY);
    if (saved === "ko" || saved === "en") return saved;
    return current().lang === "ko" ? "ko" : "en";
  }
  function setCode(code) {   // 사용자가 국가를 직접 고름: 이후 자동 감지가 덮어쓰지 않는다
    if (!COUNTRIES[code]) return current();
    const rec = Object.assign({}, current(), { code, source: "manual", filter: null, at: Date.now() });
    save(rec);
    return rec;
  }
  function setFilter(value) {   // 찾기 탭 국가 필터를 직접 바꿈: 다음 실행에도 유지
    const rec = Object.assign({}, current(), { filter: value || "전체" });
    save(rec);
  }
  // [기기 지역으로 다시 맞추기]: 수동 언어 선택과 국가·필터 기록을 지우고 다시 감지한다.
  function redetect() {
    removeRaw(LANG_KEY);
    mem = null;
    removeRaw(KEY);
    return init(true);
  }
  const numLocale = () => { const l = info(current().code).locale; try { new Intl.NumberFormat(l); return l; } catch (_) { return "en-US"; } };
  const naFor = (sex) => { const n = info(current().code).na; if (n == null) return null; return typeof n === "number" ? n : (n[sex] || null); };
  const homeCountry = () => info(current().code).ko || "";
  const list = () => Object.keys(COUNTRIES).map((code) => ({ code, ko: COUNTRIES[code].ko }));

  window.RamenRegion = { detect, sniff, init, current, initialLang, setCode, setFilter, redetect, numLocale, naFor, homeCountry, list, info, KEY };
})();
