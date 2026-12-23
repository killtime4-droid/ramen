/* 개인 데이터 이중 저장·자가 치유 · 스키마 마이그레이션 · 상태 진단 (window.RamenVault)
   - 식단·프로필(기피 성분 포함)·별점·메모·재구매를 localStorage 와 IndexedDB 양쪽에 스냅샷으로 남긴다.
   - 키 자체가 사라졌거나 깨졌을 때만 되살린다. 사용자가 지운 값은 빈 목록/삭제 표시로 남아 되살아나지 않는다.
   - 브라우저 데이터를 통째로 지우면 두 저장본이 함께 사라진다(그때는 백업 파일이 필요). */
(function () {
  const T = (s, v) => (window.I18N ? window.I18N.t(s, v) : String(s).replace(/\{(\w+)\}/g, (m, k) => (v && v[k] != null ? v[k] : "")));
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const SCHEMA = 1;
  const KEY = "ramen-vault", ERASED = "ramen-erased", SCHEMA_KEY = "ramen-schema", ERR = "ramen-errors";
  const CUSTOM = "ramen-custom", MEALS = "ramen-meals", PROFILE = "ramen-profile", TOMBS = "ramen-tombs";
  const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
  const read = (key) => { try { const raw = localStorage.getItem(key); return raw == null ? null : JSON.parse(raw); } catch (_) { return null; } };
  const write = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch (_) { return false; } };

  /* ---------- 최근 오류 기록(기기 안에만) ---------- */
  function logError(message) {
    const list = (read(ERR) || []).filter((e) => e && Date.now() - e.at < 7 * 864e5).slice(-19);
    list.push({ at: Date.now(), msg: String(message || "").slice(0, 160) });
    write(ERR, list);
  }
  window.addEventListener("error", (e) => { if (e && e.message) logError(e.message); });
  window.addEventListener("unhandledrejection", (e) => logError((e.reason && e.reason.message) || e.reason));
  const errorCount = () => (read(ERR) || []).filter((e) => e && Date.now() - e.at < 7 * 864e5).length;

  /* ---------- 스키마 마이그레이션 ----------
     MIGRATIONS[n] 은 n-1 → n 변환. 구조가 바뀌면 SCHEMA 를 올리고 함수를 하나 더한다. 기록은 버리지 않고 빠진 칸만 채운다. */
  const str = (v, d) => (typeof v === "string" ? v : d);
  const num = (v, d) => (v !== "" && v != null && Number.isFinite(Number(v)) ? Number(v) : d);
  const list = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === "string") : []);
  const MIGRATIONS = {
    1: (data, defaults) => {
      if (Array.isArray(data.meals)) {
        data.meals = data.meals.filter(isObj).map((m, i) => Object.assign({}, m, {
          id: m.id != null ? m.id : Date.now() + i, title: str(m.title, ""), category: str(m.category, "점심"), date: str(m.date, ""), time: str(m.time, "12:00"),
          status: str(m.status, "완료"), kcal: num(m.kcal, 0), na: num(m.na, 0), allergy: list(m.allergy),
        }));
      }
      if (isObj(data.profile)) {
        const p = Object.assign({}, defaults, data.profile);
        for (const k of Object.keys(defaults || {})) if (typeof p[k] !== typeof defaults[k]) p[k] = defaults[k];
        p.allergies = list(p.allergies);
        data.profile = p;
      }
      return data;
    },
  };
  function migrate(data, from, defaults) {
    let v = Number(from) || 0;
    while (v < SCHEMA) { v += 1; if (MIGRATIONS[v]) data = MIGRATIONS[v](data, defaults); }
    return data;
  }
  // 앱 시작 직후(상태를 만들기 전) 한 번. 더 새 버전이 남긴 데이터는 건드리지 않는다.
  function upgrade(defaults) {
    const from = Number(read(SCHEMA_KEY)) || 0;
    if (from >= SCHEMA) return false;
    try {
      const data = migrate({ meals: read(MEALS), profile: read(PROFILE) }, from, defaults);
      if (data.meals) write(MEALS, data.meals);
      if (data.profile) write(PROFILE, data.profile);
      write(SCHEMA_KEY, SCHEMA);
      return true;
    } catch (error) { logError(error.message); return false; }
  }
  // 내장 DB 구조가 조금 달라져도 화면이 멈추지 않게.
  function normalizeBase(base) {
    const b = isObj(base) ? base : {};
    b.items = (Array.isArray(b.items) ? b.items : []).filter((i) => isObj(i) && typeof i.name === "string");
    b.items.forEach((i) => { if (i.allergy != null && !Array.isArray(i.allergy)) i.allergy = []; });
    if (!Array.isArray(b.countries)) b.countries = [...new Set(b.items.map((i) => i.country).filter(Boolean))];
    if (!isObj(b.barcodes)) b.barcodes = {};
    return b;
  }

  /* ---------- 이중 저장 ---------- */
  let H = null, ready = false, stopped = false, idbOk = true, timer = null;
  const bind = (host) => { H = host; };
  // 어느 키가 원래 있었는지. 깨진 값 정리(sanitize) 뒤, 앱이 무엇이든 쓰기 전에 잰다.
  const presence = () => ({ custom: localStorage.getItem(CUSTOM) != null, meals: localStorage.getItem(MEALS) != null, profile: localStorage.getItem(PROFILE) != null });
  function idb(mode, fn) {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open("ramen-vault", 1);
      req.onupgradeneeded = () => req.result.createObjectStore("s");
      req.onerror = () => reject(req.error);
      req.onsuccess = () => {
        const db = req.result;
        try {
          const tx = db.transaction("s", mode), out = fn(tx.objectStore("s"));
          tx.oncomplete = () => { db.close(); resolve(out && out.result); };
          tx.onerror = tx.onabort = () => { db.close(); reject(tx.error); };
        } catch (error) { db.close(); reject(error); }
      };
    });
  }
  const within = (p, ms) => Promise.race([p, new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), ms))]);
  const idbGet = () => within(idb("readonly", (s) => s.get("snap")), 3000);

  function snapshot() {
    return {
      schemaVersion: SCHEMA, at: Date.now(),
      custom: read(CUSTOM), meals: read(MEALS), tombs: read(TOMBS), profile: read(PROFILE),   // 키가 없으면 null → 다른 저장본을 가리지 않는다
      reviews: window.RamenInsight ? window.RamenInsight.reviews.exportData() : [],
    };
  }
  async function flush() {
    clearTimeout(timer);
    timer = null;
    if (!ready || stopped) return false;
    const snap = snapshot();
    const local = write(KEY, snap);
    if (!idbOk) return false;
    try { await idb("readwrite", (s) => s.put(snap, "snap")); return local; } catch (_) { return false; }
  }
  function mirror() {
    if (!ready || stopped) return;
    clearTimeout(timer);
    timer = setTimeout(flush, 150);
  }
  document.addEventListener("visibilitychange", () => { if (document.hidden && timer) flush(); });
  window.addEventListener("pagehide", () => { if (timer) flush(); });
  function watchReviews(reviews) {
    for (const name of ["save", "remove", "removeAll", "merge", "migrate"]) {
      const original = reviews[name];
      reviews[name] = async (...args) => { const out = await original(...args); mirror(); return out; };
    }
  }

  // 시작할 때: 사라진 것만 더 최근 저장본에서 되살린다.
  async function heal(had, defaults) {
    let local = read(KEY), remote = null;
    try { remote = await idbGet(); } catch (error) { idbOk = false; logError(`vault: ${error && error.message}`); }
    const erased = Number(read(ERASED)) || 0;
    const copies = [local, remote].filter((s) => isObj(s) && s.at > erased).sort((a, b) => b.at - a.at)
      .map((s) => migrate(Object.assign({}, s), s.schemaVersion, defaults));
    const pick = (key) => { const s = copies.find((c) => c[key] != null); return s ? s[key] : null; };
    const restored = { meals: 0, profile: false, reviews: 0, custom: 0 };
    const tombs = pick("tombs") || {};
    if (localStorage.getItem(TOMBS) == null && Object.keys(tombs).length) write(TOMBS, tombs);
    const meals = pick("meals");
    if (!had.meals && Array.isArray(meals)) {
      const alive = meals.filter((m) => isObj(m) && !(tombs[m.id] >= (Number(m.upd) || 0)));
      if (alive.length && write(MEALS, alive)) restored.meals = alive.length;
    }
    const custom = pick("custom");   // 내가 등록한 제품(라면·과자·죽·캔·주류): 키가 사라졌을 때만 되살린다
    if (!had.custom && Array.isArray(custom) && custom.length && write(CUSTOM, custom.filter(isObj))) restored.custom = custom.length;
    const profile = pick("profile");
    if (!had.profile && isObj(profile) && write(PROFILE, profile)) restored.profile = true;
    if (window.RamenInsight) {
      const rows = copies.flatMap((c) => (Array.isArray(c.reviews) ? c.reviews : []));
      if (rows.length) restored.reviews = await window.RamenInsight.reviews.merge(rows);   // 더 새 기록·삭제 표시가 이긴다
    }
    ready = true;
    await flush();
    return restored;
  }
  // 전체 초기화: 두 저장본을 지우고, 혹시 남아도 무시하도록 지운 시각을 남긴다.
  async function wipe() {
    stopped = true;
    clearTimeout(timer);
    try { await within(idb("readwrite", (s) => s.clear()), 3000); } catch (_) { /* 아래 시각 표시로 무시된다 */ }
  }
  const markErased = () => write(ERASED, Date.now());

  /* ---------- 시스템 상태 시트 ---------- */
  async function status() {
    await flush();
    const local = read(KEY);
    let remote = null;
    try { remote = await idbGet(); } catch (_) { remote = null; }
    let cache = null;
    try {
      const name = `ramen-web-v${H.cacheNo}`;
      if (window.caches && await caches.has(name)) cache = { name, files: (await (await caches.open(name)).keys()).length };
    } catch (_) { cache = null; }
    return { local: !!local, remote: !!remote, synced: !!(local && remote && local.at === remote.at), cache, sw: !!(navigator.serviceWorker && navigator.serviceWorker.controller), errors: errorCount() };
  }
  // 새 파일을 모두 받은 뒤에만 캐시를 덮는다. 개인 데이터(localStorage·IndexedDB)는 건드리지 않는다.
  async function refreshCache() {
    if (navigator.onLine === false || !window.caches) throw new Error("offline");
    const got = await Promise.all(H.files.map(async (file) => {
      const res = await fetch(file, { cache: "reload" });
      if (!res.ok) throw new Error(`http ${res.status}`);
      return [file, res];
    }));
    const cache = await caches.open(`ramen-web-v${H.cacheNo}`);
    for (const [file, res] of got) await cache.put(file, res);
  }
  function close() { const n = document.getElementById("health"); if (n) n.remove(); document.removeEventListener("keydown", onKey); }
  function onKey(e) { if (e.key === "Escape") close(); }
  async function openHealth() {
    close();
    const wrap = document.createElement("div");
    wrap.className = "modal-back";
    wrap.id = "health";
    wrap.innerHTML = `<div class="modal health" role="dialog" aria-modal="true" aria-label="${esc(T("시스템 상태"))}">
      <div class="cmp-hd"><b>${esc(T("시스템 상태"))}</b><button type="button" class="ghost sm" id="hl-close">${esc(T("닫기"))}</button></div>
      <div id="hl-body" class="sub">${esc(T("확인 중"))}</div>
      <button type="button" class="ghost block" id="hl-refresh">${esc(T("캐시만 재정비"))}</button>
      <p class="sub">${esc(T("식단·별점·메모는 건드리지 않습니다. 브라우저 데이터를 지우면 두 저장본이 함께 사라지니 백업 파일을 남겨 두세요."))}</p></div>`;
    document.body.appendChild(wrap);
    document.addEventListener("keydown", onKey);
    wrap.onclick = (e) => { if (e.target === wrap) close(); };
    wrap.querySelector("#hl-close").onclick = close;
    wrap.querySelector("#hl-refresh").onclick = async (e) => {
      const button = e.currentTarget;
      button.disabled = true;
      try { await refreshCache(); H.toast(T("캐시를 새로 받았습니다. 다시 엽니다.")); setTimeout(H.reload, 900); }
      catch (error) { button.disabled = false; H.toast(T("새 파일을 받지 못했습니다. 연결을 확인해 주세요. 기존 캐시는 그대로입니다.")); }
    };
    const s = await status();
    const base = H.base() || { items: [] };
    const row = (label, value, warn) => `<div class="kv"><span>${esc(T(label))}</span><b class="${warn ? "lv-주의" : ""}">${esc(value)}</b></div>`;
    const ok = (v) => T(v ? "정상" : "확인 필요");
    const body = wrap.querySelector("#hl-body");
    body.className = "";
    body.innerHTML = [
      row("앱 버전", `v${(H.cacheNo / 10).toFixed(1)} · ${H.version}`),
      row("내장 DB", T("{n}건", { n: base.items.length.toLocaleString("en-US") })),
      row("DB 업데이트", base.dbVersion || base.verifiedAt || base.version || "-"),
      row("localStorage", ok(s.local), !s.local),
      row("IndexedDB", ok(s.remote), !s.remote),
      row("이중 저장 일치", ok(s.synced), !s.synced),
      row("서비스 워커 캐시", s.cache ? `${s.sw ? T("정상") : T("대기")} · ${s.cache.name} (${s.cache.files})` : T("사용 안 함"), !s.cache),
      row("외부 캐시(OFF)", window.RamenCategories ? T("{n}건 · 상한 {m}", { n: await window.RamenCategories.cacheCount(), m: window.RamenCategories.CACHE_MAX }) : "-"),
      row("세계 푸드 자동 진화", window.RamenWorld ? window.RamenWorld.statusText() : "-"),
      row("국가별 보유", window.RamenWorld && window.RamenWorld.countLine ? window.RamenWorld.countLine() : "-"),
      row("국가 데이터 팩", (() => { const L = window.RamenPacks && window.RamenPacks.last(); return !L ? "-" : L.err ? `${L.country} · ${L.err}` : L.country ? `${L.country} ${L.n}건 (${L.from})` : "-"; })()),
      row("식약처 공식 DB", (() => { const L = window.RamenPacks && window.RamenPacks.mfdsLast && window.RamenPacks.mfdsLast(); return !L ? "-" : L.n ? `${L.n.toLocaleString("en-US")} (${T(L.from)})${L.cut ? ` · +${L.cut}` : ""}` : T("데이터 없음"); })()),
      row("세계 푸드 수집 로그", (window.RamenSources && window.RamenSources.diag && window.RamenSources.diag[0]) ? (() => { const e = window.RamenSources.diag[0]; return `${e.country || ""} ${e.want || ""} · ${e.err ? e.err : `HTTP ${e.status} · ${e.raw} → ${e.kept}`}`; })() : "-"),
      row("최근 7일 오류", T("{n}건", { n: s.errors }), s.errors > 0),
    ].join("");
  }

  window.RamenVault = { SCHEMA, bind, upgrade, migrate, normalizeBase, presence, heal, mirror, flush, watchReviews, wipe, markErased, status, refreshCache, openHealth, close, logError, errorCount };
})();
