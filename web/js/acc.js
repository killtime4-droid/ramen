/* 부분별 접기/펴기(아코디언).
   - wrap(id, 제목, 본문HTML, 한 줄 요약, 기본펼침) → 제목 줄 전체가 버튼. 접힌 상태에서만 요약이 보인다.
   - bar([[id, 기본펼침], …]) → [모두 접기 / 모두 펼치기] 토글 한 줄.
   - 열림/닫힘은 localStorage "ramen-acc"에만 저장한다(동기화·백업 파일에는 넣지 않는다).
   - 저장소를 못 쓰면 이번 실행 동안만 메모리에 둔다. */
(function () {
  const KEY = "ramen-acc";
  const T = (s, v) => (window.I18N ? window.I18N.t(s, v) : String(s).replace(/\{(\w+)\}/g, (m, k) => (v && v[k] != null ? v[k] : "")));
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  let mem = null;
  function load() {
    if (mem) return mem;
    try { const v = JSON.parse(localStorage.getItem(KEY)); return v && typeof v === "object" ? v : {}; } catch (_) { return {}; }
  }
  function save(obj) { mem = obj; try { localStorage.setItem(KEY, JSON.stringify(obj)); } catch (_) { /* 메모리로만 유지 */ } }
  function isOpen(id, def) { const s = load(); return id in s ? !!s[id] : def !== false; }
  const CHEV = '<svg class="acc-chev i" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';

  function wrap(id, title, body, summary, def) {
    const open = isOpen(id, def);
    return `<section class="acc" data-acc="${esc(id)}" data-open="${open ? 1 : 0}">
      <button type="button" class="acc-hd" aria-expanded="${open}" aria-controls="acc-b-${esc(id)}">
        <span class="acc-t">${esc(title)}</span>
        <span class="acc-sum">${esc(summary || "")}</span>
        ${CHEV}
      </button>
      <div class="acc-body" id="acc-b-${esc(id)}"${open ? "" : " hidden"}>${body}</div>
    </section>`;
  }

  function allLabel(open) { return T(open ? "모두 접기" : "모두 펼치기"); }
  function bar(ids) {
    const open = (ids || []).every(([id, def]) => isOpen(id, def));
    return `<div class="acc-bar"><button type="button" class="acc-all" data-acc-all data-state="${open ? "open" : "closed"}">${esc(allLabel(open))}</button></div>`;
  }

  function apply(node, open) {
    node.dataset.open = open ? "1" : "0";
    const hd = node.querySelector(".acc-hd");
    const body = node.querySelector(".acc-body");
    if (hd) hd.setAttribute("aria-expanded", String(open));
    if (body) body.hidden = !open;
  }
  function setSummary(id, text) {
    const n = document.querySelector(`.acc[data-acc="${CSS && CSS.escape ? CSS.escape(id) : id}"] .acc-sum`);
    if (n) n.textContent = text || "";
  }
  function syncBars() {
    const accs = [...document.querySelectorAll("main .acc")];
    const open = accs.length > 0 && accs.every((a) => a.dataset.open === "1");
    document.querySelectorAll("[data-acc-all]").forEach((b) => { b.dataset.state = open ? "open" : "closed"; b.textContent = allLabel(open); });
  }

  document.addEventListener("click", (e) => {
    const all = e.target.closest && e.target.closest("[data-acc-all]");
    if (all) {
      const accs = [...document.querySelectorAll("main .acc")];
      const target = all.dataset.state !== "open";   // 지금 모두 열려 있으면 접고, 아니면 모두 연다
      const s = Object.assign({}, load());
      accs.forEach((a) => { apply(a, target); s[a.dataset.acc] = target; });
      save(s);
      syncBars();
      return;
    }
    const hd = e.target.closest && e.target.closest(".acc-hd");
    if (!hd) return;
    const node = hd.closest(".acc");
    const next = node.dataset.open !== "1";
    apply(node, next);
    const s = Object.assign({}, load());
    s[node.dataset.acc] = next;
    save(s);
    syncBars();
  });

  window.RamenAcc = { wrap, bar, setSummary, isOpen };
})();
