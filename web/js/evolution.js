/* AI 진화 엔진: 외부 호출·API 비용 없이 이 기기 안에서 스스로 똑똑해지는 부분.
   1) OCR 자가 학습 고도화 — 규칙마다 적용 횟수·신뢰도를 기록하고, 신뢰도 높은 규칙부터 적용한다(자꾸 틀리면 보류).
   2) 개인 패턴 학습 — 최근 7~30일 식단 기록에서 평균 나트륨·주 섭취 시간대·자주 먹는 라면 유형을 뽑는다.
   3) 이상치 자가 감지 — 100g 혼동·열량/나트륨 범위·영양 균형 이상을 찾고, 사용자의 수정/확인 결과를 학습한다.
   저장: localStorage "ramen-evo" (OCR 규칙 본체는 기존 "ramen-learn" 그대로). */
(function () {
  const KEY = "ramen-evo";
  const T = (s, v) => (window.I18N ? window.I18N.t(s, v) : String(s).replace(/\{(\w+)\}/g, (m, k) => (v && v[k] != null ? v[k] : "")));
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  let host = { meals: () => [], lookup: () => null };

  /* ---------- 저장소 ---------- */
  function blank() {
    return { v: 1, rules: {}, autoFix: 0, anomaly: { flagged: 0, fixed: 0, confirmed: 0 }, ranges: {}, profile: null, aliases: [] };
  }
  function load() {
    try {
      const raw = JSON.parse(localStorage.getItem(KEY) || "null");
      return raw && typeof raw === "object" ? Object.assign(blank(), raw) : blank();
    } catch (_) { return blank(); }
  }
  function save(store) {
    try { localStorage.setItem(KEY, JSON.stringify(store)); } catch (_) { /* 공간 부족 */ }
  }
  function bind(h) { host = Object.assign(host, h); }

  /* ---------- 1. OCR 규칙 신뢰도 ----------
     taught: 사용자가 고쳐서 가르친 횟수, kept: 적용했더니 사용자가 그대로 둔 횟수, overridden: 적용했는데 사용자가 다시 고친 횟수.
     신뢰도 = (taught + kept) / (taught + kept + 2·overridden + 1)  → 가르친 직후 50%, 맞을수록 100%에 가까워진다. */
  function ruleStat(store, id) {
    return store.rules[id] || { taught: 1, applied: 0, kept: 0, overridden: 0 };
  }
  function confidenceOf(r) {
    return (r.taught + r.kept) / (r.taught + r.kept + 2 * r.overridden + 1);
  }
  function confidence(id) { return confidenceOf(ruleStat(load(), id)); }
  // 3번 이상 적용됐는데 신뢰도가 20% 아래면 자동 보류(파싱에서 건너뜀). 사용자가 다시 가르치면 신뢰도가 오른다.
  function onHold(id) {
    const r = ruleStat(load(), id);
    return r.applied >= 3 && confidenceOf(r) < 0.2;
  }
  // 파서가 쓰는 순위표: id → { conf, hold }. 한 번의 파싱에서 저장소를 한 번만 읽도록 묶어 준다.
  function ranker() {
    const store = load();
    return (id) => { const r = ruleStat(store, id); return { conf: confidenceOf(r), hold: r.applied >= 3 && confidenceOf(r) < 0.2 }; };
  }
  function ruleInfo(id) {
    const r = ruleStat(load(), id);
    return { conf: Math.round(confidenceOf(r) * 100), applied: r.applied, kept: r.kept, hold: r.applied >= 3 && confidenceOf(r) < 0.2 };
  }
  function ruleField(id) {
    const [type, a, b] = id.split(":");
    return type === "alias" ? { alias: a } : { key: a, suffix: b, type };
  }

  // 저장 직전·직후에 부른다: 규칙을 가르친 횟수 기록 + 적용된 규칙의 결과(그대로 둠/다시 고침) 기록.
  function afterSave({ parsed, saved, learnedBefore, learnedAfter }) {
    const store = load();
    const S = window.RamenSources;
    // (a) 이번 파싱에서 적용된 규칙이 맞았는지
    const ids = (parsed && parsed.appliedIds) || [];
    for (const id of new Set(ids)) {
      const f = ruleField(id);
      let key = f.key;
      if (f.alias) {
        const L = learnedBefore || {};
        key = (L.aliases || {})[f.alias];
      }
      if (!key) continue;
      const got = parsed.nutrition[key];
      const fixed = saved[key];
      const r = store.rules[id] || (store.rules[id] = { taught: 1, applied: 0, kept: 0, overridden: 0 });
      r.applied += 1;
      r.last = Date.now();
      if (got != null && fixed != null && fixed !== "" && Math.abs(got - Number(fixed)) < 0.05) { r.kept += 1; store.autoFix += 1; }
      else r.overridden += 1;
    }
    // (b) 새로 가르친/강화된 규칙
    if (S && learnedAfter) {
      const count = (L) => { const m = {}; for (const r of S.listRules(L || null)) m[r.id] = r.count || 1; return m; };
      const before = count(learnedBefore);
      const after = count(learnedAfter);
      for (const [id, n] of Object.entries(after)) {
        const diff = n - (before[id] || 0);
        if (diff > 0) {
          const r = store.rules[id] || (store.rules[id] = { taught: 0, applied: 0, kept: 0, overridden: 0 });
          r.taught += diff;
          r.last = Date.now();
        }
      }
    }
    // 사라진 규칙의 통계는 정리
    if (S && learnedAfter) {
      const alive = new Set(S.listRules(learnedAfter).map((r) => r.id));
      for (const id of Object.keys(store.rules)) if (!alive.has(id)) delete store.rules[id];
    }
    save(store);
  }
  function dropRule(id) { const s = load(); delete s.rules[id]; save(s); }
  // OCR 학습 초기화: 규칙 통계 + 앞면 사진 별칭 + 자동 교정 횟수를 비운다(식단 기반 프로필·이상치 범위는 유지)
  function resetLearning() { const s = load(); s.rules = {}; s.aliases = []; s.autoFix = 0; save(s); }
  function resetRules() { const s = load(); s.rules = {}; s.autoFix = 0; save(s); }

  /* ---------- 3. 이상치 자가 감지 ---------- */
  const DEFAULT_RANGE = { kcal: [100, 1200], na: [100, 4500] };
  const HARD_RANGE = { kcal: [50, 2000], na: [50, 8000] };
  function ranges() {
    const s = load();
    const out = {};
    for (const k of Object.keys(DEFAULT_RANGE)) out[k] = (s.ranges[k] || DEFAULT_RANGE[k]).slice();
    return out;
  }
  const n0 = (v) => (v == null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
  // values: { name, weight, kcal, na, carbo, sugar, fat, sat_fat, pro } → [{ key, code, text }]
  function anomalies(values, ctx) {
    const v = values || {};
    const out = [];
    const rg = ranges();
    const kcal = n0(v.kcal), na = n0(v.na), weight = n0(v.weight);
    for (const key of ["kcal", "na"]) {
      const x = n0(v[key]);
      if (x != null && (x < rg[key][0] || x > rg[key][1])) {
        out.push({ key, code: "range", text: T("{label} {v} (정상 {lo}~{hi})", { label: T(key === "kcal" ? "열량" : "나트륨"), v: Math.round(x), lo: rg[key][0], hi: rg[key][1] }) });
      }
    }
    // 100g 기준과 1개 기준 혼동: 1개 무게가 큰데 열량이 g당 3.2kcal 미만 / 내용량을 못 읽고 100g당 값을 그대로 씀
    if (weight && kcal && weight >= 110 && kcal >= 300 && kcal <= 550 && kcal / weight < 3.2 && !/우동|생면|냉면|쌀국수|udon|fresh|soba|wok/i.test(v.name || "")) {
      out.push({ key: "kcal", code: "per100", text: T("100g 기준 값 혼동 의심 (내용량 {w}g · 열량 {k}kcal)", { w: Math.round(weight), k: Math.round(kcal) }) });
    } else if (ctx && /100g당 값 그대로|per 100g as is|as-is/i.test(ctx.basis || "")) {
      out.push({ key: "weight", code: "per100", text: T("내용량을 못 읽어 100g 기준 값일 수 있음") });
    }
    // 열량 ≈ 4·탄수화물 + 4·단백질 + 9·지방 (35% 넘게 어긋나면 의심)
    const c = n0(v.carbo), p = n0(v.pro), f = n0(v.fat);
    if (kcal && c != null && p != null && f != null) {
      const calc = 4 * c + 4 * p + 9 * f;
      if (calc > 50 && Math.abs(kcal - calc) / calc > 0.35) out.push({ key: "kcal", code: "macro", text: T("열량이 탄수화물·단백질·지방 계산값({a}kcal)과 크게 다름", { a: Math.round(calc) }) });
    }
    if (n0(v.sat_fat) != null && f != null && Number(v.sat_fat) > f + 0.5) out.push({ key: "sat_fat", code: "fat", text: T("포화지방이 지방보다 많음") });
    if (n0(v.sugar) != null && c != null && Number(v.sugar) > c + 0.5) out.push({ key: "sugar", code: "sugar", text: T("당류가 탄수화물보다 많음") });
    if (na != null && weight && na / weight * 100 < 400 && na >= rg.na[0] && !out.some((a) => a.key === "na")) {
      out.push({ key: "na", code: "low_na", text: T("나트륨이 낮음(100g당 {n}mg · 스프 제외 값 의심)", { n: Math.round(na / weight * 100) }) });
    }
    return out;
  }
  // 사용자가 확인 후 저장했을 때: 값을 고쳤으면 '수정', 그대로 뒀으면 '정상으로 확인' → 범위를 넓힌다.
  function anomalyOutcome(orig, saved, ctx) {
    const flagged = anomalies(orig, ctx);
    if (!flagged.length) return;
    const s = load();
    const seen = new Set();
    for (const a of flagged) {
      const id = `${a.code}:${a.key}`;
      if (seen.has(id)) continue;
      seen.add(id);
      s.anomaly.flagged += 1;
      const was = n0(orig[a.key]);
      const now = n0(saved[a.key]);
      if (was != null && now != null && Math.abs(was - now) < 0.05) {
        s.anomaly.confirmed += 1;
        if (a.code === "range" && HARD_RANGE[a.key]) {
          const cur = s.ranges[a.key] || DEFAULT_RANGE[a.key].slice();
          cur[0] = Math.max(HARD_RANGE[a.key][0], Math.min(cur[0], Math.floor(now * 0.9)));
          cur[1] = Math.min(HARD_RANGE[a.key][1], Math.max(cur[1], Math.ceil(now * 1.1)));
          s.ranges[a.key] = cur;
        }
      } else s.anomaly.fixed += 1;
    }
    save(s);
  }

  /* ---------- 2. 개인 패턴 학습 ---------- */
  const DAY = 86400000;
  const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  function mealItemName(m) {
    if (m.item) return m.item;
    const x = /식단 기록:\s*(.+?)\s*\(x[\d.]+배\)/.exec(m.title || "");
    return x ? x[1] : "";
  }
  function computeProfile(meals, now) {
    now = now || new Date();
    const d7 = ymd(new Date(now.getTime() - 6 * DAY));
    const d14 = ymd(new Date(now.getTime() - 13 * DAY));
    const d30 = ymd(new Date(now.getTime() - 29 * DAY));
    const done = (meals || []).filter((m) => m.status === "완료" && m.date >= d30);
    const dayNa = (from, to) => {
      const by = {};
      for (const m of done) if (m.date >= from && (!to || m.date < to)) by[m.date] = (by[m.date] || 0) + (m.na || 0);
      const vals = Object.values(by);
      return { days: vals.length, avg: vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 0 };
    };
    const w1 = dayNa(d7), w0 = dayNa(d14, d7), w30 = dayNa(d30);
    const cats = {};
    for (const m of done) cats[m.category || "기타"] = (cats[m.category || "기타"] || 0) + 1;
    const top = Object.entries(cats).sort((a, b) => b[1] - a[1])[0];
    let broth = 0, cup = 0, spicy = 0, known = 0, brothNa7 = 0;
    for (const m of done) {
      const it = host.lookup(mealItemName(m));
      if (!it) continue;
      known += 1;
      if (it.broth !== false) { broth += 1; if (m.date >= d7) brothNa7 += m.na || 0; }
      if (it.form === "컵라면") cup += 1;
      if (/매운/.test(it.spiciness || "")) spicy += 1;
    }
    const n = done.length;
    return {
      n30: n, days7: w1.days, avg7: Math.round(w1.avg), prev7: Math.round(w0.avg), prevDays: w0.days, avg30: Math.round(w30.avg),
      nightShare: n ? (cats["야식"] || 0) / n : 0,
      mainCat: top ? top[0] : "", mainShare: n && top ? top[1] / n : 0,
      brothShare: known ? broth / known : 0, cupShare: known ? cup / known : 0, spicyShare: known ? spicy / known : 0,
      brothNa7: Math.round(brothNa7),
    };
  }
  // 계산하고 내부 프로필에도 저장해 둔다(백업·동기화에서도 보이도록).
  function refreshProfile() {
    const p = computeProfile(host.meals());
    const s = load();
    s.profile = Object.assign({ at: Date.now() }, p);
    save(s);
    return p;
  }

  /* ---------- 3. 브리핑·시뮬레이션 연결 ---------- */
  // ctx: { ref:{na}, diary:boolean } → { lines:[{level,text}], light:boolean(국물 절반 이하 권장), p }
  function insights(ctx) {
    const p = computeProfile(host.meals());
    const lines = [];
    const limit = ctx && ctx.ref ? ctx.ref.na : 2000;
    const pct = p.days7 >= 2 ? Math.round((p.avg7 / limit) * 100) : null;
    const night = p.n30 >= 3 && p.nightShare >= 0.25;
    if (night) lines.push({ level: "warn", text: T("야식 빈도가 높아({pct}%) 국물 50% 이하를 권장합니다.", { pct: Math.round(p.nightShare * 100) }) });
    if (pct != null) {
      let text = T("최근 7일 평균 나트륨이 기준치의 {pct}%입니다.", { pct });
      if (p.prevDays >= 2 && p.prev7 > 0) {
        const diff = Math.round(((p.avg7 - p.prev7) / p.prev7) * 100);
        if (Math.abs(diff) >= 15) text += " " + T(diff > 0 ? "지난주보다 {n}% 늘었습니다." : "지난주보다 {n}% 줄었습니다.", { n: Math.abs(diff) });
      }
      lines.push({ level: pct > 100 ? "bad" : pct > 80 ? "warn" : "ok", text });
    }
    if (p.n30 >= 4 && p.brothShare >= 0.7 && p.brothNa7 > 0) {
      lines.push({ level: "ok", text: T("국물 라면 비중이 {pct}%입니다. 국물을 절반만 남겨도 주 약 {n}mg 줄어듭니다.", { pct: Math.round(p.brothShare * 100), n: Math.round(p.brothNa7 * 0.4 * 0.5).toLocaleString((window.RamenRegion ? window.RamenRegion.numLocale() : "en-US")) }) });
    }
    if (ctx && ctx.diary && p.n30 >= 4 && p.mainCat) {
      lines.push({ level: "ok", text: T("주로 {cat}에 드시는 편입니다 ({pct}%).", { cat: window.I18N ? window.I18N.tv(p.mainCat) : p.mainCat, pct: Math.round(p.mainShare * 100) }) });
    }
    const light = night || (pct != null && pct > 100);
    return { lines, light, p };
  }

  /* ---------- 진화 상태 ---------- */
  const LEVELS = [[0, "기초"], [8, "학습"], [25, "적응"], [60, "숙련"], [120, "마스터"]];
  function stats(learnedCount) {
    const s = load();
    const mealsDone = (host.meals() || []).filter((m) => m.status === "완료").length;
    const rules = learnedCount || 0;
    const pts = rules * 3 + s.autoFix * 2 + mealsDone + s.anomaly.fixed * 2 + s.anomaly.confirmed + (s.aliases || []).length * 2;
    let idx = 0;
    LEVELS.forEach(([min], i) => { if (pts >= min) idx = i; });
    const cur = LEVELS[idx][0];
    const next = LEVELS[idx + 1] ? LEVELS[idx + 1][0] : null;
    return { level: idx + 1, name: LEVELS[idx][1], pts, progress: next ? Math.min(1, (pts - cur) / (next - cur)) : 1, rules, autoFix: s.autoFix, meals: mealsDone, anomaly: s.anomaly };
  }
  function card(learnedCount) {
    const st = stats(learnedCount);
    return `
      <section class="evo" id="evo-card" aria-label="${esc(T("진화 레벨"))}">
        <div class="evo-hd"><b>Lv.${st.level}</b><span>${esc(T(st.name))}</span><div class="evo-bar"><i style="width:${Math.round(st.progress * 100)}%"></i></div></div>
        <div class="evo-grid">
          <button class="evo-cell" id="evo-rules"><div class="v">${st.rules}</div><div class="k">${esc(T("학습된 OCR 규칙"))} ›</div></button>
          <div class="evo-cell"><div class="v">${st.autoFix}</div><div class="k">${esc(T("자동 보정 성공"))}</div></div>
          <div class="evo-cell"><div class="v">${st.meals}</div><div class="k">${esc(T("분석된 식단 기록"))}</div></div>
        </div>
      </section>`;
  }

  // 백업·복원용
  /* ---------- 앞면 사진 별칭 학습 ----------
     사진 글자가 잘못 읽힌 조각(예: "육계장사빨면")과 사용자가 고른 실제 제품을 짝지어 둔다.
     다음 촬영에서 같은 조각이 보이면 퍼지 검색이 이 제품을 맨 위 후보로 올린다. */
  function aliases() { return (load().aliases || []).slice(); }
  function learnAlias(from, to) {
    if (!from || !to || String(from).length < 3) return false;
    const s = load();
    s.aliases = Array.isArray(s.aliases) ? s.aliases : [];
    const cur = s.aliases.find((a) => a.k === from && a.to === to);
    if (cur) { cur.n = (cur.n || 1) + 1; cur.last = Date.now(); }
    else s.aliases.push({ k: String(from), to: String(to), n: 1, last: Date.now() });
    s.aliases.sort((a, b) => (b.last || 0) - (a.last || 0));
    s.aliases = s.aliases.slice(0, 300);
    save(s);
    return true;
  }
  function exportData() { return load(); }
  function importData(data) { if (data && typeof data === "object") save(Object.assign(blank(), data)); }

  window.RamenEvolution = {
    bind, ranker, confidence, onHold, ruleInfo, afterSave, dropRule, resetRules, resetLearning,
    aliases, learnAlias, ranges, anomalies, anomalyOutcome, computeProfile, refreshProfile, insights, stats, card, exportData, importData,
  };
})();
