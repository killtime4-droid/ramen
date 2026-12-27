/* 로컬 DB 유연(퍼지) 이름 매칭: 앞면 사진처럼 바코드가 없을 때 OCR 글자로 DB 제품을 찾는다.
   - 공백·특수문자·숫자+단위(g/ml/kcal…)를 지우고 비교한다.
   - 제품명을 단어(토큰)로 나눠, 글자 속에서 정확히 또는 오타 1~2자 이내로 찾는다(부분 문자열 근사 일치).
   - 브랜드·내용량·덜 구체적인 후보를 반영해 0~1 일치도를 준다.
   - 사용자가 후보를 골라 준 오인식 → 제품 매핑(별칭)이 있으면 그것을 먼저 쓴다(진화 엔진이 저장). */
(function () {
  const GENERIC = new Set(["라면", "면", "맛", "컵라면", "봉지", "컵", "큰", "소", "미니", "국수", "쌀국수", "사발", "사발면", "큰사발면", "라멘", "라면류", "매운", "매운맛", "매콤", "얼큰", "얼큰한", "얼큰한맛", "순한", "순한맛", "진한", "진짜", "정통", "오리지널", "컵면", "봉지면", "비빔", "짜장", "해물", "김치", "소고기", "쇠고기", "닭고기", "치킨", "buldak", "소컵", "용기", "누들", "볶음", "탕", "ramen", "ramyun", "ramyeon", "noodle", "noodles", "instant", "cup", "soup", "flavor", "flavour", "mi", "mie", "pho", "rice", "spicy", "hot", "chicken", "beef", "pork", "shrimp", "seafood", "vegetable", "original"]);
  const hangulCount = (s) => (String(s || "").match(/[가-힣]/g) || []).length;
  const norm = (s) => String(s ?? "").normalize("NFKC").toLowerCase().replace(/[^0-9a-z가-힣]/g, "");
  // 숫자+단위는 비교에서 뺀다(용량은 따로 쓴다).
  const stripUnits = (s) => String(s ?? "").replace(/\d+(?:[.,]\d+)?\s*(?:g|ml|kcal|mg|%|그램|개)/gi, " ").replace(LABEL_WORDS, " ");
  // 포장 뒷면·옆면 표시 항목 이름('영양정보'·'원재료명'…)은 제품명이 아니다: '영양정보'가 '영양전복죽'에 맞아 버리지 않게 비교에서 뺀다
  var LABEL_WORDS = /영\s*양\s*정\s*보|영양성분|1일\s*영양성분\s*기준치|원\s*재\s*료\s*명|총\s*내용량|내\s*용\s*량|소비기한|유통기한|품목보고번호|보관\s*방법|nutrition\s*facts/gi;

  // 부분 문자열 근사 일치(Sellers): text 안 어디에서든 pat 과 가장 가까운 조각의 편집 거리.
  // (속도) 줄마다 배열을 새로 만들지 않고 두 줄을 번갈아 쓴다
  let bufA = new Int32Array(64), bufB = new Int32Array(64);
  function approx(text, pat) {
    const m = pat.length;
    if (!m) return 0;
    if (bufA.length < m + 1) { bufA = new Int32Array(m + 1); bufB = new Int32Array(m + 1); }
    let prev = bufA, cur = bufB;
    for (let i = 0; i <= m; i += 1) prev[i] = i;
    let best = m;
    for (let j = 1; j <= text.length; j += 1) {
      cur[0] = 0;
      const ch = text.charCodeAt(j - 1);
      for (let i = 1; i <= m; i += 1) {
        const cost = pat.charCodeAt(i - 1) === ch ? 0 : 1;
        cur[i] = Math.min(prev[i - 1] + cost, prev[i] + 1, cur[i - 1] + 1);
      }
      if (cur[m] < best) best = cur[m];
      const sw = prev; prev = cur; cur = sw;
    }
    return best;
  }
  // (속도) 글자에 아예 없는 글자 수는 편집 거리의 하한이다(그 글자마다 바꾸거나 지워야 한다). 이것만으로 허용 오타를 넘으면 근사 비교를 건너뛴다.
  const charSets = new Map();
  const charSet = (t) => { let s = charSets.get(t); if (!s) { if (charSets.size > 8) charSets.clear(); s = new Set(t); charSets.set(t, s); } return s; };
  const missing = (text, pat) => { const s = charSet(text); let n = 0; for (let i = 0; i < pat.length; i += 1) if (!s.has(pat[i])) n += 1; return n; };
  const near = (text, pat, a) => missing(text, pat) <= a && approx(text, pat) <= a;
  const lev = (a, b) => {
    const dp = Array.from({ length: a.length + 1 }, (_, i) => [i]);
    for (let j = 1; j <= b.length; j += 1) dp[0][j] = j;
    for (let i = 1; i <= a.length; i += 1) for (let j = 1; j <= b.length; j += 1) dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    return dp[a.length][b.length];
  };
  const allowed = (len) => (len >= 6 ? 2 : len >= 4 ? 1 : 0);
  // 3글자 이름은 한 글자가 다르게 읽힌 경우(치환)만 인정한다. 삭제·삽입까지 허용하면 "라면" 한 조각이 "신라면"으로 둔갑한다.
  function subst3(text, tok) {
    for (let s = 0; s + 3 <= text.length; s += 1) {
      let d = 0;
      for (let k = 0; k < 3; k += 1) if (text[s + k] !== tok[k]) d += 1;
      if (d > 1) continue;
      // 맞은 두 글자가 "라면"·"국수"처럼 흔한 말이면(예: "쌀라면"↔"신라면") 우연의 일치로 본다.
      const same = [0, 1, 2].filter((k) => text[s + k] === tok[k]).map((k) => tok[k]).join("");
      // 읽힌 쪽이 '사발면' 같은 흔한 말이면 한 글자 다른 이름('사리면')으로 보지 않는다
      if (d === 1 && GENERIC.has(text.slice(s, s + 3))) continue;
      if (d === 0 || !GENERIC.has(same)) return true;
    }
    return false;
  }

  /* 받침 빼기: 굵은 테두리 글씨는 받침이 뭉개져 '불닭볶음' 이 '부다보으' 로 읽히곤 한다. 받침을 뺀 꼴끼리도 비교한다. */
  // 헷갈리기 쉬운 모음(ㅐ/ㅔ·ㅒ/ㅖ·ㅓ/ㅕ·ㅗ/ㅛ·ㅜ/ㅠ·ㅙ/ㅚ/ㅞ·ㅑ/ㅏ)도 한 꼴로 본다: '참께라먼' ↔ '참깨라면'
  const VMAP = [0, 5, 0, 7, 4, 5, 4, 7, 8, 9, 15, 15, 8, 13, 14, 15, 16, 13, 18, 19, 20];
  const noFinal = (s) => s.replace(/[가-힣]/g, (c) => { const n = c.charCodeAt(0) - 0xac00; const cho = Math.floor(n / 588), jung = Math.floor((n % 588) / 28); return String.fromCharCode(0xac00 + (cho * 21 + VMAP[jung]) * 28); });
  let nfKey = null, nfVal = "";
  const nfText = (t) => (t === nfKey ? nfVal : ((nfKey = t), (nfVal = noFinal(t))));
  // 두 글자 이름 조각의 한 글자 오인식: 자음은 그대로이고 모음만 다르거나('라떼'↔'러떼', '채소'↔'체소'), 받침만 빠진 경우('망고'↔'마고')
  const syl = (c) => { const n = c.charCodeAt(0) - 0xac00; return n < 0 || n > 11171 ? null : [Math.floor(n / 588), Math.floor((n % 588) / 28), n % 28]; };
  function twoLoose(text, tok) {
    if (tok.length !== 2 || hangulCount(tok) !== 2 || GENERIC.has(tok)) return null;
    const a = syl(tok[0]), b = syl(tok[1]);
    for (let i = 0; i + 1 < text.length; i += 1) {
      const x = syl(text[i]), y = syl(text[i + 1]);
      if (!x || !y || x[0] !== a[0] || y[0] !== b[0]) continue;
      const diff = (p, q) => (p[1] !== q[1] ? 1 : 0) + (p[2] !== q[2] ? (q[2] === 0 ? 1 : 9) : 0);   // 모음 다름 1 · 받침 빠짐 1 · 다른 받침은 인정 안 함
      if (diff(x, a) + diff(y, b) === 1) return { q: 0.65, d: 1 };
    }
    return null;
  }
  // 한 글자만 잘못 읽혔나: 같은 길이 구간에서 딱 한 글자만 다르고, 그 글자도 첫소리(자음)는 같다('새물'↔'샘물', '추코라떼'↔'초코라떼', '듬쁙'↔'듬뿍')
  function oneSlip(text, s) {
    const L = s.length;
    if (L < 2 || text.length < L) return false;
    const c0 = s.charCodeAt(0), c1 = s.charCodeAt(1);
    for (let i = 0; i + L <= text.length; i += 1) {
      // (속도) 앞 두 글자 중 하나는 그대로여야 한다
      if (text.charCodeAt(i) !== c0 && text.charCodeAt(i + 1) !== c1) continue;
      let bad = -1, k = 0;
      for (; k < L; k += 1) if (text[i + k] !== s[k]) { if (bad >= 0) break; bad = k; }
      if (k < L || bad < 0) continue;
      const x = syl(text[i + bad]), y = syl(s[bad]);
      if (x && y && x[0] === y[0]) return true;
    }
    return false;
  }
  // 세 글자 이름이 자모 두 개까지만 다르게 읽힌 경우('내우깜' ↔ '새우깡': 첫소리 ㅅ→ㄴ, 받침 ㅇ→ㅁ). 한 글자는 그대로여야 한다. 브랜드가 읽혔을 때만 쓴다.
  function jamoNear(text, tok) {
    if (tok.length !== 3 || hangulCount(tok) !== 3) return false;
    const T = [...tok].map(syl);
    for (let i = 0; i + 3 <= text.length; i += 1) {
      let d = 0, same = 0;
      for (let k = 0; k < 3 && d <= 2; k += 1) {
        const x = syl(text[i + k]);
        if (!x) { d = 9; break; }
        const n = (x[0] !== T[k][0]) + (x[1] !== T[k][1]) + (x[2] !== T[k][2]);
        if (!n) same += 1;
        d += n;
      }
      if (d <= 2 && same >= 1) return true;
    }
    return false;
  }
  // 굵은 글씨는 모음·받침이 뭉개져도 첫소리는 남는다('불닭볶음면' → '브드뽀으며': ㅂㄷㅂㅇㅁ). 된소리는 예사소리로 본다(ㅃ→ㅂ). 네 글자+ 이름, 브랜드가 읽혔을 때만.
  const TENSE = { 1: 0, 4: 3, 8: 7, 10: 9, 13: 12 };
  const choSkel = (s) => s.replace(/[가-힣]/g, (c) => { const k = Math.floor((c.charCodeAt(0) - 0xac00) / 588); return String.fromCharCode(0x1100 + (TENSE[k] == null ? k : TENSE[k])); });
  let skText = null, skVal = "";
  function choNear(text, tok) {
    if (tok.length < 4 || hangulCount(tok) !== tok.length) return false;
    if (text !== skText) { skText = text; skVal = (text.match(/[가-힣]{4,}/g) || []).map(choSkel).join("|"); }
    return skVal.includes(choSkel(tok));
  }
  function finalLoose(text, tok) {
    if (hangulCount(tok) < 3) return twoLoose(text, tok);
    const nt = noFinal(tok);
    if (nt === tok) return null;   // 받침이 없는 이름은 해당 없음
    const tx = nfText(text);
    if (tx.includes(nt)) return { q: 0.7, d: 1 };
    if (nt.length >= 5 && near(tx, nt, 1)) return { q: 0.55, d: 2 };
    return null;
  }
  // 단어 하나가 글자에 얼마나 들어 있나: 1(정확) / 0.75(1자 차이) / 0.6(2자 차이) / 0
  // (속도) 같은 글자에서 같은 단어는 한 번만 계산한다(수만 개 제품이 '라면'·'농심' 같은 단어를 함께 쓴다)
  let qText = null;
  const qMemo = new Map();
  function quality(text, tok) {
    if (text !== qText) { qText = text; qMemo.clear(); }
    let r = qMemo.get(tok);
    if (!r) { r = qualityRaw(text, tok); qMemo.set(tok, r); }
    return r;
  }
  function qualityRaw(text, tok) {
    if (text.includes(tok)) return { q: 1, d: 0 };
    const fl = finalLoose(text, tok);
    let r = qualityCore(text, tok);
    if (fl && fl.q > r.q) r = fl;
    // 비슷하게만 맞았는데 흔한 말('큰사발면')을 뺀 나머지('김치')가 글자에 없으면, 흔한 말만 겹친 것이므로 인정하지 않는다
    if (r.q > 0 && r.d > 0) {
      let rest = tok;
      for (const g of GENERIC_LONG) if (rest.length > g.length) rest = rest.split(g).join("");
      // (받침·모음을 느슨하게 맞춘 경우는 나머지도 느슨한 꼴로 찾는다: '참께라먼'의 '참께' ↔ '참깨')
      if (rest !== tok && rest.length >= 1 && !text.includes(rest) && !(fl && nfText(text).includes(noFinal(rest))) && !(hangulCount(rest) >= 2 && oneSlip(text, rest)) && !(hangulCount(tok) >= 4 && oneSlip(text, tok)) && !(r.d === 1 && hangulCount(tok) >= 6)) r = { q: 0, d: 9 };   // 6자+ 이름이 딱 한 글자만 빠지거나 다르면 인정('사르르미니본파이')
    }
    // 네 글자 이름이 한 글자만 '전혀 다른 글자'(첫소리도 다름)로 바뀐 경우는 다른 제품일 때가 많다('초코송이' ↔ '초코파이'): 덜 믿는다
    if (r.q === 0.75 && r.d === 1 && tok.length === 4 && hangulCount(tok) === 4 && !oneSlip(text, tok)) {
      let sub = false;
      for (let i = 0; i + 4 <= text.length && !sub; i += 1) { let n = 0; for (let k = 0; k < 4; k += 1) if (text[i + k] !== tok[k]) n += 1; if (n === 1) sub = true; }
      if (sub) r = { q: 0.6, d: 1 };
    }
    // 긴 이름의 앞부분만 읽힌 경우('까르보불닭' ← '까르보불닭볶음면'): 앞 60% 이상(4자 이상)이 그대로 있으면 인정
    if (r.q < 0.7 && tok.length >= 6 && hangulCount(tok) >= 6) {
      const n = Math.max(4, Math.ceil(tok.length * 0.6));
      if (text.includes(tok.slice(0, n))) r = { q: 0.7, d: tok.length - n };
    }
    return r;
  }
  const GENERIC_LONG = [...GENERIC].filter((g) => g.length >= 2).sort((x, y) => y.length - x.length);
  function qualityCore(text, tok) {
    if (tok.length === 3 && /^[가-힣]+$/.test(tok)) {
      if (subst3(text, tok)) return { q: 0.7, d: 1 };
      // 끝 글자가 잘렸거나 못 읽힌 경우("매운맛"→"매운"): 앞 두 글자만 맞으면 약하게 인정
      return !GENERIC.has(tok.slice(0, 2)) && text.includes(tok.slice(0, 2)) ? { q: 0.45, d: 1 } : { q: 0, d: 9 };
    }
    const a = allowed(tok.length);
    if (!a) return { q: 0, d: 9 };
    const lo = missing(text, tok);
    if (lo > a) return { q: 0, d: lo };
    const d = approx(text, tok);
    if (d <= a) return { q: d === 1 ? 0.75 : 0.6, d };
    return { q: 0, d };
  }
  // 글자 속에서 단어와 가장 비슷한 조각의 위치(학습용)
  function bestWindow(text, tok) {
    let best = null;
    for (let L = Math.max(1, tok.length - 1); L <= tok.length + 1; L += 1) {
      for (let s = 0; s + L <= text.length; s += 1) {
        const d = lev(text.slice(s, s + L), tok);
        if (!best || d < best.d) best = { s, e: s + L, d };
      }
    }
    return best;
  }

  // (속도) 브랜드 정규화(NFKC)는 브랜드 글자마다 한 번만 한다
  const brandNorms = new Map();
  const nb = (b) => { const k = b == null ? "" : String(b); let v = brandNorms.get(k); if (v === undefined) { v = norm(k); brandNorms.set(k, v); } return v; };
  /* 브랜드 열쇠: DB(식약처) 브랜드에는 공장·법인 이름이 붙어 있다('빙그레김해공장', '씨제이제일제당진천BLOSSOMCAMPUS', '매일유업상하공장').
     포장에 찍힌 짧은 이름('빙그레', 'CJ', '매일')도 같은 브랜드로 보도록, 꼬리를 떼어 낸 열쇠들과 영문 별칭을 만든다. */
  const PLANT = /공장|협동조합|blossom|campus|진천/;
  const CORP = /(제일제당|유업|식품|제과|음료|웰푸드|푸드|에프앤비|fb|칠성|냉동|라면|에이치티비|htb|가루비|코리아|korea)$/;
  const BRAND_EN = [["씨제이", "cj"], ["롯데", "lotte"], ["오리온", "orion"], ["농심", "nongshim"], ["빙그레", "binggrae"], ["해태", "haitai"], ["크라운", "crown"], ["오뚜기", "ottogi"], ["동원", "dongwon"], ["매일", "maeil"], ["남양", "namyang"], ["삼양", "samyang"], ["팔도", "paldo"], ["동서", "dongsuh"], ["풀무원", "pulmuone"], ["대상", "daesang"], ["하림", "harim"], ["사조", "sajo"], ["광동", "kwangdong"], ["웅진", "woongjin"], ["에스피씨삼립", "삼립"], ["에스피씨삼립", "spc"], ["스팸", "spam"], ["프링글스", "pringles"], ["맥심", "maxim"], ["코카콜라", "cocacola"], ["펩시", "pepsi"], ["오레오", "oreo"], ["허쉬", "hershey"], ["네슬레", "nestle"], ["켈로그", "kellogg"], ["하인즈", "heinz"]];
  BRAND_EN.push(["양반", "yangban"], ["동원", "yangban"], ["양반", "dongwon"], ["양반", "동원"]);   // 동원F&B 의 죽 브랜드 '양반'(포장 영문 YANGBAN)
  const BRAND_ALIAS = new Map();
  for (const [a, b] of BRAND_EN) { BRAND_ALIAS.set(a, (BRAND_ALIAS.get(a) || []).concat(b)); BRAND_ALIAS.set(b, (BRAND_ALIAS.get(b) || []).concat(a)); }
  let cleanBrands = null;   // 공장 이름이 없는 브랜드(꼬리를 어디까지 뗄지 판단할 때 쓴다)
  const brandKeysMemo = new Map();
  function brandKeys(b) {
    const B = nb(b);
    let ks = brandKeysMemo.get(B);
    if (ks) return ks;
    ks = new Set();
    if (B.length >= 2) {
      ks.add(B);
      let base = B.replace(/^(주식회사|농업회사법인|유한회사)/, "");
      const m = base.search(PLANT);
      if (m > 0) {
        const p = base.slice(0, m).replace(/제?\d+$/, "");
        // '빙그레김해' → '빙그레'(지역 이름 2~3자 떼기): 그렇게 뗀 이름이 따로 있는 브랜드이거나 회사 꼬리(유업·식품…)로 끝날 때만
        const ok = (x) => x.length >= 2 && ((cleanBrands && cleanBrands.has(x)) || CORP.test(x) || /우유$/.test(x));
        base = [p, p.slice(0, -2), p.slice(0, -3)].find(ok) || p;
      }
      if (base.length >= 2) ks.add(base);
      for (let k = 0; k < 4; k += 1) { const n = base.replace(CORP, ""); if (n === base || n.length < 2) break; base = n; ks.add(base); }
      for (const [ko, en] of BRAND_EN) { if (ks.has(ko)) ks.add(en); if (ks.has(en)) ks.add(ko); }
    }
    brandKeysMemo.set(B, ks);
    return ks;
  }
  const cache = new Map(), nameNorms = new Map();
  const EN_FILLER = new Set(["with", "and", "the", "of", "in", "for", "from", "con", "avec", "mit", "und", "des", "del", "della", "aux"]);
  function parts(item, variant) {
    const key = `${item.name}|${variant}`;
    const hit0 = cache.get(key);
    if (hit0) return hit0;
    // ' · 서울우유협동조합안산공장' 같은 꼬리(같은 이름 구분용)는 제품명 단어가 아니다
    const raw = String(variant || "").replace(/\s+·\s+.*$/, "").replace(/\([^)]*\)/g, " ");
    const keys = brandKeys(item.brand);
    const toks00 = raw.split(/[\s·_\-/]+/).map(norm).filter(Boolean);
    // 이름 첫 낱말이 회사 이름이면 뺀다 · 단 이름이 회사 이름뿐인 제품('경주법주'·'서울우유')은 그 낱말이 곧 제품 이름이다
    const toks1 = toks00.filter((tk, i) => !(i === 0 && keys.has(tk)));
    // 원래 이름에 회사 이름 말고 다른 글자(일본어·한자 포함)가 하나라도 있으면 회사 이름뿐인 제품이 아니다('농심 辛ラーメン')
    const onlyBrand = toks1.length !== toks00.length && raw.trim().split(/[\s·_\-/]+/).slice(1).every((w) => /^[\d.,]*$/.test(w));
    const toks0 = onlyBrand && !toks1.some((tk) => !/^\d+$/.test(tk) && tk.length >= 2) ? toks00 : toks1;
    let toks = toks0.filter((tk) => !/^\d+$/.test(tk) && !EN_FILLER.has(tk));
    // 브랜드의 영문·한글 짝('삼양 Samyang Ramen …'의 samyang)은 제품명 핵심이 아니다: 다른 단어가 남을 때만 뺀다
    const brandAlt = new Set([...keys].flatMap((k) => BRAND_ALIAS.get(k) || []));
    if (brandAlt.size) { const rest = toks.filter((tk) => !brandAlt.has(tk) && !keys.has(tk)); if (rest.length) toks = rest; }   // 'with'·'and' 같은 이음말은 제품을 가리키지 않는다('Porridge with ABALONE' ≠ 'Rice Porridge with Chicken')
    const out = toks.filter((tok) => tok.length >= 2 && !(/^[a-z]+$/.test(tok) && tok.length < 3)).map((tok) => ({ tok, generic: GENERIC.has(tok), w: GENERIC.has(tok) ? 0.3 : Math.min(tok.length, 5) }));
    // 이름 전체(숫자·한 글자 단어 포함)를 이어 붙인 꼴: 글자에 그대로 순서대로 있으면 더 믿는다('74 봉어묵' ≠ '54 봉어묵', '스무디요거트' ≠ '요거트 스무디')
    out.full = toks0.join("");
    out.selfBrand = toks0 === toks00 && toks1.length !== toks00.length;   // 이름이 회사 이름뿐('경주법주'): 회사 이름이 읽힌 것이 곧 제품 이름이 읽힌 것
    cache.set(key, out);
    return out;
  }

  /* 긴 낱말 속 짧은 이름: '칠셩사이다' 속 '사이다', '고추장새우깡' 속 '새우깡'. 그 이름이 홀로 읽힌 낱말은 없고 더 긴 낱말 속에만 있으면 그 낱말들을 돌려준다. */
  let curRaw = "", wText = null, wWords = [];
  const wMemo = new Map();
  function embedIn(tok) {
    if (curRaw !== wText) { wText = curRaw; wWords = String(curRaw).normalize("NFKC").match(/[가-힣]+/g) || []; wMemo.clear(); }
    let r = wMemo.get(tok);
    if (r !== undefined) return r;
    const inside = [];
    let alone = false;
    for (const w of wWords) { if (!w.includes(tok)) continue; if (w.length - tok.length < 2) { alone = true; break; } inside.push(w); }
    r = alone || !inside.length ? null : inside;
    wMemo.set(tok, r);
    return r;
  }
  const coreOnly = (hit, item) => { const b = nb(item.brand); return hit.some((h) => h !== b && !(b && h.length >= 2 && b.includes(h))); };
  function scoreItem(item, text, brandsInText, wantWeights, want, wantForm) {
    let best = null;
    const variants = [item.name];
    if (item.name_ko && item.name_ko !== item.name) variants.push(item.name_ko);
    for (const v of variants) {
      const ts = parts(item, v);
      if (!ts.length) continue;
      const brandN = nb(item.brand), keys = brandKeys(item.brand);
      let bh = 0, bLen = 0;
      for (const k of keys) if (text.includes(k) && k.length > bLen) { bh = 1; bLen = k.length; }
      // 브랜드 한 글자 오타: 세 글자 브랜드는 같은 길이에서 한 글자만 다른 경우만('버거' ≠ '버거킹', 빠진 글자는 인정하지 않는다)
      if (!bh) for (const k of keys) if (k.length >= 3 && /[가-힣]/.test(k) && (k.length === 3 ? /^[가-힣]{3}$/.test(k) && missing(text, k) <= 1 && subst3(text, k) : near(text, k, 1))) { bh = 0.5; bLen = k.length; break; }
      let W = 0, M = 0, chars = 0, coreHit = 0, coreChars = 0, all = 0;
      // 짧은 글자(4자 이하)가 이름 첫 낱말(두 글자+ 한글, 일반어 아님)과 같은 경우: '카스'·'햇반'·'테라'처럼 그 이름만 또렷이 읽힌 것
      const shortExact = ts[0] && !ts[0].generic && hangulCount(ts[0].tok) >= 2 && ((text.length <= 4 && text === ts[0].tok) || soloRun === ts[0].tok) && !((firstBrands.get(ts[0].tok) || { size: 0 }).size >= 6);
      const hit = [];
      for (const t of ts) {
        W += t.w;
        let { q, d } = quality(text, t.tok);
        // 브랜드가 든 이름 조각('오뚜기밥')이 브랜드만 읽혀서('오뚜기') 비슷하게 맞은 것은 인정하지 않는다: 나머지('밥')도 글자에 있어야 한다
        if (q > 0 && d > 0 && brandN.length >= 2 && t.tok !== brandN && t.tok.includes(brandN) && !text.includes(t.tok.split(brandN).join("")) && !oneSlip(text, t.tok.split(brandN).join(""))) q = 0;
        if (!q && bh === 1 && !t.generic && jamoNear(text, t.tok)) { q = 0.6; d = 1; }
        if (!q && bh === 1 && !t.generic && choNear(text, t.tok)) { q = 0.55; d = 2; }
        // 반사·손가락에 가려 첫 글자나 끝 글자 하나가 빠진 이름('오리온 카칩' → 포카칩, '롯데 깔콘' → 꼬깔콘, '오리온 코파이' → 초코파이): 회사 이름이 읽혔을 때만
        if (q < 0.6 && bh === 1 && !t.generic && t.tok.length >= 3 && t.tok.length <= 6 && hangulCount(t.tok) === t.tok.length && (text.includes(t.tok.slice(1)) || text.includes(t.tok.slice(0, -1)))) { q = 0.6; d = 1; }
        // 글자에 읽힌 다른 브랜드로 시작하는 이름 조각('양반김'·'오뚜기진짜장')도 같다: 브랜드 뒤 글자('김'·'진짜장')가 글자에 없으면 비슷하게 맞은 것으로 치지 않는다('양반 전복' ≠ 양반김)
        if (q > 0 && d > 0) for (const k of brandsInText) if (k.length >= 2 && t.tok !== k && t.tok.startsWith(k)) { const rest = t.tok.slice(k.length); if (!text.includes(rest) && !oneSlip(text, rest)) q = 0; break; }
        // 정확히 맞았어도 더 긴 낱말의 일부일 뿐이고, 남는 글자(2자+)를 이 제품의 다른 단어·브랜드로 설명할 수 없으면 덜 믿는다
        // (남는 글자가 이름 뒤에 붙은 종류 말뿐이면('하이트맥주') 설명된 것으로 본다 · 앞에 붙은 말은 다른 이름: '초코바닐라' ≠ 바닐라)
        const emb = q === 1 && t.tok.length <= 5 && /^[가-힣]+$/.test(t.tok) ? embedIn(t.tok) : null;
        if (emb) {
          let un = 99;
          for (const w of emb) { let rest = w.split(t.tok).join(""); for (const o of ts) if (o !== t) rest = rest.split(o.tok).join(""); for (const k of keys) rest = rest.split(k).join(""); if (KIND_WORDS.has(rest) && w.startsWith(t.tok)) rest = ""; un = Math.min(un, rest.length); }
          if (un >= 2) q = Math.max(0.6, t.tok.length / (t.tok.length + un));
        }
        M += t.w * q;
        if (q > 0) {
          chars += Math.max(0, t.tok.length - d) * (t.generic ? 0.4 : 1);
          all += Math.max(0, t.tok.length - d);
          // 두 글자짜리 이름 조각("육개" 등)은 브랜드까지 맞아야 핵심으로 인정한다(우연 방지).
          // 이름 전체가 두 글자 한 단어('햇반', '산도')이고 그대로 읽혔으면 핵심으로 인정한다
          if (!t.generic && (t.tok.length >= 3 || bh || (ts.length === 1 && q === 1) || (shortExact && t === ts[0]))) { coreHit += 1; coreChars += t.tok.length - d; hit.push(t.tok); }
        }
      }
      if (!W) continue;
      // 두 글자 단어로만 된 이름('말차 차지 라떼', '단팥 도넛')이 통째로(4자+) 그대로 읽혔으면 우연이 아니다: 핵심으로 인정
      if (!coreHit && ts.length >= 2 && ts.full && ts.full.length >= 4 && text.includes(ts.full) && hangulCount(ts.full) >= 4) { coreHit = 1; coreChars = ts.full.length; hit.push(ts.full); }
      // 같은 이름이 한 글자만 잘못 읽힌 경우('추코 라떼', '스프쿠림'): 이름 조각이 하나라도 맞았을 때만 본다(속도)
      else if (!coreHit && M > 0 && ts.length >= 2 && ts.full && ts.full.length >= 4 && hangulCount(ts.full) >= 4 && oneSlip(text, ts.full)) { coreHit = 1; coreChars = ts.full.length - 1; hit.push(ts.full); }
      let conflict = false;
      // 글자에 다른 브랜드가 또렷이 있으면 감점(그 브랜드 글자가 제품 이름에 들어 있으면 예외: '비비고 왕교자', '상하목장 우유')
      if (!bh && brandsInText.size) { let nm = nameNorms.get(v); if (nm === undefined) { nm = norm(v); nameNorms.set(v, nm); } for (const k of brandsInText) if (!keys.has(k) && !nm.includes(k) && !(BRAND_ALIAS.get(k) || []).some((a) => nm.includes(a) || keys.has(a))) { conflict = true; break; } }
      const ex = Math.min(1, (chars + (bh ? bLen : 0)) / Math.max(3, Math.min(text.length, 14)));
      let score = 0.62 * (M / W) + 0.2 * ex + 0.12 * bh;
      // 회사 이름이 곧 제품 이름 앞 낱말이고('하이트진로'의 '하이트 엑스트라 콜드') 그 낱말(한글 3자+)만 또렷이 읽혔으면 회사 이름만 맞은 것으로 보지 않는다(그 계열 후보로)
      const lineName = (ts.selfBrand && hit.length > 0) || shortExact && hit[0] === ts[0].tok && hangulCount(ts[0].tok) >= 3 && ts[0].tok !== brandN && !keys.has(ts[0].tok);
      // 글자가 짧고 깨끗한데 전부 설명되면(예: "너구리") 제품명에 맛 같은 단어가 더 있어도 후보로 올린다.
      if (ex >= 0.95 && coreHit && coreOnly(hit, item) && M / W >= 0.7) score = Math.max(score, 0.6 + 0.2 * (M / W));
      // 제품 이름의 앞 낱말(시리즈 이름, 한글 3자+)이 그대로 읽히고 글자가 그것으로 다 설명되면, 맛 이름이 더 붙은 제품('꼬깔콘 스트로베리')도 후보로 올린다(어느 맛인지 고르게)
      else if ((ex >= 0.95 || shortExact || (bh === 1 && hangulCount(ts[0] ? ts[0].tok : "") >= 3)) && coreHit && (coreOnly(hit, item) || lineName) && ts[0] && !ts[0].generic && (hangulCount(ts[0].tok) >= 3 || shortExact) && text.includes(ts[0].tok)) score = Math.max(score, 0.56 + 0.1 * (M / W));
      // 짧은 제목 글자에서는 그 글자를 제품 이름이 얼마나 설명하나도 본다: '치즈블라썸 스테이크 피자 크림치즈'를 '스테이크 피자'보다 앞세운다
      if (text.length <= 48) {
        const fullIn = ts.full && ts.full.length >= 3 && text.includes(ts.full);
        if (fullIn) { all = Math.max(all, ts.full.length); score += 0.02; }
        score -= 0.08 * (1 - Math.min(1, (all + (bh ? bLen : 0)) / text.length));
      }
      if (shortExact && ts.length === 1) score = Math.max(score, 0.62);   // 이름 전체가 그 낱말 하나('햇반', '테라'): 잡글자가 섞여도(짧은 글자 감점 뒤에)
      const wm = item.weight && wantWeights.has(Math.round(item.weight)) ? 1 : 0;
      if (wm) score += 0.06;
      // 브랜드를 모르는 '먹는샘물'은 브랜드가 읽힌 생수보다 한발 뒤에
      if (item.water && !item.brand) score -= 0.02;
      // 포장에 '용기·컵·사발'(또는 '봉지')이 읽혔으면 같은 형태를 앞세운다(진라면 순한맛 ↔ 진라면 순한맛 컵)
      if (wantForm && item.form) score += item.form === wantForm ? 0.03 : /라면$/.test(item.form) ? -0.02 : 0;
      // 핵심 단어(브랜드 제외)가 하나도 안 맞으면 흔한 말(라면·국수·사발…)만 겹친 것이므로 후보가 될 수 없다.
      if (!coreHit) score = Math.min(score * 0.3, 0.28);   // 일반어만 겹치면 30% 미만
      else if (coreChars < 3 && !bh && !shortExact) score = Math.min(score, 0.5);
      // 브랜드만 맞고 제품명 핵심 단어는 안 맞으면 높은 점수를 주지 않는다.
      else if (!coreOnly(hit, item) && !lineName) score = Math.min(score, 0.45);
      // 다른 브랜드 글자가 있어도 이 제품 이름 전체(한글 4자+)가 그대로 읽혔으면 약하게만 감점: '즐거운 하루 되세요 보리건빵'의 '하루'(브랜드 낱말)에 보리건빵이 밀리지 않게
      if (conflict) score *= ts.full && hangulCount(ts.full) >= 4 && text.includes(ts.full) ? 0.85 : 0.6;
      // 한글이 많이 읽혔거나 국가 설정이 KR이면 한국 제품 우대, 해외 제품은 감점
      if (want) score *= item.country === want ? (item.source === "off" ? 1 : 1.05) : 0.7;
      // 국내 모드: 같은 이름이면 수출용 해외DB(OFF) 값보다 국내 검증 제품을 앞세운다
      if (want && item.country === want) score += item.source === "off" || item.custom ? -0.04 : (item.verified ? 0.04 : 0.02);
      // 점수가 같으면 브랜드가 이름에 적힌 쪽('오뚜기 스낵면')을 앞세운다(정렬용)
      let bn = 0;
      if (bh) { let nm2 = nameNorms.get(v); if (nm2 === undefined) { nm2 = norm(v); nameNorms.set(v, nm2); } for (const k of keys) if (text.includes(k) && nm2.includes(k)) { bn = 1; break; } }
      if (!best || score > best.score) best = { score: Math.min(1, score), hit, bn, wm };
    }
    return best;
  }

  /* 기본 포장 문구: 큰 로고가 한자 붓글씨(辛)라 한글·영문 판독으로는 이름이 안 나오는 제품. 포장에 함께 인쇄된 문구로 찾는다. */
  const PACK_PHRASE = [
    { k: "매울신", add: "농심 신라면" },   // '매울 辛' 이 읽히면 '농심 신라면' 이라고 읽힌 셈 친다(큰사발면·블랙 같은 형제 제품도 그대로 앞설 수 있게)
    { k: "shinramyun", add: "농심 신라면" },
    // 생수: 영문 표기만 읽혀도 그 제품으로, '생수'·'MINERAL WATER'만 읽혀도 '먹는샘물'(제품 유형 표시)로 본다
    { k: "samdasoo", add: "제주삼다수" }, { k: "baeksan", add: "백산수" }, { k: "icis", add: "아이시스" }, { k: "pyeongchang", add: "평창수" },
    { k: "evian", add: "에비앙" }, { k: "volvic", add: "볼빅" }, { k: "fijiwater", add: "피지워터" },
    { k: "생수", add: "먹는샘물" }, { k: "mineralwater", add: "먹는샘물" }, { k: "springwater", add: "먹는샘물" }, { k: "drinkingwater", add: "먹는샘물" },
  ];
  /* search(items, rawText, { aliases, limit, min }) → [{ item, name, score, hit, learned }] 일치도 높은 순 */
  // 약한 단서: 영문 'RAMYUN' 조각만 읽혔고 다른 제품이 또렷이 맞지 않으면, 가장 흔한 'RAMYUN' 포장인 신라면을 후보로 더해 본다(확정은 아님 · 사용자가 고른다)
  function search(items, rawText, opts) {
    const res = searchCore(items, rawText, opts);
    const t = norm(rawText);
    if ((res[0] ? res[0].score : 0) >= 0.55 || !/amyun|ramyu/.test(t) || /jin|jjin|neoguri|ansung|chapag|yeul|kimchi|samyang|buldak/.test(t)) return res;
    // 기본 DB의 국내 제품으로 정한다(영문 이름의 해외 묶음 제품이 끌려오지 않게) · '사발·컵' 글자가 보이면 컵 제품
    const it = items.find((x) => x.name === (/사발|컵|용기|cup|bowl/i.test(String(rawText)) ? "농심 신라면 큰사발면 (114g)" : "농심 신라면 (120g)"));
    if (!it) return res;
    const top = { item: it, name: it.name, score: 0.6, hit: [], hint: true };   // 단서가 약하니 60%: 확신으로 보이지 않게
    return [top, ...res.filter((h) => h.name !== top.name)].slice(0, (opts && opts.limit) || 6);
  }
  let brandFor = null, brandLen = -1, brandAll = new Set();
  let goodsSig = "", goodsOk = new WeakSet();
  const sigOf = (items) => { let n = 0, len = 0, a = "", z = ""; for (const it of items) { if (it.dish) continue; n += 1; len += String(it.name).length; if (!a) a = it.name; z = it.name; } return `${n}|${len}|${a}|${z}`; };
  function sameGoods(items) {
    if (goodsOk.has(items)) return true;
    if (!goodsSig || sigOf(items) !== goodsSig) return false;
    goodsOk.add(items);   // 요리만 다르다: 브랜드 목록·첫 낱말 표는 그대로 쓴다(요리는 브랜드가 없다)
    return true;
  }
  // 이름 첫 낱말 → 그 낱말로 시작하는 제품의 회사 수: '우유'·'김밥'처럼 여러 회사가 쓰는 낱말은 그 낱말만 읽혀도 어느 제품인지 모른다
  let firstBrands = new Map(), firstToks = new Set();   // firstToks: 모든 제품 이름 첫 낱말
  // 포장에 이름 옆에 흔히 인쇄되는 종류 말('하이트 맥주', '햇반 즉석밥', '새우깡 스낵'): '그 이름만 읽혔다'를 볼 때 빼고 본다
  const KIND_WORDS = new Set(["맥주", "생맥주", "흑맥주", "라거", "소주", "막걸리", "와인", "위스키", "하이볼", "탄산주", "과실주", "전통주", "청주", "약주", "라면", "컵라면", "봉지라면", "용기면", "국수", "냉면", "우동", "과자", "스낵", "비스킷", "쿠키", "크래커", "캔디", "사탕", "젤리", "초콜릿", "껌", "빵", "케이크", "우유", "가공유", "발효유", "요구르트", "요거트", "치즈", "아이스크림", "빙과", "음료", "음료수", "탄산음료", "이온음료", "주스", "커피", "생수", "먹는샘물", "즉석밥", "햇쌀밥", "즉석죽", "죽", "만두", "소시지", "햄", "참치", "김", "조미김", "소스", "양념", "장", "고추장", "된장", "간장", "식품", "제품", "신제품", "오리지널", "정품", "맛", "제로", "캔", "병", "페트", "멀티팩", "대용량", "기획", "증정"]);
  const KIND_TAIL = [...KIND_WORDS].filter((k) => k.length >= 2).sort((x, y) => y.length - x.length);
  const dropKind = (w) => { if (KIND_WORDS.has(w) || firstToks.has(w)) return w;   // 그 자체가 제품 이름 첫 낱말이면 그대로('서울우유'·'토마토주스')
    for (const k of KIND_TAIL) if (w.length - k.length >= 2 && w.endsWith(k)) return w.slice(0, -k.length);
    // 한 글자 종류 말('경주식빵', '맛살김', '전복죽'): 뗀 앞부분(3자+)이 어떤 제품 이름 첫 낱말일 때만(이름 속 글자와 헷갈리지 않게)
    const one = w.slice(-1), head = w.slice(0, -1);
    if (KIND_WORDS.has(one) && head.length >= 3 && firstToks.has(head)) return head;
    return w; };
  let soloRun = "";   // 글자 속 두 글자+ 한글 낱말이 (브랜드 말고) 모두 같은 낱말이면 그 낱말('[에 햇반 1208 햇반 …' → '햇반')
  function searchCore(items, rawText, opts) {
    const o = opts || {};
    let text = norm(stripUnits(rawText)).slice(0, 1500);
    for (const ph of PACK_PHRASE) if (text.includes(ph.k) && !text.includes(norm(ph.add))) text += norm(ph.add);
    // 두 글자도 한글이면 찾는다(앞면 큰 글씨 '햇반'만 읽힌 경우)
    if (text.length < 2 || (text.length === 2 && hangulCount(text) < 2) || !items || !items.length) return [];
    curRaw = stripUnits(rawText);
    // 한글 비중이 높거나 호출 쪽이 KR 이라고 알려 주면 한국 제품 쪽으로 보정
    const kr = o.kr === true || (o.kr !== false && hangulCount(text) >= 3);
    const want = o.country || (kr ? "한국" : null);   // 판별된 포장지 국가(DB의 국가명). 같은 나라 제품을 앞세우고 다른 나라는 감점한다.
    const wantWeights = new Set();
    // 용량 글자는 OCR이 '2Ｌ'(전각)·'2ㄴ'(L을 ㄴ으로)·'sooml'(500ml)처럼 읽곤 한다: 숫자 꼴로 되돌려 읽는다
    const rawW = String(rawText || "").normalize("NFKC").replace(/(\d)\s*[ㄴ\u1102]/g, "$1L").replace(/\b([0-9sSoO]{3,4})\s*m[lI1]\b/g, (m, d) => /\d/.test(d) || /^s/i.test(d) ? `${d.replace(/[oO]/g, "0").replace(/[sS]/g, "5")}ml` : m);
    rawW.replace(/(\d{2,4})\s*(?:g|그램|ml|㎖)/gi, (m, n) => { wantWeights.add(Number(n)); return m; });
    // 음료 용량: '2L'·'1.5L' → 2000·1500(ml 무게로 저장된 음료와 맞춘다)
    rawW.replace(/(\d(?:\.\d)?)\s*(?:l|ℓ|리터)(?![a-z])/gi, (m, n) => { wantWeights.add(Math.round(Number(n) * 1000)); return m; });
    const rawS = String(rawText || "");
    const wantForm = /용기|컵|사발|cup|bowl/i.test(rawS) ? "컵라면" : /봉지/.test(rawS) ? "봉지라면" : "";
    // (속도) 브랜드 목록은 DB가 바뀔 때만 다시 만든다
    // (속도) 전체 목록과 '포장 푸드만' 목록(요리 74개만 빠짐)을 번갈아 찾을 때 다시 만들지 않는다: 요리를 뺀 제품이 같으면 같은 목록으로 본다
    if ((brandFor !== items || brandLen !== items.length) && !sameGoods(items)) {
      brandFor = items; brandLen = items.length; brandAll = new Set(); goodsSig = sigOf(items); goodsOk = new WeakSet([items]); cleanBrands = new Set(); brandKeysMemo.clear(); cache.clear(); nameNorms.clear();
      for (const it of items) { const b = nb(it.brand); if (b.length >= 2 && !PLANT.test(b)) cleanBrands.add(b); }
      for (const it of items) for (const k of brandKeys(it.brand)) brandAll.add(k);
      firstBrands = new Map();
      firstToks = new Set();
      for (const it of items) { const f = parts(it, it.name)[0]; if (f) firstToks.add(f.tok); if (!f || f.tok.length !== 2) continue; let st = firstBrands.get(f.tok); if (!st) firstBrands.set(f.tok, (st = new Set())); if (st.size < 9) st.add(nb(it.brand).slice(0, 4)); }
    }
    const brandsInText = new Set([...brandAll].filter((b) => text.includes(b)));
    { const all = (String(rawText || "").match(/[가-힣]{2,}/g) || []).map(dropKind), nb1 = all.filter((w) => !brandsInText.has(w)), nb2 = nb1.filter((w) => !KIND_WORDS.has(w)).length ? nb1.filter((w) => !KIND_WORDS.has(w)) : nb1, runs = nb2.length ? nb2 : all; soloRun = runs.length && runs.every((w) => w === runs[0]) ? runs[0] : ""; }   // '햇반'처럼 브랜드이기도 한 낱말만 있으면 그대로
    const byName = new Map();
    for (const item of items) {
      // 글자에 있는 브랜드 중 이 제품 브랜드가 아닌 것만 scoreItem 이 본다(이름에 든 브랜드 글자는 거기서 예외 처리)
      const r = scoreItem(item, text, brandsInText, wantWeights, want, wantForm);
      if (r && r.score >= (o.min == null ? 0.3 : o.min)) byName.set(item.name, { item, name: item.name, score: r.score, hit: r.hit, learned: false, bn: r.bn, wm: r.wm });
    }
    // 학습된 별칭: 예전에 사용자가 "이 글자 = 이 제품"이라고 알려 준 것 + 기본 포장 문구(로고가 한자·붓글씨라 이름이 안 읽히는 제품)
    // 영문 별칭(Saero·Kloud)은 단어 단위로만: 잡글자를 붙인 'tsareroasty' 안에서 우연히 맞지 않게, 읽힌 단어 1~3개를 이은 것과 비교한다
    let latinJoins = null;
    const joins = () => {
      if (latinJoins) return latinJoins;
      const w = String(curRaw || "").normalize("NFKC").toLowerCase().split(/[^0-9a-z가-힣]+/).filter(Boolean);
      latinJoins = new Set();
      for (let i = 0; i < w.length; i += 1) for (let n = 1; n <= 3 && i + n <= w.length; n += 1) latinJoins.add(w.slice(i, i + n).join(""));
      return latinJoins;
    };
    for (const al of o.aliases || []) {
      const key = norm(al.k);
      if (key.length < 3) continue;
      const latin = /^[0-9a-z]+$/.test(key);
      const exact = latin ? joins().has(key) : text.includes(key);
      if (!exact && !(key.length >= (latin ? 7 : 5) && (latin ? [...joins()].some((j) => Math.abs(j.length - key.length) <= 1 && near(j, key, 1)) : near(text, key, 1)))) continue;
      const item = items.find((it) => it.name === al.to);
      if (!item) continue;
      const cur = byName.get(item.name);
      const sc = exact ? (key.length >= 4 ? 0.97 : 0.75) : 0.9;   // 짧은 별칭은 우연히 겹치기 쉬워 확정하지 않는다
      if (!cur || cur.score < sc) byName.set(item.name, { item, name: item.name, score: sc, hit: cur ? cur.hit : [], learned: true });
    }
    // ' · 공장명' 꼬리만 다른 같은 제품은 하나만 남긴다(후보 칸이 같은 제품으로 차지 않게)
    const seen = new Set();
    // 점수가 같으면: 용량 일치 → 브랜드가 이름에 → 업소용 큰 포장(1.5kg 초과)은 뒤로 → 브랜드가 적힌 제품 → 짧은 이름
    const bulk = (h) => (h.item && h.item.weight > 1500 ? 1 : 0), noBrand = (h) => (h.item && ((h.item.brand && h.item.brand !== "-") || h.item.dish) ? 0 : 1);   // 흔한 음식(1인분)은 브랜드가 없어도 뒤로 미루지 않는다
    // 제품 이름의 핵심(브랜드·용량 뺀 한글)이 읽힌 한글 단어(이웃 1~3개를 이은 것)와 똑같으면 앞으로: '핵불닭볶음면'을 읽었으면 '불닭볶음면'보다 '핵불닭볶음면'
    const koToks = String(rawText || "").normalize("NFKC").split(/[^가-힣]+/).filter(Boolean);
    const koJoin = new Set();
    for (let i = 0; i < koToks.length; i++) for (let j = i; j < Math.min(koToks.length, i + 3); j++) koJoin.add(koToks.slice(i, j + 1).join(""));
    const kwMemo = new Map();
    const kw = (h) => { if (!kwMemo.has(h)) kwMemo.set(h, kw0(h)); return kwMemo.get(h); };
    const kw0 = (h) => {
      if (!koJoin.size || !h.item) return 0;
      const nm = String(h.item.name || "").replace(/\([^)]*\)/g, " ").trim(), br = String(h.item.brand || "").replace(/\([^)]*\)/g, "").trim();
      const core = (br && nm.startsWith(br + " ") ? nm.slice(br.length) : nm.replace(/^\S+\s+(?=\S)/, (w) => (koToks.includes(w.trim()) ? "" : w))).replace(/[^가-힣]/g, "");
      return core.length >= 2 && koJoin.has(core) ? 1 : 0;
    };
    const pct = (h) => Math.round(h.score * 100);   // 화면에 같은 %로 보이는 점수는 같은 점수로 보고 아래 기준으로 가른다
    const arr = [...byName.values()].sort((a, b) => pct(b) - pct(a) || (b.wm || 0) - (a.wm || 0) || kw(b) - kw(a) || (b.bn || 0) - (a.bn || 0) || bulk(a) - bulk(b) || noBrand(a) - noBrand(b) || a.name.length - b.name.length || b.score - a.score);
    coverFirst(arr, text);
    return arr
      .filter((h) => { const k = h.name.replace(/\s+·\s+.*$/, ""); if (seen.has(k)) return false; seen.add(k); return true; })
      .slice(0, o.limit || 6);
  }

  // 점수가 거의 같으면(6점 안) 사진 글자를 더 많이 설명하는 이름을 앞에 둔다: '포트넘앤메이슨 로제 스파클링티'에서
  // '로제'가 빠진 제품보다 '로제'까지 든 제품, '디카페인 왕메가카페라떼'에서 '디카페인'까지 든 제품. 그 이름의 글자 묶음이
  // 대부분(75%+) 사진 글자에 있어야 하고(없는 말이 많은 긴 이름은 아님), 2글자 이상 더 설명해야 바꾼다.
  // 자음 뼈대(첫소리만): 한 글자 모음·받침 오인식('러떼'·'마고')도 같은 꼴이 된다
  const cho = (s) => s.replace(/[가-힣]/g, (c) => String.fromCharCode(0x3131 + Math.floor((c.charCodeAt(0) - 0xac00) / 588)));
  function coverOf(name, text) {
    const n = norm(String(name).replace(/\s+·\s+.*$/, "").replace(/\([^)]*\d[^)]*\)\s*$/, ""));
    if (n.length < 2) return { c: 0, r: 0, cl: 0 };
    const nc = cho(n), tc = cho(text);
    const cov = new Float32Array(text.length), ex = new Uint8Array(text.length); let inT = 0, tot = 0;
    for (let i = 0; i + 1 < n.length; i += 1) {
      tot += 1;
      // 정확히 맞은 두 글자는 1, 한 글자 모음·받침만 다른 경우(자음 뼈대만 같음)는 0.5로 센다
      let g = n.slice(i, i + 2), v = 1, src = text, p = text.indexOf(g);
      if (p < 0 && /[가-힣]{2}/.test(g)) { g = nc.slice(i, i + 2); v = 0.5; src = tc; p = tc.indexOf(g); }
      if (p >= 0 && v === 1) inT += 1;
      while (p >= 0) { cov[p] = Math.max(cov[p], v); cov[p + 1] = Math.max(cov[p + 1], v); if (v === 1) ex[p] = ex[p + 1] = 1; p = src.indexOf(g, p + 1); }
    }
    let c = 0, cl = 0; for (let i = 0; i < cov.length; i += 1) { c += ex[i]; cl += cov[i]; }
    return { c, r: tot ? inT / tot : 0, cl };
  }
  function coverFirst(arr, text) {
    if (arr.length < 2 || text.length > 120) return;
    const top = arr[0], t = coverOf(top.name, text);
    let best = null, bc = null;
    for (const h of arr.slice(1, 16)) {
      if (h.score < top.score - 0.08 || h.learned || top.learned || (top.wm && !h.wm)) continue;   // 용량까지 맞은 1순위는 그대로
      const c = coverOf(h.name, text);
      // 정확히 맞은 글자가 2자+ 더 많거나, 정확한 글자는 같고 모음·받침 오인식까지 치면 2자+ 더 많을 때
      // 1순위는 용량이 안 맞고, 거의 같은 점수(0.07 안)의 후보가 용량까지 맞으면서 글자도 더 설명하면 그쪽('아침애주스 100g' → 아침에주스 (100g))
      const wRescue = !top.wm && h.wm && h.score >= top.score - 0.07 && c.c >= t.c && c.cl > t.cl;
      if (((c.r >= 0.75 && (c.c >= t.c + 2 || (c.c >= t.c && c.cl >= t.cl + 2))) || wRescue) && (!bc || c.cl > bc.cl)) { best = h; bc = c; }
    }
    if (!best) return;
    arr.splice(arr.indexOf(best), 1);
    arr.unshift(Object.assign(best, { score: Math.max(best.score, Math.min(top.score, 1)) }));
  }

  // 후보를 골라 줬을 때 배울 "잘못 읽힌 글자 조각": 제품 단어들이 글자 속에서 놓인 구간 전체
  function evidence(items, rawText, name) {
    const item = (items || []).find((it) => it.name === name);
    const text = norm(stripUnits(rawText)).slice(0, 1500);
    if (!item || text.length < 3) return null;
    const ts = parts(item, item.name).filter((t) => !t.generic && t.tok.length >= 2);
    let s0 = Infinity, e0 = -1, inexact = 0, found = 0;
    for (const t of ts) {
      const { q } = quality(text, t.tok);
      if (!q) continue;
      const w = bestWindow(text, t.tok);
      if (!w) continue;
      found += 1;
      if (q < 1) inexact += 1;
      s0 = Math.min(s0, w.s); e0 = Math.max(e0, w.e);
    }
    if (!found || e0 < 0) {
      // 제품 단어가 하나도 안 맞게 읽혔다면(예: 전혀 다른 글자) 읽힌 글자 중 가장 또렷한 한 덩어리를 "이 글자 = 이 제품"으로 배운다.
      const brandN = norm(item.brand);
      const runs = String(rawText || "").split(/[^0-9A-Za-z가-힣]+/).map(norm)
        .filter((w) => w.length >= 3 && w.length <= 20 && !GENERIC.has(w) && w !== brandN && !/^\d+$/.test(w) && (hangulCount(w) >= 3 || w.length >= 5));
      runs.sort((x, y) => y.length - x.length);
      return runs.length ? { from: runs[0], inexact: 1, found: 0, forced: true } : null;
    }
    const from = text.slice(s0, e0);
    if (from.length < 3 || from.length > 30) return null;
    return { from, inexact, found };
  }

  /* 제품명 공통 정규화: 브랜드·용량·괄호·수식어·영문 표기(Ramyun/Ramen/Noodle/Shin…)를 걷어 낸 핵심 이름.
     국내판과 해외DB 이름이 달라도("신라면" ↔ "Shin Ramyun" ↔ "신 매운 라면") 같은 제품끼리 비교되게 한다. */
  const EN_BRAND = { nongshim: "농심", samyang: "삼양", ottogi: "오뚜기", paldo: "팔도", pulmuone: "풀무원", chungjungone: "청정원", daesang: "대상", harim: "하림", cj: "씨제이" };
  const EN_WORD = [[/ramyeon|ramyun|ramen|ramun|lamyeon/g, "라면"], [/noodles?|nudle/g, "면"], [/spicy|hot/g, "매운"], [/mild/g, "순한"], [/kimchi/g, "김치"], [/seafood/g, "해물"], [/chicken/g, "치킨"], [/beef/g, "소고기"], [/cup/g, "컵"], [/bowl/g, "사발"], [/shin/g, "신"], [/jin/g, "진"], [/neoguri/g, "너구리"], [/buldak/g, "불닭"], [/chapaghetti|jjapaghetti/g, "짜파게티"], [/ansung|anseong/g, "안성"]];
  function core(name, brand) {
    let t = String(name || "").normalize("NFKC").toLowerCase().replace(/\([^)]*\)/g, " ").replace(/\d+(?:[.,]\d+)?\s*(?:g|ml|kcal|mg|그램|개입|입)/g, " ");
    for (const [en, ko] of Object.entries(EN_BRAND)) t = t.split(en).join(ko);
    for (const [re, ko] of EN_WORD) t = t.replace(re, ko);
    t = t.replace(/[^0-9a-z가-힣]/g, "");
    const b = norm(brand);
    if (b) t = t.split(b).join("");
    for (const ko of Object.values(EN_BRAND)) t = t.split(ko).join("");
    for (const g of [...GENERIC].filter((x) => x.length >= 1).sort((x, y) => y.length - x.length)) { if (g.length >= 2 && t.length > g.length) t = t.split(g).join(""); }
    return t.replace(/\d+/g, "");
  }
  function brandKo(text) {
    const l = String(text || "").toLowerCase();
    for (const [en, ko] of Object.entries(EN_BRAND)) if (l.includes(en)) return ko;
    return "";
  }
  /* ---------- 포장지 국가 자동 판별 ----------
     1순위 바코드 앞 3자리(GS1 접두어), 2순위 읽힌 글자의 고유 문자·키워드. 결과 country 는 DB 의 국가명이다.
     영문만 읽히면 어느 나라인지 알 수 없어(weak) 앱 국가 설정에 맡긴다. */
  const BAR = [[880, 880, "한국"], [450, 459, "일본"], [490, 499, "일본"], [690, 699, "중국"], [893, 893, "베트남"], [885, 885, "태국"], [899, 899, "인도네시아"], [0, 139, "미국"], [471, 471, "대만"], [955, 955, "말레이시아"], [888, 888, "싱가포르"], [890, 890, "인도"], [300, 379, "프랑스"], [400, 440, "독일"], [500, 509, "영국"]];
  const CODE = { 한국: "KR", 일본: "JP", 중국: "CN", 베트남: "VN", 태국: "TH", 인도네시아: "ID", 미국: "US", 대만: "TW", 말레이시아: "MY", 싱가포르: "SG", 인도: "IN", 프랑스: "FR", 독일: "DE", 영국: "GB" };
  function countryFromBarcode(code) {
    let c = String(code || "").replace(/\D/g, "");
    if (c.length === 12) c = `0${c}`;
    if (c.length < 8) return "";
    const p = Number(c.slice(0, 3));
    const hit = BAR.find(([a, b]) => p >= a && p <= b);
    return hit ? hit[2] : "";
  }
  const VI_MARK = /[ăâđêôơưĂÂĐÊÔƠƯạảãấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]/g;
  const VI_WORD = /\b(?:mì|phở|hảo hảo|omachi|vifon|khối lượng tịnh|thành phần|giá trị dinh dưỡng)\b/i;
  const TRAD = /[麵體營養與為鹽鈉質熱減隻個業標示滿]/;
  function detectCountry(text, barcode) {
    const byCode = countryFromBarcode(barcode);
    if (byCode) return { country: byCode, code: CODE[byCode] || "", by: "barcode" };
    const t = String(text || "").normalize("NFC");
    const n = (re) => (t.match(re) || []).length;
    const thai = n(/[\u0E00-\u0E7F]/g), kana = n(/[\u3040-\u30FF]/g), hangul = n(/[가-힣]/g), han = n(/[\u4E00-\u9FFF]/g);
    const vi = n(VI_MARK);
    let country = "";
    if (thai >= 3) country = "태국";
    else if (kana >= 2) country = "일본";
    else if (vi >= 2 || VI_WORD.test(t)) country = "베트남";
    else if (hangul >= 3) country = "한국";
    else if (han >= 4) country = TRAD.test(t) ? "대만" : "중국";
    if (country) return { country, code: CODE[country], by: "text" };
    return { country: "", code: /[a-z]{4,}/i.test(t) ? "GLOBAL" : "", by: "text", weak: true };
  }
  window.RamenFuzzy = { kinds: KIND_WORDS, search, evidence, norm, approx, core, brandKo, detectCountry, countryFromBarcode };
})();
