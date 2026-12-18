/* 영양 에이전트: 내 기준(성별·나이·질환·알레르기)과 오늘 먹은 양을 보고 바로 쓸 판단 문장을 만든다.
   모두 기기 안 규칙으로 계산한다. 외부 호출 없음. */
(function () {
  /* ---------- 단색 선형 아이콘 ---------- */
  const PATHS = {
    list: '<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/>',
    scan: '<path d="M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8M16 4h2.5A1.5 1.5 0 0 1 20 5.5V8M20 16v2.5a1.5 1.5 0 0 1-1.5 1.5H16M8 20H5.5A1.5 1.5 0 0 1 4 18.5V16"/><path d="M8 8v8M11 8v8M14 8v8M17 8v8"/>',
    diary: '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 9.5h16M9 3v4M15 3v4"/><path d="M8 13.5h3M8 16.5h6"/>',
    user: '<circle cx="12" cy="8.5" r="3.5"/><path d="M5 20c.8-3.6 3.6-5.5 7-5.5s6.2 1.9 7 5.5"/>',
    back: '<path d="M15 5l-7 7 7 7"/>',
    agent: '<path d="M12 3l1.9 4.8L19 9.5l-4.1 3.2 1.3 5.3L12 15.2 7.8 18l1.3-5.3L5 9.5l5.1-1.7z"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    undo: '<path d="M9 7L4 12l5 5"/><path d="M4 12h10a5 5 0 0 1 0 10h-2"/>',
    trash: '<path d="M5 7h14M10 7V5h4v2M7 7l1 13h8l1-13"/>',
    camera: '<path d="M4 8.5A1.5 1.5 0 0 1 5.5 7H8l1.5-2h5L16 7h2.5A1.5 1.5 0 0 1 20 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5z"/><circle cx="12" cy="13" r="3.5"/>',
    image: '<rect x="4" y="5" width="16" height="14" rx="2"/><circle cx="9.5" cy="10" r="1.5"/><path d="M20 16l-5-5-8 8"/>',
    pulse: '<path d="M3 12h4l2.5-6 4 12 2.5-6H21"/>',
    share: '<path d="M12 15V4M8 8l4-4 4 4"/><path d="M5 13v5.5A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5V13"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    power: '<path d="M12 4v8"/><path d="M7 6.8A7 7 0 1 0 17 6.8"/>',
    save: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    alert: '<path d="M12 4l9 16H3z"/><path d="M12 10v4.5M12 17.2v.3"/>',
    close: '<path d="M6 6l12 12M18 6L6 18"/>',
    moon: '<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>',
    download: '<path d="M12 4v11M8 11l4 4 4-4"/><path d="M5 15v3.5A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5V15"/>',
  };
  function icon(name) {
    return `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${PATHS[name] || ""}</svg>`;
  }

  // 국물을 다 남기면 라면 나트륨이 30~50% 줄어든다는 조사를 보수적으로 잡는다.
  const BROTH_SHARE = 0.4;
  // 볶음·비빔은 나트륨 대부분이 소스(스프)에 있다.
  const SAUCE_SHARE = 0.7;

  const fmt = (n) => Math.round(n).toLocaleString("ko-KR");
  const ceil10 = (n) => Math.min(100, Math.ceil(n / 10) * 10);

  function itemNameOf(meal) {
    if (meal.item) return meal.item;
    const m = /식단 기록:\s*(.+?)\s*\(x[\d.]+배\)/.exec(meal.title || "");
    return m ? m[1] : "";
  }

  /* ---------- 상세 화면 브리핑 ---------- */
  // ctx: { profile, ref, todayNa, todayKcal, mine(알레르기 Set) }
  function briefDetail(report, ctx) {
    const out = [];
    const na = report.values.na;
    const limit = ctx.ref.na;
    const today = ctx.todayNa || 0;
    const total = today + na;
    const remaining = limit - today;
    const broth = report.cook === "국물";
    const share = broth ? BROTH_SHARE : SAUCE_SHARE;
    const what = broth ? "국물" : "스프(소스)";

    if (remaining <= 0) {
      out.push({ level: "bad", text: `오늘 나트륨이 이미 ${fmt(today)}mg으로 기준 ${fmt(limit)}mg을 넘었습니다. 이 라면은 다음 날로 미루는 편이 낫습니다.` });
    } else if (total <= limit) {
      const pct = Math.round((total / limit) * 100);
      out.push({
        level: pct > 80 ? "warn" : "ok",
        text: `${what}까지 다 먹어도 오늘 나트륨 ${pct}% (${fmt(total)}/${fmt(limit)}mg).${pct > 80 ? ` 남은 끼니는 싱겁게.` : ""}`,
      });
    } else {
      const over = total - limit;
      const leave = over / (na * share);
      if (leave <= 1) {
        const p = ceil10(leave * 100);
        const after = total - na * share * (p / 100);
        out.push({ level: "warn", text: `${what}을 ${p}% 이상 남기면 오늘 기준 안 (예상 ${fmt(after)}/${fmt(limit)}mg).` });
      } else {
        const portion = Math.floor((remaining / (na * (1 - share))) * 10) / 10;
        out.push({
          level: "bad",
          text: portion >= 0.3
            ? `${what}을 다 남겨도 기준을 넘습니다. 면을 ${portion.toFixed(1)}배로 줄이고 ${what}을 남기면 기준 안.`
            : `${what}을 다 남겨도 오늘 나트륨 기준을 넘습니다 (여유 ${fmt(remaining)}mg).`,
        });
      }
    }

    // 알레르기
    const mine = ctx.mine;
    if (mine.size) {
      const hits = (report.allergy || []).filter((a) => mine.has(a));
      if (hits.length) out.push({ level: "bad", text: `알레르기 주의: ${hits.join(", ")} 포함.` });
      else if (!(report.allergy || []).length) out.push({ level: "warn", text: "알레르기 표시 정보가 없습니다. 포장 표시를 확인하세요." });
      else out.push({ level: "ok", text: `내 알레르기(${[...mine].join(", ")}) 성분 없음.` });
    }

    // 질환별
    const pc = report.percents;
    const cond = ctx.profile.condition;
    if (cond === "당뇨") {
      out.push({ level: pc.carbo > 30 || pc.sugar > 30 ? "warn" : "ok", text: `탄수화물 ${pc.carbo}% · 당류 ${pc.sugar}%. 면을 2/3로 줄이고 계란·채소를 먼저 먹으면 혈당 상승이 완만합니다.` });
    } else if (cond === "고지혈증") {
      out.push({ level: pc.sat_fat > 50 ? "warn" : "ok", text: `포화지방 ${pc.sat_fat}% (기준 ${report.profile.sat_limit}g). 국물 위 기름을 걷어내면 줄어듭니다.` });
    } else if (cond === "간 질환") {
      out.push({ level: pc.kcal > 30 ? "warn" : "ok", text: `열량 ${pc.kcal}% · 지방 ${report.values.fat}g. 반 개만 먹고 채소로 양을 채우세요.` });
    } else if (cond === "고혈압") {
      out.push({ level: "warn", text: `고혈압 기준 ${fmt(limit)}mg으로 계산했습니다. 국물은 가능한 한 남기세요.` });
    }

    // 열량
    const kcalTotal = (ctx.todayKcal || 0) + report.values.kcal;
    if (kcalTotal > ctx.ref.kcal) out.push({ level: "warn", text: `오늘 열량 ${fmt(kcalTotal)}kcal로 기준 ${fmt(ctx.ref.kcal)}kcal를 넘습니다.` });

    if (/노인/.test(ctx.profile.age)) out.push({ level: "ok", text: `65세 이상이라 나트륨 기준을 ${fmt(limit)}mg으로 낮춰 계산했습니다.` });

    // 권장 섭취 방식으로 먹은 뒤 남는 나트륨으로 다음 끼니를 안내한다.
    const sim = simulate(report, ctx);
    const guide = nextMealGuide(limit - sim.today - sim.pick.mg, mealsLeft(false));
    guide.text = `${sim.pick.label}${/만$/.test(sim.pick.label) ? "으로" : "로"} 먹으면 → ${guide.text}`;
    out.push(guide);
    return out;
  }

  /* ---------- 국물 섭취량별 나트륨 시뮬레이션 ---------- */
  // ctx: { ref, todayNa }. 국물 라면은 국물 100% / 50% / 면만, 볶음·비빔은 소스 100% / 50% / 30%.
  function simulate(report, ctx) {
    const na = report.values.na;
    const broth = report.cook === "국물";
    const share = broth ? BROTH_SHARE : SAUCE_SHARE;
    const limit = ctx.ref.na;
    const today = ctx.todayNa || 0;
    const options = broth
      ? [["국물 100%", 1], ["국물 50%", 0.5], ["면만", 0]]
      : [["소스 100%", 1], ["소스 50%", 0.5], ["소스 30%", 0.3]];
    const rows = options.map(([label, keep]) => {
      const mg = na * (1 - share * (1 - keep));
      const total = today + mg;
      const pct = Math.round((total / limit) * 100);
      return { label, mg, saved: na - mg, total, pct, level: pct > 100 ? "bad" : pct > 80 ? "warn" : "ok" };
    });
    // 기준 안에 드는 것 중 가장 많이 먹는 선택을 권장한다. 없으면 가장 적게 먹는 선택.
    const pick = rows.find((r) => r.pct <= 100) || rows[rows.length - 1];
    pick.best = true;
    return { rows, pick, limit, today };
  }

  function renderSim(sim) {
    return `
      <section class="sim">
        <div class="hd">${icon("pulse")}국물 시뮬레이션 <span>오늘 기준 ${fmt(sim.limit)}mg</span></div>
        ${sim.rows.map((r) => `
          <div class="sim-row ${r.level}${r.best ? " best" : ""}">
            <span class="l">${r.label}${r.best ? `<em>${r.pct <= 100 ? "권장" : "최소"}</em>` : ""}</span>
            <span class="v">${fmt(r.mg)}<small>mg</small></span>
            <span class="d">${r.saved > 0 ? `-${fmt(r.saved)}` : "-"}</span>
            <span class="p">${r.pct}%</span>
            <i style="width:${Math.min(100, r.pct)}%"></i>
          </div>`).join("")}
      </section>`;
  }

  /* ---------- 다음 끼니 가이드 ---------- */
  // 지금 시각 이후 남은 끼니(점심 15시, 저녁 21시 마감) 수로 남은 나트륨을 나눈다.
  function mealsLeft(includeCurrent, now) {
    const h = (now || new Date()).getHours() + (now || new Date()).getMinutes() / 60;
    const ends = [10, 15, 21];
    const current = ends.findIndex((e) => h < e);
    if (current < 0) return 0;
    return ends.length - current - (includeCurrent ? 0 : 1);
  }

  function nextMealGuide(remaining, left) {
    if (left <= 0) {
      return remaining <= 0
        ? { level: "bad", text: "오늘 남은 끼니 없음 · 야식은 건너뛰고 물을 충분히." }
        : { level: "ok", text: `오늘 남은 끼니 없음 · 여유 ${fmt(remaining)}mg, 야식은 피하는 편이 좋습니다.` };
    }
    if (remaining <= 0) return { level: "bad", text: `다음 끼니 권장: 무염식 (과일·우유·삶은 달걀·생채소) · 남은 ${left}끼 모두.` };
    const per = remaining / left;
    const food = per < 500 ? "국·찌개·김치 빼고 두부·달걀·생채소 위주"
      : per < 900 ? "국물 없는 한식 1인분 (비빔밥·생선구이 등)"
      : "일반 한식 1인분 가능, 국물은 절반만";
    return { level: per < 500 ? "warn" : "ok", text: `다음 끼니 권장: 나트륨 ${fmt(per)}mg 이하 (남은 ${left}끼) · ${food}.` };
  }

  function allergyHits(list, mine) {
    return (list || []).filter((a) => mine && mine.has(a));
  }

  /* ---------- 식단 브리핑 ---------- */
  // ctx: { profile, ref, done(오늘 먹음), waiting(오늘 대기), items, mine, avgNa }
  function briefDiary(ctx) {
    const out = [];
    const limit = ctx.ref.na;
    const na = ctx.done.reduce((s, m) => s + (m.na || 0), 0);
    const kcal = ctx.done.reduce((s, m) => s + (m.kcal || 0), 0);
    const remaining = limit - na;
    if (!ctx.done.length && !ctx.waiting.length) {
      out.push({ level: "ok", text: `오늘 기록 없음 · 나트륨 여유 ${fmt(limit)}mg (라면 약 ${(limit / ctx.avgNa).toFixed(1)}개 분량).` });
    } else if (remaining < 0) {
      out.push({ level: "bad", text: `나트륨 ${fmt(na)}mg · 기준보다 ${fmt(-remaining)}mg 많습니다. 남은 끼니는 국물·장류·김치를 빼고 물을 충분히.` });
    } else {
      const ramen = remaining / ctx.avgNa;
      out.push({
        level: remaining < limit * 0.3 ? "warn" : "ok",
        text: `나트륨 여유 ${fmt(remaining)}mg. ${ramen >= 1 ? `라면 1개는 국물을 남기면 가능합니다.` : `라면은 국물을 다 남겨도 빠듯합니다 (평균 ${fmt(ctx.avgNa)}mg).`}`,
      });
    }
    if (kcal > ctx.ref.kcal) out.push({ level: "warn", text: `열량 ${fmt(kcal)}kcal · 기준 ${fmt(ctx.ref.kcal)}kcal 초과.` });

    if (ctx.waiting.length) {
      const all = na + ctx.waiting.reduce((s, m) => s + (m.na || 0), 0);
      out.push({ level: all > limit ? "warn" : "ok", text: `대기 ${ctx.waiting.length}건까지 먹으면 나트륨 ${Math.round((all / limit) * 100)}%.` });
    }

    // 오늘 먹은 라면의 알레르기
    if (ctx.mine.size) {
      const found = new Map();
      for (const meal of ctx.done) {
        const name = itemNameOf(meal);
        const item = ctx.items.find((i) => i.name === name);
        const list = meal.allergy || (item && item.allergy) || [];
        for (const a of list) if (ctx.mine.has(a)) found.set(a, name);
      }
      if (found.size) out.push({ level: "bad", text: `알레르기 성분 섭취: ${[...found].map(([a, n]) => `${a}(${n})`).join(", ")}.` });
      else if (ctx.done.length) out.push({ level: "ok", text: "오늘 기록에 내 알레르기 성분 없음." });
    }

    out.push(nextMealGuide(remaining, mealsLeft(true)));
    if (ctx.done.some((m) => m.category === "야식")) out.push({ level: "warn", text: "야식 기록 있음 · 자기 전 짠 음식은 아침 붓기로 이어집니다." });
    const cond = ctx.profile.condition;
    if (cond !== "없음") out.push({ level: "ok", text: `${cond} 기준 적용 · 나트륨 ${fmt(limit)}mg · 열량 ${fmt(ctx.ref.kcal)}kcal.` });
    return out;
  }

  function render(lines, title) {
    if (!lines.length) return "";
    return `
      <section class="brief">
        <div class="hd">${icon("agent")}${title}</div>
        <ul>${lines.map((l) => `<li class="${l.level === "ok" ? "" : l.level}">${escHtml(l.text)}</li>`).join("")}</ul>
      </section>`;
  }

  function escHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
  }

  window.RamenAgent = { icon, briefDetail, briefDiary, render, itemNameOf, simulate, renderSim, nextMealGuide, mealsLeft, allergyHits };
})();
