/* 실물 포장용 전처리: 유광 반사·구김·곡면 때문에 생기는 고르지 않은 밝기를 보정한다.
   모든 함수는 회색조 Uint8ClampedArray(width*height)를 받아 새 배열을 돌려준다. */
(function () {
  function toGray(rgba, n) {
    const gray = new Uint8ClampedArray(n);
    for (let i = 0, j = 0; i < n; i += 1, j += 4) gray[i] = (rgba[j] * 299 + rgba[j + 1] * 587 + rgba[j + 2] * 114) / 1000;
    return gray;
  }

  // 히스토그램 스트레칭: 아래 1%·위 1%를 잘라 0~255로 편다(반사점 몇 개가 범위를 잡아먹지 않게).
  function stretch(gray) {
    const hist = new Uint32Array(256);
    for (let i = 0; i < gray.length; i += 1) hist[gray[i]] += 1;
    const cut = gray.length * 0.01;
    let lo = 0;
    let hi = 255;
    for (let s = 0; lo < 255 && s + hist[lo] <= cut; lo += 1) s += hist[lo];
    for (let s = 0; hi > 0 && s + hist[hi] <= cut; hi -= 1) s += hist[hi];
    if (hi <= lo) return gray.slice();
    const out = new Uint8ClampedArray(gray.length);
    const k = 255 / (hi - lo);
    for (let i = 0; i < gray.length; i += 1) out[i] = (gray[i] - lo) * k;
    return out;
  }

  // CLAHE: 화면을 칸으로 나눠 칸마다 대비를 올리되(clip으로 잡음 증폭 제한), 칸 경계는 쌍선형 보간으로 잇는다.
  function clahe(gray, width, height, tiles, clip) {
    tiles = tiles || 8;
    clip = clip || 3;
    const tx = Math.max(1, Math.min(tiles, Math.floor(width / 16)));
    const ty = Math.max(1, Math.min(tiles, Math.floor(height / 16)));
    const tw = width / tx;
    const th = height / ty;
    const maps = [];
    for (let j = 0; j < ty; j += 1) {
      for (let i = 0; i < tx; i += 1) {
        const x0 = Math.floor(i * tw);
        const x1 = Math.floor((i + 1) * tw);
        const y0 = Math.floor(j * th);
        const y1 = Math.floor((j + 1) * th);
        const hist = new Float64Array(256);
        for (let y = y0; y < y1; y += 1) for (let x = x0; x < x1; x += 1) hist[gray[y * width + x]] += 1;
        const count = Math.max(1, (x1 - x0) * (y1 - y0));
        const limit = Math.max(1, (clip * count) / 256);
        let excess = 0;
        for (let v = 0; v < 256; v += 1) if (hist[v] > limit) { excess += hist[v] - limit; hist[v] = limit; }
        const add = excess / 256;
        const map = new Uint8ClampedArray(256);
        let sum = 0;
        for (let v = 0; v < 256; v += 1) { sum += hist[v] + add; map[v] = (sum * 255) / count; }
        maps.push(map);
      }
    }
    const out = new Uint8ClampedArray(gray.length);
    for (let y = 0; y < height; y += 1) {
      const fy = Math.min(ty - 1, Math.max(0, (y - th / 2) / th));
      const j0 = Math.floor(fy);
      const j1 = Math.min(ty - 1, j0 + 1);
      const wy = fy - j0;
      for (let x = 0; x < width; x += 1) {
        const fx = Math.min(tx - 1, Math.max(0, (x - tw / 2) / tw));
        const i0 = Math.floor(fx);
        const i1 = Math.min(tx - 1, i0 + 1);
        const wx = fx - i0;
        const v = gray[y * width + x];
        const top = maps[j0 * tx + i0][v] * (1 - wx) + maps[j0 * tx + i1][v] * wx;
        const bottom = maps[j1 * tx + i0][v] * (1 - wx) + maps[j1 * tx + i1][v] * wx;
        out[y * width + x] = top * (1 - wy) + bottom * wy;
      }
    }
    return out;
  }

  // 적응형 이진화: 주변 평균보다 c만큼 어두우면 검정. 적분 영상으로 칸 크기와 무관하게 빠르다.
  function adaptive(gray, width, height, block, c) {
    block = block || Math.max(15, Math.round(Math.min(width, height) / 16) | 1);
    c = c == null ? 8 : c;
    const W = width + 1;
    const integral = new Float64Array(W * (height + 1));
    for (let y = 0; y < height; y += 1) {
      let row = 0;
      for (let x = 0; x < width; x += 1) {
        row += gray[y * width + x];
        integral[(y + 1) * W + x + 1] = integral[y * W + x + 1] + row;
      }
    }
    const r = block >> 1;
    const out = new Uint8ClampedArray(gray.length);
    for (let y = 0; y < height; y += 1) {
      const y0 = Math.max(0, y - r);
      const y1 = Math.min(height, y + r + 1);
      for (let x = 0; x < width; x += 1) {
        const x0 = Math.max(0, x - r);
        const x1 = Math.min(width, x + r + 1);
        const sum = integral[y1 * W + x1] - integral[y0 * W + x1] - integral[y1 * W + x0] + integral[y0 * W + x0];
        const mean = sum / ((x1 - x0) * (y1 - y0));
        out[y * width + x] = gray[y * width + x] < mean - c ? 0 : 255;
      }
    }
    return out;
  }

  // 재시도 후보군. 원본이 실패했을 때 이 순서로 하나씩 만든다(필요할 때만 계산).
  const PASSES = [
    { id: "stretch", label: "대비 보정", make: (g) => stretch(g) },
    { id: "clahe", label: "CLAHE", make: (g, w, h, cache) => (cache.clahe = cache.clahe || clahe(g, w, h)) },
    { id: "adaptive", label: "적응 이진화", make: (g, w, h, cache) => adaptive(cache.clahe = cache.clahe || clahe(g, w, h), w, h) },
  ];

  function grayToCanvas(gray, width, height) {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    const frame = ctx.createImageData(width, height);
    for (let i = 0, j = 0; i < gray.length; i += 1, j += 4) {
      frame.data[j] = frame.data[j + 1] = frame.data[j + 2] = gray[i];
      frame.data[j + 3] = 255;
    }
    ctx.putImageData(frame, 0, 0);
    return canvas;
  }

  function summary(passes) {
    if (!passes || !passes.length) return "";
    const ms = passes.reduce((s, p) => s + p.ms, 0);
    const T = (s) => (window.I18N ? window.I18N.t(s) : s);
    return `${passes.map((p) => `${T(p.label)} ${p.ok ? T("성공") : T("실패")}`).join(" → ")} · ${Math.round(ms)}ms`;
  }

  window.RamenEnhance = { toGray, stretch, clahe, adaptive, PASSES, grayToCanvas, summary };
})();
