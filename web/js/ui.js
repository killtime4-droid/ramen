/* 화면 껍데기(셸): 아치형 하단 탭바 + 가운데 + 버튼, 빠른 실행 시트, 우측 슬라이드 메뉴,
   언더라인 탭, 랭킹(포디움 + 목록), 기준 탭 요약 박스.
   app.js 의 상태·함수는 bind(host) 로 받아 쓴다. 기능은 그대로 두고 겉모양과 길 안내만 맡는다. */
(function () {
  let H = null;
  const bind = (host) => { H = host; };
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const T = (s, v) => (H ? H.t(s, v) : s);
  const num = (n) => Math.round(Number(n) || 0).toLocaleString(window.RamenRegion ? window.RamenRegion.numLocale() : "en-US");

  const PATHS = {
    list: '<path d="M4 11.5L12 5l8 6.5"/><path d="M6 10v9h12v-9"/><path d="M10 19v-5h4v5"/>',
    trophy: '<path d="M8 5h8v4a4 4 0 0 1-8 0z"/><path d="M8 6.5H5v1.5a3 3 0 0 0 3 3M16 6.5h3V8a3 3 0 0 1-3 3"/><path d="M12 13v4M8.5 19.5h7M10 17h4"/>',
    diary: '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 9.5h16M9 3v4M15 3v4"/><path d="M8 13.5h3M8 16.5h6"/>',
    user: '<circle cx="12" cy="8.5" r="3.5"/><path d="M5 20c.8-3.6 3.6-5.5 7-5.5s6.2 1.9 7 5.5"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
    crown: '<path d="M4 18h16M5 8l3.5 4L12 6l3.5 6L19 8l-1.2 10H6.2z"/>',
    chev: '<path d="M9 6l6 6-6 6"/>',
    scan: '<path d="M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8M16 4h2.5A1.5 1.5 0 0 1 20 5.5V8M20 16v2.5a1.5 1.5 0 0 1-1.5 1.5H16M8 20H5.5A1.5 1.5 0 0 1 4 18.5V16"/><path d="M8 8v8M11 8v8M14 8v8M17 8v8"/>',
    camera: '<path d="M4 8.5A1.5 1.5 0 0 1 5.5 7H8l1.5-2h5L16 7h2.5A1.5 1.5 0 0 1 20 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5z"/><circle cx="12" cy="13" r="3.5"/>',
    image: '<rect x="4" y="5" width="16" height="14" rx="2"/><circle cx="9.5" cy="10" r="1.5"/><path d="M20 16l-5-5-8 8"/>',
    scan: '<path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2M8 9v6M11 9v6M14 9v6M17 9v6"/>',
    bowl: '<path d="M4 11h16a8 8 0 0 1-16 0z"/><path d="M9 19.5h6M8 8c0-1.2 1-1.2 1-2.4M12 8c0-1.2 1-1.2 1-2.4M16 8c0-1.2 1-1.2 1-2.4"/>',
    close: '<path d="M6 6l12 12M18 6L6 18"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>',
    moon: '<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>',
    globe: '<circle cx="12" cy="12" r="8"/><path d="M4 12h16M12 4c2.5 2.3 3.5 5 3.5 8s-1 5.7-3.5 8c-2.5-2.3-3.5-5-3.5-8s1-5.7 3.5-8z"/>',
    info: '<circle cx="12" cy="12" r="8"/><path d="M12 11v5M12 8v.4"/>',
    pin: '<path d="M12 20s6-5.2 6-10a6 6 0 1 0-12 0c0 4.8 6 10 6 10z"/><circle cx="12" cy="10" r="2.2"/>',
    share: '<path d="M12 15V4M8 8l4-4 4 4"/><path d="M5 13v5.5A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5V13"/>',
    sync: '<path d="M5 12a7 7 0 0 1 12-4.9L19 9M19 12a7 7 0 0 1-12 4.9L5 15"/><path d="M19 4v5h-5M5 20v-5h5"/>',
  };
  const ic = (name) => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${PATHS[name] || ""}</svg>`;

  /* ---------- 하단 탭바 ---------- */
  const TABS = [["list", "찾기", "list"], ["rank", "랭킹", "trophy"], ["plus"], ["diary", "식단", "diary"], ["settings", "기준", "user"]];
  function navHtml(current) {
    return TABS.map((tab) => {
      if (tab[0] === "plus") {
        return `<span class="fab-slot"><button type="button" class="fab ${current === "camera" ? "on" : ""}" id="fab" aria-label="${esc(T("빠른 실행"))}" aria-haspopup="dialog">${ic("plus")}</button></span>`;
      }
      return `<button type="button" class="${current === tab[0] ? "on" : ""}" data-tab="${tab[0]}"${current === tab[0] ? ' aria-current="page"' : ""}>${ic(tab[2])}<span>${esc(T(tab[1]))}</span></button>`;
    }).join("");
  }
  function bindNav(root) {
    root.querySelectorAll("button[data-tab]").forEach((b) => { b.onclick = () => H.go(b.dataset.tab); });
    const fab = root.querySelector("#fab");
    if (fab) fab.onclick = openSheet;
  }

  /* ---------- 겹침 화면(시트·메뉴) 공통 ---------- */
  function host() { return document.querySelector(".phone") || document.body; }
  function closeAll() {
    document.querySelectorAll(".ov").forEach((n) => n.remove());
    document.removeEventListener("keydown", onKey);
  }
  function onKey(e) { if (e.key === "Escape") closeAll(); }
  function mountOv(cls, html) {
    closeAll();
    const node = document.createElement("div");
    node.className = `ov ${cls}`;
    node.innerHTML = html;
    host().appendChild(node);
    node.addEventListener("click", (e) => { if (e.target.closest("[data-ov-close]")) closeAll(); });
    document.addEventListener("keydown", onKey);
    requestAnimationFrame(() => node.classList.add("open"));
    return node;
  }

  /* ---------- 가운데 + : 빠른 실행 시트 ---------- */
  function openSheet() {
    // 이미 스캔 화면이면 시트의 '카메라 촬영·앨범'이 화면 버튼과 똑같이 겹치므로, 시트 없이 바로 바코드 스캔을 시작한다.
    if (H.isCamera && H.isCamera()) { closeAll(); H.quick("scan"); return; }
    const ok = H.cameraOk();
    const node = mountOv("qs", `
      <div class="ov-bg" data-ov-close></div>
      <div class="qs-sheet" role="dialog" aria-modal="true" aria-label="${esc(T("빠른 실행"))}">
        <div class="qs-grip"></div>
        <div class="qs-title">${esc(T("빠른 실행"))}</div>
        <div class="qs-grid">
          <button type="button" data-act="scan" ${ok ? "" : "disabled"}>${ic("scan")}<span>${esc(T("바코드 스캔"))}</span></button>
          <button type="button" data-act="shoot">${ic("camera")}<span>${esc(T("카메라 촬영"))}</span></button>
          <button type="button" data-act="album">${ic("image")}<span>${esc(T("앨범/파일 선택"))}</span></button>
        </div>
        ${ok ? "" : `<p class="qs-note">${esc(T("HTTPS에서만 카메라 사용 가능"))}</p>`}
      </div>`);
    node.querySelectorAll("[data-act]").forEach((b) => {
      b.onclick = () => { closeAll(); H.quick(b.dataset.act); };
    });
  }

  /* ---------- 우측 ≡ 메뉴 ---------- */
  function sideRows() {
    const dark = document.documentElement.dataset.theme === "dark";
    const ko = H.lang() === "ko";
    const row = (id, icon, label, value) => `<button type="button" class="sd-row" id="${id}">${ic(icon)}<span class="sd-l">${esc(label)}</span>${value ? `<span class="sd-v">${esc(value)}</span>` : ic("chev")}</button>`;
    return `
      <div class="sd-sec">${esc(T("화면"))}</div>
      ${row("lang", "globe", T("언어"), ko ? "English" : "한국어")}
      ${row("theme", dark ? "sun" : "moon", dark ? T("라이트 모드") : T("다크 모드"), "")}
      <div class="sd-sec">${esc(T("설정"))}</div>
      ${row("sd-notice", "info", T("주의 사항 다시 보기"), "")}
      ${row("sd-region", "pin", T("기기 지역으로 다시 맞추기"), "")}
      ${row("sd-sync", "sync", T("통합 동기화"), "")}
      ${H.backup ? row("sd-backup", "share", T("데이터 백업(내보내기)"), "") : ""}
      ${H.restore ? row("sd-restore", "sync", T("데이터 복원(불러오기)"), "") : ""}
      ${H.aiPanel ? `<div class="sd-sec">${esc(T("AI 이미지 인식"))}</div>${H.aiPanel()}` : ""}
      <div class="sd-sec">${esc(T("DB 자동 업데이트"))}</div>
      ${H.updPanel ? H.updPanel() : ""}
      ${H.worldPanel ? `<div class="sd-sec">${esc(T("영속 DB 자동 진화 현황"))}</div>${H.worldPanel()}` : ""}
      <div class="sd-sec">${esc(T("데이터 관리"))}</div>
      ${H.dataPanel ? H.dataPanel() : ""}
      <p class="upd-st" style="margin:10px 0 2px;line-height:1.5">${esc(window.RamenWorld && window.RamenWorld.countLine ? window.RamenWorld.countLine() : "")}</p>
      <p class="upd-st" style="margin:2px 0 8px;line-height:1.5">Powered by Open Food Facts (ODbL)<br>${window.RamenPacks && window.RamenPacks.mfdsLast && window.RamenPacks.mfdsLast().n ? `${esc(T("식품의약품안전처 식품영양성분 DB"))}<br>` : ""}${esc(T("영양 정보는 참고용이며 실제 섭취 전 제품 포장지를 확인하세요"))}</p>
      <button type="button" class="sd-ver" id="sd-health" aria-haspopup="dialog">${esc(H.versionLine())}</button>`;
  }
  function paintSide() {
    const body = document.querySelector(".sd-body");
    if (!body) return;
    body.innerHTML = sideRows();
    bindSide();
  }
  function bindSide() {
    const $ = (id) => document.getElementById(id);
    $("lang").onclick = () => { H.toggleLang(); closeAll(); openSide(); };
    $("theme").onclick = () => { H.toggleTheme(); paintSide(); };
    $("sd-notice").onclick = () => { closeAll(); H.notice(); };
    $("sd-region").onclick = () => { closeAll(); H.redetect(); };
    $("sd-sync").onclick = () => { closeAll(); H.go("settings"); };
    if ($("sd-backup")) $("sd-backup").onclick = () => H.backup();
    if ($("sd-restore")) $("sd-restore").onclick = () => { closeAll(); H.restore(); };
    if (H.worldBind) H.worldBind((r) => { if (r && r.state === "done") paintSide(); });
    if (H.dataBind) H.dataBind();
    if (H.aiBind) H.aiBind(paintSide);
    $("sd-health").onclick = () => { closeAll(); H.health(); };
    if (H.updBind) H.updBind((r) => { if (!r) paintSide(); });
  }
  function openSide() {
    mountOv("sd", `
      <div class="ov-bg" data-ov-close></div>
      <aside class="sd-panel" role="dialog" aria-modal="true" aria-label="${esc(T("메뉴"))}">
        <div class="sd-hd"><b>${esc(T("메뉴"))}</b><button type="button" class="sd-x" data-ov-close aria-label="${esc(T("닫기"))}">${ic("close")}</button></div>
        <div class="sd-body">${sideRows()}</div>
      </aside>`);
    bindSide();
  }
  const menuButton = () => `<button type="button" class="menu-btn" id="menu" aria-label="${esc(T("메뉴"))}" aria-haspopup="dialog">${ic("menu")}</button>`;
  function bindMenu() { const b = document.getElementById("menu"); if (b) b.onclick = openSide; }

  /* ---------- 언더라인 탭 ---------- */
  function underTabs(id, tabs, current) {
    return `<div class="utabs" id="${id}" role="tablist">${tabs.map(([v, label]) => `<button type="button" role="tab" aria-selected="${current === v}" class="${current === v ? "on" : ""}" data-v="${esc(v)}">${esc(T(label))}</button>`).join("")}</div>`;
  }
  function bindUnder(id, fn) {
    const root = document.getElementById(id);
    if (root) root.querySelectorAll("button").forEach((b) => { b.onclick = () => fn(b.dataset.v); });
  }

  /* ---------- 랭킹 ---------- */
  const RK = { tab: "na" };
  const RK_TABS = [["na", "저나트륨"], ["kcal", "저열량"], ["freq", "자주 먹은"], ["mine", "내 별점"]];
  function rankData(tab) {
    if (tab === "freq") {
      const cnt = new Map();
      H.meals().filter((m) => m.status === "완료").forEach((m) => {
        const n = H.mealName(m);
        const it = n && H.findItem(n);
        if (it) cnt.set(it.name, (cnt.get(it.name) || 0) + 1);
      });
      return [...cnt.entries()].sort((a, b) => b[1] - a[1]).slice(0, 20).map(([name, c]) => ({ item: H.findItem(name), val: c, unit: "×" }));
    }
    if (tab === "mine") {
      const R = window.RamenInsight.reviews;
      return R.list().filter((r) => r.stars || r.again)
        .sort((a, b) => b.stars - a.stars || Number(b.again) - Number(a.again) || b.upd - a.upd)
        .map((r) => ({ item: H.findItem(r.name), val: r.stars, unit: "★", again: r.again }))
        .filter((r) => r.item).slice(0, 30);
    }
    const key = tab === "kcal" ? "kcal" : "na";
    const list = H.items().filter((it) => it[key] != null && it[key] > 0 && !(it._audit && it._audit.check) && (!it.weight || it.weight >= 60));
    list.sort((a, b) => a[key] - b[key] || H.dn(a).localeCompare(H.dn(b), "ko"));
    return list.slice(0, 20).map((item) => ({ item, val: item[key], unit: key === "kcal" ? "kcal" : "mg" }));
  }
  const sc = (item) => window.RamenInsight.badge(window.RamenInsight.itemScore(item));
  const valHtml = (r) => (r.unit === "★" ? `<b>★${r.val || "-"}</b>${r.again ? "<small>↻</small>" : ""}` : r.unit === "×" ? `<b>×${num(r.val)}</b>` : `<b>${num(r.val)}</b><small>${r.unit}</small>`);
  function podiumCard(r, rank) {
    const nm = H.dn(r.item).replace(/\s*\((?:[\d.]+g|100g당)\)\s*$/, "");
    return `<button type="button" class="pd p${rank}" data-name="${esc(r.item.name)}">
      <span class="pd-badge">${rank === 1 ? ic("crown") : ""}<i>${rank}</i></span>
      <span class="pd-name">${esc(nm)}</span>
      <span class="pd-val">${valHtml(r)}</span>
      ${sc(r.item)}
      <span class="pd-step"></span>
    </button>`;
  }
  function rankHtml() {
    const rows = rankData(RK.tab);
    let body;
    if (!rows.length) {
      body = `<div class="empty">${esc(T(RK.tab === "freq" ? "먹은 기록이 쌓이면 표시됩니다" : RK.tab === "mine" ? "상세 화면에서 별점을 남기면 모입니다" : "조건에 맞는 제품 없음"))}</div>`;
    } else {
      const top = rows.slice(0, 3);
      const order = [top[1] && [top[1], 2], top[0] && [top[0], 1], top[2] && [top[2], 3]].filter(Boolean);
      body = `<div class="podium">${order.map(([r, k]) => podiumCard(r, k)).join("")}</div>
        <div class="rk-list">${rows.slice(3).map((r, i) => {
          const nm = H.dn(r.item).replace(/\s*\((?:[\d.]+g|100g당)\)\s*$/, "");
          return `<button type="button" class="rk-row" data-name="${esc(r.item.name)}"><span class="rk-n">${i + 4}</span><span class="rk-nm"><b>${esc(nm)}</b><small>${esc(H.brand(r.item))} · ${esc(H.tv(r.item.country))}</small></span>${sc(r.item)}<span class="rk-v">${valHtml(r)}</span></button>`;
        }).join("")}</div>`;
    }
    return `<div class="rank">${underTabs("rk-tabs", RK_TABS, RK.tab)}<p class="rk-cap">${esc(T(RK.tab === "freq" ? "내가 먹은 횟수 기준" : RK.tab === "mine" ? "내 별점·재구매 기준" : "정보가 확실한 제품만 · 60g 이상"))}</p>${body}</div>`;
  }
  function renderRank() {
    document.getElementById("main").innerHTML = rankHtml();
    bindUnder("rk-tabs", (v) => { RK.tab = v; renderRank(); });
    document.querySelectorAll("#main [data-name]").forEach((b) => { b.onclick = () => H.open(b.dataset.name); });
  }

  /* ---------- 기준 탭 2칸 요약 ---------- */
  function summaryBox(learnCount) {
    const today = H.today();
    const days = new Map();
    const from = new Date(today + "T00:00:00"); from.setDate(from.getDate() - 6);
    H.meals().filter((m) => m.status === "완료" && m.date && new Date(m.date + "T00:00:00") >= from).forEach((m) => {
      days.set(m.date, (days.get(m.date) || 0) + (Number(m.na) || 0));
    });
    const avg = days.size ? [...days.values()].reduce((a, b) => a + b, 0) / days.size : null;
    const st = window.RamenEvolution ? window.RamenEvolution.stats(learnCount) : null;
    return `<div class="sumbox">
      <div><span class="k">${esc(T("평균 나트륨"))}</span><span class="v">${avg == null ? "-" : num(avg)}<small>mg</small></span><span class="s">${esc(avg == null ? T("기록이 쌓이면 표시됩니다") : T("최근 7일 · 하루 평균"))}</span></div>
      <div><span class="k">${esc(T("진화 레벨"))}</span><span class="v">${st ? `Lv.${st.level}` : "-"}</span><span class="s">${esc(st ? T(st.name) : "")}</span></div>
    </div>`;
  }

  window.RamenUI = { bind, ic, navHtml, bindNav, closeAll, menuButton, bindMenu, underTabs, bindUnder, renderRank, summaryBox, openSide, openSheet };
})();
