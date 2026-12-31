/* 라면 포장 바코드(EAN-13 · EAN-8 · UPC-A) 판독기. mobile/scan_barcode.py 를 옮겼다. */
(function () {
  const L = [[3, 2, 1, 1], [2, 2, 2, 1], [2, 1, 2, 2], [1, 4, 1, 1], [1, 1, 3, 2],
    [1, 2, 3, 1], [1, 1, 1, 4], [1, 3, 1, 2], [1, 2, 1, 3], [3, 1, 1, 2]];
  const G = L.map((w) => w.slice().reverse());
  const FIRST = { LLLLLL: 0, LLGLGG: 1, LLGGLG: 2, LLGGGL: 3, LGLLGG: 4, LGGLLG: 5, LGGGLL: 6, LGLGLG: 7, LGLGGL: 8, LGGLGL: 9 };
  const MAX_ERR = 1.6;

  function checksumOk(code) {
    let total = 0;
    const body = code.slice(0, -1);
    for (let i = 0; i < body.length; i += 1) {
      const digit = +body[body.length - 1 - i];
      total += digit * (i % 2 === 0 ? 3 : 1);
    }
    return (10 - (total % 10)) % 10 === +code[code.length - 1];
  }

  function matchDigit(runs, start, table) {
    const total = runs[start] + runs[start + 1] + runs[start + 2] + runs[start + 3];
    if (!(total > 0)) return [-1, 99];
    let best = -1;
    let bestErr = 99;
    for (let d = 0; d < 10; d += 1) {
      const p = table[d];
      let err = 0;
      for (let k = 0; k < 4; k += 1) err += Math.abs((runs[start + k] * 7) / total - p[k]);
      if (err < bestErr) { best = d; bestErr = err; }
    }
    return [best, bestErr];
  }

  function guardOk(runs, start, count, module, tol) {
    if (start + count > runs.length) return false;
    for (let k = 0; k < count; k += 1) if (Math.abs(runs[start + k] / module - 1) > tol) return false;
    return true;
  }

  function decodeSide(runs, start, count, allowG) {
    const digits = [];
    let parity = "";
    for (let n = 0; n < count; n += 1) {
      const pos = start + n * 4;
      if (pos + 4 > runs.length) return null;
      let [digit, err] = matchDigit(runs, pos, L);
      let kind = "L";
      if (allowG) {
        const [gd, ge] = matchDigit(runs, pos, G);
        if (ge < err) { digit = gd; err = ge; kind = "G"; }
      }
      if (digit < 0 || err > MAX_ERR) return null;
      digits.push(digit);
      parity += kind;
    }
    return { digits, parity };
  }

  function decodeRuns(runs, firstIsBar, out, stats) {
    const n = runs.length;
    for (let i = firstIsBar ? 0 : 1; i < n - 42; i += 2) {
      const module = (runs[i] + runs[i + 1] + runs[i + 2]) / 3;
      if (module < 0.8 || !guardOk(runs, i, 3, module, 0.6)) continue;
      const quiet = i > 0 ? runs[i - 1] : module * 10;
      if (quiet < module * 2.5) continue;
      if (stats) stats.guards += 1;
      if (i + 59 <= n) {
        const left = decodeSide(runs, i + 3, 6, true);
        if (left && guardOk(runs, i + 27, 5, module, 0.7) && FIRST[left.parity] !== undefined) {
          const right = decodeSide(runs, i + 32, 6, false);
          if (right && guardOk(runs, i + 56, 3, module, 0.7)) {
            const code = String(FIRST[left.parity]) + left.digits.join("") + right.digits.join("");
            if (checksumOk(code)) { out.push(code); continue; }
            if (stats) { stats.checksumFail += 1; stats.badCode = code; }
          }
        }
      }
      const left8 = decodeSide(runs, i + 3, 4, false);
      if (left8 && guardOk(runs, i + 19, 5, module, 0.7)) {
        const right8 = decodeSide(runs, i + 24, 4, false);
        if (right8 && guardOk(runs, i + 40, 3, module, 0.7)) {
          const code = left8.digits.join("") + right8.digits.join("");
          if (checksumOk(code)) out.push(code);
          else if (stats) { stats.checksumFail += 1; stats.badCode = code; }
        }
      }
    }
  }

  /* 문턱값을 넘는 지점을 소수점 위치로 잡아 막대 폭을 정밀하게 잰다.
     막대 하나가 2~3픽셀뿐이어도 폭 비율이 덜 틀어진다. */
  function runsOf(values, threshold, reverse) {
    const len = values.length;
    const v = (i) => values[reverse ? len - 1 - i : i];
    const t = (i) => (typeof threshold === "number" ? threshold : threshold[reverse ? len - 1 - i : i]);
    const runs = [];
    let prevDark = v(0) < t(0);
    const firstIsBar = prevDark;
    let lastEdge = 0;
    for (let i = 1; i < len; i += 1) {
      const dark = v(i) < t(i);
      if (dark === prevDark) continue;
      const a = v(i - 1) - t(i - 1);
      const b = v(i) - t(i);
      const frac = a === b ? 0.5 : a / (a - b);
      const edge = i - 1 + Math.min(1, Math.max(0, frac)) + 0.5;
      runs.push(edge - lastEdge);
      lastEdge = edge;
      prevDark = dark;
    }
    runs.push(len - lastEdge);
    return [firstIsBar, runs];
  }

  function scanLine(values, out, stats) {
    const n = values.length;
    let min = 255;
    let max = 0;
    for (let i = 0; i < n; i += 1) { if (values[i] < min) min = values[i]; if (values[i] > max) max = values[i]; }
    if (stats) {
      stats.lines += 1;
      if (max - min > stats.contrast) stats.contrast = max - min;
    }
    if (n < 60 || max - min < 40) return;
    if (stats) {
      // 선명도: 이웃 픽셀 사이 가장 큰 밝기 차이 / 전체 밝기 폭. 초점이 흐리면 가장자리가 완만해져 작아진다.
      let edge = 0;
      for (let i = 1; i < n; i += 1) { const d = Math.abs(values[i] - values[i - 1]); if (d > edge) edge = d; }
      stats.contrastLines += 1;
      stats.sharpSum += edge / (max - min);
    }
    const guardsBefore = stats ? stats.guards : 0;
    const smooth = new Float32Array(n);
    for (let i = 0; i < n; i += 1) {
      const a = values[Math.max(0, i - 1)];
      const c = values[Math.min(n - 1, i + 1)];
      smooth[i] = (i === 0 ? values[i] + c : i === n - 1 ? a + values[i] : a + values[i] + c) / 3;
    }
    let sMin = 255;
    let sMax = 0;
    for (let i = 0; i < n; i += 1) { if (smooth[i] < sMin) sMin = smooth[i]; if (smooth[i] > sMax) sMax = smooth[i]; }
    const mid = (sMin + sMax) / 2;
    const win = Math.max(15, Math.floor(n / 12)) | 1;
    const half = win >> 1;
    const prefix = new Float64Array(n + 1);
    for (let i = 0; i < n; i += 1) prefix[i + 1] = prefix[i] + smooth[i];
    const local = new Float32Array(n);
    for (let i = 0; i < n; i += 1) {
      const lo = Math.max(0, i - half);
      const hi = Math.min(n, i + half + 1);
      local[i] = (prefix[hi] - prefix[lo]) / (hi - lo);
    }
    // 흐린 사진은 다듬은 값, 막대가 아주 가는 사진은 원래 값이 더 잘 읽힌다.
    for (const line of [smooth, values]) {
      for (const threshold of [mid, local]) {
        for (const reverse of [false, true]) {
          const [firstIsBar, runs] = runsOf(line, threshold, reverse);
          decodeRuns(runs, firstIsBar, out, stats);
        }
      }
    }
    if (stats && stats.guards > guardsBefore) stats.barcodeLines += 1;
  }

  /* gray: Uint8ClampedArray 밝기, width, height */
  // 진짜 바코드는 여러 줄에서 같은 숫자로 읽힌다. 한 줄에서만 나온 숫자는 우연으로 본다.
  const MIN_LINES = 2;

  function readGray(gray, width, height, lines, stats) {
    lines = lines || 48;
    const votes = new Map();
    const rowBuf = new Float32Array(width);
    const colBuf = new Float32Array(height);
    const vote = (found) => new Set(found).forEach((code) => votes.set(code, (votes.get(code) || 0) + 1));
    for (let k = 0; k < lines; k += 1) {
      const y = Math.floor(height * 0.03 + ((height * 0.94) * k) / (lines - 1));
      for (let x = 0; x < width; x += 1) rowBuf[x] = gray[y * width + x];
      const fromRow = [];
      scanLine(rowBuf, fromRow, stats);
      vote(fromRow);
      const x0 = Math.floor(width * 0.03 + ((width * 0.94) * k) / (lines - 1));
      for (let y2 = 0; y2 < height; y2 += 1) colBuf[y2] = gray[y2 * width + x0];
      const fromCol = [];
      scanLine(colBuf, fromCol, stats);
      vote(fromCol);
    }
    let best = null;
    let bestCount = 0;
    votes.forEach((count, code) => { if (count > bestCount) { best = code; bestCount = count; } });
    if (stats) { stats.topCode = best; stats.topVotes = bestCount; }
    return bestCount >= MIN_LINES ? best : null;
  }

  /* source: video, img, canvas. crop 은 가운데 일부만 읽을 때 비율로 준다(예: {x:.05,y:.25,w:.9,h:.5}).
     긴 변을 maxSide 로 줄여서 읽는다. */
  function readFrom(source, maxSide, crop, diag, retry) {
    const fullW = source.videoWidth || source.naturalWidth || source.width;
    const fullH = source.videoHeight || source.naturalHeight || source.height;
    if (!fullW || !fullH) return null;
    const box = crop || { x: 0, y: 0, w: 1, h: 1 };
    const sx = Math.round(fullW * box.x);
    const sy = Math.round(fullH * box.y);
    const w = Math.round(fullW * box.w);
    const h = Math.round(fullH * box.h);
    let scale = Math.min(1, (maxSide || 1400) / Math.max(w, h));
    if (Math.max(w, h) * scale < 500) scale = 500 / Math.max(w, h);
    const cw = Math.round(w * scale);
    const ch = Math.round(h * scale);
    const canvas = readFrom.canvas || (readFrom.canvas = document.createElement("canvas"));
    canvas.width = cw;
    canvas.height = ch;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(source, sx, sy, w, h, 0, 0, cw, ch);
    const rgba = ctx.getImageData(0, 0, cw, ch).data;
    const gray = window.RamenEnhance.toGray(rgba, cw * ch);
    // 원본 → (실패 시) 대비 보정 → CLAHE → 적응 이진화, 최대 3회 재시도. 시도마다 걸린 ms를 남긴다.
    const passes = [];
    const stats = diag ? newStats() : null;
    let t0 = performance.now();
    let code = readGray(gray, cw, ch, 48, stats);
    passes.push({ label: "원본", ok: !!code, ms: performance.now() - t0 });
    const retries = retry === false ? [] : window.RamenEnhance.PASSES;
    const cache = {};
    let used = "원본";
    for (let k = 0; !code && k < retries.length; k += 1) {
      t0 = performance.now();
      const pass = retries[k];
      code = readGray(pass.make(gray, cw, ch, cache), cw, ch, 48, null);
      passes.push({ label: pass.label, ok: !!code, ms: performance.now() - t0 });
      if (code) used = pass.label;
    }
    if (!diag) return code;
    let glare = 0;
    for (let i = 0; i < gray.length; i += 7) if (gray[i] >= 254) glare += 1;  // 하얗게 날아간(포화된) 점만 센다
    stats.glare = glare / Math.ceil(gray.length / 7);
    stats.size = `${cw}x${ch}`;
    const reason = explain(stats, code);
    Object.assign(diag, stats, {
      code, passes, used,
      ms: passes.reduce((s, p) => s + p.ms, 0),
      reason: code && used !== "원본" ? (window.I18N ? window.I18N.t("성공 ({v})", { v: window.I18N.t(used) }) : `성공 (${used})`) : reason,
    });
    return code;
  }

  function newStats() {
    return { lines: 0, contrast: 0, contrastLines: 0, sharpSum: 0, guards: 0, barcodeLines: 0, checksumFail: 0, badCode: "", topCode: null, topVotes: 0, glare: 0 };
  }

  // 실패 이유를 사람이 알아들을 말로 고른다. 앞에 있을수록 먼저 고쳐야 하는 문제다.
  function explain(s, code) {
    s.sharp = s.contrastLines ? s.sharpSum / s.contrastLines : 0;
    if (code) return "성공";
    if (s.contrast < 40) return "대비 부족 · 너무 어둡거나 바코드가 화면에 없음";
    if (!s.barcodeLines && s.sharp < 0.2) return "초점 흐림 · 조금 멀리 떨어졌다가 화면을 눌러 초점을 맞추세요";
    if (s.glare > 0.08 && s.barcodeLines < 2) return "빛 반사 · 봉지를 살짝 기울여 번들거림을 피하세요";
    if (!s.barcodeLines) return "바코드 모양을 못 찾음 · 가까이, 막대가 가로로 놓이게";
    if (s.checksumFail) return "숫자 일부 오독(체크섬 불일치) · 흔들림·곡면 때문일 수 있음";
    if (s.topVotes === 1) return "한 줄에서만 읽힘 · 조금 더 가만히 대 주세요";
    return s.sharp < 0.2 ? "막대 폭 판독 실패 · 초점이 흐림" : "막대 폭 판독 실패 · 곡면이나 기울어짐";
  }

  /* 바코드 심층 검색(OCR 보다 먼저): 전체 → 아래쪽 → 가운데 → 아래 1/3 → 위쪽 영역, 안 되면 90° 돌린 본으로 같은 순서.
     영역마다 readFrom 이 원본 → 대비 보정 → CLAHE → 이진화를 차례로 시도한다. 읽히면 {code, used} 를 돌려준다. */
  const REGIONS = [
    { label: "전체 영역", box: null },
    { label: "아래 영역", box: { x: 0, y: 0.5, w: 1, h: 0.5 } },
    { label: "중앙 영역", box: { x: 0.05, y: 0.25, w: 0.9, h: 0.5 } },
    { label: "아래 1/3 영역", box: { x: 0, y: 0.62, w: 1, h: 0.38 } },
    { label: "위 영역", box: { x: 0, y: 0, w: 1, h: 0.5 } },
  ];
  function rotated(source) {
    const w = source.videoWidth || source.naturalWidth || source.width;
    const h = source.videoHeight || source.naturalHeight || source.height;
    if (!w || !h) return null;
    const scale = Math.min(1, 1600 / Math.max(w, h));
    const cw = Math.round(w * scale);
    const ch = Math.round(h * scale);
    const c = document.createElement("canvas");
    c.width = ch;
    c.height = cw;
    const g = c.getContext("2d");
    g.translate(ch, 0);
    g.rotate(Math.PI / 2);
    g.drawImage(source, 0, 0, cw, ch);
    return c;
  }
  // 바코드가 사진에서 작게 찍힌 경우: 겹치는 조각을 잘라 확대해서 읽는다(작은 바코드는 막대 폭이 1~2화소라 전체로는 못 읽는다)
  function readTiles(source) {
    const w = source.videoWidth || source.naturalWidth || source.width;
    const h = source.videoHeight || source.naturalHeight || source.height;
    if (!w || !h) return null;
    const c = document.createElement("canvas");
    const stop = performance.now() + 1200;   // 휴대폰이 느려도 여기까지만
    for (const size of [0.45, 0.3]) {
      const step = size * 0.6, tw = Math.round(w * size), th = Math.round(h * size);
      const k = Math.min(4, 1200 / Math.max(tw, th));
      c.width = Math.round(tw * k);
      c.height = Math.round(th * k);
      const g = c.getContext("2d");
      g.imageSmoothingQuality = "high";
      const at = (n) => { const out = []; for (let v = 0; v < 1 - size; v += step) out.push(v); out.push(1 - size); return out; };
      for (const y of at()) {
        for (const x of at()) {
          if (performance.now() > stop) return null;
          g.drawImage(source, Math.round(w * x), Math.round(h * y), tw, th, 0, 0, c.width, c.height);
          const code = readFrom(c, 1200, null, null, true);
          if (code) return code;
        }
      }
    }
    return null;
  }
  const deepDone = new WeakMap();   // 같은 사진(AI 실패 뒤 '전체 인식' 등)은 처음 결과를 그대로 쓴다
  function readDeep(source, diag) {
    const still = source && source.videoWidth === undefined;
    const had = still && deepDone.get(source);
    if (had) { if (diag) diag.deep = had.tried; return had; }
    const out = readDeepOnce(source, diag);
    if (still) deepDone.set(source, out);
    return out;
  }
  function readDeepOnce(source, diag) {
    const tried = [];
    for (let round = 0; round < 2; round += 1) {
      const src = round === 0 ? source : rotated(source);
      if (!src) break;
      for (const r of REGIONS) {
        if (round === 0 && !r.box) continue;   // 전체 영역은 호출 쪽에서 이미 읽었다
        const t0 = performance.now();
        let code = null;
        try { code = readFrom(src, 1600, r.box, null, true); } catch (_) { code = null; }
        const label = `${round ? "90° " : ""}${r.label}`;
        tried.push({ label, ok: !!code, ms: performance.now() - t0 });
        if (code) { if (diag) diag.deep = tried; return { code, used: label, tried }; }
      }
    }
    const t1 = performance.now();
    let tile = null;
    try { tile = readTiles(source); } catch (_) { tile = null; }
    tried.push({ label: "확대 조각", ok: !!tile, ms: performance.now() - t1 });
    if (diag) diag.deep = tried;
    if (tile) return { code: tile, used: "확대 조각", tried };
    return { code: null, used: "", tried };
  }

  window.RamenBarcode = { readFrom, readGray, checksumOk, readDeep };
})();
