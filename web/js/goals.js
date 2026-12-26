/* 목표·체중 (window.RamenGoals)
   - 하루 목표: 열량·탄수화물·단백질·지방. 기본은 내 기준(성별·나이·질환)의 권장 열량을 탄 55%·단 20%·지 25%로 나눈 값, 직접 바꿀 수도 있다.
   - 체중: 날짜마다 한 번(같은 날 다시 적으면 바꿈). 지운 기록은 kg:null 로 남겨 동기화 때 되살아나지 않게 한다.
   - 저장: ramen-goals, ramen-weights (기기 안에만, 백업·동기화 파일에는 genesis.buildExtra 가 넣는다) */
(function () {
  const GOALS = "ramen-goals", WEIGHTS = "ramen-weights";
  const T = (s, v) => (window.I18N ? window.I18N.t(s, v) : String(s).replace(/\{(\w+)\}/g, (m, k) => (v && v[k] != null ? v[k] : "")));
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const read = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (_) { return d; } };
  const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (_) { return false; } };
  const loc = () => (window.RamenRegion ? window.RamenRegion.numLocale() : "en-US");
  const fmt = (n, d = 0) => Number(n).toLocaleString(loc(), { maximumFractionDigits: d, minimumFractionDigits: d });
  const num = (v) => { const x = Number(String(v ?? "").replace(/,/g, "")); return Number.isFinite(x) && x > 0 ? x : null; };
  const day = (d) => { const x = d || new Date(); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`; };
  const SPLIT = { carbo: [0.55, 4], pro: [0.2, 4], fat: [0.25, 9] };   // 열량 비율 · g당 kcal
  let H = null, editing = false;

  /* ---------- 목표 ---------- */
  function auto(ref) {
    const kcal = Math.round((ref && ref.kcal) || 2000);
    const g = (k) => Math.round((kcal * SPLIT[k][0]) / SPLIT[k][1]);
    return { kcal, carbo: g("carbo"), pro: g("pro"), fat: g("fat") };
  }
  function goals(ref) {
    const s = read(GOALS, {}) || {};
    const a = auto(ref);
    return s.auto === false ? { auto: false, kcal: s.kcal || a.kcal, carbo: s.carbo || a.carbo, pro: s.pro || a.pro, fat: s.fat || a.fat, target: s.target || null }
      : Object.assign({ auto: true, target: s.target || null }, a);
  }
  function saveGoals(g) { write(GOALS, Object.assign({}, g, { at: Date.now() })); }

  // 식단 기록의 탄·단·지: 새 기록은 숫자(carbo/pro/fat), 예전 기록은 설명 글에서 읽는다
  const fromDesc = (m, word) => { const r = String(m.description || "").match(new RegExp(`${word}:\\s*([\\d.]+)\\s*g`)); return r ? Number(r[1]) : null; };
  function macro(m, k) {
    if (typeof m[k] === "number") return m[k];
    if (k === "carbo") return fromDesc(m, "탄수화물");
    if (k === "pro") return fromDesc(m, "단백질");
    return null;
  }
  function eaten(list) {
    const out = { kcal: 0, carbo: 0, pro: 0, fat: 0, miss: { carbo: 0, pro: 0, fat: 0 } };
    for (const m of list) {
      out.kcal += Number(m.kcal) || 0;
      for (const k of ["carbo", "pro", "fat"]) { const v = macro(m, k); if (v == null) out.miss[k] += 1; else out[k] += v; }
    }
    return out;
  }

  /* ---------- 체중 ---------- */
  const weights = () => (read(WEIGHTS, []) || []).filter((w) => w && typeof w.d === "string");
  const alive = () => weights().filter((w) => typeof w.kg === "number").sort((a, b) => a.d.localeCompare(b.d));
  function setWeight(d, kg) {
    const all = weights().filter((w) => w.d !== d);
    all.push({ d, kg, at: Date.now() });
    write(WEIGHTS, all.sort((a, b) => a.d.localeCompare(b.d)).slice(-1000));
  }
  function chart(list, target) {
    const pts = list.slice(-30);
    if (pts.length < 2) return "";
    const W = 300, Hh = 90, P = 6;
    const vals = pts.map((p) => p.kg).concat(target ? [target] : []);
    let lo = Math.min(...vals), hi = Math.max(...vals);
    if (hi - lo < 1) { lo -= 0.5; hi += 0.5; }
    const x = (i) => P + (i * (W - 2 * P)) / (pts.length - 1), y = (v) => P + ((hi - v) * (Hh - 2 * P)) / (hi - lo);
    const line = pts.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.kg).toFixed(1)}`).join(" ");
    const goal = target ? `<line class="wg-goal" x1="${P}" x2="${W - P}" y1="${y(target).toFixed(1)}" y2="${y(target).toFixed(1)}"/>` : "";
    return `<svg class="wg-chart" viewBox="0 0 ${W} ${Hh}" role="img" aria-label="${esc(T("체중 변화 그래프"))}">${goal}<path class="wg-line" d="${line}"/>${pts.map((p, i) => `<circle class="wg-dot" cx="${x(i).toFixed(1)}" cy="${y(p.kg).toFixed(1)}" r="2.5"/>`).join("")}</svg>
      <div class="wg-axis"><span>${esc(pts[0].d.slice(5).replace("-", "."))}</span><span>${esc(pts[pts.length - 1].d.slice(5).replace("-", "."))}</span></div>`;
  }

  /* ---------- 화면 ---------- */
  function row(label, have, goal, unit, miss) {
    const pct = goal ? Math.round((have / goal) * 100) : 0;
    const left = goal - have;
    const cls = pct > 110 ? "over" : pct > 90 ? "hot" : "";
    return `<div class="gl-row">
      <div class="gl-head"><b>${esc(T(label))}</b><span>${fmt(have)} / ${fmt(goal)} ${unit}</span></div>
      <div class="bar"><i class="${cls}" style="width:${Math.min(100, pct)}%"></i></div>
      <div class="gl-left">${left >= 0 ? esc(T("{n}{u} 남음", { n: fmt(left), u: unit })) : `<span class="lv-위험">${esc(T("{n}{u} 초과", { n: fmt(-left), u: unit }))}</span>`}${miss ? ` · <span class="muted">${esc(T("{n}건은 값 없음", { n: miss }))}</span>` : ""}</div>
    </div>`;
  }
  // ref: 내 기준 권장량(engine.adjustedRef), done: 오늘 먹은 기록
  function cards(ref, done) {
    const g = goals(ref), e = eaten(done || []);
    const ws = alive(), last = ws[ws.length - 1], prev = ws[ws.length - 2], today = day();
    const todayW = ws.find((w) => w.d === today);
    const diff = last && prev ? last.kg - prev.kg : null;
    const toGo = last && g.target ? last.kg - g.target : null;
    const form = editing ? `
      <div class="gl-form" id="gl-form">
        <label class="gl-check"><input type="checkbox" id="gl-auto" ${g.auto ? "checked" : ""}> ${esc(T("내 기준으로 자동 계산"))}</label>
        <div class="gl-grid">
          ${[["kcal", "열량", "kcal"], ["carbo", "탄수화물", "g"], ["pro", "단백질", "g"], ["fat", "지방", "g"]].map(([k, l, u]) => `<label>${esc(T(l))} (${u})<input class="input" inputmode="numeric" id="gl-${k}" value="${g[k]}" ${g.auto ? "disabled" : ""}></label>`).join("")}
          <label>${esc(T("목표 체중"))} (kg)<input class="input" inputmode="decimal" id="gl-target" value="${g.target || ""}" placeholder="${esc(T("선택"))}"></label>
        </div>
        <button class="primary block" id="gl-save">${esc(T("목표 저장"))}</button>
      </div>` : "";
    return `
      <div class="card gl-card">
        <div class="gl-title"><b>${esc(T("오늘 목표"))}</b><button class="ghost sm" id="gl-edit">${esc(T(editing ? "닫기" : "목표 설정"))}</button></div>
        ${form}
        ${row("열량", e.kcal, g.kcal, "kcal", 0)}
        ${row("탄수화물", e.carbo, g.carbo, "g", e.miss.carbo)}
        ${row("단백질", e.pro, g.pro, "g", e.miss.pro)}
        ${row("지방", e.fat, g.fat, "g", e.miss.fat)}
        <p class="gl-note muted">${esc(T(g.auto ? "내 기준 권장 열량을 탄수화물 55% · 단백질 20% · 지방 25%로 나눈 값입니다." : "직접 정한 목표입니다."))}</p>
      </div>
      <div class="card gl-card">
        <div class="gl-title"><b>${esc(T("체중"))}</b>${last ? `<span>${fmt(last.kg, 1)} kg${diff != null ? ` <small class="${diff > 0 ? "up" : diff < 0 ? "down" : ""}">${diff > 0 ? "+" : ""}${fmt(diff, 1)}</small>` : ""}</span>` : ""}</div>
        <div class="wg-in">
          <input class="input" id="wg-kg" inputmode="decimal" placeholder="${esc(T("오늘 체중 (kg)"))}" value="${todayW ? todayW.kg : ""}">
          <button class="primary" id="wg-save">${esc(T(todayW ? "체중 수정" : "체중 기록"))}</button>
        </div>
        ${toGo != null ? `<p class="gl-left">${esc(Math.abs(toGo) < 0.05 ? T("목표 체중에 도달했어요") : T("목표까지 {n} kg", { n: fmt(Math.abs(toGo), 1) }))}</p>` : ""}
        ${chart(ws, g.target) || `<p class="muted gl-note">${esc(T(ws.length ? "두 번 이상 기록하면 그래프가 보입니다." : "체중을 기록하면 변화가 그래프로 보입니다."))}</p>`}
        ${ws.length ? `<div class="wg-list">${ws.slice(-3).reverse().map((w) => `<span>${esc(w.d.slice(5).replace("-", "."))} · ${fmt(w.kg, 1)} kg <button class="icon-x" data-wg-del="${esc(w.d)}" aria-label="${esc(T("삭제"))}">×</button></span>`).join("")}</div>` : ""}
      </div>`;
  }
  // rerender: 다시 그릴 함수(식단 화면)
  function bindCards(rerender, ref) {
    const $ = (id) => document.getElementById(id);
    if (!$("gl-edit")) return;
    $("gl-edit").onclick = () => { editing = !editing; rerender(); };
    if ($("gl-auto")) $("gl-auto").onchange = () => { for (const k of ["kcal", "carbo", "pro", "fat"]) $(`gl-${k}`).disabled = $("gl-auto").checked; if ($("gl-auto").checked) { const a = auto(ref); for (const k of Object.keys(a)) $(`gl-${k}`).value = a[k]; } };
    if ($("gl-save")) $("gl-save").onclick = () => {
      const g = { auto: $("gl-auto").checked, target: num($("gl-target").value) };
      if (g.target && (g.target < 20 || g.target > 300)) { toast(T("체중은 20~300kg 사이로 입력해 주세요.")); return; }
      if (!g.auto) for (const k of ["kcal", "carbo", "pro", "fat"]) { const v = num($(`gl-${k}`).value); if (!v) { toast(T("목표 값을 숫자로 입력해 주세요.")); return; } g[k] = Math.round(v); }
      saveGoals(g); editing = false; toast(T("목표를 저장했습니다.")); rerender();
    };
    $("wg-save").onclick = () => {
      const kg = num($("wg-kg").value);
      if (!kg || kg < 20 || kg > 300) { toast(T("체중은 20~300kg 사이로 입력해 주세요.")); return; }
      setWeight(day(), Math.round(kg * 10) / 10); toast(T("체중을 기록했습니다.")); rerender();
    };
    document.querySelectorAll("[data-wg-del]").forEach((b) => { b.onclick = () => { if (!confirm(T("이 체중 기록을 지울까요?"))) return; setWeight(b.dataset.wgDel, null); rerender(); }; });
  }
  const toast = (msg) => (H && H.toast ? H.toast(msg) : alert(msg));

  /* ---------- 백업·동기화 ---------- */
  function exportData() { return { goals: read(GOALS, null), weights: weights() }; }
  function merge(data) {
    let n = 0;
    if (data && data.goals && typeof data.goals === "object" && (data.goals.at || 0) > ((read(GOALS, {}) || {}).at || 0)) { write(GOALS, data.goals); n += 1; }
    if (data && Array.isArray(data.weights)) {
      const by = new Map(weights().map((w) => [w.d, w]));
      for (const w of data.weights) {
        if (!w || typeof w.d !== "string" || !(w.kg === null || (typeof w.kg === "number" && w.kg > 0))) continue;
        const have = by.get(w.d);
        if (!have || (w.at || 0) > (have.at || 0)) { by.set(w.d, { d: w.d, kg: w.kg, at: w.at || 0 }); n += 1; }
      }
      write(WEIGHTS, [...by.values()].sort((a, b) => a.d.localeCompare(b.d)).slice(-1000));
    }
    return n;
  }

  window.RamenGoals = { bind: (host) => { H = host; }, goals, auto, eaten, cards, bindCards, weights: alive, exportData, merge };
})();
