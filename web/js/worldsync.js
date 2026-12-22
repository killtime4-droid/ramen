/* 영속(자가 진화) 엔진 — 세계 푸드 DB 자동 확장·최신화.
   ① 결핍 보충: 앱이 스스로 IndexedDB 현황을 진단해 '보유가 가장 적은 나라·식품군'부터 한 번에 한 칸씩 채운다(요청 사이 쿨다운, 오프라인·숨김 상태는 일시정지, 실패는 조용히 다음 주기로).
   ② 신규·수정본 진화: 아래 증분 동기화(last_modified_t)를 18시간마다 돌린다.
   ③ 자가 정화: 껍데기·중복은 저장소에서도 지운다(앱 쪽 clean). 내장·직접 등록 제품은 절대 건드리지 않는다.
   --- 세계 푸드 DB 자동 업데이트(증분 동기화): 무료 Open Food Facts API(키 없음)의 '최근 수정순' 검색으로 새로 올라오거나 고쳐진 제품만 가볍게 받아 IndexedDB 에 병합한다.
   - 12~24시간(18시간)에 한 번, 또는 사용자가 '지금 최신화'를 눌렀을 때만 실행한다. 한 번에 2~3개 나라, 나라당 30건 1쪽(필요하면 2쪽).
   - 이미 가진 바코드는 원본 last_modified_t 가 더 최신일 때만 수정본으로 바꾼다(정보 완성도가 크게 떨어지는 수정본은 건너뜀).
   - 내장 라면 DB(1,224개)와 내가 직접 등록·보정한 제품은 절대 덮어쓰지 않는다. */
(function () {
  const KEY = "ramen-world";
  const EVERY = 18 * 3600 * 1000;
  const QUEUE = ["한국", "일본", "미국", "베트남", "태국", "중국", "프랑스", "독일", "영국", "대만", "싱가포르", "말레이시아", "인도네시아", "인도"];
  const COUNTRIES = ["한국", "일본", "미국", "베트남", "태국", "중국", "프랑스", "독일", "영국"];   // 국가 드롭다운과 같은 주요 나라
  const GROUPS = ["snack", "drink", "porridge", "dairy", "bakery", "canned", "sauce", "alcohol"];
  const MIN_COUNTRY = 50, MIN_CELL = 12, COOLDOWN = 40000, SESSION_MAX = 80;
  const CODE = { 한국: "KR", 일본: "JP", 중국: "CN", 베트남: "VN", 태국: "TH", 인도네시아: "ID", 미국: "US", 대만: "TW", 말레이시아: "MY", 싱가포르: "SG", 인도: "IN" };
  let host = { T: (s) => s, fetched: () => [], protect: () => false, merge: () => {}, items: () => [], base: () => 0, groupOf: () => "other", label: (g) => g, busy: () => false, fill: async () => ({ n: 0, failed: true }), clean: async () => {}, tv: (x) => x };
  let running = false;
  const listeners = new Set();
  const T = (s, v) => host.T(s, v);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  function load() { try { return Object.assign({ lastSyncAt: 0, cursor: 0, per: {}, added: 0, updated: 0 }, JSON.parse(localStorage.getItem(KEY) || "{}")); } catch (_) { return { lastSyncAt: 0, cursor: 0, per: {}, added: 0, updated: 0 }; } }
  function save(s) { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (_) { /* 무시 */ } }
  const notify = (msg) => listeners.forEach((fn) => { try { fn(msg); } catch (_) { /* 무시 */ } });

  async function run(opts) {
    opts = opts || {};
    const S = window.RamenSources, C = window.RamenCategories;
    if (!S || !S.worldPage || !C) return { state: "none" };
    if (running) return { state: "busy" };
    if (navigator.onLine === false) return { state: "offline" };
    const s = load();
    if (!opts.manual && Date.now() - s.lastSyncAt < EVERY) return { state: "fresh" };
    running = true; notify(T("세계 푸드 최신 정보를 확인하는 중…"));
    const take = opts.manual ? 3 : 2;
    const picked = Array.from({ length: take }, (_, i) => QUEUE[(s.cursor + i) % QUEUE.length]);
    const have = new Map(host.fetched().filter((i) => i.barcode).map((i) => [String(i.barcode), i]));
    const names = new Set(host.fetched().map((i) => i.name));
    const res = { state: "done", added: 0, updated: 0, skipped: 0, protectedN: 0, ok: 0, fail: 0 };
    const addList = [], updList = [];
    try {
      for (const country of picked) {
        const per = s.per[country] || { maxT: 0, n: 0 };
        let newest = per.maxT, got = 0;
        for (let page = 1; page <= 2; page += 1) {
          const r = await S.worldPage(country, page, 30);
          if (!r.ok) { res.fail += 1; lastError = { at: Date.now(), text: `${host.tv(country)} · ${T("신규·수정본 확인 중")} · ${r.reason || T("연결 실패")}` }; break; }
          res.ok += 1;
          let fresh = 0;
          for (const it of r.items) {
            const code = String(it.barcode);
            if (host.protect(it)) { res.protectedN += 1; continue; }   // 내장 DB·직접 등록 제품은 건드리지 않는다
            const ex = have.get(code);
            if (!ex) {
              let name = it.name;
              if (names.has(name)) name = `${name} · ${code.slice(-4)}`;
              names.add(name);
              const add = Object.assign({}, it, { name });
              addList.push(add); have.set(code, add); res.added += 1; fresh += 1; got += 1;
            } else if ((it.lmt || 0) > (ex.lmt || 0) && (it.complete || 0) >= (ex.complete || 0) - 1) {
              const upd = Object.assign({}, it, { name: ex.name });   // 사용자가 보던 이름은 유지
              updList.push(upd); have.set(code, upd); res.updated += 1; fresh += 1; got += 1;
            } else res.skipped += 1;
          }
          newest = Math.max(newest, r.maxT || 0);
          if (fresh < r.items.length || r.count < 30) break;   // 이미 아는 제품이 나오면 거기서 멈춘다(증분)
        }
        s.per[country] = { maxT: newest, n: (per.n || 0) + got, at: Date.now() };
      }
      if (res.ok) { s.lastSyncAt = Date.now(); s.cursor = (s.cursor + take) % QUEUE.length; s.added += res.added; s.updated += res.updated; save(s); }
      if (addList.length || updList.length) { await C.itemsPut([...addList, ...updList]); host.merge(addList, updList); }
    } catch (_) { res.state = "error"; }
    running = false;
    res.countries = picked;
    notify(); return res;
  }


  /* ---------- 영속 자가 확장 엔진 ---------- */
  let state = { kind: "idle", country: "", group: "" };
  let lastError = { at: 0, text: "" };   // 마지막 실패 이유(HTTP 코드·시간 초과·연결 실패)를 숨기지 않고 상태 줄에 보여 준다
  let steps = 0, consecFail = 0, pauseUntil = 0, priority = "", timer = null, started = false, inStep = false;
  const bad = {};   // "나라|식품군" → 다시 시도해도 되는 시각
  const setState = (kind, country, group) => { state = { kind, country: country || "", group: group || "" }; notify(); };
  function matrix() {
    const m = {};
    for (const c of COUNTRIES) m[c] = { total: 0 };
    for (const it of host.items()) {
      const row = m[it.country]; if (!row) continue;
      const g = host.groupOf(it);
      if (g === "ramen") continue;   // 면·라면은 내장 DB가 채우므로 '다양한 푸드' 결핍 계산에서 뺀다
      row[g] = (row[g] || 0) + 1; row.total += 1;
    }
    return m;
  }
  function pickCell(forCountry) {
    const m = matrix(), now = Date.now();
    const ok = (c, g) => !(bad[`${g}|${c}`] > now);
    const bestGroup = (c) => GROUPS.filter((g) => ok(c, g)).sort((a, b) => (m[c][a] || 0) - (m[c][b] || 0))[0];
    const order = (list) => list.slice().sort((a, b) => m[a].total - m[b].total || COUNTRIES.indexOf(a) - COUNTRIES.indexOf(b));
    const cands = forCountry ? [forCountry] : [priority, ...order(COUNTRIES.filter((c) => m[c].total < MIN_COUNTRY))].filter(Boolean);
    for (const c of cands) {
      if (!m[c] || (c === priority && m[c].total >= MIN_COUNTRY && !forCountry)) continue;
      const g = bestGroup(c);
      if (g && (forCountry || m[c].total < MIN_COUNTRY || (m[c][g] || 0) < MIN_CELL)) return { country: c, group: g };
    }
    if (forCountry) return null;
    // 모든 나라가 기준치를 넘었으면 칸(나라×식품군) 단위로 가장 빈 곳
    let best = null;
    for (const c of COUNTRIES) for (const g of GROUPS) {
      if (!ok(c, g)) continue;
      const n = m[c][g] || 0;
      if (n < MIN_CELL && (!best || n < best.n)) best = { country: c, group: g, n };
    }
    return best;
  }
  async function step(opts) {
    opts = opts || {};
    if (inStep || running) return { state: "busy" };
    if (navigator.onLine === false) { setState("paused-offline"); return { state: "offline" }; }
    if (!opts.manual && (document.hidden || Date.now() < pauseUntil || steps >= SESSION_MAX)) return { state: "skip" };
    if (host.busy()) return { state: "skip" };   // 사용자가 직접 불러오는 중이면 양보
    const cell = pickCell(opts.country);
    if (!cell) { setState("idle"); return { state: "none" }; }
    inStep = true; steps += 1;
    setState("filling", cell.country, cell.group);
    let r = { n: 0, failed: true };
    try { r = await host.fill(cell.country, cell.group); } catch (_) { r = { n: 0, failed: true }; }
    const key = `${cell.group}|${cell.country}`;
    if (r.failed) { lastError = { at: Date.now(), text: `${host.tv(cell.country)} · ${T(host.label(cell.group))} · ${r.reason || T("연결 실패")}` }; bad[key] = Date.now() + 10 * 60000; consecFail += 1; if (consecFail >= 3) { pauseUntil = Date.now() + 15 * 60000; consecFail = 0; setState("paused-busy"); } }
    else { consecFail = 0; if (!r.n) bad[key] = Date.now() + 6 * 3600000; }   // 더 받을 게 없는 칸은 한참 뒤에 다시
    try { await host.clean(); } catch (_) { /* 정화는 덤 */ }
    inStep = false;
    if (state.kind === "filling") setState("idle");
    return { state: "done", cell, n: r.n || 0, failed: !!r.failed };
  }
  function schedule(ms) {
    clearTimeout(timer);
    timer = setTimeout(loop, ms);
  }
  async function loop() {
    try {
      const s = load();
      if (navigator.onLine === false) { setState("paused-offline"); return schedule(60000); }
      if (Date.now() - s.lastSyncAt >= EVERY && !document.hidden) {
        setState("evolving"); await run({}); try { await host.clean(); } catch (_) { /* 무시 */ }
        if (state.kind === "evolving") setState("idle");
        return schedule(COOLDOWN);
      }
      const r = await step({});
      if (r.state === "none") return schedule(30 * 60000);   // 채울 곳이 없으면 느긋하게
      schedule(r.state === "skip" ? 60000 : COOLDOWN);
    } catch (_) { schedule(5 * 60000); }   // 오류가 나도 조용히 다음 주기로
  }
  function startEngine(delay) {
    if (started) return;
    started = true;
    window.addEventListener("online", () => { setState("idle"); schedule(5000); });
    window.addEventListener("offline", () => { setState("paused-offline"); });
    document.addEventListener("visibilitychange", () => { if (!document.hidden) schedule(3000); });
    schedule(delay || 15000);
  }
  // 사용자가 나라를 고르면: 그 나라의 비(非)라면 푸드가 기준치보다 적을 때 바로(쿨다운 없이) 몇 칸을 연달아 채운다.
  async function prioritize(country) {
    if (!COUNTRIES.includes(country)) return;
    priority = country;
    const m = matrix();
    if (m[country].total >= MIN_COUNTRY) return;
    for (let w = 0; w < 45 && host.busy(); w += 1) await new Promise((r) => setTimeout(r, 2000));   // 사용자가 직접 받는 중이면 끝나길 잠시 기다린다
    for (let i = 0; i < 3; i += 1) {
      if (priority !== country) break;   // 그새 다른 나라를 골랐으면 그쪽이 우선
      const r = await step({ manual: true, country });
      if (r.state !== "done" || r.failed) break;
      if (matrix()[country].total >= MIN_COUNTRY) break;
    }
    schedule(COOLDOWN);
  }
  // '지금 한 사이클 실행': 결핍 보충 2칸 + 신규·수정본 증분 확인
  async function cycle() {
    if (inStep || running) return { state: "busy" };
    let filled = 0, ok = 0;
    for (let i = 0; i < 2; i += 1) { const r = await step({ manual: true }); if (r.state === "done") { filled += r.n; if (!r.failed) ok += 1; } }
    setState("evolving"); const inc = await run({ manual: true }); try { await host.clean(); } catch (_) { /* 무시 */ }
    setState("idle");
    return { state: "done", filled, ok, inc };
  }
  function statusText() {
    if (navigator.onLine === false || state.kind === "paused-offline") return T("오프라인 일시정지");
    if (state.kind === "filling") return T("{c} · {g} 보충 중", { c: host.tv(state.country), g: T(host.label(state.group)) });
    if (state.kind === "evolving") return T("신규·수정본 확인 중");
    if (state.kind === "paused-busy" || Date.now() < pauseUntil) return `${T("서버가 바빠 잠시 쉬는 중")}${lastError.text ? ` (${lastError.text})` : ""}`;
    if (lastError.at && Date.now() - lastError.at < 15 * 60000) return `${T("대기 중")} · ${T("마지막 실패")}: ${lastError.text}`;
    return T("대기 중");
  }

  // 목록·검색 우선순위: 1 = 내 검증 DB·직접 보정, 2 = 같은 나라이면서 영양성분이 충실한 최신 외부 데이터, 3 = 그 밖(타국가 폴백)
  function tier(item, home) {
    if (!item.fetched || item.custom) return 1;
    return item.country === home && (item.complete == null || item.complete >= 3) ? 2 : 3;
  }
  // 상세 '출처' 줄: 기준 국가 · 최종 수정일 · 정보 완성도
  function info(item) {
    const n = item.complete != null ? item.complete : [item.kcal, item.na, item.sugar, item.fat, item.pro].filter((v) => v != null).length;
    const q = n >= 4 ? "높음" : n === 3 ? "보통" : "일부 누락";
    const d = item.lmt ? new Date(item.lmt * 1000) : (item.saved_at ? new Date(item.saved_at) : null);
    const date = d && !Number.isNaN(d.getTime()) ? `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, "0")}.${String(d.getDate()).padStart(2, "0")}` : "";
    return { country: item.country || "", date, quality: q, n };
  }
  function ago(ts) {
    if (!ts) return T("아직 없음");
    const m = Math.round((Date.now() - ts) / 60000);
    if (m < 1) return T("방금");
    if (m < 60) return T("{n}분 전", { n: m });
    const h = Math.round(m / 60);
    return h < 24 ? T("{n}시간 전", { n: h }) : T("{n}일 전", { n: Math.round(h / 24) });
  }
  // 국가 코드별 보유 건수 한 줄: "KR 6,224건 · JP 5,000건 …"(많은 순)
  function countLine() {
    const per = counts();
    return Object.entries(per).filter(([c]) => CODE[c]).sort((a, b) => b[1] - a[1]).map(([c, n]) => `${CODE[c]} ${n.toLocaleString("en-US")}${T("건")}`).join(" · ");
  }
  function counts() {
    const per = {};
    for (const it of host.items()) per[it.country] = (per[it.country] || 0) + 1;
    return per;
  }
  // 최근 수집 요청 3건: 나라/식품군 · HTTP 상태 · 받은 건수 → 통과 건수 (거른 이유)
  function logLines() {
    const S = window.RamenSources, d = (S && S.diag) || [];
    if (!d.length) return " · -";
    return d.slice(0, 3).map((e) => {
      const drop = e.drop ? Object.entries(e.drop).filter(([, n]) => n).map(([k, n]) => `${k} ${n}`).join(", ") : "";
      return `<br>${esc(`${host.tv(e.country || "")} ${e.want || ""} · ${e.err ? e.err : `HTTP ${e.status} · ${e.raw} → ${e.kept}`}${drop ? ` (${drop})` : ""}`)}`;
    }).join("");
  }
  function panel(idp) {
    const s = load(), c = counts(), total = host.items().length, world = host.fetched().length;
    const lines = Object.entries(c).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${esc(host.tv(k))} ${n.toLocaleString("en-US")}`).join(" · ");
    return `<div class="upd wsync" data-idp="${idp}">
      <div class="kv"><span>${esc(T("총 보유 푸드"))}</span><b>${esc(T("{n}건 (내장·내 DB {a} + 세계 푸드 {w})", { n: total.toLocaleString("en-US"), a: (total - world).toLocaleString("en-US"), w: world.toLocaleString("en-US") }))}</b></div>
      <p class="upd-st">${esc(T("국가별"))} · ${lines || "-"}</p>
      <div class="kv"><span>${esc(T("자동 수급 상태"))}</span><b id="${idp}-state">${esc(statusText())}</b></div>
      <p class="upd-st">${esc(T("최근 수집 로그"))}${logLines()}</p>
      <p class="upd-st" id="${idp}-st">${esc(T("마지막 자동 업데이트: {t}", { t: ago(s.lastSyncAt) }))}${s.added || s.updated ? ` · ${esc(T("누적 신규 {a}건 · 수정 {u}건", { a: s.added, u: s.updated }))}` : ""}</p>
      <button type="button" class="ghost block upd-go" id="${idp}-go">${esc(T("지금 한 사이클 실행"))}</button>
      <p class="upd-sum" id="${idp}-sum" aria-live="polite"></p>
    </div>`;
  }
  function bindPanel(idp, onDone) {
    const q = (k) => document.getElementById(`${idp}-${k}`);
    const fn = (msg) => {
      const st = q("state"); if (st) st.textContent = statusText();
      const sum = q("sum"); if (sum && msg) sum.textContent = msg;
    };
    listeners.add(fn);
    if (q("go")) q("go").onclick = async () => {
      const go = q("go"); go.disabled = true;
      const sum = q("sum"); if (sum) sum.textContent = T("세계 푸드 최신 정보를 확인하는 중…");
      const r = await cycle();
      const inc = r.inc || {};
      const text = r.state === "busy" ? T("이미 확인하는 중입니다.")
        : navigator.onLine === false ? T("오프라인입니다. 저장된 데이터로 동작합니다.")
        : (!r.ok && !inc.ok) ? T("오픈푸드DB 서버가 바쁩니다. 잠시 뒤 다시 눌러 주세요.")
        : T("보충 {f}건 · 신규 {a}건 · 수정 {u}건", { f: r.filled || 0, a: inc.added || 0, u: inc.updated || 0 });
      if (sum) sum.textContent = text;
      const st = q("st"); if (st) st.textContent = T("마지막 자동 업데이트: {t}", { t: ago(load().lastSyncAt) });
      if (q("go")) q("go").disabled = false;
      fn();
      if (onDone) onDone(r);
    };
    return () => listeners.delete(fn);
  }
  function autoStart(delay) { startEngine(delay || 15000); }
  function bind(h) { host = Object.assign(host, h); }
  window.RamenWorld = { bind, run, step, cycle, prioritize, autoStart, statusText, counts: () => counts(), countLine, tier, info, panel, bindPanel, load, QUEUE, COUNTRIES, CODE };
})();
