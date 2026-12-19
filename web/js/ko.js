/* KO 화면용 한글화: mobile/localize_ko.py 와 같은 규칙(사전은 js/ko-data.js).
   DB 에 name_ko 가 이미 있으면 그것을 쓰고, 바코드로 새로 찾은(OFF) 제품처럼 없을 때만 여기서 만든다. */
(function () {
  const D = window.RAMEN_KO_DATA || { brands: {}, descriptors: [], phrases: [], han: [], ing: [] };
  const HANGUL = /[가-힣]/;
  const WORD = /[\p{L}\p{N}_]/u;
  const LATIN = /[a-zà-ÿ]/;
  const DESC = new Set(D.descriptors);
  const BR_LOWER = Object.fromEntries(Object.entries(D.brands).map(([k, v]) => [k.toLowerCase(), v]));
  const memo = new Map();

  // text 안에서 src 가 나온 위치들. bound(ch) 가 참인 글자가 앞뒤에 붙어 있으면 단어 일부로 보고 건너뛴다.
  function positions(text, src, bound) {
    const out = [];
    let i = text.indexOf(src);
    while (i !== -1) {
      const before = text[i - 1] || " ";
      const after = text[i + src.length] || " ";
      if (!bound || (!bound(before) && !bound(after))) out.push(i);
      i = text.indexOf(src, i + 1);
    }
    return out;
  }

  function phraseHits(text) {
    const low = ` ${text.toLowerCase()} `;
    const taken = new Array(low.length).fill(false);
    const hits = [];
    const scan = (list, bound) => {
      for (const [src, ko, kind] of list) {
        for (const at of positions(low, src, bound)) {
          let busy = false;
          for (let k = at; k < at + src.length; k++) if (taken[k]) { busy = true; break; }
          if (busy) continue;
          for (let k = at; k < at + src.length; k++) taken[k] = true;
          hits.push([at, ko, kind]);
        }
      }
    };
    scan(D.phrases, (ch) => WORD.test(ch));
    scan(D.han, null);
    return hits.sort((a, b) => a[0] - b[0]).map((h) => [h[1], h[2]]);
  }

  function brand(b) {
    b = String(b || "").trim();
    if (!b || b === "-") return "";
    if (HANGUL.test(b)) return b.replace(/\s*\([^)]*\)\s*$/, "");
    return D.brands[b] || BR_LOWER[b.toLowerCase()] || "";
  }

  function nameOf(item) {
    const name = item.name || "";
    const weight = /\((?:[\d.]+g|100g당)(?:\s·\s\d+)?\)\s*$/.exec(name);
    let body = weight ? name.slice(0, weight.index).trim() : name;
    const brand0 = String(item.brand || "").trim();
    const rest = brand0 && body.startsWith(brand0) ? body.slice(brand0.length) : body.replace(/^\S+\s/, "");
    if (HANGUL.test(rest)) return name;   // 제조사 뒤 이름이 이미 한글
    let bKo = brand(item.brand);
    if (brand0 && body.toLowerCase().startsWith(brand0.toLowerCase())) body = body.slice(brand0.length).trim();
    else if (HANGUL.test(body.split(" ")[0] || "")) {
      bKo = bKo || body.split(" ")[0];
      body = body.slice(body.split(" ")[0].length).trim();
    }
    let words = [], kinds = [];
    for (const [ko, kind] of phraseHits(body)) {
      if (kind === "X") continue;
      if (kind === "M") {
        if (kinds.length && kinds[kinds.length - 1] === "F" && !words[words.length - 1].endsWith("맛")) words[words.length - 1] += "맛";
        continue;
      }
      if (words.includes(ko) || (words.length && words[words.length - 1].replace(/맛$/, "") === ko)) continue;
      if (kind === "L" && bKo && ko === bKo) continue;
      words.push(ko);
      kinds.push(kind);
    }
    if (kinds.includes("F") && !words.some((w) => w.endsWith("맛"))) {
      const idx = kinds.lastIndexOf("F");
      if (!/(식|한|운|긴|는)$/.test(words[idx])) words[idx] += "맛";
    }
    const rank = (i) => (kinds[i] === "L" ? 0 : DESC.has(words[i].replace(/맛$/, "")) ? 1 : kinds[i] === "F" ? 2 : 3);
    const order = words.map((_, i) => i).sort((a, b) => rank(a) - rank(b) || a - b);
    words = order.map((i) => words[i]);
    kinds = order.map((i) => kinds[i]);
    const cup = item.form === "컵라면";
    const noodleWord = words.some((w, i) => kinds[i] === "L" && /(면|라멘|누들|라몐)$/.test(w));
    if (!kinds.includes("T") && !noodleWord) words.push(cup ? "컵라면" : "라면");
    let out = [bKo, ...words].filter(Boolean).join(" ").trim() || (cup ? "컵라면" : "라면");
    if (weight) out += ` ${weight[0].trim()}`;
    return out;
  }

  function name(item) {
    if (!item || !item.name) return "";
    if (HANGUL.test(item.name) && !/[A-Za-z]{3,}/.test(item.name)) return item.name;
    const key = `${item.name}|${item.brand || ""}|${item.form || ""}`;
    if (!memo.has(key)) memo.set(key, nameOf(item));
    return memo.get(key);
  }

  function ingredients(text) {
    text = String(text || "").trim();
    if (!text || HANGUL.test(text)) return "";
    const plain = text.replace(/\d+(?:[.,]\d+)?\s*%/g, " ").replace(/_/g, "");
    const parts = plain.split(/[,;、，()（）[\]:]/).map((p) => p.trim().replace(/^[ .*_]+|[ .*_]+$/g, "")).filter(Boolean);
    const found = [];
    let unknown = 0;
    for (const part of parts) {
      const low = part.toLowerCase();
      let hit = null;
      for (const [src, ko] of D.ing) {
        const ascii = /^[\x00-\x7f]*$/.test(src);
        if (ascii ? positions(low, src, (ch) => LATIN.test(ch)).length : part.includes(src)) { hit = ko; break; }
      }
      if (hit === "면") continue;
      if (hit) { if (!found.includes(hit)) found.push(hit); } else unknown++;
    }
    if (!found.length) return "";
    const rest = unknown + Math.max(0, found.length - 18);
    return found.slice(0, 18).join(", ") + (rest ? ` 외 ${rest}종` : "");
  }

  window.RamenKo = { name, brand, ingredients };
})();
