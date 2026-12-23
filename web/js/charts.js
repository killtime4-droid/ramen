/* 차트: 외부 라이브러리 없이 순수 SVG. 색은 CSS 변수(.ch-*)로만 정해 라이트/다크가 자동 연동된다.
   - 도넛(3대 영양소) · 기준 대비 게이지 · 국물 시뮬레이션 스텝 바
   - 식단 추이(7/30일) · 유형 분포 · 섭취 시간대 · 찾기 탭 인라인 분포 바
   모든 수치는 num()으로 걸러 NaN·null·음수가 그려지지 않고, 데이터가 없으면 안내 문구만 보여 준다. */
(function () {
  const T = (s, v) => (window.I18N ? window.I18N.t(s, v) : String(s).replace(/\{(\w+)\}/g, (m, k) => (v && v[k] != null ? v[k] : "")));
  const isEn = () => !!(window.I18N && window.I18N.lang === "en");
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const num = (x) => { const n = Number(x); return Number.isFinite(n) && n > 0 ? n : 0; };
  const nloc = () => { try { return window.RamenRegion ? window.RamenRegion.numLocale() : "en-US"; } catch (_) { return "en-US"; } };
  const fmt = (x) => Math.round(num(x)).toLocaleString(nloc());
  // 월/일 표기 순서는 기기 지역을 따른다(미국 12/19, 그 밖 지역 19/12 등). 구분자는 "/" 로 통일.
  const mdLabel = (d) => {
    try {
      const parts = new Intl.DateTimeFormat(nloc(), { month: "numeric", day: "numeric" }).formatToParts(d);
      const order = parts.filter((p) => p.type === "month" || p.type === "day").map((p) => p.value);
      if (order.length === 2) return order.join("/");
    } catch (_) { /* 기본 표기 */ }
    return `${d.getMonth() + 1}/${d.getDate()}`;
  };
  const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const W = 328;
  let host = { meals: () => [], lookup: () => null, ref: () => ({ na: 2000, kcal: 2000 }) };
  const st = { range: 7, metric: "na" };
  function bind(h) { host = Object.assign(host, h); }

  const empty = (text) => `<div class="ch-empty">${esc(T(text))}</div>`;
  const svg = (h, body, cls, label) => `<svg class="ch ${cls || ""}" viewBox="0 0 ${W} ${h}" width="100%" role="img" aria-label="${esc(label || "")}" preserveAspectRatio="xMidYMid meet">${body}</svg>`;

  /* ---------- 3대 영양소 도넛 ---------- */
  function donut(macros, kcal) {
    const parts = (macros || []).map((m) => ({ name: m.name, v: num(m.kcal) }));
    const sum = parts.reduce((s, p) => s + p.v, 0);
    if (!sum) return empty("영양 정보 없음");
    const R = 38, C = 2 * Math.PI * R;
    const live = parts.filter((p) => p.v > 0).length;
    const gap = live > 1 ? 2 : 0;
    let off = 0;
    const segs = parts.map((p, i) => {
      const len = (C * p.v) / sum;
      const draw = Math.max(0, len - gap);
      const pct = Math.round((p.v / sum) * 100);
      const tip = `${T(p.name)} ${fmt(p.v)}kcal · ${pct}%`;
      const out = p.v > 0 ? `<circle class="ch-seg s${i}" cx="60" cy="60" r="${R}" stroke-dasharray="${draw.toFixed(2)} ${(C - draw).toFixed(2)}" stroke-dashoffset="${(-off).toFixed(2)}" data-tip="${esc(tip)}"/>` : "";
      off += len;
      return out;
    }).join("");
    const donutSvg = `<svg class="ch ch-donut" viewBox="0 0 120 120" width="120" height="120" role="img" aria-label="${esc(T("열량 구성"))}"><circle class="ch-track" cx="60" cy="60" r="${R}"/><g transform="rotate(-90 60 60)">${segs}</g><text class="ch-big" x="60" y="60" text-anchor="middle">${fmt(kcal != null ? kcal : sum)}</text><text class="ch-sm" x="60" y="76" text-anchor="middle">kcal</text></svg>`;
    const legend = parts.map((p, i) => `<li data-tip="${esc(`${T(p.name)} ${fmt(p.v)}kcal`)}"><i class="d s${i}"></i><span>${esc(T(p.name))}</span><b>${Math.round((p.v / sum) * 100)}%</b></li>`).join("");
    return `<div class="ch-donut-wrap">${donutSvg}<ul class="ch-legend">${legend}</ul></div>`;
  }

  /* ---------- 1일 기준 대비 게이지 ---------- */
  // rows: [{label, value, unit, pct, ref}]  pct 는 기준 100 기준의 숫자
  function gauges(rows) {
    const list = (rows || []).filter((r) => r && r.pct != null);
    if (!list.length) return empty("영양 정보 없음");
    const maxPct = Math.max(100, ...list.map((r) => num(r.pct)));
    const scale = Math.min(200, Math.max(150, Math.ceil(maxPct / 50) * 50));
    const rowH = 38, top = 2, H = top + list.length * rowH + 14;
    const x100 = (W * 100) / scale;
    const body = list.map((r, i) => {
      const p = num(r.pct);
      const y = top + i * rowH;
      const w = Math.min(p, scale) / scale * W;
      const over = p > 100;
      const tip = `${T(r.label)} ${r.value == null ? "-" : fmt(r.value) + r.unit}${r.ref ? ` · ${T("기준 {n}", { n: fmt(r.ref) + r.unit })}` : ""} · ${r.value == null ? "" : `${Math.round(p)}%`}`;
      return `<g data-tip="${esc(tip)}"><rect x="0" y="${y}" width="${W}" height="${rowH}" fill="transparent"/>
        <text class="ch-t" x="0" y="${y + 12}">${esc(T(r.label))}</text>
        <text class="ch-v${over ? " over" : ""}" x="${W}" y="${y + 12}" text-anchor="end">${r.value == null ? esc(T("정보 없음")) : fmt(r.value)}${r.value == null ? "" : `<tspan class="ch-u">${esc(r.unit)}</tspan>  ${Math.round(p)}%`}</text>
        <rect class="ch-track-r" x="0" y="${y + 19}" width="${W}" height="6" rx="3"/>
        ${w > 0 ? `<rect class="ch-fill${over ? " over" : ""}" x="0" y="${y + 19}" width="${Math.max(w, 3).toFixed(1)}" height="6" rx="3"/>` : ""}
        ${p > scale ? `<text class="ch-v over" x="${W}" y="${y + 36}" text-anchor="end">›</text>` : ""}
      </g>`;
    }).join("");
    const line = `<line class="ch-ref" x1="${x100.toFixed(1)}" x2="${x100.toFixed(1)}" y1="${top + 14}" y2="${H - 12}"/><text class="ch-sm" x="${x100.toFixed(1)}" y="${H - 1}" text-anchor="middle">${esc(T("기준 100%"))}</text>`;
    return svg(H, body + line, "ch-gauges", T("1일 권장량 대비"));
  }

  /* ---------- 국물 시뮬레이션 스텝 바 ---------- */
  function steps(rows, remaining) {
    const list = (rows || []).filter((r) => r && Number.isFinite(Number(r.mg)));
    if (!list.length) return "";
    const maxMg = Math.max(1, ...list.map((r) => num(r.mg)));
    const rem = num(remaining);
    const scale = Math.max(maxMg, rem > 0 && rem <= maxMg * 1.5 ? rem : 0) * 1.02;
    const rowH = 34, top = 2, H = top + list.length * rowH + (rem > 0 ? 12 : 0);
    const body = list.map((r, i) => {
      const y = top + i * rowH;
      const w = (num(r.mg) / scale) * W;
      const tip = `${r.label} · ${fmt(r.mg)}mg${r.saved > 0 ? ` · -${fmt(r.saved)}mg` : ""}`;
      return `<g data-tip="${esc(tip)}"><rect x="0" y="${y}" width="${W}" height="${rowH}" fill="transparent"/>
        <text class="ch-t${r.best ? " strong" : ""}" x="0" y="${y + 12}">${esc(r.label)}</text>
        <text class="ch-v" x="${W}" y="${y + 12}" text-anchor="end">${r.saved > 0 ? `<tspan class="ch-save">-${fmt(r.saved)}</tspan>  ` : ""}${fmt(r.mg)}<tspan class="ch-u">mg</tspan></text>
        <rect class="ch-track-r" x="0" y="${y + 18}" width="${W}" height="8" rx="2"/>
        <rect class="ch-fill step${r.best ? "" : " dim"}" x="0" y="${y + 18}" width="${Math.max(w, 2).toFixed(1)}" height="8" rx="2"/></g>`;
    }).join("");
    let line = "";
    if (rem > 0 && rem <= scale) {
      const x = (rem / scale) * W;
      line = `<line class="ch-ref" x1="${x.toFixed(1)}" x2="${x.toFixed(1)}" y1="${top + 14}" y2="${H - 12}"/><text class="ch-sm" x="${Math.min(Math.max(x, 40), W - 40).toFixed(1)}" y="${H - 1}" text-anchor="middle">${esc(T("남은 기준 {n}mg", { n: fmt(rem) }))}</text>`;
    }
    return svg(H, body + line, "ch-steps", T("국물 시뮬레이션"));
  }

  /* ---------- 식단 추이 ---------- */
  function dayKey(i, now) { const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i); return d; }
  function series(n, metric, now) {
    const sums = {};
    for (const m of host.meals()) {
      if (!m || m.status !== "완료" || !m.date) continue;
      sums[m.date] = (sums[m.date] || 0) + num(m[metric]);
    }
    const out = [];
    for (let i = n - 1; i >= 0; i--) { const d = dayKey(i, now); out.push({ d, key: ymd(d), v: sums[ymd(d)] || 0 }); }
    return out;
  }
  function dayLabel(d) {
    const wd = d.toLocaleDateString(isEn() ? "en-US" : "ko-KR", { weekday: "short" });
    return `${mdLabel(d)}${isEn() ? ` (${wd})` : `(${wd})`}`;
  }
  function trend(metric, n, now) {
    now = now || new Date();
    const ref = num(host.ref()[metric]) || (metric === "kcal" ? 2000 : 2000);
    const data = series(n, metric, now);
    const logged = data.filter((x) => x.v > 0);
    if (!logged.length) return { html: empty("기록이 쌓이면 표시됩니다"), caption: "" };
    const maxV = Math.max(...data.map((x) => x.v));
    const yMax = Math.max(ref * 1.18, maxV * 1.08, 1);
    const H = 150, top = 18, bot = 20, ph = H - top - bot;
    const y = (v) => top + ph - (v / yMax) * ph;
    const PW = W - 70;   // 오른쪽 70px는 기준선 라벨 자리(막대와 겹치지 않게)
    const slot = PW / n, bw = Math.max(3, Math.min(26, slot * (n > 14 ? 0.62 : 0.5)));
    const unit = metric === "kcal" ? "kcal" : "mg";
    const bars = data.map((x, i) => {
      const cx = i * slot + slot / 2;
      const over = x.v > ref;
      const h = x.v > 0 ? Math.max(2, (x.v / yMax) * ph) : 0;
      const tip = x.v > 0 ? T("{d} · {v}{u} · 기준의 {p}%", { d: dayLabel(x.d), v: fmt(x.v), u: unit, p: Math.round((x.v / ref) * 100) }) : T("{d} · 기록 없음", { d: dayLabel(x.d) });
      const lbl = mdLabel(x.d);
      const keep = n <= 7 || (n - 1 - i) % 7 === 0;
      return `<g data-tip="${esc(tip)}"><rect x="${(cx - slot / 2).toFixed(1)}" y="${top}" width="${slot.toFixed(1)}" height="${ph + bot}" fill="transparent"/>
        ${h ? `<rect class="ch-bar${over ? " over" : ""}" x="${(cx - bw / 2).toFixed(1)}" y="${(top + ph - h).toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}" rx="${bw > 6 ? 2 : 1}"/>` : `<line class="ch-tick" x1="${(cx - bw / 2).toFixed(1)}" x2="${(cx + bw / 2).toFixed(1)}" y1="${top + ph - 0.5}" y2="${top + ph - 0.5}"/>`}
        ${keep ? `<text class="ch-sm" x="${cx.toFixed(1)}" y="${H - 5}" text-anchor="middle">${lbl}</text>` : ""}</g>`;
    }).join("");
    const yr = y(ref).toFixed(1);
    const base = `<line class="ch-axis" x1="0" x2="${PW}" y1="${top + ph}" y2="${top + ph}"/><line class="ch-ref" x1="0" x2="${PW + 4}" y1="${yr}" y2="${yr}"/><text class="ch-sm" x="${W}" y="${(Number(yr) + 3.5).toFixed(1)}" text-anchor="end">${esc(T("기준 {n}", { n: fmt(ref) + unit }))}</text>`;
    const days = data.filter((x) => x.v > 0);
    const avg = days.reduce((s, x) => s + x.v, 0) / days.length;
    const overDays = days.filter((x) => x.v > ref).length;
    const caption = `${T("일 평균 {n}", { n: fmt(avg) + unit })} · ${T("기준 초과 {n}일", { n: overDays })} · ${T("기록 {n}일", { n: days.length })}`;
    return { html: svg(H, base + bars, "ch-trend", T("섭취 추이")), caption };
  }

  /* ---------- 유형 분포 · 시간대 ---------- */
  function recentDone(n, now) {
    const from = ymd(dayKey(n - 1, now)), to = ymd(now);
    return host.meals().filter((m) => m && m.status === "완료" && m.date >= from && m.date <= to);
  }
  function mealItem(m) {
    const name = m.item || ((/식단 기록:\s*(.+?)\s*\(x[\d.]+배\)/.exec(m.title || "") || [])[1]);
    return name ? host.lookup(name) : null;
  }
  function stackBar(title, rows) {
    const total = rows.reduce((s, r) => s + r.n, 0);
    if (!total) return "";
    const segs = rows.filter((r) => r.n > 0).map((r, i) => ({ ...r, i }));
    let x = 0;
    const bars = segs.map((r) => {
      const w = (r.n / total) * W;
      const tip = `${T(r.label)} ${T("{n}회", { n: r.n })} · ${Math.round((r.n / total) * 100)}%`;
      const out = `<rect class="ch-seg-r s${r.i}" x="${x.toFixed(1)}" y="0" width="${Math.max(0, w - (segs.length > 1 ? 2 : 0)).toFixed(1)}" height="12" rx="2" data-tip="${esc(tip)}"/>`;
      x += w; return out;
    }).join("");
    const legend = segs.map((r) => `<li data-tip="${esc(`${T(r.label)} ${T("{n}회", { n: r.n })}`)}"><i class="d s${r.i}"></i><span>${esc(T(r.label))}</span><b>${Math.round((r.n / total) * 100)}%</b></li>`).join("");
    return `<div class="ch-stack"><div class="ch-cap">${esc(T(title))}</div>${svg(12, bars, "ch-stackbar", T(title))}<ul class="ch-legend inline">${legend}</ul></div>`;
  }
  const lastSum = { type: "", time: "" };   // 접힌 아코디언의 한 줄 요약용
  function typeMix(n, now) {
    const list = recentDone(n, now);
    const kinds = { 국물: 0, 비빔: 0, 볶음: 0, 짜장: 0 }, forms = { 봉지: 0, 컵: 0 };
    let known = 0;
    for (const m of list) {
      const it = mealItem(m);
      if (!it) continue;
      known += 1;
      let kind = it.broth === false ? "볶음" : "국물";
      try { const s = window.RamenThumbs && window.RamenThumbs.styleOf ? window.RamenThumbs.styleOf(it) : null; const map = { soup: "국물", bibim: "비빔", fried: "볶음", jjajang: "짜장" }; if (s && map[s.kind]) kind = map[s.kind]; } catch (_) { /* 기본값 */ }
      kinds[kind] += 1;
      forms[it.form === "컵라면" ? "컵" : "봉지"] += 1;
    }
    if (!known) { lastSum.type = ""; return empty("기록이 쌓이면 표시됩니다"); }
    const topK = Object.entries(kinds).sort((a, b) => b[1] - a[1])[0];
    const topF = Object.entries(forms).sort((a, b) => b[1] - a[1])[0];
    lastSum.type = `${T(topK[0])} ${Math.round((topK[1] / known) * 100)}% · ${T(topF[0])} ${Math.round((topF[1] / known) * 100)}%`;
    return stackBar("조리 유형", Object.entries(kinds).map(([label, c]) => ({ label, n: c }))) + stackBar("봉지 · 컵", Object.entries(forms).map(([label, c]) => ({ label, n: c })));
  }
  const SLOTS = ["아침", "점심", "저녁", "간식", "야식"];
  function timeOfDay(n, now) {
    const list = recentDone(n, now);
    const c = Object.fromEntries(SLOTS.map((s) => [s, 0]));
    for (const m of list) { const k = SLOTS.includes(m.category) ? m.category : null; if (k) c[k] += 1; }
    const total = SLOTS.reduce((s, k) => s + c[k], 0);
    if (!total) { lastSum.time = ""; return empty("기록이 쌓이면 표시됩니다"); }
    const max = Math.max(...SLOTS.map((k) => c[k]));
    const topS = SLOTS.reduce((a, k) => (c[k] > c[a] ? k : a), SLOTS[0]);
    lastSum.time = `${T(topS)} ${Math.round((c[topS] / total) * 100)}%`;
    const rowH = 24;
    const body = SLOTS.map((k, i) => {
      const y = i * rowH, w = (c[k] / max) * (W - 92);
      const tip = `${T(k)} ${T("{n}회", { n: c[k] })} · ${Math.round((c[k] / total) * 100)}%`;
      return `<g data-tip="${esc(tip)}"><rect x="0" y="${y}" width="${W}" height="${rowH}" fill="transparent"/>
        <text class="ch-t" x="0" y="${y + 15}">${esc(T(k))}</text>
        <rect class="ch-track-r" x="40" y="${y + 8}" width="${W - 92}" height="8" rx="2"/>
        ${w > 0 ? `<rect class="ch-fill step${c[k] === max ? "" : " dim"}" x="40" y="${y + 8}" width="${Math.max(w, 2).toFixed(1)}" height="8" rx="2"/>` : ""}
        <text class="ch-v" x="${W}" y="${y + 15}" text-anchor="end">${Math.round((c[k] / total) * 100)}%<tspan class="ch-u"> · ${c[k]}</tspan></text></g>`;
    }).join("");
    return svg(SLOTS.length * rowH, body, "ch-time", T("섭취 시간대"));
  }

  /* ---------- 식단 탭 패널 ---------- */
  const seg = (key, cur, opts) => `<div class="seg" role="group">${opts.map(([v, l]) => `<button data-ch="${key}:${v}" class="${String(cur) === String(v) ? "on" : ""}">${esc(T(l))}</button>`).join("")}</div>`;
  function diaryPanel(now) {
    now = now || new Date();
    const tr = trend(st.metric, st.range, now);
    const span = Math.max(st.range, 30);
    const typeHtml = typeMix(span, now);
    const timeHtml = timeOfDay(span, now);
    const A = window.RamenAcc;
    const sec = (id, title, body, summary, def) => (A
      ? A.wrap(id, title, body, summary, def)
      : `<section class="gen ch-sec"><div class="gen-hd"><b>${esc(title)}</b></div>${body}</section>`);
    const ctl = `<div class="ch-ctl">${seg("metric", st.metric, [["na", "나트륨"], ["kcal", "열량"]])}${seg("range", st.range, [[7, "7일"], [30, "30일"]])}</div>`;
    return `<div id="ch-panel">
      ${sec("d-trend", T("섭취 추이"), `${ctl}${tr.html}${tr.caption ? `<div class="ch-cap-line">${esc(tr.caption)}</div>` : ""}`, tr.caption || T("기록이 쌓이면 표시됩니다"), true)}
      ${sec("d-type", T("자주 먹는 유형"), `<div class="ch-cap">${esc(T("최근 30일"))}</div>${typeHtml}`, lastSum.type || T("기록이 쌓이면 표시됩니다"), false)}
      ${sec("d-time", T("섭취 시간대"), `<div class="ch-cap">${esc(T("최근 30일"))}</div>${timeHtml}`, lastSum.time || T("기록이 쌓이면 표시됩니다"), false)}
    </div>`;
  }

  /* ---------- 찾기 탭: 인라인 분포 바 ---------- */
  function dist(values, ref) {
    const v = (values || []).map(Number).filter((x) => Number.isFinite(x) && x > 0).sort((a, b) => a - b);
    ref = num(ref);
    if (v.length < 2 || !ref) return "";
    const q = (p) => v[Math.min(v.length - 1, Math.floor(p * (v.length - 1)))];
    const avg = v.reduce((s, x) => s + x, 0) / v.length;
    const max = Math.max(ref * 1.25, v[v.length - 1]);
    const X = (n) => (Math.min(n, max) / max) * W;
    const q1 = X(q(0.25)), q3 = X(q(0.75)), xa = X(avg), xr = X(ref);
    const tip = T("평균 {a}mg · 중앙값 {m}mg · 범위 {lo}–{hi}mg · 기준 {r}mg의 {p}%", { a: fmt(avg), m: fmt(q(0.5)), lo: fmt(v[0]), hi: fmt(v[v.length - 1]), r: fmt(ref), p: Math.round((avg / ref) * 100) });
    const flip = xa > W - 70;
    return `<div class="ch-dist" data-tip="${esc(tip)}">${svg(34, `
      <line class="ch-axis" x1="0" x2="${W}" y1="16" y2="16"/>
      <rect class="ch-iqr" x="${q1.toFixed(1)}" y="11" width="${Math.max(2, q3 - q1).toFixed(1)}" height="10" rx="2"/>
      <line class="ch-avg" x1="${xa.toFixed(1)}" x2="${xa.toFixed(1)}" y1="11" y2="23"/>
      <line class="ch-ref" x1="${xr.toFixed(1)}" x2="${xr.toFixed(1)}" y1="4" y2="28"/>
      <text class="ch-sm halo" x="${xa.toFixed(1)}" y="${flip ? 32 : 5}" text-anchor="${xa < 40 ? "start" : flip ? "end" : "middle"}" dy="${flip ? 0 : 3}">${esc(T("평균 {n}", { n: fmt(avg) }))}</text>
      <text class="ch-sm halo" x="${Math.min(xr + 4, W).toFixed(1)}" y="32" text-anchor="${xr > W - 60 ? "end" : "start"}">${esc(T("기준 {n}", { n: fmt(ref) }))}</text>`, "ch-distsvg", T("평균 나트륨 분포"))}</div>`;
  }

  /* ---------- 툴팁(마우스 올림·터치) ---------- */
  let tipEl = null;
  function tipNode() {
    if (!tipEl) { tipEl = document.createElement("div"); tipEl.className = "ch-tip"; tipEl.hidden = true; tipEl.setAttribute("role", "status"); document.body.appendChild(tipEl); }
    return tipEl;
  }
  function hideTip() { if (tipEl) tipEl.hidden = true; }
  function showTip(text, x, y) {
    const el = tipNode();
    el.textContent = text;
    el.hidden = false;
    const r = el.getBoundingClientRect();
    const left = Math.min(Math.max(8, x - r.width / 2), window.innerWidth - r.width - 8);
    let tp = y - r.height - 14;
    if (tp < 8) tp = y + 18;
    el.style.left = `${left}px`;
    el.style.top = `${tp}px`;
  }
  const hit = (e) => (e.target && e.target.closest ? e.target.closest("[data-tip]") : null);
  document.addEventListener("pointermove", (e) => { if (e.pointerType === "touch") return; const t = hit(e); if (t) showTip(t.getAttribute("data-tip"), e.clientX, e.clientY); else hideTip(); });
  document.addEventListener("pointerdown", (e) => { const t = hit(e); if (t) showTip(t.getAttribute("data-tip"), e.clientX, e.clientY); else hideTip(); });
  document.addEventListener("scroll", hideTip, true);
  window.addEventListener("blur", hideTip);

  // 패널 안 버튼(7/30일, 나트륨/열량)은 위임으로 처리한다.
  document.addEventListener("click", (e) => {
    const b = e.target.closest && e.target.closest("[data-ch]");
    if (!b) return;
    const [k, v] = b.dataset.ch.split(":");
    if (k === "range") st.range = Number(v) === 30 ? 30 : 7;
    else if (k === "metric") st.metric = v === "kcal" ? "kcal" : "na";
    else return;
    const node = document.getElementById("ch-panel");
    if (node) node.outerHTML = diaryPanel();
    hideTip();
  });

  window.RamenCharts = { bind, donut, gauges, steps, trend, typeMix, timeOfDay, diaryPanel, dist, _num: num };
})();
