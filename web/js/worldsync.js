/* 세계 푸드 DB 자동 업데이트: 무료 Open Food Facts API(키 없음)의 '최근 수정순' 검색으로 새로 올라오거나 고쳐진 제품만 가볍게 받아 IndexedDB 에 병합한다.
   - 12~24시간(18시간)에 한 번, 또는 사용자가 '지금 최신화'를 눌렀을 때만 실행한다. 한 번에 2~3개 나라, 나라당 30건 1쪽(필요하면 2쪽).
   - 이미 가진 바코드는 원본 last_modified_t 가 더 최신일 때만 수정본으로 바꾼다(정보 완성도가 크게 떨어지는 수정본은 건너뜀).
   - 내장 라면 DB(1,224개)와 내가 직접 등록·보정한 제품은 절대 덮어쓰지 않는다. */
(function () {
  const KEY = "ramen-world";
  const EVERY = 18 * 3600 * 1000;
  const QUEUE = ["한국", "일본", "미국", "베트남", "태국", "중국", "대만", "싱가포르", "말레이시아", "인도네시아", "인도"];
  const CODE = { 한국: "KR", 일본: "JP", 중국: "CN", 베트남: "VN", 태국: "TH", 인도네시아: "ID", 미국: "US", 대만: "TW", 말레이시아: "MY", 싱가포르: "SG", 인도: "IN" };
  let host = { T: (s) => s, fetched: () => [], protect: () => false, merge: () => {}, items: () => [], base: () => 0 };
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
          if (!r.ok) { res.fail += 1; break; }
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
  function counts() {
    const per = {};
    for (const it of host.items()) per[it.country] = (per[it.country] || 0) + 1;
    return per;
  }
  function panel(idp) {
    const s = load(), c = counts(), total = host.items().length, world = host.fetched().length;
    const lines = Object.entries(c).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${esc(host.tv(k))} ${n.toLocaleString("en-US")}`).join(" · ");
    return `<div class="upd wsync" data-idp="${idp}">
      <div class="kv"><span>${esc(T("캐시된 총 제품"))}</span><b>${esc(T("{n}건 (내장·내 DB {a} + 세계 푸드 {w})", { n: total.toLocaleString("en-US"), a: (total - world).toLocaleString("en-US"), w: world.toLocaleString("en-US") }))}</b></div>
      <p class="upd-st">${esc(T("국가별"))} · ${lines || "-"}</p>
      <p class="upd-st" id="${idp}-st">${esc(T("마지막 자동 업데이트: {t}", { t: ago(s.lastSyncAt) }))}${s.added || s.updated ? ` · ${esc(T("누적 신규 {a}건 · 수정 {u}건", { a: s.added, u: s.updated }))}` : ""}</p>
      <button type="button" class="ghost block upd-go" id="${idp}-go">${esc(T("지금 최신화"))}</button>
      <p class="upd-sum" id="${idp}-sum" aria-live="polite"></p>
    </div>`;
  }
  function bindPanel(idp, onDone) {
    const q = (k) => document.getElementById(`${idp}-${k}`);
    const fn = (msg) => { const sum = q("sum"); if (sum && msg) sum.textContent = msg; };
    listeners.add(fn);
    if (q("go")) q("go").onclick = async () => {
      const go = q("go"); go.disabled = true;
      const r = await run({ manual: true });
      const sum = q("sum");
      const text = r.state === "offline" ? T("오프라인입니다. 저장된 데이터로 동작합니다.")
        : r.state === "busy" ? T("이미 확인하는 중입니다.")
        : r.state === "error" || (r.state === "done" && !r.ok) ? T("오픈푸드DB 서버가 바쁩니다. 잠시 뒤 다시 눌러 주세요.")
        : T("신규 {a}건 · 수정 {u}건 · 변경 없음 {s}건", { a: r.added || 0, u: r.updated || 0, s: r.skipped || 0 });
      if (sum) sum.textContent = text;
      const st = q("st"); if (st) st.textContent = T("마지막 자동 업데이트: {t}", { t: ago(load().lastSyncAt) });
      if (q("go")) q("go").disabled = false;
      if (onDone) onDone(r);
    };
    return () => listeners.delete(fn);
  }
  function autoStart(delay) { setTimeout(() => { run({}).catch(() => {}); }, delay || 20000); }
  function bind(h) { host = Object.assign(host, h); }
  window.RamenWorld = { bind, run, autoStart, tier, info, panel, bindPanel, load, QUEUE, CODE };
})();
