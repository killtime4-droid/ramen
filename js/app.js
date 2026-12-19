/* 휴대폰용 라면 건강 분석. 서버 없이 브라우저 안에서 모두 처리하고, 기록은 이 기기에만 남는다. */
const $ = (id) => document.getElementById(id);
const E = window.RamenEngine;
const A = window.RamenAgent;
const I = window.I18N;
const t = I.t;
const tv = I.tv;
const STORE = {
  profile: "ramen-profile",
  meals: "ramen-meals",
  custom: "ramen-custom",
  barcodes: "ramen-barcodes",
  learn: "ramen-ocr-learn",
  aiCache: "ramen-ai-cache",   // { "bc:바코드" | "img:해시": 제품명 } AI 로 한 번 분석한 것은 다시 부르지 않는다
  aiUse: "ramen-ai-use",       // { day, count } 이 휴대폰의 하루 AI 호출 수
};
// 앱 버전: version.json 과 다르면 묵은 캐시를 버리고 새로 받는다. 배포할 때 version.json·sw.js 와 같이 올린다.
const APP_VERSION = "2026.12.19-i18n1";
const CFG = window.RAMEN_CONFIG || {};
// 예전 버전이 남긴 개인 API 키는 지운다. 이제 키는 서버(Worker)에만 있다.
try { localStorage.removeItem("ramen-gemini-key"); localStorage.removeItem("ramen-gemini-on"); } catch (_) {}
const MEAL_NAMES = ["아침", "점심", "저녁", "간식", "야식"];

const state = {
  base: null,            // data/ramen.json
  items: [],             // 기본 + 내가 등록한 라면
  countries: [],
  profile: loadJSON(STORE.profile, null) || defaultProfile(),
  query: "",
  country: "전체",
  form: "전체",
  hideAllergy: false,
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
function saveJSON(key, value) { localStorage.setItem(key, JSON.stringify(value)); }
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
  return true;
}
function findItem(name) { return state.items.find((item) => item.name === name) || null; }

/* ---------- 이상치 검증 ----------
   - 1개 열량 100~1200kcal, 나트륨 100~4500mg 밖이면 '확인 필요'.
   - 수동검증이 아닌 항목이 '1개' 무게인데 열량이 g당 3.2kcal 미만이면(건면 기준 4~5.5) 100g 값이 들어온 것으로 보고
     무게/100 배로 환산한 뒤 '100g 환산' 표시. 생면·우동·냉면처럼 원래 묽은 면은 제외. */
const RANGE = { kcal: [100, 1200], na: [100, 4500] };
const NUTRI_KEYS = ["kcal", "na", "carbo", "sugar", "fat", "sat_fat", "trans", "chol", "pro", "fiber"];
function rangeIssues(values) {
  const out = [];
  for (const [key, [lo, hi]] of Object.entries(RANGE)) {
    const v = values[key];
    if (v == null || v === "") continue;
    if (Number(v) < lo || Number(v) > hi) out.push(t("{label} {v} (정상 {lo}~{hi})", { label: key === "kcal" ? t("열량") : t("나트륨"), v: Math.round(v), lo, hi }));
  }
  return out;
}
function auditItem(raw) {
  const item = Object.assign({}, raw);
  const reasons = [];
  let converted = false;
  const verified = !item.source && !item.custom;
  const per100 = /\(100g당\)\s*$/.test(item.name);
  const wet = /우동|생면|냉면|숙면|쌀국수|면사리|볶음|야끼|udon|fresh|chilled|soba|wok|yakisoba|焼そば|cooked|ready/i.test(item.name);
  // 100g당 건면 값(300~550kcal)이 1개 무게(110g 이상)에 그대로 들어온 경우만 환산한다.
  if (!verified && !per100 && !wet && item.weight >= 110 && item.kcal >= 300 && item.kcal <= 550 && item.kcal / item.weight < 3.2) {
    const k = item.weight / 100;
    for (const key of NUTRI_KEYS) if (item[key] != null) item[key] = key === "kcal" || key === "na" || key === "chol" ? Math.round(item[key] * k) : Math.round(item[key] * k * 10) / 10;
    converted = true;
  }
  reasons.push(...rangeIssues(item));
  // 스프를 뺀 면만의 값이거나 조리 후 100g 값일 때 흔한 패턴: 즉석면은 보통 100g당 나트륨 800mg 이상.
  if (!verified && item.na != null && item.weight && item.na / item.weight * 100 < 400 && !reasons.length) reasons.push(t("나트륨이 낮음(100g당 {n}mg · 스프 제외 값 의심)", { n: Math.round(item.na / item.weight * 100) }));
  if (item.kcal == null) reasons.push(t("열량 정보 없음"));
  if (item.na == null) reasons.push(t("나트륨 정보 없음"));
  Object.defineProperty(item, "_audit", { value: { converted, check: reasons.length > 0, reasons }, enumerable: false });
  return item;
}

function rebuildItems() {
  const custom = loadJSON(STORE.custom, []);
  const names = new Set(custom.map((item) => item.name));
  state.items = [...state.base.items.filter((item) => !names.has(item.name)), ...custom].map(auditItem);
  const order = state.base.countries;
  state.items.sort((a, b) => {
    const ca = order.indexOf(a.country) < 0 ? 99 : order.indexOf(a.country);
    const cb = order.indexOf(b.country) < 0 ? 99 : order.indexOf(b.country);
    return ca - cb || a.name.localeCompare(b.name, "ko");
  });
  const present = new Set(state.items.map((item) => item.country));
  state.countries = order.filter((country) => present.has(country));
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
  return (item.allergy || []).filter((name) => mine.has(name));
}

/* ---------- 탭 · 머리 ---------- */
function renderNav() {
  const tabs = [["list", "찾기", "list"], ["camera", "스캔", "scan"], ["diary", "식단", "diary"], ["settings", "기준", "user"]];
  const current = state.view === "detail" ? "list" : state.view;
  $("tabbar").innerHTML = tabs.map(([id, label, name]) => `
    <button class="${current === id ? "on" : ""}" data-tab="${id}">${A.icon(name)}${t(label)}</button>`).join("");
  $("tabbar").querySelectorAll("button").forEach((button) => {
    button.onclick = () => { state.view = button.dataset.tab; render(); };
  });
}

/* 라이트(기본) ↔ 다크. index.html 이 첫 그리기 전에 저장값을 적용한다. */
const THEME_KEY = "ramen-theme";
function themeButton() {
  const dark = document.documentElement.dataset.theme === "dark";
  const label = dark ? t("라이트 모드") : t("다크 모드");
  const next = I.lang === "ko" ? "English" : "한국어";
  return `<button class="theme-btn lang-btn" id="lang" aria-label="${next}" title="${next}">${I.lang === "ko" ? "KO" : "EN"}</button>`
    + `<button class="theme-btn" id="theme" aria-label="${label}" title="${label}">${A.icon(dark ? "sun" : "moon")}</button>`;
}
function bindTopButtons() {
  $("theme").onclick = toggleTheme;
  $("lang").onclick = toggleLang;
}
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
  if (meta) meta.content = next === "dark" ? "#14161a" : "#f6f7f9";
  renderTop();
}

function renderTop() {
  if (state.view === "detail" && state.report) {
    $("top").innerHTML = `
      <div class="brand">
        <button class="back" id="back">${A.icon("back")}${t("목록")}</button>
        <span class="top-right"><span class="badge">${esc(tv(state.report.country))} · ${esc(tv(state.report.form))}</span>${themeButton()}</span>
      </div>`;
    $("back").onclick = () => { state.view = "list"; render(); };
    bindTopButtons();
    return;
  }
  const p = state.profile;
  const ref = E.adjustedRef(p.sex, p.age, p.condition);
  const titles = { list: t("라면"), camera: t("스캔"), diary: t("식단"), settings: t("내 기준") };
  const badge = state.view === "camera"
    ? `<span class="badge ok">${t("API 0원")}</span>`
    : `<span class="badge">${esc(tv(p.sex))} · ${esc(tv(p.age.split(" ")[0]))}${p.condition !== "없음" ? ` · ${esc(tv(p.condition))}` : ""} · Na ${ref.na.toLocaleString("ko-KR")}</span>`;
  $("top").innerHTML = `<div class="brand"><h1>${titles[state.view] || titles.list}</h1><span class="top-right">${badge}${themeButton()}</span></div>`;
  bindTopButtons();
}

/* ---------- 목록: 조회 도구형 ---------- */
const SORTS = [["na", "나트륨 낮은순"], ["kcal", "열량 낮은순"], ["name", "이름순"]];  // 라벨은 t() 로 표시

function filteredItems() {
  const q = state.query.trim().toLowerCase();
  const mine = new Set(state.profile.allergies || []);
  const list = state.items.filter((item) => {
    if (state.country !== "전체" && item.country !== state.country) return false;
    if (state.form !== "전체" && item.form !== state.form) return false;
    if (q && !`${item.name} ${item.brand} ${item.barcode || ""}`.toLowerCase().includes(q)) return false;
    if (state.hideAllergy && (item.allergy || []).some((name) => mine.has(name))) return false;
    return true;
  });
  // 값이 없는(null) 제품은 숫자 정렬에서 맨 뒤로 보낸다.
  const key = state.sort || "na";
  if (key === "name") list.sort((a, b) => a.name.localeCompare(b.name, "ko"));
  else {
    const bad = (item) => (item[key] == null ? 2 : item._audit && item._audit.check ? 1 : 0);  // 확인 필요·빈 값은 뒤로
    list.sort((a, b) => bad(a) - bad(b) || (a[key] || 0) - (b[key] || 0) || a.name.localeCompare(b.name, "ko"));
  }
  return list;
}

// 출처 배지: 이 숫자를 얼마나 믿어도 되는지
function srcBadge(item) {
  if (item.source === "ai") return `<span class="src ai">${t("AI 분석")}</span>`;
  if (item.custom) return `<span class="src mine">${t("내 DB")}</span>`;
  if (item.source === "off") return `<span class="src off">OFF</span>`;
  if (item.source === "mfds") return `<span class="src mfds">${t("식약처")}</span>`;
  return `<span class="src manual">${t("수동검증")}</span>`;
}

function auditBadges(item) {
  const a = item._audit || {};
  return `${a.converted ? `<span class="chk">${t("100g 환산")}</span>` : ""}${a.check ? `<span class="chk" title="${esc(a.reasons.join(" · "))}">${t("확인 필요")}</span>` : ""}`;
}

function productRow(item) {
  const limit = state.refNa || 2000;
  const pct = item.na == null ? null : Math.round((item.na / limit) * 100);
  const lv = pct == null ? "na" : pct > 100 ? "bad" : pct > 60 ? "warn" : "ok";
  const allergy = hitsAllergy(item);
  const weight = item.weight ? `${Math.round(item.weight)}g` : "";
  return `
    <button class="rowi" data-name="${esc(item.name)}">
      <span class="nm">
        <b>${esc(I.pname(item.name.replace(/\s*\((?:[\d.]+g|100g당)\)\s*$/, ""), item.brand))}</b>
        <span class="sub2">${srcBadge(item)}${auditBadges(item)}<span>${esc(tv(item.brand || "-"))}${weight ? ` · ${weight}` : ""} · <span class="ctry">${esc(tv(item.country))}</span>${item.form === "컵라면" ? ` · ${t("컵")}` : ""}</span>${allergy.length ? `<span class="flag">${esc(allergy.map(tv).join(","))}</span>` : ""}</span>
      </span>
      <span class="num">${item.kcal == null ? "-" : Math.round(item.kcal)}<small>kcal</small></span>
      <span class="num">${item.na == null ? "-" : Math.round(item.na).toLocaleString("ko-KR")}<small>mg</small></span>
      <span class="pct ${lv}">${pct == null ? "-" : `${pct}%`}</span>
      <span class="mini"><i class="${lv}" style="width:${pct == null ? 0 : Math.min(100, pct)}%"></i></span>
    </button>`;
}

function renderList() {
  const p = state.profile;
  state.refNa = E.adjustedRef(p.sex, p.age, p.condition).na;
  $("main").innerHTML = `
    <div class="lookup">
      <input class="search" id="q" placeholder="${t("제품명 · 제조사 · 바코드")}" value="${esc(state.query)}" enterkeyhint="search">
      <div class="filterbar" id="filters">
        <select id="f-country" aria-label="${t("국가")}">${["전체", ...state.countries].map((c) => `<option value="${esc(c)}" ${state.country === c ? "selected" : ""}>${c === "전체" ? t("전체 국가") : esc(tv(c))}</option>`).join("")}</select>
        <select id="f-form" aria-label="${t("종류")}">${[["전체", "봉지·컵"], ["봉지라면", "봉지"], ["컵라면", "컵"]].map(([v, l]) => `<option value="${v}" ${state.form === v ? "selected" : ""}>${t(l)}</option>`).join("")}</select>
        <select id="f-sort" aria-label="${t("정렬")}">${SORTS.map(([v, l]) => `<option value="${v}" ${(state.sort || "na") === v ? "selected" : ""}>${t(l)}</option>`).join("")}</select>
      </div>
      <div id="results"></div>
    </div>`;
  // 검색창은 다시 만들지 않는다. 다시 만들면 한글 조합이 끊긴다.
  $("q").addEventListener("input", (event) => { state.query = event.target.value; renderResults(); });
  $("f-country").onchange = (event) => { state.country = event.target.value; renderResults(); };
  $("f-form").onchange = (event) => { state.form = event.target.value; renderResults(); };
  $("f-sort").onchange = (event) => { state.sort = event.target.value; renderResults(); };
  renderResults();
}

// 수천 개도 가볍게: 60개씩 그리고 '더 보기'로 이어 붙인다. 필터·검색이 바뀌면 처음부터.
const PAGE = 60;
function renderResults(more) {
  const items = filteredItems();
  const key = `${state.query}|${state.country}|${state.form}|${state.hideAllergy}|${state.sort}`;
  if (!more || state.listKey !== key) { state.listKey = key; state.listShown = PAGE; }
  else state.listShown += PAGE;
  const shown = items.slice(0, state.listShown);
  const withNa = items.filter((item) => item.na != null);
  const avgNa = withNa.length ? Math.round(withNa.reduce((s, item) => s + item.na, 0) / withNa.length) : 0;
  const checks = items.filter((item) => item._audit && item._audit.check).length;
  const hasAllergy = (state.profile.allergies || []).length;
  $("results").innerHTML = `
    <div class="summary">
      <span>${t("<b>{n}</b>개", { n: items.length.toLocaleString("ko-KR") })}</span>
      <span>${t("평균 Na <b>{n}</b>mg", { n: avgNa.toLocaleString("ko-KR") })}</span>
      ${checks ? `<span>${t("확인 필요")} <b>${checks}</b></span>` : ""}
      ${hasAllergy ? `<button class="tog r ${state.hideAllergy ? "on" : ""}" id="hide-allergy" style="height:22px;padding:0 7px;border:1px solid var(--line);border-radius:5px;background:transparent;font-size:11px;color:inherit">${t("알레르기 제외")}</button>` : `<span class="r">${t("기준 {n}mg", { n: state.refNa.toLocaleString("ko-KR") })}</span>`}
    </div>
    <div class="colhead"><span>${t("제품")}</span><span>${t("열량")}</span><span>${t("나트륨")}</span><span>${t("1일")}</span></div>
    <div class="rows">${shown.map(productRow).join("") || `<div class="empty">${t("조건에 맞는 제품 없음")}</div>`}</div>
    ${items.length > shown.length ? `<button class="ghost block" id="more" style="margin-top:10px">${t("더 보기 · {n}", { n: (items.length - shown.length).toLocaleString("ko-KR") })}</button>` : ""}`;
  $("results").querySelectorAll(".rowi").forEach((button) => {
    button.onclick = () => openProduct(button.dataset.name);
  });
  if ($("more")) $("more").onclick = () => renderResults(true);
  if ($("hide-allergy")) $("hide-allergy").onclick = () => { state.hideAllergy = !state.hideAllergy; renderResults(); };
}
/* ---------- 상세 분석 ---------- */
function metric(label, value, unit, percent, level) {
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
  return { profile: p, ref: E.adjustedRef(p.sex, p.age, p.condition), mine: new Set(p.allergies || []) };
}

function openProduct(name, note) {
  const item = findItem(name);
  if (!item) {
    toast(t("목록에 없는 라면입니다."));
    return;
  }
  const p = state.profile;
  state.photoNote = note || null;
  state.report = E.analyze(item, p.portion, p.sex, p.age, p.condition, (note && note.spiciness) || "");
  state.view = "detail";
  render();
  $("main").scrollTop = 0;
}

// 데이터에 저장된 출처 메모(한국어)를 영어 화면에서 읽을 수 있게 바꾼다. 못 바꾸는 설명문은 출처 이름만 보여 준다.
function noteText(note, item) {
  if (I.lang === "ko" || !note) return note || "";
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
  return src === "off" ? "Open Food Facts" : src === "mfds" ? "MFDS" : src === "ai" ? t("AI 서버리스 보조") : src ? t("직접 입력") : t("수동 검증 자료");
}

/* ---------- 제품 이미지 ---------- */
// OFF 이미지 URL → 내가 만든 썸네일(IndexedDB) → 봉지/컵 단색 플레이스홀더 순서.
function productFigure(src, report) {
  const form = src.form || report.form || "봉지라면";
  return `<figure class="pimg" id="pimg" data-form="${esc(form)}">
      <div class="pimg-ph">${window.RamenThumbs.placeholder(form)}<span>${esc(tv(form))}</span></div>
      ${src.image && /^https:\/\//.test(src.image) ? `<img alt="${esc(src.name || "")}" referrerpolicy="no-referrer" decoding="async" src="${esc(src.image)}">` : ""}
    </figure>`;
}
function bindProductFigure(src) {
  const fig = $("pimg");
  if (!fig) return;
  const show = (img) => {
    img.onload = () => fig.classList.add("loaded");
    img.onerror = () => { img.remove(); fig.classList.remove("loaded"); if (src.thumb && !img.dataset.local) loadThumb(); };
    if (img.complete && img.naturalWidth) fig.classList.add("loaded");
  };
  const loadThumb = () => window.RamenThumbs.get(src.name).then((url) => {
    if (!url || $("pimg") !== fig) return;
    const img = document.createElement("img");
    img.alt = src.name;
    img.dataset.local = "1";
    show(img);
    img.src = url;
    fig.appendChild(img);
  });
  const remote = fig.querySelector("img");
  if (remote) show(remote);
  else if (src.thumb) loadThumb();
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
  diagLog(r.via === "ai" ? t("썸네일: AI 스튜디오 이미지 저장") : t("썸네일: 기기에서 크롭·보정 저장{e}", { e: r.error ? ` (${r.error})` : "" }));
  toast(r.via === "ai" ? t("제품 썸네일 저장 · AI") : t("제품 썸네일 저장 · 기기 보정"));
  if (state.view === "detail" && state.report && state.report.name === name) {
    const fig = $("pimg");
    if (fig && !fig.classList.contains("loaded")) bindProductFigure(findItem(name) || { name, thumb: true });
  }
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
  const brief = noNa
    ? [{ level: "warn", text: t("나트륨 정보 없음 · 포장 영양성분표를 찍어 보완하면 분석됩니다.") }]
      .concat(A.allergyHits(report.allergy, ctx.mine).length ? [{ level: "bad", text: t("알레르기 주의: {list} 포함.", { list: A.allergyHits(report.allergy, ctx.mine).map(tv).join(", ") }) }] : [])
    : A.briefDetail(report, Object.assign(ctx, { todayNa: baseNa, todayKcal: baseKcal }));
  const sim = noNa ? null : A.simulate(report, { ref: ctx.ref, todayNa: baseNa });
  const allergyHit = A.allergyHits(report.allergy, ctx.mine);
  const source = note && note.created ? t("새로 저장") : note && note.barcode ? t("바코드 {code}", { code: note.barcode }) : "";
  $("main").innerHTML = `
    <article class="card">
      ${productFigure(src, report)}
      <h2>${esc(I.pname(report.name, report.brand))}</h2>
      <div class="meta">
        <span class="pill">${esc(report.brand ? tv(report.brand) : tv(report.country))}</span>
        <span class="pill">${esc(tv(report.cook))}</span>
        <span class="pill">${esc(tv(report.spiciness))}</span>
        ${source ? `<span class="badge ok">${esc(source)}</span>` : ""}
        ${logged ? `<span class="badge ok">${esc(t("{meal} 기록됨", { meal: tv(logged.category) }))}</span>` : ""}
        ${srcBadge(src)}${auditBadges(src)}
      </div>
      ${src._audit && src._audit.check ? `<div class="warnbox" style="margin:8px 0 0">${t("확인 필요")} · ${esc(src._audit.reasons.join(" · "))}</div>` : ""}
      ${src._audit && src._audit.converted ? `<div class="tip" style="margin:8px 0 0">${t("100g 기준 값으로 보여 {w}g 1개 기준으로 환산했습니다.", { w: Math.round(src.weight) })}</div>` : ""}
      ${allergyHit.length ? `<div class="alert-bad">${A.icon("alert")}${t("알레르기 충돌")} · ${esc(allergyHit.map(tv).join(", "))}</div>` : ""}
      <div class="hero">
        <div class="ring" style="--p:${noNa ? 0 : Math.min(na, 100)};--c:${color}">
          <span><strong>${noNa ? "?" : `${na}%`}</strong><em>NA</em></span>
        </div>
        <div>
          <div class="big">${noNa ? t("정보 없음") : `${report.values.na.toLocaleString("ko-KR")}<small>mg</small>`}</div>
          <p class="sub">${t("기준 {n}mg", { n: report.profile.na_limit.toLocaleString("ko-KR") })} · ${esc(report.grams)}g · x${report.portion.toFixed(1)}</p>
          ${baseNa ? `<p class="sub">${t("오늘 누적 {n}mg", { n: Math.round(baseNa).toLocaleString("ko-KR") })}${logged ? ` ${t("(이 기록 제외)")}` : ""}</p>` : ""}
        </div>
      </div>
    </article>
    ${A.render(brief, t("에이전트 브리핑"))}
    ${sim ? A.renderSim(sim) : ""}
    <label class="field" id="portion-label">${t("섭취량")} · x${Number(p.portion).toFixed(1)}</label>
    <input class="range" id="portion" type="range" min="0.3" max="1.5" step="0.1" value="${p.portion}">
    <div class="metrics">
      ${noKcal ? metric("열량", "-", "kcal", "", t("정보 없음")) : metric("열량", report.values.kcal, "kcal", report.percents.kcal, report.levels.kcal)}
      ${metric("탄수화물", report.values.carbo, "g", report.percents.carbo, report.levels.carbo)}
      ${metric("포화지방", report.values.sat_fat, "g", report.percents.sat_fat, report.levels.sat_fat)}
      ${metric("당류", report.values.sugar, "g", report.percents.sugar, report.levels.sugar)}
    </div>
    <h3>${t("열량 구성")}</h3>
    <div class="card">
      <div class="stack">${report.macros.map((item) => `<i style="width:${(item.kcal / total) * 100}%"></i>`).join("")}</div>
      <div class="legend">${report.macros.map((item) => `<span>${esc(t(item.name))} ${item.kcal}</span>`).join("")}</div>
    </div>
    <h3>${t("만성질환")}</h3>
    ${report.diseases.map((group) => `
      <section class="card">
        <b>${esc(t(group.title))}</b>
        ${group.rows.map((row) => `
          <div class="row">
            <div class="top"><span>${esc(t(row.label))} ${esc(row.amount)}${esc(row.unit)}</span><b class="${levelClass(row.level)}">${esc(row.text ? t(row.text) : `${tv(row.level)} ${row.percent}%`)}</b></div>
            <div class="bar"><i class="${levelClass(row.level)}" style="width:${Math.min(row.percent, 100)}%;background:currentColor"></i></div>
            <div class="desc">${esc(t(row.desc))}</div>
          </div>`).join("")}
        ${group.warnings.map((text) => `<div class="warnbox">${esc(t(text))}</div>`).join("")}
      </section>`).join("")}
    <h3>${t("원재료")}</h3>
    <div class="card">
      <div class="kv"><span>${t("알레르기")}</span><b>${esc((report.allergy || []).map(tv).join(", ") || "-")}</b></div>
      <div class="kv"><span>${t("원재료")}</span><b style="text-align:right;font-weight:500;max-width:70%">${esc(report.ingredients || "-")}</b></div>
      ${report.note ? `<div class="kv"><span>${t("출처")}</span><b style="text-align:right;font-weight:500;max-width:70%">${esc(noteText(report.note, src))}</b></div>` : ""}
    </div>
    <h3>${t("조리")}</h3>
    ${report.tips.map((tip) => `<div class="tip ${tip.level === "warn" ? "warn" : ""}">${esc(tip.text)}</div>`).join("")}
    <h3>${t("기록")}</h3>
    <div class="chips meals" id="meals">
      ${MEAL_NAMES.map((name) => `<button class="choice ${p.meal === name ? "on" : ""}" data-meal="${name}">${tv(name)}</button>`).join("")}
    </div>
    <div class="actions" style="margin-top:6px">
      <button class="primary" id="save-meal">${A.icon("check")}${t("먹음")}</button>
      <button class="ghost" id="share">${A.icon("share")}${t("공유")}</button>
    </div>
    <p class="sub" style="margin-top:14px">${t("참고용 정보 · 질환이 있으면 의료진 안내가 우선입니다.")}</p>`;
  $("portion").oninput = (event) => {
    state.profile.portion = Number(event.target.value);
    saveProfile();
    $("portion-label").textContent = `${t("섭취량")} · x${state.profile.portion.toFixed(1)}`;
  };
  $("portion").onchange = () => {
    const top = $("main").scrollTop;
    openProduct(report.name, state.photoNote);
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
  $("save-meal").onclick = () => {
    const saved = saveAnalyzedMeal(report, state.profile.meal);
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
function saveAnalyzedMeal(report, meal) {
  const v = report.values;
  const pc = report.percents;
  const list = meals();
  const entry = {
    id: Date.now(),
    title: `[${meal}] 식단 기록: ${report.name} (x${report.portion.toFixed(1)}배)`,
    item: report.name,
    allergy: report.allergy || [],
    category: meal,
    date: todayStr(),
    time: nowTime(),
    status: "완료",
    description: [
      "[섭취 영양 정보]",
      `- 열량: ${v.kcal} kcal (일일 권장량의 ${pc.kcal}%)`,
      `- 나트륨: ${v.na} mg (일일 권장량의 ${pc.na}%)`,
      `- 포화지방: ${v.sat_fat} g (일일 권장량의 ${pc.sat_fat}%)`,
      `- 탄수화물: ${v.carbo} g (일일 권장량의 ${pc.carbo}%)`,
      `- 단백질: ${v.pro} g`,
    ].join("\n"),
    kcal: v.kcal,
    na: v.na,
  };
  list.push(entry);
  saveMeals(list);
  return entry;
}

function nutrientFrom(desc, keyword, unit) {
  const found = new RegExp(`${keyword}:\\s*([0-9.,]+)\\s*${unit}`).exec(desc || "");
  return found ? Number(found[1].replace(/,/g, "")) || 0 : 0;
}

function mealCard(meal) {
  const name = A.itemNameOf(meal) || String(meal.title || "").replace(/^\[[^\]]+\]\s*/, "");
  const done = meal.status === "완료";
  const item = findItem(name);
  const hit = A.allergyHits(meal.allergy || (item && item.allergy) || [], new Set(state.profile.allergies || []));
  return `
    <article class="card meal">
      <div>
        <div class="t">${esc(I.pname(name, (findItem(name) || {}).brand))}${hit.length ? ` <span class="badge bad">${esc(hit.map(tv).join(", "))}</span>` : ""}</div>
        <div class="m">${esc(meal.time)} · ${esc(tv(meal.category || ""))}${meal.kcal || meal.na ? ` · ${Math.round(meal.kcal)} kcal · Na ${Math.round(meal.na).toLocaleString("ko-KR")}mg` : ""}</div>
      </div>
      <div class="ops">
        <span class="badge ${done ? "ok" : ""}">${done ? t("먹음") : t("대기")}</span>
        <button class="icon-btn" data-status="${meal.id}" aria-label="${done ? t("대기로") : t("먹음")}">${A.icon(done ? "undo" : "check")}</button>
        <button class="icon-btn danger" data-del="${meal.id}" aria-label="${t("삭제")}">${A.icon("trash")}</button>
      </div>
    </article>`;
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
      <div class="stat-row">
        <div><div class="k">NA mg</div><div class="v ${cls(naPct)}">${Math.round(na).toLocaleString("ko-KR")}</div></div>
        <div><div class="k">NA %</div><div class="v ${cls(naPct)}">${naPct}</div></div>
        <div><div class="k">KCAL</div><div class="v ${cls(kcalPct)}">${Math.round(kcal).toLocaleString("ko-KR")}</div></div>
        <div><div class="k">${t("끼니")}</div><div class="v">${done.length}<small class="sub">/${shown.length}</small></div></div>
      </div>
      <div class="bar" style="margin:0 0 10px"><i class="${naPct > 100 ? "over" : naPct > 80 ? "hot" : ""}" style="width:${Math.min(100, naPct)}%"></i></div>
      ${A.render(brief, t("에이전트 브리핑"))}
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
      if (meal) meal.status = meal.status === "완료" ? "대기중" : "완료";
      saveMeals(all);
      renderDiary();
    };
  });
  $("main").querySelectorAll("[data-del]").forEach((button) => {
    button.onclick = () => {
      if (!confirm(t("이 식단 기록을 지울까요?"))) return;
      saveMeals(meals().filter((m) => String(m.id) !== button.dataset.del));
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
const PIPE_STEPS = [["local", "로컬 DB"], ["off", "Open Food Facts"], ["ocr", "온디바이스 OCR"], ["ai", "AI 서버리스 보조"]];
state.pipe = { local: "", off: "", ocr: "", ai: "", note: "대기" };

function pipeHtml() {
  return PIPE_STEPS.map(([key, label]) => `<span class="st ${state.pipe[key] || ""}">${t(label)}</span>`).join(`<span class="sep">›</span>`)
    + `<span class="msg">${esc(t(state.pipe.note || ""))}</span>`;
}

function setPipe(update, reset) {
  if (reset) state.pipe = { local: "", off: "", ocr: "", ai: "", note: "" };
  Object.assign(state.pipe, update);
  if ($("pipe")) $("pipe").innerHTML = pipeHtml();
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
  state.photoFor = null;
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
  setPipe({ note: "스캔 중" }, true);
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
    if (code) {
      stopCamera();
      handleBarcode(code);
    }
  } finally {
    cam.busy = false;
  }
}

/* 바코드 순서: 이 휴대폰 DB → Open Food Facts(무료) → 성분표 사진 OCR(무료, 기기 안) → AI 서버리스 보조(없는 것만) */
async function handleBarcode(code) {
  const name = barcodeLinks()[code];
  diagLog(t("바코드 {code} 판독", { code }));
  diagLog(name && findItem(name) ? t("1순위 로컬 DB: 있음 → {name}", { name }) : t("1순위 로컬 DB: 미등록"));
  setPipe({ local: name && findItem(name) ? "ok" : "miss", off: name && findItem(name) ? "" : "run", note: code }, true);
  if (name && findItem(name)) {
    if (navigator.vibrate) navigator.vibrate(60);
    openProduct(name, { source: "barcode", barcode: code });
    return;
  }
  if (navigator.vibrate) navigator.vibrate(30);
  state.view = "camera";
  state.review = null;
  state.linking = null;
  state.cameraMsg = "";
  render();
  let off = null;
  let note = "";
  try {
    off = await window.RamenSources.lookupOFF(code);
    if (!off.found) note = t("Open Food Facts 미등록");
    setPipe({ off: off.found && off.hasNumbers ? "ok" : "miss", note: off.found && off.hasNumbers ? code : `${code} · ${t("성분표 촬영 필요")}` });
    diagLog(!off.found ? t("2순위 Open Food Facts: 없음 → 3순위 성분표 사진으로")
      : off.hasNumbers ? t("2순위 Open Food Facts: 찾음 ({basis})", { basis: off.basis })
      : t("2순위 Open Food Facts: 제품만 있고 영양성분 없음 → 3순위 성분표 사진으로"));
  } catch (error) {
    note = t("오프라인 · Open Food Facts 조회 실패");
    setPipe({ off: "fail", note: `${code} · ${t("오프라인")}` });
    diagLog(t("2순위 Open Food Facts: 연결 실패 ({e})", { e: error.message || error.name }));
  }
  if (state.view !== "camera") return;
  if (off && off.found && off.hasNumbers) {
    openReview(off.draft, { source: "off", barcode: code, basis: off.basis });
    return;
  }
  if (off && off.found) note = `Open Food Facts: ${off.draft.name || t("이름 없음")} · ${t("영양성분 없음")}`;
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
      spiciness: "보통맛", note: t("AI 서버리스 보조 · 자동 저장 {d} · {b}", { d: todayStr(), b: result.basis || t("1개 전체") }),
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
  rebuildItems();
  // 브라우저가 공간이 모자랄 때 지우지 않도록 영구 저장을 부탁한다.
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
}

// 사진: 바코드가 보이면 바코드 순서를 먼저, 그래도 숫자가 없으면 기기 안 OCR로 성분표를 읽는다.
async function analyzePhoto(blob) {
  if (!blob) return;
  const pendingBarcode = state.photoFor;
  state.photoFor = null;
  state.linking = null;
  state.review = null;
  state.view = "camera";
  state.cameraMsg = "";
  if (!pendingBarcode) setPipe({ local: "run", note: "사진 판독" }, true);
  render();
  let img;
  try {
    img = await loadImage(blob);
  } catch (error) {
    setCamMsg(error.message);
    return;
  }
  const photoInfo = {};
  const code = (pendingBarcode && pendingBarcode.barcode) || window.RamenBarcode.readFrom(img, 1400, null, photoInfo) || "";
  if (!pendingBarcode) {
    photoInfo.area = "사진";
    diag.last = photoInfo;
    diagLog(`${t("사진 바코드")}: ${t(photoInfo.reason || "판독 안 함")}`);
    if (photoInfo.passes) diagLog(`${t("바코드 전처리")}: ${window.RamenEnhance.summary(photoInfo.passes)}`);
  }
  const cached = aiCacheGet(aiKeys(code, img));
  if (cached && !(code && barcodeLinks()[code])) {
    setPipe({ local: "ok", ai: "ok", note: "AI 캐시" });
    diagLog(t("AI 캐시: {name} (API 호출 없음)", { name: cached }));
    openProduct(cached, { source: "barcode", barcode: code });
    return;
  }
  const linked = code && barcodeLinks()[code];
  if (linked && findItem(linked)) {
    setPipe({ local: "ok", note: code });
    openProduct(linked, { source: "barcode", barcode: code });
    return;
  }
  let base = (pendingBarcode && pendingBarcode.draft) || null;
  if (!pendingBarcode) setPipe({ local: "miss", off: code ? "run" : "", note: code || "바코드 없음" });
  if (code && !pendingBarcode) {
    try {
      const off = await window.RamenSources.lookupOFF(code);
      setPipe({ off: off.found && off.hasNumbers ? "ok" : "miss" });
      if (off.found && off.hasNumbers) {
        openReview(off.draft, { source: "off", barcode: code, basis: off.basis, img });
        return;
      }
      if (off.found) base = off.draft;
    } catch (error) {
      setPipe({ off: "fail" }); // 인터넷이 없으면 OCR로 넘어간다
    }
  }
  setPipe({ ocr: "run", note: "글자 인식" });
  let parsed = null;
  let ocrText = "";
  let ocrError = "";
  let ocrPasses = [];
  try {
    const learned = loadJSON(STORE.learn, null);
    // 숫자를 5개 이상 읽으면 충분, 아니면 CLAHE → 이진화 보정본으로 최대 3회 다시 읽는다.
    const ocr = await window.RamenSources.recognize(img, (msg) => setPipe({ note: msg }), {
      score: (text) => window.RamenSources.parseNutrition(text, learned).found,
      enough: 5,
    });
    ocrText = ocr.text;
    ocrPasses = ocr.passes;
    diagLog(`${t("OCR 전처리")}: ${ocr.passes.map((x) => `${t(x.label)} ${x.score}`).join(" → ")} · ${Math.round(ocr.passes.reduce((s, x) => s + x.ms, 0))}ms · ${t("{v} 채택", { v: t(ocr.used) })}`);
    parsed = window.RamenSources.parseNutrition(ocrText, learned);
    if (parsed.applied.length) diagLog(`${t("학습 보정 적용")}: ${parsed.applied.join(", ")}`);
    setPipe({ ocr: parsed.found >= 2 ? "ok" : "miss", note: t("숫자 {n}개", { n: parsed.found }) + (parsed.applied.length ? ` · ${t("보정 {n}", { n: parsed.applied.length })}` : "") });
    const got = Object.entries(parsed.nutrition).filter(([, v]) => v != null).map(([k, v]) => `${k} ${v}`);
    diagLog(`${t("3순위 OCR")}: ${t("숫자 {n}개", { n: got.length })} · ${got.join(", ") || t("없음")}`);
  } catch (error) {
    ocrError = error.message || t("글자를 읽지 못했습니다.");
    setPipe({ ocr: "fail", note: "OCR 실패" });
    diagLog(`${t("3순위 OCR 실패")}: ${ocrError}`);
  }
  if (state.view !== "camera") return;
  let draft = Object.assign({}, base || {});
  if (parsed) for (const [key, value] of Object.entries(parsed.nutrition)) if (value != null) draft[key] = value;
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
  }
  if (state.view !== "camera") return;
  openReview(draft, {
    source: aiUsed ? "ai" : "ocr", barcode: code, img, ocrText, ocrParsed: parsed,
    basis: parsed ? parsed.basis : "",
    applied: parsed ? parsed.applied : [],
    passes: ocrPasses,
    error: aiError || ocrError || (!aiUsed && parsed && parsed.found < 2 ? t("숫자를 거의 못 읽음 · 표를 크고 반듯하게 다시 찍거나 직접 입력") : ""),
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
  off: "Open Food Facts",
  ocr: "온디바이스 OCR",
  ai: "AI 서버리스 보조",
  manual: "직접 입력",
};

function openReview(draft, meta) {
  stopCamera();
  state.linking = null;
  state.review = Object.assign({ draft: Object.assign({}, draft) }, meta);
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
  let name = d.name;
  if (d.weight > 0 && !/\(\s*\d/.test(name)) name = `${name} (${d.weight}g)`;
  const item = {
    name,
    brand: d.brand || t("직접 등록"),
    country: state.base.countries.includes(d.country) ? d.country : "한국",
    form: d.form === "컵라면" ? "컵라면" : "봉지라면",
    broth: !/볶음|비빔|짜장|짜파/.test(name),
    spiciness: d.spiciness || "보통맛",
    note: `${t(SOURCE_LABEL[r.source] || "직접 입력")} · ${t("확인 후 저장")} ${todayStr()}`,
    ingredients: d.ingredients || "",
    allergy: d.allergy || [],
    weight: num(d.weight), kcal: num(d.kcal), na: num(d.na), carbo: num(d.carbo), sugar: num(d.sugar),
    fat: num(d.fat), sat_fat: num(d.sat_fat), trans: num(d.trans), chol: num(d.chol), pro: num(d.pro), fiber: num(d.fiber),
    source: r.source, barcode: r.barcode || "", saved_at: new Date().toISOString(),
    custom: true,
  };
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
    const result = window.RamenSources.learnFromCorrection(r.ocrText, r.ocrParsed, d, loadJSON(STORE.learn, null));
    saveJSON(STORE.learn, result.learned);
    learnedNotes = result.notes;
    learnedNotes.forEach((note) => diagLog(`${t("학습")}: ${note}`));
  }
  state.review = null;
  toast(learnedNotes.length ? t("저장 · OCR 보정 {n}건 학습", { n: learnedNotes.length }) : r.barcode ? t("저장 · 바코드 연결") : t("저장"));
  openProduct(item.name, { source: r.source, created: true, barcode: r.barcode });
}

async function reviewWithAI() {
  const r = state.review;
  readReviewForm();
  if (!r.img) { toast(t("AI 보조에 보낼 사진이 없습니다.")); return; }
  r.busy = t("AI 서버리스 보조 판독 중");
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
function reviewBody() {
  const r = state.review;
  const d = r.draft;
  const doubtful = new Set(r.doubtful || []);
  for (const key of Object.keys(RANGE)) if (rangeIssues({ [key]: d[key] }).length) doubtful.add(key);
  const matches = reviewMatches(d.name, d.form);
  const val = (v) => (v == null ? "" : esc(v));
  const countries = state.base.countries;
  return `
    <div class="card">
      <div class="brand"><b>${t("확인 후 저장")}</b><span class="badge ok">${esc(t(SOURCE_LABEL[r.source] || ""))}</span></div>
      <div class="meta">
        ${r.barcode ? `<span class="pill">${esc(r.barcode)}</span>` : ""}
        ${r.basis ? `<span class="pill">${esc(t(r.basis))}</span>` : ""}
        ${(r.applied || []).length ? `<span class="badge ok">${t("학습 보정")} ${r.applied.length}</span>` : ""}
        ${(r.passes || []).length > 1 ? `<span class="badge">${esc(r.passes[r.passes.length - 1].ok ? `${t("{n}회 재시도", { n: r.passes.length - 1 })} · ${t(r.passes.find((x) => x.ok)?.label || "")}` : t("재시도 {n}회", { n: r.passes.length - 1 }))} · ${Math.round(r.passes.reduce((s, x) => s + x.ms, 0))}ms</span>` : ""}
      </div>
    </div>
    ${r.error ? `<div class="warnbox">${esc(r.error)}</div>` : ""}
    ${r.busy ? `<div class="tip">${esc(r.busy)}</div>` : ""}
    ${matches.length ? `
      <h3>${t("목록에 있는 제품")}</h3>
      ${matches.map((name) => `<button class="card product rv-match" data-name="${esc(name)}"><b>${esc(I.pname(name, (findItem(name) || {}).brand))}</b></button>`).join("")}` : ""}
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
    <label class="field">${t("맵기")}</label>
    <select id="rv-spice">${["아주 매운맛", "매운맛", "보통맛", "순한맛"].map((s) => `<option value="${s}" ${(d.spiciness || "보통맛") === s ? "selected" : ""}>${tv(s)}</option>`).join("")}</select>
    <div class="grid2">
      ${REVIEW_FIELDS.map(([key, label, unit]) => `
        <div><label class="field">${t(label)} <span class="sub">${unit}</span>${doubtful.has(key) ? ` <span class="lv-위험">${t("확인")}</span>` : ""}</label>
          <input class="input" id="rv-${key}" inputmode="decimal" value="${val(d[key])}" placeholder="-"></div>`).join("")}
    </div>
    <label class="field">${t("알레르기 (쉼표로 구분)")}</label>
    <input class="input" id="rv-allergy" value="${esc((d.allergy || []).join(", "))}" placeholder="${t("밀, 대두")}">
    <label class="field">${t("원재료")}</label>
    <textarea id="rv-ingredients" placeholder="${t("선택")}">${esc(d.ingredients || "")}</textarea>
    ${r.img && !d.image ? `
      <label class="opt-row"><input type="checkbox" id="rv-thumb" ${thumbPref() ? "checked" : ""}>
        <span><b>${t("깔끔한 제품 썸네일로 만들기")}</b><em>${thumbEndpoint() ? t("AI 스튜디오 이미지 · 실패하면 기기에서 정사각형 크롭·보정") : t("기기에서 정사각형 크롭·대비 보정")}</em></span></label>` : ""}
    <button class="primary block" id="rv-save" style="margin-top:12px" ${r.busy ? "disabled" : ""}>${A.icon("save")}${t("저장 · 분석")}</button>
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
      openProduct(button.dataset.name, { source: "barcode", barcode: r.barcode });
    };
  });
  $("rv-save").onclick = saveReview;
  if ($("rv-thumb")) $("rv-thumb").onchange = (e) => localStorage.setItem(THUMB_PREF, e.target.checked ? "on" : "off");
  $("rv-cancel").onclick = () => { state.review = null; renderCamera(); };
  $("rv-retake").onclick = () => {
    const d = readReviewForm();
    state.photoFor = { barcode: r.barcode, draft: { name: d.name, brand: d.brand, form: d.form, country: d.country, spiciness: d.spiciness, allergy: d.allergy, ingredients: d.ingredients } };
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
  const items = state.items.filter((item) => !q || `${item.name} ${item.brand}`.toLowerCase().includes(q));
  $("link-list").innerHTML = items.slice(0, 30).map((item) => `
    <button class="card product link-pick" data-name="${esc(item.name)}">
      <b>${esc(I.pname(item.name, item.brand))}</b>
      <div class="meta"><span class="pill">${esc(tv(item.country))}</span><span class="pill">${esc(tv(item.form))}</span></div>
    </button>`).join("") || `<div class="empty">${t("맞는 라면이 없습니다. 영양성분표를 찍어 새로 등록하세요.")}</div>`;
  $("link-list").querySelectorAll(".link-pick").forEach((button) => {
    button.onclick = () => {
      linkBarcode(link.barcode, button.dataset.name);
      state.linking = null;
      toast(t("바코드 연결"));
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
  } else if (link) {
    body = `
      <div class="card">
        <div class="brand"><b>${esc(link.barcode)}</b><span class="badge warn">${t("미등록")}</span></div>
        ${link.note ? `<div class="meta"><span class="pill">${esc(link.note)}</span></div>` : ""}
      </div>
      <button class="primary block" id="link-photo">${A.icon("camera")}${t("영양성분표 OCR")}</button>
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
          ${diag.on ? `<div class="diag-body diag-overlay" id="diag-body">${diagBody()}</div>` : ""}
        </div>
        <div class="actions" style="margin-top:8px">
          <button class="primary" id="snap">${A.icon("camera")}${t("성분표 OCR")}</button>
          <button class="ghost" id="cam-off">${A.icon("power")}${t("끄기")}</button>
        </div>
      ` : `
        <button class="shot" id="cam-on" ${cameraSupported() ? "" : "disabled"}>${A.icon("scan")}${t("바코드 스캔")}<span class="sub">${cameraSupported() ? "" : t("HTTPS에서만 카메라 사용 가능")}</span></button>
      `}
      <button class="ghost block" id="pick-file" style="margin-top:8px">${A.icon("image")}${t("성분표 사진 · 앨범")}</button>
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
    <input id="file" type="file" accept="image/*" hidden>
    <div class="pipe" id="pipe">${pipeHtml()}</div>
    ${state.cameraMsg ? `<div class="warnbox" id="cam-msg" style="margin:0 0 8px">${esc(state.cameraMsg)}</div>` : `<div id="cam-msg" hidden></div>`}
    ${diagPanel(live && !review && !link)}
    ${body}`;
  $("diag-toggle").onclick = () => {
    diag.on = !diag.on;
    if (diag.on) localStorage.setItem(DIAG_KEY, "1");
    else localStorage.removeItem(DIAG_KEY);
    renderCamera();
  };
  $("file").onchange = () => {
    const file = $("file").files[0];
    if (file) analyzePhoto(file);
    else state.photoFor = null;
  };
  if (live) {
    $("video").srcObject = cam.stream;
    $("snap").onclick = snapPhoto;
    $("cam-off").onclick = () => { stopCamera(); state.cameraMsg = ""; renderCamera(); };
  }
  if ($("cam-on")) $("cam-on").onclick = startCamera;
  if ($("pick-file")) $("pick-file").onclick = () => $("file").click();
  if (review) bindReview();
  if (link) {
    $("link-q").addEventListener("input", (event) => { link.query = event.target.value; renderLinking(); });
    renderLinking();
    $("link-photo").onclick = () => { state.photoFor = { barcode: link.barcode, draft: link.draft }; $("file").click(); };
    $("link-manual").onclick = () => openReview(link.draft || {}, { source: "manual", barcode: link.barcode, basis: t("포장 1개 전체 기준으로 입력") });
    $("link-cancel").onclick = () => { state.linking = null; startCamera(); };
  }
}

/* ---------- 설정 ---------- */
function renderSettings() {
  const allergies = [...new Set(state.items.flatMap((item) => item.allergy || []))].sort((a, b) => a.localeCompare(b, "ko"));
  const selected = new Set(state.profile.allergies || []);
  const customCount = loadJSON(STORE.custom, []).length;
  const linkCount = Object.keys(loadJSON(STORE.barcodes, {})).length;
  const learnCount = window.RamenSources.learnedCount(loadJSON(STORE.learn, null));
  $("main").innerHTML = `
    <label class="field">${t("성별")}</label>
    <div class="chips" id="sex">
      ${["남성", "여성"].map((name) => `<button class="${state.profile.sex === name ? "on" : ""}" data-sex="${name}">${tv(name)}</button>`).join("")}
    </div>
    <label class="field">${t("연령")}</label>
    <select id="age">${E.AGES.map((name) => `<option value="${esc(name)}" ${state.profile.age === name ? "selected" : ""}>${esc(tv(name))}</option>`).join("")}</select>
    <label class="field">${t("기저질환")}</label>
    <select id="condition">${E.CONDITIONS.map((name) => `<option value="${esc(name)}" ${state.profile.condition === name ? "selected" : ""}>${esc(tv(name))}</option>`).join("")}</select>
    <label class="field">${t("피하는 알레르기")}</label>
    <div class="chips wrap" id="allergy">
      ${allergies.map((name) => `<button class="${selected.has(name) ? "on" : ""}" data-allergy="${esc(name)}">${esc(tv(name))}</button>`).join("")}
    </div>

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
    <div class="section-hd"><h3>${t("기기 동기화")}</h3><span class="badge">${t("병합 · 기록 유지")}</span></div>
    <div class="actions">
      <button class="ghost" id="sync-export">${A.icon("share")}${t("내보내기")}</button>
      <button class="ghost" id="sync-import">${A.icon("download")}${t("가져오기")}</button>
    </div>
    <p class="sub" style="margin-top:6px">${t("내 DB {a} · 바코드 {b} · 학습 {c} → JSON 1개", { a: customCount, b: linkCount, c: learnCount })}</p>
    <input id="sync-file" type="file" accept="application/json,.json" hidden>

    <div class="section-hd"><h3>${t("AI 에이전트")}</h3><span class="badge ok">${t("상시 활성")}</span></div>
    <div class="agent-status">
      <div><span class="dot on"></span>${t("OCR 수정 패턴 자가 학습")}<b>${t("{n}건", { n: learnCount })}</b></div>
      <div><span class="dot on"></span>${t("식단·알레르기 실시간 브리핑")}<b>${t("활성")}</b></div>
      <div><span class="dot on"></span>${t("국물 나트륨 시뮬레이션")}<b>${t("활성")}</b></div>
      <div><span class="dot ${aiConfigured() ? "on" : ""}"></span>${t("AI 서버리스 보조 (없는 제품만)")}<b>${aiConfigured() ? t("오늘 {a}/{b}", { a: aiUsage(), b: CFG.aiDailyLimit || 20 }) : t("대기")}</b></div>
      <div><span class="dot on"></span>${t("AI 결과 누적 캐시")}<b>${t("{n}건", { n: Object.keys(loadJSON(STORE.aiCache, {})).length })}</b></div>
    </div>`;  $("sex").onclick = (event) => {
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
    };
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 1)], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `ramen-backup-${todayStr()}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  $("restore").onclick = () => $("restore-file").click();
  $("restore-file").onchange = async () => {
    const file = $("restore-file").files[0];
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      if (data.app !== "ramen-health") throw new Error();
      if (!confirm(t("지금 기록을 백업 내용으로 바꿀까요?"))) return;
      if (data.profile) { state.profile = data.profile; saveProfile(); }
      saveMeals(data.meals || []);
      saveJSON(STORE.custom, data.custom || []);
      saveJSON(STORE.barcodes, data.barcodes || {});
      if (data.ocrLearn) saveJSON(STORE.learn, data.ocrLearn);
      rebuildItems();
      toast(t("백업을 불러왔습니다."));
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
  const rules = window.RamenSources.listRules(learned);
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
              ${r.example ? `<div class="rule-m">${esc(r.example)}</div>` : ""}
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
      toast(t("규칙 삭제"));
      paintLearnDrawer();
      return;
    }
    if (event.target.closest("#learn-reset")) {
      if (!confirm(t("OCR 학습을 모두 지울까요?"))) return;
      localStorage.removeItem(STORE.learn);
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
  const name = `ramen-sync-${todayStr()}.json`;
  const blob = new Blob([JSON.stringify(data, null, 1)], { type: "application/json" });
  // 휴대폰은 공유 시트(카톡·드라이브·메일)로, PC는 파일 저장으로 보낸다.
  try {
    const file = new File([blob], name, { type: "application/json" });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: name });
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

async function importSync(file) {
  try {
    const data = JSON.parse(await file.text());
    // 동기화 파일과 전체 백업 파일 둘 다 받는다(백업이면 식단·프로필은 건드리지 않는다).
    if (data.app !== "ramen-sync" && data.app !== "ramen-health") throw new Error();
    const r = mergeSync(data);
    toast(`${t("내 DB")} +${r.items}${r.updated ? ` (${t("갱신")} ${r.updated})` : ""} · ${t("바코드")} +${r.barcodes} · ${t("학습")} +${r.rules}${r.conflicts ? ` · ${t("충돌")} ${r.conflicts}` : ""}`);
    renderSettings();
  } catch (error) {
    toast(t("라면 앱 동기화 파일이 아닙니다."));
  }
}

/* ---------- 시작 ---------- */
function render() {
  if (state.view !== "camera" && cam.stream) stopCamera();
  closeDrawer();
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
  else if (state.view === "diary") renderDiary();
  else renderSettings();
}

async function boot() {
  render();
  const res = await fetch("data/ramen.json", { cache: "no-cache" });
  if (!res.ok) throw new Error(t("라면 목록을 불러오지 못했습니다."));
  state.base = await res.json();
  rebuildItems();
  render();
  registerWorker();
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
const APP_FILES = ["./", "index.html", "app.css", "js/config.js", "js/i18n-en.js", "js/i18n.js", "js/thumbs.js", "js/engine.js", "js/enhance.js", "js/barcode.js", "js/sources.js", "js/agent.js", "js/app.js", "data/ramen.json"];
function registerWorker() {
  if (!("serviceWorker" in navigator)) return;
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register("sw.js", { updateViaCache: "none" }).then((reg) => {
    document.addEventListener("visibilitychange", () => { if (!document.hidden) reg.update().catch(() => {}); });
  }).catch(() => {});
  let reloaded = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!hadController || reloaded) return;   // 첫 설치 때는 새로고침하지 않는다
    reloaded = true;
    location.reload();
  });
}
async function checkVersion() {
  try {
    const res = await fetch(`version.json?t=${Date.now()}`, { cache: "no-store" });
    if (!res.ok) return;
    const { version } = await res.json();
    if (!version || version === APP_VERSION) return;
    if (sessionStorage.getItem("ramen-updated") === version) return;   // 같은 버전으로 두 번 돌지 않게
    sessionStorage.setItem("ramen-updated", version);
    await Promise.all(APP_FILES.map((f) => fetch(f, { cache: "reload" }).catch(() => {})));
    if (window.caches) for (const key of await caches.keys()) await caches.delete(key);
    location.reload();
  } catch (_) { /* 오프라인이면 다음에 */ }
}