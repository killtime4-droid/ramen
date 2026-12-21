/* DB 자동 업데이트 엔진 (window.RamenAutoUpdate) — 무료 경로만 쓴다(API 비용 0원).
   ① 같은 사이트(GitHub Pages)의 db-version.json 으로 새 버전을 감지 → ramen.json 을 받아 "차분 병합"(신규·수정된 제품만) → IndexedDB 에 저장
   ② 영양성분 확인 필요(verified:false) 제품 중 바코드가 있는 것을 Open Food Facts 에서 조금씩 다시 확인(429/503/오프라인이면 조용히 건너뛰고 재시도 예약)
   보존 원칙: 내가 저장·수정한 제품(custom), 바코드 연결, OCR 학습, 식단 기록, 사진은 이 모듈이 읽지도 쓰지도 않는다.
   내가 수정한 제품은 이름이 같아도 앱이 내 값을 우선하므로(rebuildItems) 업데이트가 덮어쓸 수 없다.
   설정·기록: localStorage "ramen-autoupd" / 병합된 DB: IndexedDB "ramen-db"(overlay) */
(function () {
  const KEY = "ramen-autoupd";
  const NUTS = ["kcal", "na", "carbo", "sugar", "fat", "sat_fat", "trans", "chol", "pro", "fiber"];
  const T = (s, v) => (window.I18N ? window.I18N.t(s, v) : String(s).replace(/\{(\w+)\}/g, (m, k) => (v && v[k] != null ? v[k] : "")));
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const EVERY = [["launch", "앱 실행 시"], ["day", "하루 1회"], ["week", "일주일 1회"], ["wifi", "와이파이·수동만"]];
  const OFF_BATCH = 6;          // 한 번에 다시 확인하는 제품 수(과호출 방지)
  const OFF_COOLDOWN = 14 * 864e5;
  let host = { base: () => null, items: () => [], customNames: () => new Set(), apply: () => {}, lookupOFF: null };
  let running = false;
  const listeners = new Set();

  /* ---------- 설정 ---------- */
  const blank = () => ({ on: true, every: "day", lastCheck: 0, lastOk: 0, rs: null, appliedHash: "", appliedVersion: "", retryAt: 0, retryN: 0, history: [] });
  function load() {
    try { return Object.assign(blank(), JSON.parse(localStorage.getItem(KEY) || "null") || {}); } catch (_) { return blank(); }
  }
  function save(s) { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (_) { /* 공간 부족 */ } }
  function set(patch) { const s = Object.assign(load(), patch); save(s); emit(); return s; }
  const emit = (msg) => listeners.forEach((fn) => { try { fn(msg); } catch (_) { /* 무시 */ } });

  /* ---------- IndexedDB ---------- */
  function idb() {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) return reject(new Error("no idb"));
      const req = indexedDB.open("ramen-db", 1);
      req.onupgradeneeded = () => req.result.createObjectStore("overlay");
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  async function idbGet() {
    try {
      const db = await idb();
      return await new Promise((resolve) => { const r = db.transaction("overlay").objectStore("overlay").get("main"); r.onsuccess = () => resolve(r.result || null); r.onerror = () => resolve(null); });
    } catch (_) { return null; }
  }
  async function idbPut(value) {
    try {
      const db = await idb();
      return await new Promise((resolve) => { const tx = db.transaction("overlay", "readwrite"); tx.objectStore("overlay").put(value, "main"); tx.oncomplete = () => resolve(true); tx.onerror = () => resolve(false); });
    } catch (_) { return false; }
  }

  // 전체 초기화용: 병합된 DB(IndexedDB overlay)와 설정·기록을 지운다. 번들 ramen.json 은 그대로.
  async function reset() {
    try {
      const db = await idb();
      await new Promise((resolve) => { const tx = db.transaction("overlay", "readwrite"); tx.objectStore("overlay").clear(); tx.oncomplete = () => resolve(); tx.onerror = () => resolve(); });
    } catch (_) { /* 저장소가 없으면 지울 것도 없다 */ }
    try { localStorage.removeItem(KEY); } catch (_) { /* 무시 */ }
  }

  /* ---------- 도구 ---------- */
  const cmpVer = (a, b) => {
    const x = String(a || "0").split(".").map(Number), y = String(b || "0").split(".").map(Number);
    for (let i = 0; i < Math.max(x.length, y.length); i += 1) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d < 0 ? -1 : 1; }
    return 0;
  };
  // mobile/verify_nutrition.js 와 똑같은 계산이어야 한다(서버가 올린 hash 와 비교).
  function hashOf(items) {
    const s = JSON.stringify(items.map((i) => [i.name, ...NUTS.map((k) => i[k]), i.weight, i.verified]));
    let h = 2166136261;
    for (let i = 0; i < s.length; i += 1) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return (h >>> 0).toString(36);
  }
  const sig = (i) => JSON.stringify([...NUTS.map((k) => i[k]), i.weight, i.verified, i.basis || "", (i.issues || []).join(",")]);
  async function getJSON(url, ms) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), ms || 9000);
    try {
      const res = await fetch(url, { cache: "no-store", signal: ctl.signal });
      if (!res.ok) { const e = new Error(`http ${res.status}`); e.status = res.status; throw e; }
      return await res.json();
    } finally { clearTimeout(timer); }
  }

  /* 같은 점검 규칙(스크립트와 동일)을 앱에서도 쓴다: 다시 확인한 값이 통과하면 verified 로 바꾼다. */
  function evaluate(it) {
    const out = [];
    const { kcal, na, carbo, fat, pro, weight } = it;
    if (kcal == null) out.push("no_kcal"); else { if (kcal < 200 && !(weight && weight < 50)) out.push("kcal_low"); if (kcal > 800) out.push("kcal_high"); }
    if (na == null) out.push("no_na"); else { if (na < 100) out.push("na_low"); if (na > 3500) out.push("na_high"); }
    if (kcal != null && carbo != null && fat != null && pro != null && kcal > 0 && Math.abs(4 * carbo + 4 * pro + 9 * fat - kcal) / kcal > 0.25) out.push("macro_mismatch");
    if (it.sat_fat != null && fat != null && it.sat_fat > fat + 0.5) out.push("sat_gt_fat");
    if (it.sugar != null && carbo != null && it.sugar > carbo + 0.5) out.push("sugar_gt_carbo");
    if (it.basis === "100g") out.push("basis100");
    else if (kcal != null && weight && (kcal / weight < 2 || kcal / weight > 5.6)) out.push("density");
    if (!weight || weight < 20 || weight > 400) out.push("weight");
    return out;
  }

  /* ---------- 차분 병합 ---------- */
  function diffMerge(baseItems, nextItems, mine) {
    const byName = new Map(baseItems.map((i) => [i.name, i]));
    const out = baseItems.slice();
    const idx = new Map(out.map((i, k) => [i.name, k]));
    let added = 0, updated = 0, keptMine = 0;
    for (const n of nextItems) {
      if (!n || !n.name) continue;
      if (mine.has(n.name)) keptMine += 1;
      const cur = byName.get(n.name);
      if (!cur) { out.push(n); added += 1; continue; }
      if (sig(cur) !== sig(n) || cur.note !== n.note) { out[idx.get(n.name)] = n; updated += 1; }
    }
    return { items: out, added, updated, keptMine };
  }

  /* ---------- 부팅 때 적용 ---------- */
  // 앱이 base(ramen.json)를 읽은 직후 호출. 저장해 둔 더 새로운 병합본·OFF 재확인값을 얹는다.
  async function applyAtBoot(base) {
    if (!base || !Array.isArray(base.items)) return base;
    base.dbHash = hashOf(base.items);
    const ov = await idbGet();
    if (!ov) return base;
    // 저장본이 비었거나 깨졌으면 버리고 번들 ramen.json 을 그대로 쓴다.
    const sound = Array.isArray(ov.items) && ov.items.length >= base.items.length / 2 && ov.items.every((i) => i && typeof i.name === "string");
    if (ov.items != null && !sound) { await idbPut(null); return base; }
    if (sound && ov.dbVersion && cmpVer(ov.dbVersion, base.dbVersion) > 0) {
      base.items = ov.items;
      base.barcodes = Object.assign({}, base.barcodes, ov.barcodes || {});
      base.renames = Object.assign({}, base.renames, ov.renames || {});
      base.dbVersion = ov.dbVersion;
      base.dbHash = ov.hash || base.dbHash;
    }
    patchAll(base.items, ov.patches);
    return base;
  }
  function patchAll(items, patches) {
    if (!patches) return 0;
    let n = 0;
    for (let k = 0; k < items.length; k += 1) {
      const p = patches[items[k].name];
      if (!p || !p.fields) continue;
      if (p.from !== `${items[k].kcal}/${items[k].na}/${items[k].weight}`) continue;   // 기준 값이 이미 바뀌었으면 낡은 패치는 버린다
      items[k] = Object.assign({}, items[k], p.fields);
      n += 1;
    }
    return n;
  }

  /* ---------- 점검 한 번 ---------- */
  async function check(opts) {
    const o = opts || {};
    if (running) return { state: "busy" };
    running = true;
    const s0 = load();
    const step = (m) => emit(m);
    const res = { state: "latest", added: 0, updated: 0, refreshed: 0, keptMine: 0, version: "" };
    try {
      if (typeof navigator !== "undefined" && navigator.onLine === false) throw Object.assign(new Error("offline"), { soft: true });
      const base = host.base();
      step(T("새 버전 확인 중…"));
      const meta = await getJSON("data/db-version.json");
      const curHash = base ? base.dbHash : "";
      res.version = meta.version || "";
      if (meta.hash && meta.hash !== curHash && meta.hash !== s0.appliedHash) {
        step(T("변경된 제품만 내려받는 중…"));
        const next = await getJSON("data/ramen.json", 20000);
        if (!next || !Array.isArray(next.items) || next.items.length < 50 || (base && next.items.length < base.items.length * 0.5)) throw new Error("bad data");
        const merged = diffMerge(base ? base.items : [], next.items, host.customNames());
        const ov = (await idbGet()) || {};
        const record = {
          dbVersion: next.dbVersion || meta.version, hash: meta.hash || hashOf(merged.items), items: merged.items,
          barcodes: Object.assign({}, base && base.barcodes, next.barcodes), renames: Object.assign({}, base && base.renames, next.renames),
          patches: ov.patches || {}, savedAt: Date.now(),
        };
        await idbPut(record);
        if (base) { base.items = merged.items; base.barcodes = record.barcodes; base.renames = record.renames; base.dbVersion = record.dbVersion; base.dbHash = record.hash; }
        res.added = merged.added; res.updated = merged.updated; res.keptMine = merged.keptMine;
        res.state = merged.added || merged.updated ? "updated" : "latest";
        host.apply();
      }
      // OFF 재확인(소량)
      step(T("영양성분 다시 확인 중…"));
      const r2 = await refreshFromOFF();
      res.refreshed = r2.changed;
      if (r2.changed) { res.updated += r2.changed; res.state = "updated"; host.apply(); }
      // OFF 가 429/503 으로 막혀도 이미 병합한 DB 는 그대로 두고, OFF 재확인만 30분 뒤로 미룬다.
      set({ lastCheck: Date.now(), lastOk: Date.now(), retryAt: r2.blocked ? Date.now() + 30 * 6e4 : 0, retryN: 0, appliedHash: (host.base() && host.base().dbHash) || s0.appliedHash, appliedVersion: res.version || s0.appliedVersion, rs: { k: res.state === "updated" ? "updated" : "latest", a: res.added, u: res.updated } });
      if (res.added || res.updated) pushHistory(res);
    } catch (error) {
      // 오프라인·429/503·시간 초과: 조용히 건너뛰고 재시도 예약(30분 → 최대 24시간)
      const n = (s0.retryN || 0) + 1;
      const wait = Math.min(24 * 36e5, 30 * 6e4 * 2 ** (n - 1));
      res.state = "skipped";
      set({ lastCheck: Date.now(), retryAt: Date.now() + wait, retryN: n, rs: { k: "skipped" } });
    } finally { running = false; }
    emit();
    return res;
  }
  function summarize(r) {
    if (r.state === "updated") return T("신규 {a}건 · 수정 {u}건 반영", { a: r.added, u: r.updated });
    return T("최신 상태입니다");
  }
  // 저장은 코드로, 문장은 화면을 그릴 때 현재 언어로 만든다(언어를 바꿔도 한/영이 섞이지 않게).
  function resultText(s) {
    const rs = s && s.rs;
    if (!rs) return T("아직 확인하지 않았습니다.");
    if (rs.k === "skipped") return T("연결이 어려워 건너뜀 · 나중에 다시 시도");
    return rs.k === "updated" ? T("신규 {a}건 · 수정 {u}건 반영", { a: rs.a, u: rs.u }) : T("최신 상태입니다");
  }
  function pushHistory(r) {
    const s = load();
    s.history = [{ v: r.version || (host.base() && host.base().dbVersion) || "", at: Date.now(), added: r.added, updated: r.updated, kept: r.keptMine }, ...s.history].slice(0, 30);
    save(s);
  }

  /* ---------- OFF 재확인 ---------- */
  async function refreshFromOFF() {
    const out = { changed: 0, blocked: false };
    const base = host.base();
    if (!base || !host.lookupOFF) return out;
    const mine = host.customNames();
    const ov = (await idbGet()) || { items: null, patches: {} };
    ov.patches = ov.patches || {};
    const now = Date.now();
    const picks = base.items.filter((i) => i.barcode && i.verified === false && !mine.has(i.name) && !(ov.patches[i.name] && now - ov.patches[i.name].at < OFF_COOLDOWN))
      .sort((a, b) => (b.issues || []).filter((x) => /^no_|basis/.test(x)).length - (a.issues || []).filter((x) => /^no_|basis/.test(x)).length)
      .slice(0, OFF_BATCH);
    let touched = false;
    for (const it of picks) {
      let off;
      try { off = await host.lookupOFF(it.barcode); }
      catch (error) { if (/429|503|응답 (429|503)/.test(String(error && error.message))) { out.blocked = true; break; } if (error && error.name === "AbortError") { out.blocked = true; break; } continue; }
      const from = `${it.kcal}/${it.na}/${it.weight}`;
      const d = off && off.draft;
      const patch = { at: now, from, fields: null };
      if (off && off.found && off.hasNumbers && d) {
        const f = {};
        const per100 = it.basis === "100g";
        const w = Number(d.weight) || 0;
        const sameBasis = per100 ? (w >= 25 && w <= 400) : (w && it.weight && Math.abs(w - it.weight) / it.weight <= 0.12);
        if (sameBasis) {
          for (const k of NUTS) {
            const nv = d[k] === "" ? null : d[k];
            if (nv == null || !Number.isFinite(Number(nv))) continue;
            if (per100 || it[k] == null) f[k] = Number(nv);
            else if ((it.issues || []).some((x) => x.startsWith(k === "kcal" ? "kcal" : k === "na" ? "na" : "~")) && Number(nv) !== it[k]) f[k] = Number(nv);
          }
          if (per100) { f.weight = w; f.basis = ""; }
          if (Object.keys(f).length) {
            const merged = Object.assign({}, it, f);
            if (!merged.basis) delete merged.basis;
            const issues = evaluate(merged);
            const before = it.issues || [];
            // 점검 결과가 확실히 좋아질 때만 반영한다(OFF 의 묶음 포장 무게 등으로 값이 더 이상해지면 버린다).
            const worse = issues.some((x) => ["density", "weight", "macro_mismatch"].includes(x) && !before.includes(x));
            if (!worse && issues.length < before.length) {
              f.issues = issues.length ? issues : undefined;
              f.verified = issues.length === 0;
              f.vsrc = issues.length === 0 ? "off-live" : "";
              patch.fields = f;
              out.changed += 1;
            }
          }
        }
      }
      ov.patches[it.name] = patch;
      touched = true;
      await new Promise((r) => setTimeout(r, 400));
    }
    if (touched) {
      // 병합본이 아직 없으면 현재 base 를 그대로 올려 두고 패치만 저장한다.
      ov.items = ov.items || null;
      await idbPut(Object.assign({}, ov, ov.items ? {} : { dbVersion: "", hash: "", items: null }));
      patchAll(base.items, ov.patches);
    }
    return out;
  }

  /* ---------- 자동 실행 ---------- */
  function due() {
    const s = load();
    if (!s.on) return false;
    const now = Date.now();
    if (s.retryAt && now < s.retryAt) return false;
    if (s.retryAt && now >= s.retryAt) return true;
    const age = now - (s.lastCheck || 0);
    if (s.every === "launch") return true;
    if (s.every === "day") return age > 20 * 36e5;
    if (s.every === "week") return age > 6.5 * 864e5;
    if (s.every === "wifi") { const c = navigator.connection; return !!(c && c.type === "wifi") && age > 20 * 36e5; }
    return false;
  }
  function autoStart() { if (due()) setTimeout(() => check({ auto: true }), 2500); }

  /* ---------- 표시 ---------- */
  function ago(ms) {
    if (!ms) return T("아직 안 함");
    const m = Math.round((Date.now() - ms) / 6e4);
    if (m < 1) return T("방금 전");
    if (m < 60) return T("{n}분 전", { n: m });
    const h = Math.round(m / 60);
    if (h < 24) return T("{n}시간 전", { n: h });
    return T("{n}일 전", { n: Math.round(h / 24) });
  }
  function statusLine() {
    const s = load();
    const base = host.base();
    return `${T("현재 DB v{v}", { v: (base && base.dbVersion) || "-" })} · ${T("마지막 확인: {t}", { t: ago(s.lastCheck) })} · ${s.on ? T("자동 ON") : T("자동 OFF")}`;
  }
  // 드로어·기준 탭이 같이 쓰는 제어 패널. idp: 요소 id 접두어(두 곳에 동시에 있어도 겹치지 않게)
  function panel(idp) {
    const s = load();
    const hist = s.history.slice(0, 3).map((h) => `<li>${esc(h.v || "-")} · ${esc(new Date(h.at).toLocaleDateString(window.I18N && window.I18N.lang === "en" ? "en-US" : "ko-KR"))} · ${esc(T("신규 {a}건 · 수정 {u}건", { a: h.added, u: h.updated }))}</li>`).join("");
    return `<div class="upd" data-idp="${idp}">
      <div class="upd-row"><span class="upd-l">${esc(T("자동 업데이트"))}</span>
        <button type="button" class="sw ${s.on ? "on" : ""}" id="${idp}-on" role="switch" aria-checked="${s.on}" aria-label="${esc(T("자동 업데이트"))}"><i></i></button></div>
      <div class="upd-row"><label class="upd-l" for="${idp}-every">${esc(T("업데이트 주기"))}</label>
        <select id="${idp}-every" ${s.on ? "" : "disabled"}>${EVERY.map(([v, l]) => `<option value="${v}" ${s.every === v ? "selected" : ""}>${esc(T(l))}</option>`).join("")}</select></div>
      <button type="button" class="ghost block upd-go" id="${idp}-go">${esc(T("지금 바로 업데이트 확인"))}</button>
      <p class="upd-sum" id="${idp}-sum" aria-live="polite">${esc(running ? "…" : resultText(s))}</p>
      <p class="upd-st" id="${idp}-st">${esc(statusLine())}</p>
      ${hist ? `<ul class="upd-hist">${hist}</ul>` : ""}
    </div>`;
  }
  function bindPanel(idp, onChange) {
    const q = (k) => document.getElementById(`${idp}-${k}`);
    const refresh = () => { const sum = q("sum"), st = q("st"); if (st) st.textContent = statusLine(); if (sum && !running) sum.textContent = resultText(load()); };
    const fn = (msg) => { const sum = q("sum"); if (msg && sum) sum.textContent = msg; else refresh(); const go = q("go"); if (go) go.disabled = running; };
    listeners.add(fn);
    if (q("on")) q("on").onclick = () => { const on = !load().on; set({ on, retryAt: 0 }); if (onChange) onChange(); };
    if (q("every")) q("every").onchange = (e) => { set({ every: e.target.value }); refresh(); };
    if (q("go")) q("go").onclick = async () => {
      q("go").disabled = true;
      const r = await check({ manual: true });
      if (r.state === "busy") return;
      const sum = q("sum");
      if (sum) sum.textContent = resultText(load());
      refresh();
      q("go") && (q("go").disabled = false);
      if (onChange) onChange(r);
    };
    return () => listeners.delete(fn);
  }

  function bind(h) { host = Object.assign(host, h); }
  window.RamenAutoUpdate = { reset, bind, applyAtBoot, check, autoStart, panel, bindPanel, statusLine, load, set, evaluate, hashOf, diffMerge, cmpVer };
})();
