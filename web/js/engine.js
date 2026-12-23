/* 라면 건강 분석 로직. mobile/engine.py 의 analyze 를 그대로 옮겼다. */
(function () {
  // 화면 문구는 i18n 으로. 계산·저장에 쓰는 값(국물/위험도 등)은 한국어 키 그대로 둔다.
  const T = (s, v) => (window.I18N ? window.I18N.t(s, v) : s);
  const REF_PROFILES = {
    "남성|성인 (19~64세)":   { na: 2000, sat_fat: 15, kcal: 2600, carbo: 325, sugar: 50, fat: 65, fiber: 25, chol: 300 },
    "여성|성인 (19~64세)":   { na: 2000, sat_fat: 12, kcal: 2000, carbo: 260, sugar: 40, fat: 50, fiber: 20, chol: 300 },
    "남성|노인 (65세 이상)": { na: 1700, sat_fat: 12, kcal: 2200, carbo: 275, sugar: 40, fat: 55, fiber: 25, chol: 300 },
    "여성|노인 (65세 이상)": { na: 1700, sat_fat: 10, kcal: 1800, carbo: 225, sugar: 35, fat: 45, fiber: 20, chol: 300 },
    "남성|청소년 (12~18세)": { na: 2000, sat_fat: 15, kcal: 2700, carbo: 340, sugar: 55, fat: 65, fiber: 25, chol: 300 },
    "여성|청소년 (12~18세)": { na: 2000, sat_fat: 12, kcal: 2200, carbo: 275, sugar: 45, fat: 55, fiber: 20, chol: 300 },
  };

  const CONDITION_WARNINGS = {
    "고혈압": {
      na: "고혈압 기준 나트륨은 1,500mg입니다. 국물을 남기세요.",
      sat_fat: "포화지방이 많으면 혈관이 더 뻣뻣해질 수 있습니다.",
    },
    "당뇨": {
      carbo: "라면 면발은 혈당지수(GI)가 높습니다. 먹은 뒤 혈당을 확인하세요.",
      sugar: "당뇨 기준 당류는 25g입니다.",
    },
    "고지혈증": {
      sat_fat: "고지혈증 기준 포화지방은 7g입니다.",
      chol: "콜레스테롤은 하루 300mg을 넘기지 않는 편이 안전합니다.",
      fat: "지방이 많으면 중성지방이 올라갈 수 있습니다.",
    },
    "간 질환": {
      fat: "지방이 많은 면은 간에 부담이 됩니다.",
      kcal: "열량이 남으면 간에 지방이 쌓이기 쉽습니다.",
      sat_fat: "포화지방은 간세포 손상과 관련이 있습니다.",
    },
  };

  const AGES = ["성인 (19~64세)", "노인 (65세 이상)", "청소년 (12~18세)"];
  const CONDITIONS = ["없음", "고혈압", "당뇨", "고지혈증", "간 질환"];

  // 파이썬 round 와 같게: 실수의 정확한 십진값으로 반올림하고, 딱 절반이면 짝수 쪽으로 간다.
  function pyRound(value, digits) {
    digits = digits || 0;
    const exact = Math.abs(value).toFixed(Math.min(100, digits + 60));
    const cut = exact.indexOf(".") + (digits ? digits + 1 : 0);
    const rest = exact.slice(cut + (digits ? 0 : 1));
    if (/^50*$/.test(rest)) {
      const kept = exact.slice(0, digits ? cut : cut);
      const lastDigit = Number(kept.replace(".", "").slice(-1));
      const down = Number(kept);
      const step = Math.pow(10, -digits);
      const result = lastDigit % 2 === 0 ? down : down + step;
      return Number((value < 0 ? -result : result).toFixed(digits));
    }
    return Number(value.toFixed(digits));
  }

  // 국가별 1일 나트륨 기준(기기 지역). null 이면 기본(WHO 2,000mg). 노인 기준은 낮게 유지한다.
  let regionNa = null;
  function setRegionNa(fn) { regionNa = typeof fn === "function" ? fn : null; }
  function adjustedRef(sex, age, condition) {
    const ref = Object.assign({}, REF_PROFILES[`${sex}|${age}`] || REF_PROFILES["남성|성인 (19~64세)"]);
    if (regionNa && age !== "노인 (65세 이상)") {
      const v = Number(regionNa(sex));
      if (Number.isFinite(v) && v > 0) ref.na = v;
    }
    if (condition === "고혈압") ref.na = 1500;
    else if (condition === "고지혈증") ref.sat_fat = 7;
    else if (condition === "당뇨") ref.sugar = Math.min(ref.sugar, 25);
    return ref;
  }

  function pctOfRef(value, ref) {
    if (value == null) return null;
    return ref > 0 ? pyRound((value / ref) * 100, 1) : 0;
  }

  function riskLabel(pct) {
    if (pct == null) return "정보 없음";
    if (pct > 100) return "위험";
    if (pct > 50) return "주의";
    return "양호";
  }

  function row(label, amount, reference, unit, desc) {
    const percent = pctOfRef(amount, reference);
    return { label, amount: amount == null ? "" : amount, unit: amount == null ? "" : unit, percent: percent == null ? 0 : percent, level: riskLabel(percent), text: amount == null ? "정보 없음" : "", desc };
  }

  function buildTips(condition, item) {
    const cup = item.form === "컵라면";
    let lead;
    if (cup && item.broth) lead = "컵라면은 표시선까지 물을 넣고 국물은 절반만 드세요. 국물이 적어 짜고, 나트륨이 국물에 많이 남아 있습니다.";
    else if (cup) lead = "볶음·비빔 컵은 물을 적게 넣고 소스를 남기면 나트륨과 당이 줄어듭니다.";
    else if (item.broth) lead = "국물을 절반 남기면 나트륨을 30~50% 줄일 수 있습니다.";
    else lead = "볶음·비빔은 국물 대신 소스에 나트륨이 몰려 있습니다. 소스를 남기세요.";
    const tips = [
      { level: "ok", text: T(lead) },
      { level: "ok", text: T("달걀, 두부, 닭가슴살을 더하면 포만감이 늘고 혈당이 덜 급하게 오릅니다.") },
      { level: "ok", text: T("먹은 뒤 물 300~500mL가 나트륨 배출에 도움이 됩니다.") },
      { level: "ok", text: T("주 1~2회, 야식보다 점심이 혈당 관리에 유리합니다.") },
    ];
    const extra = {
      "고혈압": "고혈압은 국물을 거의 남기고, 나트륨 1,500mg을 넘기지 않게 양을 줄이세요.",
      "당뇨": "당뇨는 면을 덜 넣고 채소를 늘린 뒤, 식후 혈당을 확인하세요.",
      "고지혈증": "고지혈증은 포화지방 7g을 넘기는 제품과 기름진 스프를 피하세요.",
      "간 질환": "간 질환은 튀긴 유탕면보다 건면이 부담이 적습니다.",
    };
    if (extra[condition]) tips.push({ level: "warn", text: T(extra[condition]) });
    return tips;
  }

  function analyze(item, portion, sex, age, condition, spiciness) {
    portion = Math.min(1.5, Math.max(0.3, Number(portion) || 1));
    const ref = adjustedRef(sex, age, condition);
    const by = (k, digits) => (item[k] == null || item[k] === "" ? null : pyRound(item[k] * portion, digits));   // 정보 없음(null)은 0 으로 계산하지 않는다
    const v = {
      kcal: by("kcal"),
      na: by("na"),
      carbo: by("carbo", 1),
      sugar: by("sugar", 1),
      fat: by("fat", 1),
      sat_fat: by("sat_fat", 1),
      trans: by("trans", 2),
      chol: by("chol"),
      pro: by("pro", 1),
      fiber: by("fiber", 1),
    };
    const percents = {};
    ["kcal", "na", "carbo", "sugar", "fat", "sat_fat", "chol", "fiber"].forEach((key) => {
      percents[key] = pctOfRef(v[key], ref[key]);
    });
    const levels = {};
    Object.keys(percents).forEach((key) => { levels[key] = riskLabel(percents[key]); });
    const spice = spiciness || item.spiciness;
    const warnings = CONDITION_WARNINGS[condition] || {};
    const groups = [
      ["간 건강", [
        row("포화지방", v.sat_fat, ref.sat_fat, "g", "간에 지방이 쌓이는 데 관여합니다."),
        row("총 지방", v.fat, ref.fat, "g", "지방이 많으면 간세포의 부담이 커집니다."),
        row("열량", v.kcal, ref.kcal, "kcal", "남는 열량은 간 지방으로 쌓일 수 있습니다."),
      ], ["fat", "kcal", "sat_fat"]],
      ["콜레스테롤", [
        row("포화지방", v.sat_fat, ref.sat_fat, "g", "LDL 콜레스테롤을 올리는 주요 요인입니다."),
        row("총 지방", v.fat, ref.fat, "g", "혈중 지질 농도를 올립니다."),
        row("콜레스테롤", v.chol, ref.chol, "mg", "식사로 들어온 콜레스테롤입니다."),
      ], ["sat_fat", "chol", "fat"]],
      ["당뇨 · 혈당", [
        row("탄수화물", v.carbo, ref.carbo, "g", "면발은 혈당을 빠르게 올립니다."),
        row("당류", v.sugar, ref.sugar, "g", "당류는 인슐린 부담으로 이어집니다."),
        row("열량", v.kcal, ref.kcal, "kcal", "남는 열량은 인슐린 저항과 연결됩니다."),
      ], ["carbo", "sugar"]],
      ["심혈관", [
        row("나트륨", v.na, ref.na, "mg", "나트륨은 혈압과 심장 부담을 올립니다."),
        row("포화지방", v.sat_fat, ref.sat_fat, "g", "동맥을 좁히는 방향의 지방입니다."),
        {
          label: "트랜스지방", amount: v.trans == null ? "" : v.trans, unit: v.trans == null ? "" : "g",
          percent: v.trans > 0 ? 100 : 0, level: v.trans == null ? "정보 없음" : v.trans > 0 ? "위험" : "양호",
          text: v.trans == null ? "정보 없음" : v.trans > 0 ? "검출" : "없음", desc: "트랜스지방은 있는 것 자체가 불리합니다.",
        },
      ], ["na", "sat_fat"]],
    ];
    const diseases = groups.map(([title, rows, keys]) => ({
      title, rows, warnings: [...new Set(keys)].filter((key) => warnings[key]).map((key) => warnings[key]),
    }));
    const macros = [
      { name: "탄수화물", kcal: v.carbo == null ? null : pyRound(v.carbo * 4, 1) },
      { name: "단백질", kcal: v.pro == null ? null : pyRound(v.pro * 4, 1) },
      { name: "지방", kcal: v.fat == null ? null : pyRound(v.fat * 9, 1) },
    ];
    const TV = (x) => (window.I18N ? window.I18N.tv(x) : x);
    const share = [
      T("[{name}] 건강 분석", { name: item.name }),
      T("섭취량 x{p}배 · {spice}", { p: portion.toFixed(1), spice: TV(spice) }),
      v.kcal == null ? `${T("열량")} ${T("정보 없음")}` : T("열량 {v}kcal ({p}%)", { v: v.kcal, p: percents.kcal }),
      v.na == null ? `${T("나트륨")} ${T("정보 없음")}` : T("나트륨 {v}mg ({p}%)", { v: v.na, p: percents.na }),
      v.sat_fat == null ? `${T("포화지방")} ${T("정보 없음")}` : T("포화지방 {v}g ({p}%)", { v: v.sat_fat, p: percents.sat_fat }),
    ].join("\n");
    return {
      name: item.name,
      brand: item.brand || "",
      country: item.country,
      form: item.form,
      cook: item.broth ? "국물" : "볶음·비빔",
      spiciness: spice,
      portion,
      grams: pyRound(item.weight * portion),
      note: item.note || "",
      ingredients: item.ingredients || "",
      allergy: item.allergy || [],
      profile: { sex, age, condition, na_limit: ref.na, kcal_limit: ref.kcal, sat_limit: ref.sat_fat },
      values: v,
      percents,
      levels,
      macros,
      diseases,
      tips: buildTips(condition, item),
      share,
      caption: T({
        "고혈압": "고혈압이라 나트륨 100% 기준을 1,500mg으로 계산합니다.",
        "고지혈증": "고지혈증이라 포화지방 100% 기준을 7g으로 계산합니다.",
        "당뇨": "당뇨라 당류 100% 기준을 25g으로 계산합니다.",
      }[condition] || ""),
    };
  }

  /* ---------- 사진에서 읽은 이름을 목록과 맞추기 ---------- */
  const BRAND_PREFIXES = ["인도네시아", "싱가포르", "일본", "태국", "농심", "오뚜기", "풀무원", "팔도", "삼양",
    "닛신", "nissin", "인도미", "indomie", "마마"];

  function hasCupMarker(text) {
    return ["컵", "사발", "용기"].some((token) => (text || "").includes(token));
  }

  function normName(value) {
    let text = (value || "").replace(/\([^)]*\)/g, "").replace(/[\s_\-·]/g, "").toLowerCase();
    for (let round = 0; round < 3; round += 1) {
      let stripped = false;
      for (const brand of BRAND_PREFIXES) {
        if (text.startsWith(brand) && text.length - brand.length >= 2) {
          const next = text.slice(brand.length);
          if (["라면", "면", "컵", "국수", "맛"].includes(next)) continue;
          text = next;
          stripped = true;
          break;
        }
      }
      if (!stripped) break;
    }
    return text;
  }

  // difflib.SequenceMatcher 대신 쓰는 간단한 유사도(최장 공통 부분열 기준).
  function similarity(a, b) {
    if (!a || !b) return 0;
    const dp = new Array(b.length + 1).fill(0);
    for (let i = 1; i <= a.length; i += 1) {
      let prev = 0;
      for (let j = 1; j <= b.length; j += 1) {
        const tmp = dp[j];
        dp[j] = a[i - 1] === b[j - 1] ? prev + 1 : Math.max(dp[j], dp[j - 1]);
        prev = tmp;
      }
    }
    return (2 * dp[b.length]) / (a.length + b.length);
  }

  function matchName(items, recognized, preferForm) {
    const needle = normName(recognized);
    if (!needle) return { match: null, options: [] };
    const wanted = preferForm || (hasCupMarker(needle) ? "컵라면" : "");
    const pool = items.filter((item) => !wanted || item.form === wanted);
    const exact = pool.filter((item) => normName(item.name) === needle);
    if (exact.length === 1) return { match: exact[0].name, options: [] };
    if (exact.length > 1) return { match: null, options: exact.slice(0, 4).map((i) => i.name) };
    const scored = [];
    for (const item of pool) {
      const folded = normName(item.name);
      if (!folded) continue;
      const sameContainer = hasCupMarker(needle) === hasCupMarker(folded);
      const ratio = similarity(needle, folded);
      const contained = sameContainer && needle.length >= 2 && (folded.includes(needle) || needle.includes(folded));
      if (contained || (sameContainer && ratio >= 0.72)) scored.push([contained ? Math.max(ratio, 0.8) : ratio, item.name]);
    }
    scored.sort((a, b) => b[0] - a[0]);
    if (!scored.length) return { match: null, options: [] };
    const close = scored.filter(([score]) => scored[0][0] - score <= 0.08).map(([, name]) => name);
    if (close.length === 1) return { match: close[0], options: [] };
    return { match: null, options: close.slice(0, 4) };
  }

  window.RamenEngine = { analyze, adjustedRef, setRegionNa, matchName, normName, hasCupMarker, AGES, CONDITIONS, pyRound };
})();
