/* 제품 이미지: OFF 이미지 URL 표시, 봉지/컵 단색 플레이스홀더, 직접 찍은 사진의 썸네일(IndexedDB 저장).
   썸네일은 Worker /api/generate-product-image 로 스튜디오형 이미지를 받고,
   Worker 가 없거나 실패하면 Canvas 로 정사각형 크롭 + 대비 보정을 해서 만든다. 키는 앱에 없다. */
(function () {
  const DB_NAME = "ramen-images";
  const STORE = "thumbs";
  const SIZE = 512;
  const mem = new Map();   // 이름 → dataURL (화면을 다시 그릴 때 깜빡이지 않게)
  let dbp = null;

  function db() {
    if (!("indexedDB" in window)) return Promise.reject(new Error("no_idb"));
    if (!dbp) {
      dbp = new Promise((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = () => req.result.createObjectStore(STORE);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => { dbp = null; reject(req.error); };
      });
    }
    return dbp;
  }

  async function put(name, dataUrl) {
    mem.set(name, dataUrl);
    try {
      const d = await db();
      await new Promise((resolve, reject) => {
        const tx = d.transaction(STORE, "readwrite");
        tx.objectStore(STORE).put(dataUrl, name);
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
      });
    } catch (e) {
      // IndexedDB 를 못 쓰면(사파리 사생활 모드 등) localStorage 에 작은 것만 남긴다.
      try { if (dataUrl.length < 200000) localStorage.setItem(`ramen-thumb:${name}`, dataUrl); } catch (_) { /* 공간 부족 */ }
    }
  }

  async function get(name) {
    if (mem.has(name)) return mem.get(name);
    let v = null;
    try {
      const d = await db();
      v = await new Promise((resolve) => {
        const req = d.transaction(STORE).objectStore(STORE).get(name);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      });
    } catch (e) { /* 아래 폴백 */ }
    if (!v) v = localStorage.getItem(`ramen-thumb:${name}`);
    if (v) mem.set(name, v);
    return v;
  }

  async function remove(name) {
    mem.delete(name);
    localStorage.removeItem(`ramen-thumb:${name}`);
    try {
      const d = await db();
      d.transaction(STORE, "readwrite").objectStore(STORE).delete(name);
    } catch (e) { /* 없음 */ }
  }

  // 봉지/컵 모양의 단색 SVG. currentColor 를 쓰므로 라이트/다크 테마를 따라간다.
  function placeholder(form) {
    const cup = form === "컵라면";
    const shape = cup
      ? `<path d="M30 34h60l-7 52a6 6 0 0 1-6 5H43a6 6 0 0 1-6-5z" fill="currentColor" opacity=".16"/>
         <rect x="26" y="27" width="68" height="9" rx="3" fill="currentColor" opacity=".28"/>
         <path d="M44 56c5-4 11 4 16 0s11 4 16 0" stroke="currentColor" stroke-width="3" fill="none" opacity=".45" stroke-linecap="round"/>`
      : `<path d="M28 26h64l-3 6 3 6v44l-3 6 3 6H28l3-6-3-6V38l3-6z" fill="currentColor" opacity=".16"/>
         <path d="M42 56c6-5 12 5 18 0s12 5 18 0M42 66c6-5 12 5 18 0s12 5 18 0" stroke="currentColor" stroke-width="3" fill="none" opacity=".45" stroke-linecap="round"/>`;
    return `<svg viewBox="0 0 120 120" aria-hidden="true">${shape}</svg>`;
  }

  /* ---------- 3순위 대표 일러스트(자체 제작 SVG, 브랜드 로고·포장 디자인 없음) ----------
     형태(국물·비빔·볶음·짜장) × 맵기(매운·순한) × 포장(봉지·컵) 조합. 실제 제품 사진이 아니라는 걸 라벨로 알린다. */
  const RX = {
    jjajang: /짜장|짜파|자장|jjajang|jajang|black ?bean|chapag|zhajiang|炸酱|炸醬/i,
    fried: /볶음|볶이|야키소바|고렝|차우멘|팟타이|yaki-?soba|yakissoba|goreng|stir[- ]?fr|chow mein|lo mein|pad thai|焼そば|炒面|炒麵/i,
    bibim: /비빔|쫄면|냉면|막국수|bibim|mazesoba|mazemen|拌面|拌麵|dry noodle/i,
    hot: /매운|불닭|spicy|hot|fiery|pedas|picante|辣/i,
  };
  function styleOf(item) {
    item = item || {};
    const text = `${item.name || ""} ${item.name_ko || ""}`;
    const kind = RX.jjajang.test(text) ? "jjajang" : RX.fried.test(text) ? "fried" : RX.bibim.test(text) ? "bibim"
      : item.broth === false || item.cook === "볶음·비빔" ? "bibim" : "soup";
    const sp = item.spiciness || "";
    const hot = /매운/.test(sp) || (!/순한/.test(sp) && RX.hot.test(text));
    return { kind, hot, cup: item.form === "컵라면", group: GROUPS[item.country] || "other" };
  }
  // 나라 → 대표 장면 묶음
  const GROUPS = { "한국": "kr", "일본": "jp", "중국": "cn", "대만": "cn", "태국": "th", "베트남": "vn", "인도네시아": "sea", "말레이시아": "sea", "싱가포르": "sea" };
  const LABEL = { soup: "국물", bibim: "비빔", fried: "볶음", jjajang: "짜장" };

  function illustrationBasic(item) {
    const s = styleOf(item);
    const heat = s.hot ? "#e0533d" : "#e9a93f";
    const sauce = s.kind === "jjajang" ? "#4a3020" : s.kind === "soup" ? heat : s.hot ? "#c8402e" : "#c9822f";
    const noodle = "#f1cf7a";
    // 뒤: 포장 실루엣(봉지는 톱니 끝, 컵은 사다리꼴). currentColor 라 라이트/다크를 따라간다.
    const pack = s.cup
      ? `<path d="M104 22h40l-5 46a5 5 0 0 1-5 4h-20a5 5 0 0 1-5-4z" fill="currentColor" opacity=".13"/><rect x="101" y="17" width="46" height="7" rx="2.5" fill="currentColor" opacity=".22"/>`
      : `<path d="M100 18h48l-2 4 2 4v40l-2 4 2 4h-48l2-4-2-4V26l2-4z" fill="currentColor" opacity=".13"/>`;
    const waves = (y, n, op) => Array.from({ length: n }, (_, i) => `<path d="M${46 + i * 3} ${y + i * 5}c7-5 13 5 20 0s13 5 20 0 13 5 20 0" stroke="${noodle}" stroke-width="3.2" fill="none" stroke-linecap="round" opacity="${op}"/>`).join("");
    let food = "";
    if (s.kind === "soup") {
      food = `<ellipse cx="80" cy="66" rx="44" ry="10" fill="${sauce}" opacity=".85"/>${waves(63, 2, 0.95)}
        <circle cx="66" cy="64" r="2.4" fill="#5fa35a"/><circle cx="94" cy="67" r="2.4" fill="#5fa35a"/><ellipse cx="102" cy="63" rx="6" ry="4" fill="#fff4d6" stroke="#f2c14e" stroke-width="2"/>
        <path d="M62 44c-4-5 4-8 0-13M80 42c-4-5 4-8 0-13M98 44c-4-5 4-8 0-13" stroke="currentColor" stroke-width="2.2" fill="none" stroke-linecap="round" opacity=".35"/>`;
    } else if (s.kind === "fried") {
      food = `<ellipse cx="80" cy="67" rx="44" ry="10" fill="currentColor" opacity=".08"/>${waves(56, 3, 0.95)}
        <path d="M58 62l5-3M74 58l4 4M92 60l5-2M104 64l-3 4" stroke="${sauce}" stroke-width="3" stroke-linecap="round"/>
        <rect x="64" y="54" width="7" height="4" rx="1.5" fill="#5fa35a"/><rect x="96" y="56" width="6" height="4" rx="1.5" fill="#e98c3a"/>`;
    } else if (s.kind === "jjajang") {
      food = `<ellipse cx="80" cy="67" rx="44" ry="10" fill="currentColor" opacity=".08"/>${waves(58, 2, 0.95)}
        <path d="M58 60c6-10 38-10 44 0c-6 6-38 6-44 0z" fill="${sauce}"/><circle cx="72" cy="58" r="2.6" fill="#7a5b3c"/><circle cx="86" cy="57" r="2.2" fill="#7a5b3c"/>
        <path d="M66 52l14-4M82 50l14 2" stroke="#7fbf6a" stroke-width="2.6" stroke-linecap="round"/>`;
    } else {
      food = `<ellipse cx="80" cy="67" rx="44" ry="10" fill="currentColor" opacity=".08"/>${waves(56, 3, 0.95)}
        <path d="M66 54c4-9 24-9 28 0c-5 5-23 5-28 0z" fill="${sauce}"/>
        <path d="M60 50l12-5M90 46l12 4" stroke="#7fbf6a" stroke-width="2.8" stroke-linecap="round"/><ellipse cx="98" cy="58" rx="5" ry="3.5" fill="#fff4d6" stroke="#f2c14e" stroke-width="2"/>
        <circle cx="76" cy="50" r="1.2" fill="#fff"/><circle cx="82" cy="49" r="1.2" fill="#fff"/><circle cx="79" cy="52" r="1.2" fill="#fff"/>`;
    }
    const bowl = `<path d="M34 68h92c0 20-20 34-46 34S34 88 34 68z" fill="currentColor" opacity=".22"/><path d="M34 68h92" stroke="currentColor" stroke-width="2" opacity=".35"/>`;
    const chili = s.hot ? `<path d="M128 92c6 0 10-4 12-10-5 2-10 2-14 6z" fill="#e0533d"/><path d="M140 82l3-3" stroke="#5fa35a" stroke-width="2" stroke-linecap="round"/>` : "";
    return { svg: `<svg viewBox="0 0 160 112" aria-hidden="true">${pack}${food}${bowl}${chili}</svg>`, style: s, label: LABEL[s.kind] };
  }

  /* ---------- 나라별 대표 장면: 한국(뚝배기) · 일본(나루토 라멘) · 중화권(우육면/마라) · 태국(똠얌) · 베트남(쌀국수)
     · 동남아 섬(미고렝/락사) · 미국·기타(컵누들/클래식). 모두 직접 그린 단순 도형이며 실제 브랜드·포장과 무관하다. ---------- */
  const C = { noodle: "#f1cf7a", red: "#d8432f", amber: "#e0a23a", brown: "#7a4a2c", dark: "#3b2a20", green: "#5fa35a", pink: "#e98ba0" };
  const waves2 = (y, n, op, color, x0) => Array.from({ length: n }, (_, i) => `<path d="M${(x0 || 46) + i * 3} ${y + i * 5}c7-5 13 5 20 0s13 5 20 0 13 5 20 0" stroke="${color}" stroke-width="3.2" fill="none" stroke-linecap="round" opacity="${op}"/>`).join("");
  const eggHalf = (x, y) => `<ellipse cx="${x}" cy="${y}" rx="7" ry="5" fill="#fff7e0" stroke="#e8d9b0"/><circle cx="${x}" cy="${y}" r="2.6" fill="#f2a933"/>`;
  const chives = (pts) => pts.map(([x, y]) => `<ellipse cx="${x}" cy="${y}" rx="2.6" ry="1.5" fill="${C.green}"/>`).join("");
  const limeW = (x, y) => `<circle cx="${x}" cy="${y}" r="7" fill="#7fb23a"/><circle cx="${x}" cy="${y}" r="5.4" fill="#e3f0a8"/><path d="M${x} ${y - 5}v10M${x - 5} ${y}h10M${x - 3.5} ${y - 3.5}l7 7M${x + 3.5} ${y - 3.5}l-7 7" stroke="#b9d46a" stroke-width="1"/>`;
  const shrimpW = (x, y) => `<path d="M${x} ${y}c0-9 12-10 14-3c1 5-4 8-8 6" stroke="#f08a4b" stroke-width="4.5" fill="none" stroke-linecap="round"/><path d="M${x + 11} ${y + 4}l5 2" stroke="#f08a4b" stroke-width="2" stroke-linecap="round"/>`;
  const narutoW = (x, y) => `<circle cx="${x}" cy="${y}" r="6.5" fill="#fffaf0" stroke="#f3dfe4"/><path d="M${x} ${y}c0-2 2-3 3-1.5s-1 4-3.5 3.5-4-3-3-5.5 4-3 5.5-2" stroke="${C.pink}" stroke-width="1.5" fill="none" stroke-linecap="round"/>`;
  const dots = (pts, color, r) => pts.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="${r || 1.4}" fill="${color}"/>`).join("");
  const STEAM = `<path d="M62 44c-4-5 4-8 0-13M80 42c-4-5 4-8 0-13M98 44c-4-5 4-8 0-13" stroke="currentColor" stroke-width="2.2" fill="none" stroke-linecap="round" opacity=".35"/>`;
  const BOWL = `<path d="M34 68h92c0 20-20 34-46 34S34 88 34 68z" fill="currentColor" opacity=".22"/><path d="M34 68h92" stroke="currentColor" stroke-width="2" opacity=".35"/>`;
  const PLATE = `<ellipse cx="80" cy="86" rx="56" ry="15" fill="currentColor" opacity=".2"/><ellipse cx="80" cy="82" rx="48" ry="11" fill="currentColor" opacity=".12"/>`;
  const brothTop = (color, cy) => `<ellipse cx="80" cy="${cy || 66}" rx="44" ry="10" fill="${color}" opacity=".9"/>`;

  const SCENES = {
    krSoup: (s) => `${STEAM}<path d="M38 62h84l-5 28c-1 8-12 12-37 12s-36-4-37-12z" fill="#6d4c3d"/><rect x="29" y="63" width="11" height="5" rx="2.5" fill="#6d4c3d"/><rect x="120" y="63" width="11" height="5" rx="2.5" fill="#6d4c3d"/><ellipse cx="80" cy="62" rx="42" ry="8" fill="#8a6452"/><ellipse cx="80" cy="62" rx="38" ry="6.5" fill="${s.hot ? C.red : "#e2b25c"}"/>${waves2(56, 2, 0.95, C.noodle, 52)}${eggHalf(100, 59)}${chives([[64, 62], [70, 63], [90, 57]])}`,
    krDry: (s) => `${waves2(55, 3, 0.95, C.noodle)}<path d="M62 56c6-9 30-9 36 0c-5 5-31 5-36 0z" fill="${s.kind === "jjajang" ? C.dark : s.hot ? "#c8402e" : "#c9822f"}"/><path d="M58 50l12-5M90 46l12 4" stroke="#7fbf6a" stroke-width="2.6" stroke-linecap="round"/>${eggHalf(100, 60)}${dots([[76, 52], [82, 51], [79, 54]], "#fff")}${BOWL}`,
    jpSoup: (s) => `${STEAM}${brothTop(s.hot ? "#d4552e" : "#ecd9a8")}${waves2(60, 2, 0.95, C.noodle)}<rect x="55" y="49" width="12" height="16" rx="1.5" fill="#26382c" transform="rotate(-12 61 57)"/>${narutoW(98, 61)}${eggHalf(78, 63)}<circle cx="64" cy="66" r="5" fill="#d9a38a"/>${chives([[88, 58], [108, 66]])}${BOWL}`,
    jpDry: () => `${waves2(60, 3, 0.95, "#b9672f", 50)}<path d="M92 60l8 3M58 64l7-3" stroke="#d4403a" stroke-width="3" stroke-linecap="round"/><path d="M70 56c3-2 6 1 9-1M82 54c3-2 6 1 9-1" stroke="#e8c9a0" stroke-width="1.6" fill="none" stroke-linecap="round"/>${chives([[74, 66], [84, 68], [96, 66]])}${PLATE}`,
    cnSoup: (s) => `${STEAM}${brothTop(s.hot ? "#b3351f" : "#9c5a32")}${waves2(60, 2, 0.95, C.noodle)}<rect x="58" y="58" width="11" height="7" rx="3" fill="#6b3d28"/><rect x="72" y="62" width="10" height="6" rx="3" fill="#7d4a31"/><path d="M92 68c-2-11 9-14 13-8-2 8-8 10-13 8z" fill="#6fae52"/>${s.hot ? `<path d="M64 52l9-3M96 52l8 2" stroke="#e0402a" stroke-width="2.6" stroke-linecap="round"/>${dots([[84, 58], [88, 61], [54, 63], [110, 64]], C.dark)}` : chives([[84, 58], [110, 64]])}${BOWL}`,
    cnDry: (s) => `${waves2(55, 3, 0.95, C.noodle)}<path d="M62 56c6-9 30-9 36 0c-5 5-31 5-36 0z" fill="#6b3d28"/>${s.hot ? `<path d="M58 58c4 6 40 6 44 0" stroke="#e0402a" stroke-width="2.4" fill="none" stroke-linecap="round"/>` : ""}${dots([[74, 52], [86, 53], [80, 50]], "#c89a64")}${chives([[66, 52], [96, 53]])}${BOWL}`,
    thSoup: (s) => `${STEAM}${brothTop(s.hot ? "#e0552f" : "#e8944f")}${waves2(60, 2, 0.95, "#f3e3b0", 50)}${shrimpW(58, 62)}${shrimpW(84, 64)}<ellipse cx="104" cy="62" rx="6" ry="4" fill="#f4ead2"/><path d="M54 50l24-8" stroke="#a9b865" stroke-width="2.4" stroke-linecap="round"/>${dots([[96, 66], [70, 58]], "#c93a22", 2.2)}${limeW(118, 63)}${BOWL}`,
    vnSoup: () => `${STEAM}${brothTop("#e6bd6f")}${waves2(60, 2, 0.95, "#f7f1e0", 50)}<ellipse cx="66" cy="62" rx="8" ry="3.5" fill="#c97b66"/><ellipse cx="82" cy="65" rx="8" ry="3.5" fill="#b86b58"/><path d="M92 62c0-6 8-7 10-3-1 5-6 6-10 3zM100 56c3-5 9-4 9 0-2 4-7 4-9 0z" fill="#5fa35a"/>${dots([[74, 58], [104, 66]], "#d8432f", 2.2)}${limeW(118, 63)}${BOWL}`,
    thDry: () => `${waves2(60, 3, 0.95, "#e49a4a", 50)}${dots([[64, 58], [72, 56], [84, 57], [96, 58], [90, 64]], "#8a5a30", 1.8)}${shrimpW(98, 66)}<path d="M62 66l8-2M78 66l7-3" stroke="#f7f1e0" stroke-width="2" stroke-linecap="round"/>${limeW(46, 68)}${PLATE}`,
    seaDry: (s) => `${waves2(60, 3, 0.95, "#a8582c", 50)}<ellipse cx="100" cy="64" rx="10" ry="7" fill="#fff7e0"/><circle cx="101" cy="63" r="3.2" fill="#f2a933"/><circle cx="58" cy="68" r="4.5" fill="#b8d98a" stroke="#6fae52"/><circle cx="66" cy="71" r="4.5" fill="#b8d98a" stroke="#6fae52"/><path d="M112 54c5-3 11 0 10 6s-8 6-12 2z" fill="#f3dfae"/>${s.hot ? dots([[84, 58], [88, 61]], C.red, 2.6) : ""}${PLATE}`,
    seaSoup: (s) => `${STEAM}${brothTop(s.hot ? "#d9742e" : "#ecc07a")}${waves2(60, 2, 0.95, "#f3e3b0", 50)}${shrimpW(60, 62)}<rect x="88" y="58" width="9" height="8" rx="3" fill="#d9a050"/><rect x="100" y="62" width="8" height="7" rx="3" fill="#d9a050"/><path d="M76 56l5 6M82 54l-3 7" stroke="#f7f1e0" stroke-width="1.8" stroke-linecap="round"/>${eggHalf(112, 66)}${BOWL}`,
    otherBag: () => `${STEAM}${brothTop("#ecc968")}${waves2(60, 2, 0.95, C.noodle)}${eggHalf(100, 62)}${chives([[64, 62], [72, 64], [88, 58]])}${BOWL}`,
    otherCup: (s) => `<path d="M62 30c-4-5 4-8 0-13M80 28c-4-5 4-8 0-13M98 30c-4-5 4-8 0-13" stroke="currentColor" stroke-width="2.2" fill="none" stroke-linecap="round" opacity=".35"/><path d="M46 36h68l-7 62a6 6 0 0 1-6 5H59a6 6 0 0 1-6-5z" fill="currentColor" opacity=".2"/><path d="M50 62h60l-1 12H51z" fill="${s.hot ? C.red : C.amber}" opacity=".9"/><path d="M52 68l5-4 5 4 5-4 5 4 5-4 5 4 5-4 5 4 5-4 5 4 5-4 5 4" stroke="#fff" stroke-width="1.6" fill="none" opacity=".8"/><ellipse cx="80" cy="36" rx="36" ry="6" fill="currentColor" opacity=".3"/>${waves2(32, 1, 0.95, C.noodle, 56)}<path d="M44 36c-5-3-3-9 3-10" stroke="currentColor" stroke-width="2.4" fill="none" stroke-linecap="round" opacity=".4"/><path d="M122 22l-14 26" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" opacity=".5"/>`,
    otherDry: () => `${waves2(60, 3, 0.95, "#c9822f", 50)}${chives([[64, 66], [90, 68]])}<path d="M92 58l8 2" stroke="#d8432f" stroke-width="3" stroke-linecap="round"/>${PLATE}`,
  };
  function sceneFor(s) {
    const dry = s.kind !== "soup";
    switch (s.group) {
      case "kr": return dry ? SCENES.krDry(s) : SCENES.krSoup(s);
      case "jp": return dry ? SCENES.jpDry(s) : SCENES.jpSoup(s);
      case "cn": return dry ? SCENES.cnDry(s) : SCENES.cnSoup(s);
      case "th": return dry ? SCENES.thDry(s) : SCENES.thSoup(s);
      case "vn": return dry ? SCENES.thDry(s) : SCENES.vnSoup(s);
      case "sea": return dry ? SCENES.seaDry(s) : SCENES.seaSoup(s);
      default: return dry ? SCENES.otherDry(s) : s.cup ? SCENES.otherCup(s) : SCENES.otherBag(s);
    }
  }
  function illustration(item) {
    try {
      const s = styleOf(item);
      const bigCup = s.group === "other" && s.kind === "soup" && s.cup;
      const pack = bigCup ? "" : s.cup
        ? `<path d="M104 22h40l-5 46a5 5 0 0 1-5 4h-20a5 5 0 0 1-5-4z" fill="currentColor" opacity=".13"/><rect x="101" y="17" width="46" height="7" rx="2.5" fill="currentColor" opacity=".22"/>`
        : `<path d="M100 18h48l-2 4 2 4v40l-2 4 2 4h-48l2-4-2-4V26l2-4z" fill="currentColor" opacity=".13"/>`;
      const chili = s.hot && !bigCup ? `<path d="M128 92c6 0 10-4 12-10-5 2-10 2-14 6z" fill="#e0533d"/><path d="M140 82l3-3" stroke="#5fa35a" stroke-width="2" stroke-linecap="round"/>` : "";
      return { svg: `<svg viewBox="0 0 160 112" aria-hidden="true">${pack}${sceneFor(s)}${chili}</svg>`, style: s, label: LABEL[s.kind] };
    } catch (e) {
      return illustrationBasic(item);
    }
  }

  // Canvas 폴백: 가운데 정사각형 크롭 → 1%/99% 대비 늘이기 → 512px JPEG
  function canvasThumb(img) {
    const w = img.naturalWidth || img.videoWidth || img.width;
    const h = img.naturalHeight || img.videoHeight || img.height;
    const side = Math.min(w, h);
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = SIZE;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, (w - side) / 2, (h - side) / 2, side, side, 0, 0, SIZE, SIZE);
    const data = ctx.getImageData(0, 0, SIZE, SIZE);
    const px = data.data;
    const hist = new Uint32Array(256);
    for (let i = 0; i < px.length; i += 4) hist[(px[i] * 77 + px[i + 1] * 150 + px[i + 2] * 29) >> 8]++;
    const total = SIZE * SIZE;
    let lo = 0, hi = 255, acc = 0;
    for (; lo < 255; lo++) { acc += hist[lo]; if (acc > total * 0.01) break; }
    acc = 0;
    for (; hi > 0; hi--) { acc += hist[hi]; if (acc > total * 0.01) break; }
    if (hi - lo > 20 && (lo > 4 || hi < 251)) {
      const scale = 255 / (hi - lo);
      const lut = new Uint8ClampedArray(256);
      for (let v = 0; v < 256; v++) lut[v] = (v - lo) * scale;
      for (let i = 0; i < px.length; i += 4) { px[i] = lut[px[i]]; px[i + 1] = lut[px[i + 1]]; px[i + 2] = lut[px[i + 2]]; }
      ctx.putImageData(data, 0, 0);
    }
    return canvas.toDataURL("image/jpeg", 0.85);
  }

  function toJpeg(img, max) {
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    const k = Math.min(1, max / Math.max(w, h));
    const c = document.createElement("canvas");
    c.width = Math.round(w * k);
    c.height = Math.round(h * k);
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", 0.85);
  }

  // Worker 가 돌려준 큰 PNG 도 512px JPEG 로 줄여 저장 공간을 아낀다.
  function shrink(dataUrl) {
    return new Promise((resolve) => {
      const im = new Image();
      im.onload = () => {
        if (im.naturalWidth < 8) return resolve(dataUrl);
        const c = document.createElement("canvas");
        c.width = c.height = SIZE;
        const ctx = c.getContext("2d");
        const side = Math.min(im.naturalWidth, im.naturalHeight);
        ctx.drawImage(im, (im.naturalWidth - side) / 2, (im.naturalHeight - side) / 2, side, side, 0, 0, SIZE, SIZE);
        resolve(c.toDataURL("image/jpeg", 0.88));
      };
      im.onerror = () => resolve(null);
      im.src = dataUrl;
    });
  }

  // 썸네일 만들기: Worker → 실패하면 Canvas. { dataUrl, via: "ai" | "canvas", error }
  async function make(img, { endpoint, name, form } = {}) {
    let error = "";
    if (endpoint) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 45000);
      try {
        const res = await fetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ image: toJpeg(img, 1024), name: name || "", form: form || "" }),
          signal: controller.signal,
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.ok && /^data:image\//.test(data.image || "")) {
          const small = await shrink(data.image);
          if (small) return { dataUrl: small, via: "ai" };
        }
        error = data.error || `HTTP ${res.status}`;
      } catch (e) {
        error = e.name === "AbortError" ? "timeout" : (e.message || "network");
      } finally {
        clearTimeout(timer);
      }
    }
    return { dataUrl: canvasThumb(img), via: "canvas", error };
  }

  async function all() {
    const out = {};
    try {
      const d = await db();
      await new Promise((resolve) => {
        const req = d.transaction(STORE).objectStore(STORE).openCursor();
        req.onsuccess = () => {
          const cur = req.result;
          if (!cur) return resolve();
          out[cur.key] = cur.value;
          cur.continue();
        };
        req.onerror = () => resolve();
      });
    } catch (e) { /* 없음 */ }
    return out;
  }

  window.RamenThumbs = { put, get, remove, all, placeholder, illustration, styleOf, canvasThumb, make };
})();
