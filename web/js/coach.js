/* 식단 코칭 리포트 · 2개 비교 · 백업 리마인드 · 저장 데이터 점검 (window.RamenCoach)
   전부 기기 안 기록만으로 계산한다(API 비용 0원). */
(function () {
  const T = (s, v) => (window.I18N ? window.I18N.t(s, v) : String(s).replace(/\{(\w+)\}/g, (m, k) => (v && v[k] != null ? v[k] : "")));
  const TV = (x) => (window.I18N ? window.I18N.tv(x) : x);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const num = (n) => Math.round(Number(n) || 0).toLocaleString(window.RamenRegion ? window.RamenRegion.numLocale() : "en-US");
  const DAY = 864e5;
  let H = null;   // { meals, mealName, findItem, items, ref, mine, dn, brand, open, today, reviewCount }
  const bind = (host) => { H = host; };
  const N = () => window.RamenInsight;

  /* ---------- 저장 데이터 점검 ----------
     깨진 값이 있으면 앱이 멈추지 않게 따로 보관(-corrupt)하고 빈 기본값으로 시작한다. */
  function sanitize() {
    const rules = [
      ["ramen-meals", Array.isArray, (v) => v.filter((m) => m && typeof m === "object")],
      ["ramen-custom", Array.isArray, (v) => v.filter((i) => i && typeof i.name === "string")],
      ["ramen-barcodes", (v) => v && typeof v === "object" && !Array.isArray(v), null],
      ["ramen-profile", (v) => v && typeof v === "object" && !Array.isArray(v), null],
    ];
    const broken = [];
    for (const [key, ok, clean] of rules) {
      let raw = null;
      try {
        raw = localStorage.getItem(key);
        if (raw == null) continue;
        let v; try { v = JSON.parse(raw); } catch (_) { v = undefined; }
        if (v === undefined || v === null || !ok(v)) {
          broken.push(key);
          localStorage.setItem(`${key}-corrupt`, raw);
          localStorage.removeItem(key);
        } else if (clean) {
          const next = clean(v);
          if (next.length !== v.length) { broken.push(key); localStorage.setItem(`${key}-corrupt`, raw); localStorage.setItem(key, JSON.stringify(next)); }
        }
      } catch (_) { /* 저장소를 못 쓰면 점검할 것도 없다 */ }
    }
    return broken;
  }
  // 저장소(IndexedDB)가 응답하지 않아도 시작이 멈추지 않게 한다.
  const within = (promise, ms, fallback) => Promise.race([promise, new Promise((resolve) => setTimeout(() => resolve(fallback), ms))]);

  /* ---------- 가져오기(복원) 파일 정리 ----------
     파일에 있는 항목만 돌려준다(빠진 항목은 지금 기록을 그대로 둔다). 형식이 틀린 값은 버리고 개수를 센다. */
  const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
  const numOr = (v, d) => (v !== "" && v != null && Number.isFinite(Number(v)) ? Number(v) : d);
  const strOr = (v, d) => (typeof v === "string" ? v : d);
  function cleanBackup(data) {
    const out = {};
    let skipped = 0;
    if (!isObj(data)) return { data: out, skipped };
    const list = (key, ok, fix) => {
      if (data[key] == null) return;
      if (!Array.isArray(data[key])) { skipped += 1; return; }
      const good = data[key].filter((v) => isObj(v) && ok(v));
      skipped += data[key].length - good.length;
      if (good.length || !data[key].length) out[key] = good.map(fix);
    };
    const obj = (key, fix) => {
      if (data[key] == null) return;
      if (!isObj(data[key])) { skipped += 1; return; }
      out[key] = fix ? fix(data[key]) : data[key];
    };
    list("meals", (m) => (typeof m.id === "number" || typeof m.id === "string") && /^\d{4}-\d{2}-\d{2}$/.test(m.date), (m) => Object.assign({}, m, {
      title: strOr(m.title, ""), item: strOr(m.item, undefined), category: strOr(m.category, "점심"), time: strOr(m.time, "12:00"),
      status: strOr(m.status, "완료"), kcal: numOr(m.kcal, 0), na: numOr(m.na, 0), allergy: Array.isArray(m.allergy) ? m.allergy.filter((a) => typeof a === "string") : [],
    }));
    list("custom", (i) => typeof i.name === "string" && i.name.trim() !== "", (i) => {
      const next = Object.assign({}, i, { brand: strOr(i.brand, "-"), country: strOr(i.country, "한국"), form: strOr(i.form, "봉지라면"), ingredients: strOr(i.ingredients, ""), allergy: Array.isArray(i.allergy) ? i.allergy.filter((a) => typeof a === "string") : [] });
      for (const k of ["weight", "kcal", "na", "carbo", "sugar", "fat", "sat_fat", "trans", "chol", "pro", "fiber"]) next[k] = numOr(i[k], null);
      return next;
    });
    list("reviews", (r) => typeof r.name === "string", (r) => r);
    obj("barcodes", (v) => Object.fromEntries(Object.entries(v).filter(([code, name]) => { const ok = /^\d{8,14}$/.test(code) && typeof name === "string"; if (!ok) skipped += 1; return ok; })));
    obj("profile", (v) => {
      const p = {};
      for (const k of ["sex", "age", "condition", "meal"]) if (typeof v[k] === "string") p[k] = v[k];
      if (Array.isArray(v.allergies)) p.allergies = v.allergies.filter((a) => typeof a === "string");
      return p;
    });
    obj("ocrLearn");
    obj("evo");
    return { data: out, skipped };
  }

  /* ---------- 식단 코칭 리포트 ---------- */
  let days = 7;
  function dayKey(offset) {
    const d = new Date(`${H.today()}T00:00:00`);
    d.setDate(d.getDate() - offset);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }
  // from일 전 ~ to일 전(0 = 오늘)의 '먹음' 기록
  function range(from, to) {
    const lo = dayKey(from), hi = dayKey(to);
    return H.meals().filter((m) => m.status === "완료" && m.date >= lo && m.date <= hi);
  }
  const itemOf = (m) => { const n = H.mealName(m); return (n && H.findItem(n)) || null; };
  function avgScore(list) {
    const s = list.filter((m) => catOf(m) !== "alcohol").map((m) => N().itemScore(itemOf(m))).filter(Boolean).map((r) => r.score);
    return s.length ? Math.round(s.reduce((a, b) => a + b, 0) / s.length) : null;
  }
  const Cat = () => window.RamenCategories;
  const catOf = (m) => (m && Cat() && Cat().CATS.includes(m.cat) ? m.cat : (() => { const it = itemOf(m); return it && Cat() ? Cat().of(it) : "ramen"; })());
  // 주류는 나트륨·영양 점수에 섞지 않고 따로 요약한다: 총 알코올(g)·추정 열량·횟수
  function alcoholSum(span) {
    const list = range(span - 1, 0).filter((m) => catOf(m) === "alcohol");
    if (!list.length) return null;
    let g = 0, kcal = 0;
    for (const m of list) {
      let a = Number(m.alc);
      if (!(a > 0)) { const it = itemOf(m), px = Number((String(m.title || "").match(/x([\d.]+)배/) || [])[1]) || 1, al = it && Cat() ? Cat().alcohol((it.vol || 0) * px, it.abv) : null; a = al ? al.g : 0; }
      g += a; kcal += Number(m.kcal) || Math.round(a * 7);
    }
    return { n: list.length, g: Math.round(g * 10) / 10, kcal: Math.round(kcal) };
  }
  function analyze(span) {
    const list = range(span - 1, 0).filter((m) => catOf(m) !== "alcohol");
    if (!list.length) return null;
    const dates = new Set(list.map((m) => m.date));
    const sum = (key) => list.reduce((s, m) => s + (Number(m[key]) || 0), 0);
    const count = new Map();
    let soupNa = 0;
    for (const m of list) {
      const it = itemOf(m);
      if (!it) continue;
      count.set(it.name, (count.get(it.name) || 0) + 1);
      if (catOf(m) === "ramen" && N().kind(it) === "국물") soupNa += Number(m.na) || 0;
    }
    const top = [...count.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([name, n]) => ({ item: H.findItem(name), n }));
    return {
      n: list.length, days: dates.size, na: sum("na") / dates.size, kcal: sum("kcal") / dates.size, top,
      score: avgScore(list), prevScore: avgScore(range(span * 2 - 1, span)),
      // 국물 나트륨 비중 0.4 중 절반을 남기면 0.2 만큼 줄어든다(국물 시뮬레이션과 같은 가정)
      saved: soupNa * 0.2,
    };
  }
  function reportBody() {
    const a = analyze(days);
    const seg = `<div class="seg-row coach-seg">${[7, 30].map((d) => `<button type="button" class="${days === d ? "on" : ""}" data-span="${d}" aria-pressed="${days === d}">${esc(T("최근 {n}일", { n: d }))}</button>`).join("")}</div>`;
    const alc = alcoholSum(days);
    const alcBox = alc ? `<div class="card alc-sum"><div class="kv"><span>${esc(T("주류"))}</span><b>${esc(T("{n}회", { n: alc.n }))}</b></div><div class="kv"><span>${esc(T("총 알코올"))}</span><b>${alc.g}g</b></div><div class="kv"><span>${esc(T("추정 열량"))}</span><b>${num(alc.kcal)}kcal</b></div></div><p class="sub">${esc(T("주류는 나트륨·점수에 넣지 않고 따로 집계합니다."))}</p>` : "";
    if (!a) return `${seg}<div class="empty">${esc(alc ? T("주류만 기록됨") : T("식단을 기록하면 나트륨·칼로리 패턴이 자동 분석됩니다"))}</div>${alcBox}`;
    const multi = range(days - 1, 0).some((m) => catOf(m) !== "ramen");
    const ref = H.ref();
    const naPct = Math.round((a.na / ref.na) * 100), kcalPct = Math.round((a.kcal / ref.kcal) * 100);
    const head = multi
      ? (naPct > 100 ? T("기록한 식품만으로 하루 나트륨 기준을 {p}% 넘었어요.", { p: naPct - 100 }) : T("기록한 식품의 나트륨은 하루 기준의 {p}%예요.", { p: naPct }))
      : naPct > 100
      ? T("라면으로만 하루 나트륨 기준을 {p}% 넘었어요.", { p: naPct - 100 })
      : T("라면 나트륨은 하루 기준의 {p}%예요.", { p: naPct });
    const line = (k, v, over) => `<div class="kv"><span>${esc(k)}</span><b class="${over ? "lv-위험" : ""}">${esc(v)}</b></div>`;
    const trend = a.score == null ? "-" : a.prevScore == null ? T("{n}점", { n: a.score }) : T("{n}점 (직전 대비 {d})", { n: a.score, d: `${a.score - a.prevScore > 0 ? "+" : ""}${a.score - a.prevScore}` });
    const tips = [];
    if (a.saved >= 50) tips.push({ text: T("국물을 50% 남기면 이 기간 나트륨 약 {n}mg을 줄일 수 있어요.", { n: num(a.saved) }) });
    const first = a.top[0] && a.top[0].item;
    const alt = first && (!Cat() || Cat().of(first) === "ramen") ? N().alternatives(H.altPool ? H.altPool(first) : H.items(), first, H.mine(), 1)[0] : null;
    if (alt) tips.push({ name: alt.item.name, text: T("{a} 대신 {b} 어때요? (종합 점수 +{n})", { a: H.dn(first), b: H.dn(alt.item), n: alt.dScore }) });
    if (naPct > 60) tips.push({ text: T("라면 먹는 날은 다른 끼니를 싱겁게 맞춰 보세요.") });
    if (!tips.length) tips.push({ text: T("지금 패턴은 안정적이에요. 계속 기록해 보세요.") });
    return `${seg}
      <p class="coach-head">${esc(head)}</p>
      <div class="card">
        ${line(T("하루 평균 나트륨"), `${num(a.na)}mg · ${naPct}%`, naPct > 100)}
        ${line(T("하루 평균 열량"), `${num(a.kcal)}kcal · ${kcalPct}%`, kcalPct > 100)}
        ${line(T("평균 종합 점수"), trend)}
        ${line(T("기록"), T("{d}일 · {n}끼", { d: a.days, n: a.n }))}
      </div>
      <p class="sub">${esc(multi ? T("기록한 날의 식품만 계산합니다.") : T("기록한 날의 라면만 계산합니다."))}</p>
      <div class="card">${a.top.map((r, i) => `<button type="button" class="coach-top" data-open="${esc(r.item.name)}"><i>${i + 1}</i><span>${esc(H.dn(r.item))}</span><b>×${r.n}</b></button>`).join("") || `<div class="empty">${esc(T("기록 없음"))}</div>`}</div>
      ${tips.map((tip) => (tip.name ? `<button type="button" class="tip coach-tip" data-open="${esc(tip.name)}">${esc(tip.text)}</button>` : `<div class="tip">${esc(tip.text)}</div>`)).join("")}
      ${alcBox}`;
  }
  function reportSummary() {
    const a = analyze(days);
    const al = alcoholSum(days);
    return a ? `${T("하루 평균 나트륨")} ${num(a.na)}mg${al ? ` · ${T("주류")} ${al.g}g` : ""}` : al ? `${T("주류")} ${al.g}g` : T("기록 없음");
  }
  const report = () => `<div id="coach">${window.RamenAcc ? window.RamenAcc.wrap("d-coach", T("식단 리포트"), `<div id="coach-body">${reportBody()}</div>`, reportSummary(), true) : reportBody()}</div>`;
  function bindReport() {
    const root = document.getElementById("coach");
    if (!root) return;
    root.addEventListener("click", (e) => {
      const span = e.target.closest("[data-span]");
      if (span) { days = Number(span.dataset.span); document.getElementById("coach-body").innerHTML = reportBody(); return; }
      const open = e.target.closest("[data-open]");
      if (open) H.open(open.dataset.open);
    });
  }

  /* ---------- 주간 나트륨 코칭 (최근 7일) ----------
     날별 나트륨 막대 · 지난주 대비 · 나트륨을 많이 준 것(합계 순) · 끼니별 · 바꿔 먹기 · 국물 · 다음 주 목표. 기기 안 기록만 쓴다. */
  const WD = ["일", "월", "화", "수", "목", "금", "토"];
  const mealsIn = (from, to) => range(from, to).filter((m) => catOf(m) !== "alcohol");
  const firstWord = (it) => { const b = String(it.brand || "").replace(/\([^)]*\)/g, "").trim(); const w = String(it.dishName || it.name || "").replace(/\([^)]*\)/g, " ").split(/\s+/).filter((x) => x && x !== b && /[가-힣]{2,}/.test(x)); return w[0] || ""; };
  // 같은 종류에서 나트륨이 25% 이상 적은 것(점수가 낮아지지 않는 것). 라면은 기존 대체 추천(같은 봉지/컵·국물/비빔), 요리는 같은 묶음의 요리
  function swapFor(cur) {
    if (!cur || !(cur.na > 0)) return null;
    const C = Cat(), cat = C ? C.of(cur) : "ramen";
    if (cat === "ramen") { const r = N().alternatives(H.altPool ? H.altPool(cur) : H.items(), cur, H.mine(), 3).find((x) => x.item.na <= cur.na * 0.75); if (r) return r.item; }
    const me = N().itemScore(cur), mine = H.mine(), w = firstWord(cur);
    let best = null;
    for (const it of H.items()) {
      if (it === cur || !(it.na > 0) || it.na > cur.na * 0.75 || !!it.dish !== !!cur.dish || (it._audit && it._audit.check)) continue;
      if (cur.dish ? it.dishGroup !== cur.dishGroup : (!C || C.of(it) !== cat || !w || !String(it.name).includes(w))) continue;
      if (mine && N().tags(it).some((t) => mine.has(t))) continue;
      if (!cur.dish && String(cur.brand || "").trim() && !String(it.brand || "").replace(/^-$|^외식$/, "").trim()) continue;
      if ((cur.kcal > 0 && !(it.kcal >= cur.kcal * 0.5)) || it.na < cur.na * 0.25 || (cur.weight > 0 && it.weight > 0 && it.na / it.weight < (cur.na / cur.weight) * 0.25)) continue;
      if (!cur.dish && cur.weight && it.weight && (it.weight < cur.weight * 0.6 || it.weight > cur.weight * 1.6)) continue;   // 양이 크게 다르면 '덜 먹은 것'일 뿐
      const sc = N().itemScore(it);
      if (me && sc && sc.score < me.score) continue;
      const rank = (it.country === cur.country ? 0 : 1) * 1e6 + it.na;
      if (!best || rank < best.rank) best = { it, rank };
    }
    return best ? best.it : null;
  }
  function weekData() {
    const ref = H.ref(), list = mealsIn(6, 0);
    const days = [];
    for (let i = 6; i >= 0; i -= 1) {
      const key = dayKey(i), ms = list.filter((m) => m.date === key);
      days.push({ key, wd: WD[new Date(`${key}T00:00:00`).getDay()], na: ms.reduce((a, m) => a + (Number(m.na) || 0), 0), n: ms.length });
    }
    const logged = days.filter((d) => d.n);
    if (logged.length < 2) return { few: true, logged: logged.length };
    const avg = logged.reduce((a, d) => a + d.na, 0) / logged.length;
    const prev = mealsIn(13, 7), prevDays = new Set(prev.map((m) => m.date)).size;
    const prevAvg = prevDays ? prev.reduce((a, m) => a + (Number(m.na) || 0), 0) / prevDays : null;
    const total = list.reduce((a, m) => a + (Number(m.na) || 0), 0) || 1;
    const by = new Map(), byMeal = new Map();
    let brothNa = 0, brothN = 0;
    for (const m of list) {
      const it = itemOf(m), na = Number(m.na) || 0;
      byMeal.set(m.category || "", (byMeal.get(m.category || "") || 0) + na);
      if (!it) continue;
      const r = by.get(it.name) || { item: it, na: 0, n: 0 };
      r.na += na; r.n += 1; by.set(it.name, r);
      if (it.dish ? it.dishBroth : catOf(m) === "ramen" && N().kind(it) === "국물") { brothNa += na; brothN += 1; }
    }
    const top = [...by.values()].sort((a, b) => b.na - a.na).slice(0, 3).map((r) => Object.assign(r, { share: Math.round((r.na / total) * 100) }));
    const swaps = [];
    for (const r of top.slice(0, 2)) {
      const alt = swapFor(r.item);
      if (alt) swaps.push({ from: r.item, to: alt, save: Math.round(r.na * (1 - alt.na / r.item.na)), n: r.n });
    }
    const mealTop = [...byMeal.entries()].filter(([k]) => k).sort((a, b) => b[1] - a[1])[0];
    const over = logged.filter((d) => d.na > ref.na).length;
    const goal = avg > ref.na ? Math.max(ref.na, Math.round((avg * 0.9) / 50) * 50) : null;
    return { ref, days, logged: logged.length, avg, prevAvg, over, top, swaps, broth: brothN ? { n: brothN, save: Math.round(brothNa * 0.2) } : null, mealTop: mealTop ? { k: mealTop[0], share: Math.round((mealTop[1] / total) * 100) } : null, goal };
  }
  function weekChart(w) {
    const W = 320, Hh = 120, top = 14, bot = 22, max = Math.max(w.ref.na * 1.3, ...w.days.map((d) => d.na)), bw = 28, gap = (W - 7 * bw) / 8;
    const y = (v) => top + (Hh - top - bot) * (1 - v / max);
    const bars = w.days.map((d, i) => {
      const x = gap + i * (bw + gap), h = Math.max(d.n ? 2 : 0, Hh - bot - y(d.na)), cls = !d.n ? "wk-none" : d.na > w.ref.na ? "wk-over" : d.na > w.ref.na * 0.8 ? "wk-warn" : "wk-ok";
      return `<rect class="${cls}" x="${x.toFixed(1)}" y="${(Hh - bot - h).toFixed(1)}" width="${bw}" height="${h.toFixed(1)}" rx="3"><title>${esc(d.key)} · ${num(d.na)}mg</title></rect><text class="wk-lb" x="${(x + bw / 2).toFixed(1)}" y="${Hh - 6}" text-anchor="middle">${esc(T(d.wd))}</text>`;
    }).join("");
    const ly = y(w.ref.na).toFixed(1);
    return `<svg class="wk-chart" viewBox="0 0 ${W} ${Hh}" role="img" aria-label="${esc(T("최근 7일 나트륨"))}">${bars}<line class="wk-ref" x1="4" x2="${W - 4}" y1="${ly}" y2="${ly}"/><text class="wk-reft" x="${W - 6}" y="${(Number(ly) - 4).toFixed(1)}" text-anchor="end">${esc(T("기준 {n}mg", { n: num(w.ref.na) }))}</text></svg>`;
  }
  function weeklyBody() {
    const w = weekData();
    if (w.few) return `<div class="empty">${esc(T("최근 7일 중 2일 이상 기록하면 주간 코칭을 보여 줍니다. (지금 {n}일)", { n: w.logged }))}</div>`;
    const pct = Math.round((w.avg / w.ref.na) * 100);
    const head = w.over === 0 ? T("이번 주는 매일 나트륨 기준 안이었어요. 잘하고 있어요!") : T("최근 7일 중 {n}일이 나트륨 기준을 넘었어요.", { n: w.over });
    const diff = w.prevAvg ? Math.round(((w.avg - w.prevAvg) / w.prevAvg) * 100) : null;
    const line = (k, v, cls) => `<div class="kv"><span>${esc(k)}</span><b class="${cls || ""}">${esc(v)}</b></div>`;
    const tips = [];
    for (const s of w.swaps) tips.push(`<button type="button" class="tip coach-tip wk-swap" data-open="${esc(s.to.name)}"><b>${esc(T("바꿔 먹기"))}</b> ${esc(H.dn(s.from))} → ${esc(H.dn(s.to))}<br><small>${esc(T("1회 나트륨 {a} → {b}mg · 이번 주처럼 {n}번이면 약 {s}mg 줄어요", { a: num(s.from.na), b: num(s.to.na), n: s.n, s: num(s.save) }))}</small></button>`);
    if (w.broth && w.broth.save >= 100) tips.push(`<div class="tip">${esc(T("국물 있는 음식을 {n}번 먹었어요. 국물을 반만 남기면 약 {s}mg 줄어요.", { n: w.broth.n, s: num(w.broth.save) }))}</div>`);
    if (w.mealTop && w.mealTop.share >= 40) tips.push(`<div class="tip">${esc(T("나트륨의 {p}%가 {m}에 몰려 있어요. {m}을 싱겁게 하면 효과가 커요.", { p: w.mealTop.share, m: TV(w.mealTop.k) }))}</div>`);
    const goal = w.goal ? T("다음 주 목표: 하루 평균 {g}mg 이하 (지금 {a}mg에서 10% 줄이기)", { g: num(w.goal), a: num(w.avg) }) : T("다음 주 목표: 지금처럼 하루 {g}mg 기준 안 지키기", { g: num(w.ref.na) });
    return `<p class="coach-head">${esc(head)}</p>
      ${weekChart(w)}
      <div class="card">
        ${line(T("하루 평균 나트륨"), `${num(w.avg)}mg · ${pct}%`, pct > 100 ? "lv-위험" : "")}
        ${diff == null ? "" : line(T("지난주 대비"), `${diff > 0 ? "+" : ""}${diff}%`, diff > 0 ? "lv-위험" : "lv-양호")}
        ${line(T("기준 넘은 날"), T("{o}일 / 기록 {d}일", { o: w.over, d: w.logged }), w.over ? "lv-주의" : "")}
      </div>
      <p class="sub" style="margin:8px 0 4px">${esc(T("나트륨을 많이 준 것 (이번 주 합계)"))}</p>
      <div class="card">${w.top.map((r, i) => `<button type="button" class="coach-top" data-open="${esc(r.item.name)}"><i>${i + 1}</i><span>${esc(H.dn(r.item))}</span><b>${num(r.na)}mg · ${r.share}%</b></button>`).join("")}</div>
      ${tips.join("")}
      <div class="tip wk-goal">${esc(goal)}</div>
      <p class="sub">${esc(T("기록한 '먹음' 끼니만 계산합니다. 주류는 빼고 계산합니다."))}</p>`;
  }
  function weeklySummary() {
    const w = weekData();
    return w.few ? T("기록 {n}일", { n: w.logged }) : T("평균 {a}mg · 기준 넘은 날 {o}일", { a: num(w.avg), o: w.over });
  }
  const weekly = () => `<div id="weekly">${window.RamenAcc ? window.RamenAcc.wrap("d-weekly", T("주간 나트륨 코칭"), `<div id="weekly-body">${weeklyBody()}</div>`, weeklySummary(), true) : weeklyBody()}</div>`;
  function bindWeekly() {
    const root = document.getElementById("weekly");
    if (!root || root.dataset.bound) return;
    root.dataset.bound = "1";
    root.addEventListener("click", (e) => { const open = e.target.closest("[data-open]"); if (open) H.open(open.dataset.open); });
  }

  /* ---------- 2개 나란히 비교 ---------- */
  let picked = [];
  const has = (name) => picked.includes(name);
  const short = (it) => H.dn(it).replace(/\s*\((?:[\d.]+g|100g당)\)\s*$/, "");
  function toggle(name) {
    if (has(name)) picked = picked.filter((n) => n !== name);
    else picked = [...picked, name].slice(-2);   // 3번째를 담으면 먼저 담은 것이 빠진다
    paintBar();
    if (picked.length === 2 && has(name)) openSheet();
    return has(name);
  }
  function clear() { picked = []; closeSheet(); paintBar(); }
  let barVisible = true;
  function showBar(visible) { barVisible = visible; paintBar(); }
  function paintBar() {
    let bar = document.getElementById("cmp-bar");
    picked = picked.filter((n) => H && H.findItem(n));
    if (!picked.length || !barVisible) { if (bar) bar.remove(); document.body.classList.remove("has-cmp"); return; }
    if (!bar) { bar = document.createElement("div"); bar.id = "cmp-bar"; document.body.appendChild(bar); }
    document.body.classList.add("has-cmp");
    bar.innerHTML = `<span class="cmp-names">${picked.map((n) => esc(short(H.findItem(n)))).join(" · ")}</span>
      <button type="button" class="primary" id="cmp-go" ${picked.length < 2 ? "disabled" : ""}>${esc(T("비교 {n}/2", { n: picked.length }))}</button>
      <button type="button" class="ghost" id="cmp-x" aria-label="${esc(T("비교 비우기"))}">✕</button>`;
    bar.querySelector("#cmp-go").onclick = openSheet;
    bar.querySelector("#cmp-x").onclick = () => { clear(); document.querySelectorAll("#cmp-add").forEach((b) => { b.textContent = T("비교 담기"); }); };
  }
  function closeSheet() { const n = document.getElementById("cmp-sheet"); if (n) n.remove(); document.removeEventListener("keydown", onKey); }
  function onKey(e) { if (e.key === "Escape") closeSheet(); }
  function openSheet() {
    const items = picked.map((n) => H.findItem(n)).filter(Boolean);
    if (items.length < 2) return;
    closeSheet();
    const [a, b] = items;
    const sa = N().itemScore(a), sb = N().itemScore(b);
    const ca = Cat() ? Cat().of(a) : "ramen", cb = Cat() ? Cat().of(b) : "ramen";
    const same = ca === cb, onlyRamen = same && ca === "ramen";   // 같은 분류면 그 분류의 핵심 지표까지, 다르면 공통 5항목만
    const alA = Cat() ? Cat().alcohol(a.vol, a.abv) : null, alB = Cat() ? Cat().alcohol(b.vol, b.abv) : null;
    const mine = H.mine();
    const row = (label, va, vb, win) => `<tr><th>${esc(T(label))}</th><td class="${win === 0 ? "win" : ""}">${va}</td><td class="${win === 1 ? "win" : ""}">${vb}</td></tr>`;
    const val = (it, key, unit) => (it[key] == null ? "-" : `${(Math.round(it[key] * 10) / 10).toLocaleString(window.RamenRegion ? window.RamenRegion.numLocale() : "en-US")}${unit}`);
    // better: -1 = 낮은 쪽이 우위, 1 = 높은 쪽이 우위
    const winner = (x, y, better) => (x == null || y == null || x === y ? -1 : (x - y) * better > 0 ? 0 : 1);
    const tags = (it) => {
      const list = N().tags(it);
      if (!list.length) return it.ingredients || it.ingredients_ko ? esc(T("검출된 주의 성분 없음")) : esc(T("원재료 정보 미등록 · 포장지 확인"));
      const note = it.ingredients || it.ingredients_ko ? "" : `<small>${esc(T("원재료 미등록"))}</small>`;
      return list.map((name) => `<span class="tag${mine.has(name) ? " hit" : ""}">${esc(TV(name))}</span>`).join("") + note;
    };
    const wrap = document.createElement("div");
    wrap.className = "modal-back cmp-back";
    wrap.id = "cmp-sheet";
    wrap.innerHTML = `
      <div class="modal cmp" role="dialog" aria-modal="true" aria-label="${esc(T(onlyRamen ? "라면 비교" : "제품 비교"))}">
        <div class="cmp-hd"><b>${esc(T(onlyRamen ? "라면 비교" : "제품 비교"))}</b><button type="button" class="ghost sm" id="cmp-close">${esc(T("닫기"))}</button></div>
        <table>
          <thead><tr><th></th>${items.map((it) => `<td><button type="button" class="linkbtn cmp-open" data-name="${esc(it.name)}">${esc(short(it))}</button><small>${esc(H.brand(it))}</small></td>`).join("")}</tr></thead>
          <tbody>
            ${row("종합 점수", N().badge(sa) || "-", N().badge(sb) || "-", winner(sa && sa.score, sb && sb.score, 1))}
            ${row("나트륨", val(a, "na", "mg"), val(b, "na", "mg"), winner(a.na, b.na, -1))}
            ${row("열량", val(a, "kcal", "kcal"), val(b, "kcal", "kcal"), onlyRamen ? -1 : winner(a.kcal, b.kcal, -1))}
            ${same ? row("탄수화물", val(a, "carbo", "g"), val(b, "carbo", "g"), -1) : ""}
            ${row("포화지방", val(a, "sat_fat", "g"), val(b, "sat_fat", "g"), onlyRamen ? -1 : winner(a.sat_fat, b.sat_fat, -1))}
            ${row("당류", val(a, "sugar", "g"), val(b, "sugar", "g"), onlyRamen ? -1 : winner(a.sugar, b.sugar, -1))}
            ${same && ca === "porridge" ? row("단백질", val(a, "pro", "g"), val(b, "pro", "g"), winner(a.pro, b.pro, 1)) : ""}
            ${same && (ca === "canned" || ca === "other") ? row("지방", val(a, "fat", "g"), val(b, "fat", "g"), winner(a.fat, b.fat, -1)) : ""}
            ${same && (ca === "drink" || ca === "dairy") ? row("카페인", val(a, "caffeine", "mg"), val(b, "caffeine", "mg"), -1) : ""}
            ${same && ca === "alcohol" ? row("순수 알코올", alA ? `${alA.g}g` : "-", alB ? `${alB.g}g` : "-", winner(alA && alA.g, alB && alB.g, -1)) : ""}
            ${row("1개 중량", val(a, "weight", "g"), val(b, "weight", "g"), -1)}
            ${row("알레르기·첨가물", tags(a), tags(b), -1)}
          </tbody>
        </table>
        <p class="sub">${esc(T("1개 총량 기준 · 파란색은 나트륨이 더 적거나 점수가 더 높은 쪽"))}</p>
        ${same ? "" : `<p class="sub">${esc(T("서로 다른 분류라 공통 항목만 비교합니다. 점수는 분류별 기준이라 직접 비교하기 어려울 수 있어요."))}</p>`}
        <button type="button" class="ghost block" id="cmp-reset">${esc(T("비교 비우기"))}</button>
      </div>`;
    document.body.appendChild(wrap);
    document.addEventListener("keydown", onKey);
    wrap.onclick = (e) => { if (e.target === wrap) closeSheet(); };
    wrap.querySelector("#cmp-close").onclick = closeSheet;
    wrap.querySelector("#cmp-reset").onclick = () => { clear(); document.querySelectorAll("#cmp-add").forEach((n) => { n.textContent = T("비교 담기"); }); };
    wrap.querySelectorAll(".cmp-open").forEach((n) => { n.onclick = () => { closeSheet(); H.open(n.dataset.name); }; });
  }

  /* ---------- 백업 리마인드 ---------- */
  const KEY = "ramen-backup";   // { first, last, lastCount, snooze }
  const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (_) { return {}; } };
  const save = (v) => { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch (_) { /* 공간 부족 */ } };
  const records = () => H.meals().length + H.reviewCount();
  function markBackup() { save(Object.assign(load(), { last: Date.now(), lastCount: records(), snooze: 0 })); const n = document.getElementById("backup-note"); if (n) n.remove(); }
  // 30일 넘게 백업이 없었거나, 마지막 백업 뒤 기록이 10건 이상 늘었을 때. 닫으면 7일 쉰다.
  function backupDue(now) {
    const s = load(), n = records(), at = now || Date.now();
    if (!n) return false;
    if (!s.first) { s.first = at; save(s); }
    if (s.snooze && at < s.snooze) return false;
    return at - (s.last || s.first) >= 30 * DAY || n - (s.lastCount || 0) >= 10;
  }
  const backupNote = () => (backupDue() ? `<div class="backup-note" id="backup-note"><span><b>${esc(T("백업 권장"))}</b> ${esc(T("브라우저 데이터를 지우면 기록이 사라집니다."))}</span><button type="button" class="linkbtn" id="backup-now">${esc(T("지금 백업"))}</button><button type="button" class="linkbtn" id="backup-later" aria-label="${esc(T("닫기"))}">✕</button></div>` : "");
  function bindBackupNote(exportNow) {
    const now = document.getElementById("backup-now"), later = document.getElementById("backup-later");
    if (now) now.onclick = exportNow;
    if (later) later.onclick = () => { save(Object.assign(load(), { snooze: Date.now() + 7 * DAY })); document.getElementById("backup-note").remove(); };
  }

  window.RamenCoach = { bind, sanitize, cleanBackup, within, analyze, report, bindReport, weekly, bindWeekly, weekData, has, toggle, clear, showBar, closeSheet, markBackup, backupDue, backupNote, bindBackupNote };
})();
