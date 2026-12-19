/* 창세(Genesis): 서버 없이 기기끼리 데이터를 모으고, 앱이 스스로 '무엇을 더 채워야 하는지' 알려 주는 층.
   1) 통합 동기화 — 식단·내 라면·내 사진·바코드 연결·OCR 학습·진화 상태를 ID/타임스탬프 기준으로 안전하게 병합.
   2) 기여 큐 — 새 라면 등록·바코드 연결·값 보정을 자동으로 쌓고, 공용 ramen.json 에 병합하기 좋은 JSON 으로 내보낸다.
   3) 에이전트 리포트 — DB 확장 제안(못 찾은 검색·바코드, 확인 필요 제품) + 주간/월간 변화 리포트. */
(function () {
  const K = { contrib: "ramen-contrib", misses: "ramen-misses", views: "ramen-views", tombs: "ramen-tombs", noask: "ramen-photo-noask", period: "ramen-gen-period" };
  const T = (s, v) => (window.I18N ? window.I18N.t(s, v) : String(s).replace(/\{(\w+)\}/g, (m, k) => (v && v[k] != null ? v[k] : "")));
  const TV = (x) => (window.I18N ? window.I18N.tv(x) : x);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const DAY = 86400000;
  let host = {
    keys: {}, loadJSON: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (_) { return d; } },
    saveJSON: (k, v) => localStorage.setItem(k, JSON.stringify(v)),
    meals: () => [], saveMeals: () => {}, items: () => [], baseItems: () => [], baseBarcodes: () => ({}), lookup: () => null,
    ref: () => ({ na: 2000 }), open: () => {}, display: (n) => n, userThumbs: new Map(), barcodeLinks: () => ({}),
  };
  function bind(h) { host = Object.assign(host, h); }
  const ld = (k, d) => host.loadJSON(k, d);
  const sv = (k, v) => host.saveJSON(k, v);
  const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

  /* ================= 2. 기여 큐 ================= */
  const CONTRIB_FIELDS = ["name", "brand", "country", "form", "broth", "spiciness", "note", "ingredients", "allergy", "weight", "kcal", "na", "carbo", "sugar", "fat", "sat_fat", "trans", "chol", "pro", "fiber", "barcode"];
  function queue() { return ld(K.contrib, []); }
  function upsert(entry) {
    const list = queue();
    const i = list.findIndex((e) => e.id === entry.id);
    if (i < 0) list.push(Object.assign({ at: Date.now() }, entry));
    else list[i] = Object.assign({}, list[i], entry, { at: Date.now(), exportedAt: null });   // 내용이 바뀌면 다시 '대기'
    sv(K.contrib, list.slice(-500));
  }
  function cleanItem(item) {
    const out = {};
    for (const f of CONTRIB_FIELDS) if (item[f] !== undefined && item[f] !== "") out[f] = item[f];
    out.source = "user";                                   // 공용 DB 에서 사용자 기여분을 구분
    out.contrib_source = item.source || "manual";          // off | ocr | ai | manual
    if (typeof item.image === "string" && /^https:\/\//.test(item.image)) out.image = item.image;
    return out;
  }
  // 새 라면 등록(공용 DB 에 없는 이름만)
  function onRegister(item) {
    if (!item || !item.name) return;
    if (host.baseItems().some((b) => b.name === item.name)) return;
    upsert({ id: `i:${item.name}`, type: "item", item: cleanItem(item) });
    const q = item.name.toLowerCase();
    const m = ld(K.misses, {});
    for (const k of Object.keys(m)) if (m[k].type === "search" && q.includes(String(m[k].key).toLowerCase())) delete m[k];
    if (item.barcode) delete m[`barcode:${item.barcode}`];
    sv(K.misses, m);
  }
  function onLink(code, name) {
    if (!code || !name) return;
    const m = ld(K.misses, {});
    delete m[`barcode:${code}`];
    sv(K.misses, m);
    if ((host.baseBarcodes() || {})[code] === name) return;
    upsert({ id: `b:${code}`, type: "barcode", code, name });
  }
  // 확인 화면에서 사용자가 고친 값(처음 값 → 저장 값)
  const FIX_KEYS = ["weight", "kcal", "na", "carbo", "sugar", "fat", "sat_fat", "trans", "chol", "pro"];
  function onFix(orig, saved, meta) {
    if (!orig || !saved) return;
    const fixes = {};
    for (const k of FIX_KEYS) {
      const a = orig[k], b = saved[k];
      if (a == null || a === "" || b == null || b === "") continue;
      if (Math.abs(Number(a) - Number(b)) >= 0.05) fixes[k] = { from: Number(a), to: Number(b) };
    }
    if (!Object.keys(fixes).length) return;
    upsert({ id: `f:${meta.barcode || meta.name}`, type: "fix", name: meta.name, barcode: meta.barcode || "", fixes });
  }
  function queueCounts() {
    const list = queue();
    const pend = list.filter((e) => !e.exportedAt);
    const n = (arr, type) => arr.filter((e) => e.type === type).length;
    return { total: list.length, pending: pend.length, items: n(pend, "item"), barcodes: n(pend, "barcode"), fixes: n(pend, "fix") };
  }
  // 대기 중인 것만(없으면 all=true 로 전부) 공용 ramen.json 에 병합하기 좋은 형태로
  function buildContrib(all) {
    const list = queue().filter((e) => all || !e.exportedAt);
    const items = list.filter((e) => e.type === "item").map((e) => e.item);
    const barcodes = {};
    for (const e of list) {
      if (e.type === "barcode") barcodes[e.code] = e.name;
      if (e.type === "item" && e.item.barcode) barcodes[e.item.barcode] = e.item.name;
    }
    const fixes = list.filter((e) => e.type === "fix").map((e) => ({ name: e.name, barcode: e.barcode, fixes: e.fixes }));
    return { app: "ramen-contrib", v: 1, exported: new Date().toISOString(), items, barcodes, fixes };
  }
  function markExported(data) {
    const now = Date.now();
    const names = new Set(data.items.map((i) => `i:${i.name}`));
    const list = queue().map((e) => {
      const hit = names.has(e.id) || (e.type === "barcode" && data.barcodes[e.code] === e.name) || (e.type === "fix" && data.fixes.some((f) => `f:${f.barcode || f.name}` === e.id));
      return hit && !e.exportedAt ? Object.assign(e, { exportedAt: now }) : e;
    });
    sv(K.contrib, list);
  }
  async function shareFile(name, blob) {
    try {
      const file = new File([blob], name, { type: "application/json" });
      if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: name }); return true; }
    } catch (error) { if (error && error.name === "AbortError") return false; }
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  }
  // 반환: "empty" | "cancel" | "ok"
  async function exportContrib() {
    let all = false;
    let data = buildContrib(false);
    if (!data.items.length && !Object.keys(data.barcodes).length && !data.fixes.length) {
      if (!queue().length) return "empty";
      if (!confirm(T("이미 내보낸 기여 데이터 {n}건을 다시 내보낼까요?", { n: queue().length }))) return "cancel";
      all = true;
      data = buildContrib(true);
    }
    const ok = await shareFile(`ramen-contrib-${ymd(new Date())}.json`, new Blob([JSON.stringify(data, null, 1)], { type: "application/json" }));
    if (!ok) return "cancel";
    if (!all) markExported(data);
    return "ok";
  }
  function contribCard() {
    const c = queueCounts();
    return `
      <section class="gen" id="gen-contrib">
        <div class="gen-hd"><b>${esc(T("기여 데이터"))}</b><span class="badge ${c.pending ? "ok" : ""}">${esc(T("대기 {n}건", { n: c.pending }))}</span></div>
        <div class="gen-grid">
          <div class="gen-cell"><div class="v">${c.items}</div><div class="k">${esc(T("신규 라면"))}</div></div>
          <div class="gen-cell"><div class="v">${c.barcodes}</div><div class="k">${esc(T("바코드"))}</div></div>
          <div class="gen-cell"><div class="v">${c.fixes}</div><div class="k">${esc(T("보정값"))}</div></div>
        </div>
        <button class="ghost block" id="contrib-export" style="margin-top:8px">${esc(T("기여 데이터 JSON 내보내기"))}</button>
      </section>`;
  }

  /* ================= 3-a. DB 확장 제안 ================= */
  function miss(type, key, label) {
    key = String(key || "").trim();
    if (!key) return;
    const m = ld(K.misses, {});
    const id = `${type}:${key}`;
    const cur = m[id] || { type, key, label: label || key, n: 0 };
    cur.n += 1;
    cur.last = Date.now();
    m[id] = cur;
    // 오래되고 드문 것부터 정리(최대 120개)
    const keys = Object.keys(m);
    if (keys.length > 120) keys.sort((a, b) => (m[a].last || 0) - (m[b].last || 0)).slice(0, keys.length - 120).forEach((k) => delete m[k]);
    sv(K.misses, m);
  }
  let searchTimer = null;
  // 검색 결과가 0건인 상태가 1.8초 이어지면 '찾지 못한 검색어'로 기록(타이핑 중간 값은 무시)
  function noteSearch(query, count) {
    clearTimeout(searchTimer);
    const q = String(query || "").trim();
    if (q.length < 2 || count > 0 || /^\d{8,14}$/.test(q)) return;
    searchTimer = setTimeout(() => miss("search", q.toLowerCase(), q), 1800);
  }
  function view(name) {
    if (!name) return;
    const v = ld(K.views, {});
    v[name] = (v[name] || 0) + 1;
    const keys = Object.keys(v);
    if (keys.length > 300) keys.sort((a, b) => v[a] - v[b]).slice(0, keys.length - 300).forEach((k) => delete v[k]);
    sv(K.views, v);
  }
  function mealName(m) {
    if (m.item) return m.item;
    const x = /식단 기록:\s*(.+?)\s*\(x[\d.]+배\)/.exec(m.title || "");
    return x ? x[1] : "";
  }
  function suggestions() {
    const m = ld(K.misses, {});
    const links = host.barcodeLinks();
    const rows = Object.values(m).filter((r) => !(r.type === "barcode" && links[r.key])).sort((a, b) => (b.n - a.n) || ((b.last || 0) - (a.last || 0)));
    const searches = rows.filter((r) => r.type === "search").slice(0, 4);
    const barcodes = rows.filter((r) => r.type === "barcode").slice(0, 4);
    const eaten = {};
    for (const meal of host.meals()) if (meal.status === "완료") { const n = mealName(meal); if (n) eaten[n] = (eaten[n] || 0) + 1; }
    const views = ld(K.views, {});
    const flagged = host.items().filter((i) => i._audit && i._audit.check);
    const checks = flagged
      .map((i) => ({ item: i, score: (eaten[i.name] || 0) * 3 + (views[i.name] || 0) + (i.custom && !i.confirmed ? 2 : 0) }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score || b.item._audit.reasons.length - a.item._audit.reasons.length)
      .slice(0, 5);
    return { searches, barcodes, checks, flaggedTotal: flagged.length };
  }
  function suggestCard() {
    const s = suggestions();
    const count = s.searches.length + s.barcodes.length + s.checks.length;
    const row = (kind, text, sub, attr) => `<${attr ? "button" : "div"} class="gen-row"${attr ? ` ${attr}` : ""}><span class="pill">${esc(T(kind))}</span><span class="t">${esc(text)}</span>${sub ? `<span class="s">${esc(sub)}</span>` : ""}</${attr ? "button" : "div"}>`;
    const rows = [
      ...s.searches.map((r) => row("검색", r.label, T("{n}회", { n: r.n }))),
      ...s.barcodes.map((r) => row("바코드", r.key, T("{n}회", { n: r.n }))),
      ...s.checks.map((c) => row("확인 필요", host.display(c.item.name).replace(/\s*\((?:[\d.]+g|100g당)\)\s*$/, ""), c.item._audit.reasons[0] || "", `data-gopen="${esc(c.item.name)}"`)),
    ];
    return `
      <section class="gen" id="gen-suggest">
        <div class="gen-hd"><b>${esc(T("DB 확장 제안"))}</b><span class="badge ${count ? "warn" : ""}">${count}</span>${s.flaggedTotal ? `<span class="gen-sub">${esc(T("확인 필요 전체 {n}개", { n: s.flaggedTotal }))}</span>` : ""}</div>
        ${rows.length ? rows.join("") : `<div class="gen-empty">${esc(T("보강할 항목 없음"))}</div>`}
      </section>`;
  }

  /* ================= 3-b. 주간/월간 변화 리포트 ================= */
  function period() { return ld(K.period, "week") === "month" ? "month" : "week"; }
  function setPeriod(p) { sv(K.period, p === "month" ? "month" : "week"); }
  function stat(meals, from, to) {
    const done = meals.filter((m) => m.status === "완료" && m.date >= from && m.date <= to);
    const by = {};
    for (const m of done) by[m.date] = (by[m.date] || 0) + (m.na || 0);
    const days = Object.keys(by).length;
    const avg = days ? Object.values(by).reduce((a, b) => a + b, 0) / days : 0;
    const cook = {}, form = {}, spice = {}, prod = {};
    let known = 0;
    for (const m of done) {
      const name = mealName(m);
      if (name) prod[name] = (prod[name] || 0) + 1;
      const it = host.lookup(name);
      if (!it) continue;
      known += 1;
      const c = it.broth === false ? "볶음·비빔" : "국물";
      cook[c] = (cook[c] || 0) + 1;
      form[it.form || "봉지라면"] = (form[it.form || "봉지라면"] || 0) + 1;
      const s = /매운/.test(it.spiciness || "") ? "매운맛" : "순한맛";
      spice[s] = (spice[s] || 0) + 1;
    }
    const top = (o) => Object.entries(o).sort((a, b) => b[1] - a[1])[0] || null;
    return { n: done.length, days, avg, known, cook: top(cook), form: top(form), spice: top(spice), prod: top(prod) };
  }
  function report(p, now) {
    now = now || new Date();
    const len = p === "month" ? 30 : 7;
    const at = (n) => ymd(new Date(now.getTime() - n * DAY));
    const meals = host.meals();
    const cur = stat(meals, at(len - 1), at(0));
    const prev = stat(meals, at(2 * len - 1), at(len));
    const delta = cur.days && prev.days && prev.avg > 0 ? Math.round(((cur.avg - prev.avg) / prev.avg) * 100) : null;
    return { cur, prev, delta, len };
  }
  function reportParts() {
    const p = period();
    const r = report(p);
    const ref = host.ref().na || 2000;
    const c = r.cur;
    const seg = `<div class="seg" role="group">${["week", "month"].map((k) => `<button data-gperiod="${k}" class="${p === k ? "on" : ""}">${esc(T(k === "week" ? "주간" : "월간"))}</button>`).join("")}</div>`;
    let body;
    if (!c.n) {
      body = `<div class="gen-empty">${esc(T("기록이 쌓이면 표시됩니다"))}</div>`;
    } else {
      const pct = Math.round((c.avg / ref) * 100);
      const dTxt = r.delta == null ? "-" : `${r.delta > 0 ? "+" : ""}${r.delta}%`;
      const dCls = r.delta == null ? "" : r.delta > 5 ? "lv-위험" : r.delta < -5 ? "lv-양호" : "";
      const type = [c.cook && TV(c.cook[0]), c.form && TV(c.form[0]), c.spice && TV(c.spice[0])].filter(Boolean).join(" · ");
      body = `
        <div class="gen-grid">
          <div class="gen-cell"><div class="v">${Math.round(c.avg).toLocaleString((window.RamenRegion ? window.RamenRegion.numLocale() : "en-US"))}<small>mg</small></div><div class="k">${esc(T("일 평균 나트륨"))} · ${pct}%</div></div>
          <div class="gen-cell"><div class="v ${dCls}">${dTxt}</div><div class="k">${esc(T(p === "week" ? "지난주 대비" : "지난달 대비"))}</div></div>
          <div class="gen-cell"><div class="v">${c.n}</div><div class="k">${esc(T("기록"))} · ${esc(T("{n}일", { n: c.days }))}</div></div>
        </div>
        <div class="gen-top">${esc(T("가장 많이 먹은 유형"))} <b>${esc(type || "-")}</b>${c.cook ? ` ×${c.cook[1]}` : ""}${c.prod ? `<br>${esc(T("자주 먹은 라면"))} <b>${esc(host.display(c.prod[0]).replace(/\s*\((?:[\d.]+g|100g당)\)\s*$/, ""))}</b> ×${c.prod[1]}` : ""}</div>`;
    }
    const dSum = r.delta == null ? "" : `${r.delta > 0 ? "+" : ""}${r.delta}%`;
    const summary = c.n ? `${T("일 평균 나트륨")} ${Math.round(c.avg).toLocaleString(window.RamenRegion ? window.RamenRegion.numLocale() : "en-US")}mg${dSum ? ` · ${dSum}` : ""}` : T("기록이 쌓이면 표시됩니다");
    return { html: `<section class="gen" id="gen-report"><div class="gen-hd"><b>${esc(T("변화 리포트"))}</b>${seg}</div>${body}</section>`, summary };
  }
  // 접기/펴기 래퍼가 있으면 감싸고, 없으면 카드 그대로.
  function reportCard() {
    const parts = reportParts();
    return window.RamenAcc ? window.RamenAcc.wrap("report", T("변화 리포트"), parts.html.replace(/<div class="gen-hd"><b>[^<]*<\/b>/, `<div class="gen-hd">`), parts.summary, true) : parts.html;
  }

  // 카드 안 버튼(기간 전환·제품 열기)은 문서 하나에서 위임 처리: 화면을 다시 그려도 다시 연결할 필요가 없다.
  document.addEventListener("click", (event) => {
    const seg = event.target.closest("[data-gperiod]");
    if (seg) {
      setPeriod(seg.dataset.gperiod);
      const node = document.getElementById("gen-report");
      if (node) {
        const parts = reportParts();
        node.outerHTML = window.RamenAcc ? parts.html.replace(/<div class="gen-hd"><b>[^<]*<\/b>/, `<div class="gen-hd">`) : parts.html;
        if (window.RamenAcc) window.RamenAcc.setSummary("report", parts.summary);
      }
      return;
    }
    const open = event.target.closest("[data-gopen]");
    if (open) host.open(open.dataset.gopen);
  });

  /* ================= 1. 통합 동기화 ================= */
  const mealSig = (m) => `${m.date}|${m.time}|${mealName(m) || m.title}|${m.category}`;
  const stampOf = (m) => Number(m.upd) || 0;
  function tomb(id) {
    const t = ld(K.tombs, {});
    t[id] = Date.now();
    const cut = Date.now() - 90 * DAY;
    for (const k of Object.keys(t)) if (t[k] < cut) delete t[k];
    sv(K.tombs, t);
  }
  function mergeMeals(theirMeals, theirTombs) {
    const tombs = Object.assign({}, ld(K.tombs, {}));
    for (const [id, ts] of Object.entries(theirTombs || {})) tombs[id] = Math.max(tombs[id] || 0, Number(ts) || 0);
    sv(K.tombs, tombs);
    let mine = host.meals();
    const before = mine.length;
    // 한쪽에서 지운 기록(삭제 시각이 마지막 수정보다 나중)은 양쪽에서 지운다.
    const dead = (m) => tombs[m.id] && tombs[m.id] >= stampOf(m);
    mine = mine.filter((m) => !dead(m));
    const removed = before - mine.length;
    const byId = new Map(mine.map((m) => [String(m.id), m]));
    const bySig = new Map(mine.map((m) => [mealSig(m), m]));
    let added = 0, updated = 0;
    for (const tm of Array.isArray(theirMeals) ? theirMeals : []) {
      if (!tm || tm.id == null || !tm.date || dead(tm)) continue;
      const have = byId.get(String(tm.id)) || bySig.get(mealSig(tm));
      if (!have) { mine.push(tm); byId.set(String(tm.id), tm); bySig.set(mealSig(tm), tm); added += 1; }
      else if (stampOf(tm) > stampOf(have)) { Object.assign(have, tm, { id: have.id }); updated += 1; }
    }
    host.saveMeals(mine);
    return { added, updated, removed };
  }
  function mergeEvo(theirs) {
    const E = window.RamenEvolution;
    if (!E || !theirs || typeof theirs !== "object") return 0;
    const a = E.exportData();
    const b = theirs;
    const out = JSON.parse(JSON.stringify(a));
    out.rules = out.rules || {};
    let touched = 0;
    for (const [id, r] of Object.entries(b.rules || {})) {
      const m = out.rules[id] || { taught: 0, applied: 0, kept: 0, overridden: 0 };
      for (const f of ["taught", "applied", "kept", "overridden"]) m[f] = Math.max(m[f] || 0, Number(r[f]) || 0);
      m.last = Math.max(m.last || 0, Number(r.last) || 0);
      if (!out.rules[id]) touched += 1;
      out.rules[id] = m;
    }
    // 앞면 사진 별칭(글자 조각 → 제품)은 합집합, 횟수·시각은 큰 쪽
    out.aliases = Array.isArray(out.aliases) ? out.aliases : [];
    for (const al of b.aliases || []) {
      if (!al || !al.k || !al.to) continue;
      const cur = out.aliases.find((x) => x.k === al.k && x.to === al.to);
      if (cur) { cur.n = Math.max(cur.n || 1, al.n || 1); cur.last = Math.max(cur.last || 0, al.last || 0); }
      else { out.aliases.push({ k: al.k, to: al.to, n: al.n || 1, last: al.last || 0 }); touched += 1; }
    }
    out.autoFix = Math.max(out.autoFix || 0, Number(b.autoFix) || 0);
    out.anomaly = out.anomaly || { flagged: 0, fixed: 0, confirmed: 0 };
    for (const f of ["flagged", "fixed", "confirmed"]) out.anomaly[f] = Math.max(out.anomaly[f] || 0, Number((b.anomaly || {})[f]) || 0);
    out.ranges = out.ranges || {};
    for (const [k, rg] of Object.entries(b.ranges || {})) {
      const cur = out.ranges[k];
      out.ranges[k] = cur ? [Math.min(cur[0], rg[0]), Math.max(cur[1], rg[1])] : rg;
    }
    if (b.profile && (!out.profile || (b.profile.at || 0) > (out.profile.at || 0))) out.profile = b.profile;
    E.importData(out);
    return touched;
  }
  function mergeMisses(theirs) {
    const m = ld(K.misses, {});
    for (const [id, r] of Object.entries(theirs || {})) {
      if (!r || !r.type) continue;
      const cur = m[id];
      if (!cur) m[id] = r;
      else { cur.n = Math.max(cur.n || 0, r.n || 0); cur.last = Math.max(cur.last || 0, r.last || 0); }
    }
    sv(K.misses, m);
  }
  function mergeContrib(theirs) {
    const list = queue();
    const byId = new Map(list.map((e) => [e.id, e]));
    let n = 0;
    for (const e of Array.isArray(theirs) ? theirs : []) {
      if (!e || !e.id) continue;
      const have = byId.get(e.id);
      if (!have) { list.push(e); byId.set(e.id, e); n += 1; }
      else if ((e.at || 0) > (have.at || 0)) Object.assign(have, e);
      else if (e.exportedAt && !have.exportedAt && (e.at || 0) >= (have.at || 0)) have.exportedAt = e.exportedAt;
    }
    sv(K.contrib, list.slice(-500));
    return n;
  }
  // 내보내기용 추가 데이터(기본 custom/barcodes/ocrLearn 은 앱이 이미 넣는다)
  async function buildExtra() {
    let photos = {};
    try { photos = (await window.RamenThumbs.all()) || {}; } catch (_) { photos = {}; }
    for (const [k, v] of host.userThumbs) if (!photos[k]) photos[k] = v;
    return {
      v: 2,
      meals: host.meals(), tombs: ld(K.tombs, {}),
      photos, noask: ld(K.noask, []),
      evo: window.RamenEvolution ? window.RamenEvolution.exportData() : null,
      contrib: queue(), misses: ld(K.misses, {}),
    };
  }
  async function mergeExtra(data) {
    const r = { meals: 0, mealsUpdated: 0, removed: 0, photos: 0, photoConflicts: 0, evo: 0, contrib: 0 };
    if (Array.isArray(data.meals) || data.tombs) {
      const m = mergeMeals(data.meals, data.tombs);
      r.meals = m.added; r.mealsUpdated = m.updated; r.removed = m.removed;
    }
    if (data.photos && typeof data.photos === "object") {
      for (const [name, url] of Object.entries(data.photos)) {
        if (typeof url !== "string" || !/^data:image\/(jpeg|png|webp);base64,/.test(url) || url.length > 600000) continue;
        const have = host.userThumbs.get(name) || (await window.RamenThumbs.get(name).catch(() => null));
        if (!have) { await window.RamenThumbs.put(name, url); host.userThumbs.set(name, url); r.photos += 1; }
        else if (have !== url) r.photoConflicts += 1;   // 같은 제품에 서로 다른 사진: 내 것을 유지
      }
    }
    if (Array.isArray(data.noask)) sv(K.noask, [...new Set([...ld(K.noask, []), ...data.noask])]);
    if (data.evo) r.evo = mergeEvo(data.evo);
    if (data.misses) mergeMisses(data.misses);
    if (data.contrib) r.contrib = mergeContrib(data.contrib);
    return r;
  }
  function summary(extra) {
    const photos = host.userThumbs.size;
    return T("식단 {m} · 내 DB {a} · 사진 {p} · 바코드 {b} · 학습 {c}", Object.assign({ m: host.meals().length, p: photos }, extra));
  }

  window.RamenGenesis = {
    bind, tomb, view, miss, noteSearch, onRegister, onLink, onFix,
    queueCounts, exportContrib, buildContrib, contribCard, suggestions, suggestCard, reportCard, report, setPeriod,
    buildExtra, mergeExtra, summary,
  };
})();
