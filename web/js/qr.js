/* QR 코드 읽기 (window.RamenQR) — 외부 라이브러리 없음
   - 브라우저에 기본 QR 읽기(BarcodeDetector)가 있으면 그것을 먼저 쓰고(안드로이드 크롬), 없으면 아래 작은 해독기(아이폰 사파리 등).
   - 해독기 범위: 정방향 QR 버전 1~10(포장지 QR 대부분), 숫자·영숫자·바이트(UTF-8) 모드, 리드-솔로몬 오류 정정.
   - 결과 해석: 바코드 번호(GTIN)가 들어 있으면 { gtin }, 인터넷 주소면 { url }, 그 밖의 글이면 { text }. */
(function () {
  /* ---------- GF(256) · 리드-솔로몬 ---------- */
  const EXP = new Uint8Array(512), LOG = new Uint8Array(256);
  for (let i = 0, x = 1; i < 255; i += 1) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 256) x ^= 0x11d; }
  for (let i = 255; i < 512; i += 1) EXP[i] = EXP[i - 255];
  const mul = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);
  const div = (a, b) => (a ? EXP[(LOG[a] + 255 - LOG[b]) % 255] : 0);
  // 다항식은 높은 차수부터. 반환: 고친 바이트 배열 또는 null(고칠 수 없음)
  function rsCorrect(data, ec) {
    const n = data.length, S = new Array(ec);
    let bad = false;
    for (let i = 0; i < ec; i += 1) {
      let s = 0;
      for (let j = 0; j < n; j += 1) s = mul(s, EXP[i]) ^ data[j];
      S[i] = s; if (s) bad = true;
    }
    if (!bad) return data;
    // Berlekamp-Massey (낮은 차수부터)
    let C = [1], B = [1], L = 0, m = 1, b = 1;
    for (let k = 0; k < ec; k += 1) {
      let d = S[k];
      for (let i = 1; i <= L; i += 1) d ^= mul(C[i] || 0, S[k - i]);
      if (!d) { m += 1; continue; }
      const T = C.slice(), coef = div(d, b);
      while (C.length < B.length + m) C.push(0);
      for (let i = 0; i < B.length; i += 1) C[i + m] ^= mul(coef, B[i]);
      if (2 * L <= k) { L = k + 1 - L; B = T; b = d; m = 1; } else m += 1;
    }
    if (2 * L > ec) return null;
    // 오류 위치(Chien): 위치 p(끝에서 p번째) ↔ X = α^p, C(X^-1) = 0
    const pos = [];
    for (let p = 0; p < n; p += 1) {
      const xi = EXP[(255 - p) % 255];
      let v = 0;
      for (let i = C.length - 1; i >= 0; i -= 1) v = mul(v, xi) ^ (C[i] || 0);
      if (!v) pos.push(p);
    }
    if (pos.length !== L) return null;
    // Forney: Ω = S·C mod x^ec
    const Om = new Array(ec).fill(0);
    for (let i = 0; i < ec; i += 1) for (let j = 0; j <= i; j += 1) Om[i] ^= mul(S[i - j], C[j] || 0);
    const out = data.slice();
    for (const p of pos) {
      const xi = EXP[(255 - p) % 255], X = EXP[p % 255];
      let num = 0;
      for (let i = ec - 1; i >= 0; i -= 1) num = mul(num, xi) ^ Om[i];
      let den = 0;   // C'(X^-1): 홀수 차수 항만
      for (let i = 1; i < C.length; i += 2) den ^= mul(C[i] || 0, EXP[(LOG[xi] * (i - 1)) % 255]);
      if (!den) return null;
      out[n - 1 - p] ^= mul(X, div(num, den));
    }
    return out;
  }

  /* ---------- 버전 표(1~10) ---------- */
  // [오류정정 바이트/블록, 블록수1, 데이터1, 블록수2, 데이터2] — 순서 L, M, Q, H
  const EC = [null,
    [[7, 1, 19], [10, 1, 16], [13, 1, 13], [17, 1, 9]],
    [[10, 1, 34], [16, 1, 28], [22, 1, 22], [28, 1, 16]],
    [[15, 1, 55], [26, 1, 44], [18, 2, 17], [22, 2, 13]],
    [[20, 1, 80], [18, 2, 32], [26, 2, 24], [16, 4, 9]],
    [[26, 1, 108], [24, 2, 43], [18, 2, 15, 2, 16], [22, 2, 11, 2, 12]],
    [[18, 2, 68], [16, 4, 27], [24, 4, 19], [28, 4, 15]],
    [[20, 2, 78], [18, 4, 31], [18, 2, 14, 4, 15], [26, 4, 13, 1, 14]],
    [[24, 2, 97], [22, 2, 38, 2, 39], [22, 4, 18, 2, 19], [26, 4, 14, 2, 15]],
    [[30, 2, 116], [22, 3, 36, 2, 37], [20, 4, 16, 4, 17], [24, 4, 12, 4, 13]],
    [[18, 2, 68, 2, 69], [26, 4, 43, 1, 44], [24, 6, 19, 2, 20], [28, 6, 15, 2, 16]],
  ];
  const ALIGN = [null, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];
  // 형식 정보: 오류정정 단계(2비트) + 마스크(3비트) → BCH(15,5) ^ 0x5412
  const FORMATS = [];
  for (let d = 0; d < 32; d += 1) {
    let v = d << 10;
    for (let i = 14; i >= 10; i -= 1) if (v & (1 << i)) v ^= 0x537 << (i - 10);
    FORMATS.push([((d << 10) | v) ^ 0x5412, d]);
  }
  const LEVEL = { 1: 0, 0: 1, 3: 2, 2: 3 };   // 형식 비트값 → 표 순서(L,M,Q,H)
  const MASK = [
    (i, j) => (i + j) % 2 === 0, (i) => i % 2 === 0, (i, j) => j % 3 === 0, (i, j) => (i + j) % 3 === 0,
    (i, j) => (Math.floor(i / 2) + Math.floor(j / 3)) % 2 === 0, (i, j) => ((i * j) % 2) + ((i * j) % 3) === 0,
    (i, j) => (((i * j) % 2) + ((i * j) % 3)) % 2 === 0, (i, j) => (((i + j) % 2) + ((i * j) % 3)) % 2 === 0,
  ];
  const popcnt = (x) => { let c = 0; while (x) { c += x & 1; x >>>= 1; } return c; };

  /* ---------- 격자(모듈) → 글 ---------- */
  // get(x, y) → 1(검정) / 0
  function decodeGrid(get, dim) {
    const ver = (dim - 17) / 4;
    if (!(ver >= 1 && ver <= 10 && Number.isInteger(ver))) return null;
    // 형식 정보 두 벌 중 맞는 쪽
    let f1 = 0, f2 = 0;
    for (let i = 0; i < 6; i += 1) f1 = (f1 << 1) | get(i, 8);
    f1 = (f1 << 1) | get(7, 8); f1 = (f1 << 1) | get(8, 8); f1 = (f1 << 1) | get(8, 7);
    for (let j = 5; j >= 0; j -= 1) f1 = (f1 << 1) | get(8, j);
    for (let j = dim - 1; j >= dim - 7; j -= 1) f2 = (f2 << 1) | get(8, j);
    for (let i = dim - 8; i < dim; i += 1) f2 = (f2 << 1) | get(i, 8);
    let best = null, bd = 99;
    for (const [code, d] of FORMATS) for (const f of [f1, f2]) { const h = popcnt(code ^ f); if (h < bd) { bd = h; best = d; } }
    if (bd > 3) return null;
    const level = LEVEL[best >> 3], mask = MASK[best & 7];
    // 기능 영역 표시
    const fn = Array.from({ length: dim }, () => new Uint8Array(dim));
    const fill = (x0, y0, w, h) => { for (let y = Math.max(0, y0); y < Math.min(dim, y0 + h); y += 1) for (let x = Math.max(0, x0); x < Math.min(dim, x0 + w); x += 1) fn[y][x] = 1; };
    fill(0, 0, 9, 9); fill(dim - 8, 0, 8, 9); fill(0, dim - 8, 9, 8);
    fill(6, 0, 1, dim); fill(0, 6, dim, 1);
    const ap = ALIGN[ver];
    for (const ay of ap) for (const ax of ap) {
      if ((ax === 6 && ay === 6) || (ax === 6 && ay === ap[ap.length - 1]) || (ay === 6 && ax === ap[ap.length - 1])) continue;
      fill(ax - 2, ay - 2, 5, 5);
    }
    if (ver >= 7) { fill(0, dim - 11, 6, 3); fill(dim - 11, 0, 3, 6); }
    // 지그재그로 비트 읽기
    const bits = [];
    let up = true;
    for (let x = dim - 1; x > 0; x -= 2) {
      if (x === 6) x -= 1;
      for (let k = 0; k < dim; k += 1) {
        const y = up ? dim - 1 - k : k;
        for (let c = 0; c < 2; c += 1) {
          const xx = x - c;
          if (!fn[y][xx]) bits.push(get(xx, y) ^ (mask(y, xx) ? 1 : 0));
        }
      }
      up = !up;
    }
    const total = [0, 26, 44, 70, 100, 134, 172, 196, 242, 292, 346][ver];
    const words = new Array(total);
    for (let i = 0; i < total; i += 1) { let v = 0; for (let b = 0; b < 8; b += 1) v = (v << 1) | (bits[i * 8 + b] || 0); words[i] = v; }
    // 블록 나누기(끼워 넣은 순서 풀기) · 오류 정정
    const e = EC[ver][level], ecn = e[0], blocks = [];
    for (let i = 0; i < e[1]; i += 1) blocks.push({ n: e[2], d: [] });
    for (let i = 0; i < (e[3] || 0); i += 1) blocks.push({ n: e[4], d: [] });
    const maxD = Math.max(...blocks.map((b) => b.n));
    let p = 0;
    for (let i = 0; i < maxD; i += 1) for (const b of blocks) if (i < b.n) b.d.push(words[p++]);
    for (let i = 0; i < ecn; i += 1) for (const b of blocks) b.d.push(words[p++]);
    const data = [];
    for (const b of blocks) { const fixed = rsCorrect(b.d, ecn); if (!fixed) return null; for (let i = 0; i < b.n; i += 1) data.push(fixed[i]); }
    return parseData(data, ver);
  }
  function parseData(bytes, ver) {
    let bp = 0;
    const read = (n) => { let v = 0; for (let i = 0; i < n; i += 1) { const by = bytes[bp >> 3]; v = (v << 1) | (by == null ? 0 : (by >> (7 - (bp & 7))) & 1); bp += 1; } return v; };
    const left = () => bytes.length * 8 - bp;
    const AN = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:";
    let out = "", raw = [];
    const flush = () => { if (raw.length) { out += utf8(raw); raw = []; } };
    while (left() >= 4) {
      const mode = read(4);
      if (mode === 0) break;
      if (mode === 7) { const b = read(8); if (b & 0x80) read(b & 0x40 ? 16 : 8); continue; }   // ECI: UTF-8 로 가정
      if (mode === 1) {
        flush();
        let n = read(ver < 10 ? 10 : 12);
        while (n >= 3) { out += String(read(10)).padStart(3, "0"); n -= 3; }
        if (n === 2) out += String(read(7)).padStart(2, "0"); else if (n === 1) out += String(read(4));
      } else if (mode === 2) {
        flush();
        let n = read(ver < 10 ? 9 : 11);
        while (n >= 2) { const v = read(11); out += AN[Math.floor(v / 45)] + AN[v % 45]; n -= 2; }
        if (n === 1) out += AN[read(6)];
      } else if (mode === 4) {
        const n = read(ver < 10 ? 8 : 16);
        for (let i = 0; i < n; i += 1) raw.push(read(8));
      } else break;   // 한자 등은 다루지 않는다
    }
    flush();
    return out;
  }
  function utf8(arr) {
    try { return new TextDecoder("utf-8", { fatal: true }).decode(new Uint8Array(arr)); }
    catch (_) { return String.fromCharCode(...arr); }
  }

  /* ---------- 사진 → 흑백 ---------- */
  function binarize(gray, w, h) {
    const I = new Float64Array((w + 1) * (h + 1));
    for (let y = 0; y < h; y += 1) {
      let row = 0;
      for (let x = 0; x < w; x += 1) { row += gray[y * w + x]; I[(y + 1) * (w + 1) + x + 1] = I[y * (w + 1) + x + 1] + row; }
    }
    const r = Math.max(7, Math.round(Math.min(w, h) / 20)), out = new Uint8Array(w * h);
    for (let y = 0; y < h; y += 1) {
      const y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
      for (let x = 0; x < w; x += 1) {
        const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1);
        const s = I[y1 * (w + 1) + x1] - I[y0 * (w + 1) + x1] - I[y1 * (w + 1) + x0] + I[y0 * (w + 1) + x0];
        out[y * w + x] = gray[y * w + x] < s / ((x1 - x0) * (y1 - y0)) - 6 ? 1 : 0;
      }
    }
    return out;
  }

  /* ---------- 찾기 무늬(세 모서리 네모) ---------- */
  function ratioOk(c, center) {
    const tot = c[0] + c[1] + c[2] + c[3] + c[4];
    if (tot < 7) return false;
    const m = tot / 7, v = m * 0.7;
    if (center) return Math.abs(m - c[0]) < v && Math.abs(m - c[1]) < v && Math.abs(3 * m - c[2]) < 3 * v && Math.abs(m - c[3]) < v && Math.abs(m - c[4]) < v;
    return false;
  }
  function crossCheck(B, w, h, cx, cy, dx, dy, maxRun) {
    // 중심에서 양쪽으로 B W B 를 세어 5칸 비율을 본다. 반환: [중심 보정량, 전체 길이] 또는 null
    const at = (k) => { const x = Math.round(cx + dx * k), y = Math.round(cy + dy * k); return x < 0 || y < 0 || x >= w || y >= h ? -1 : B[y * w + x]; };
    const c = [0, 0, 0, 0, 0];
    let k = 0;
    while (at(k) === 1) { c[2] += 1; k -= 1; }
    while (at(k) === 0 && c[1] <= maxRun) { c[1] += 1; k -= 1; }
    while (at(k) === 1 && c[0] <= maxRun) { c[0] += 1; k -= 1; }
    k = 1;
    while (at(k) === 1) { c[2] += 1; k += 1; }
    while (at(k) === 0 && c[3] <= maxRun) { c[3] += 1; k += 1; }
    while (at(k) === 1 && c[4] <= maxRun) { c[4] += 1; k += 1; }
    if (!ratioOk(c, true)) return null;
    // 가운데 검정 칸의 중심
    let a = 0; while (at(a - 1) === 1) a -= 1;
    let z = 0; while (at(z + 1) === 1) z += 1;
    return [(a + z) / 2, c.reduce((s, v) => s + v, 0)];
  }
  function findFinders(B, w, h) {
    const found = [];
    const step = Math.max(1, Math.floor(h / 400));
    for (let y = 0; y < h; y += step) {
      const c = [0, 0, 0, 0, 0];
      let st = 0;
      for (let x = 0; x <= w; x += 1) {
        const v = x < w ? B[y * w + x] : 0;
        if (st === 0 && !c[0] && !v) continue;   // 줄 앞쪽 흰 칸은 건너뛴다
        if (v === 1) {
          if (st & 1) st += 1;
          c[st] += 1;
        } else if (!(st & 1)) {
          if (st === 4) {
            if (ratioOk(c, true)) {
              const tot = c.reduce((s, q) => s + q, 0);
              let cx = x - c[4] - c[3] - c[2] / 2;
              const vy = crossCheck(B, w, h, cx, y, 0, 1, tot);
              if (vy && Math.abs(vy[1] - tot) < tot * 0.5) {
                const cy = y + vy[0];
                const hx = crossCheck(B, w, h, cx, cy, 1, 0, tot);
                if (hx) {
                  cx += hx[0];
                  const size = (tot + vy[1] + hx[1]) / 21;
                  const same = found.find((f) => Math.abs(f.x - cx) < f.size * 3 && Math.abs(f.y - cy) < f.size * 3 && Math.abs(f.size - size) < f.size);
                  if (same) { const n = same.n; same.x = (same.x * n + cx) / (n + 1); same.y = (same.y * n + cy) / (n + 1); same.size = (same.size * n + size) / (n + 1); same.n += 1; }
                  else found.push({ x: cx, y: cy, size, n: 1 });
                }
              }
            }
            c[0] = c[2]; c[1] = c[3]; c[2] = c[4]; c[3] = 1; c[4] = 0; st = 3;
          } else { st += 1; c[st] += 1; }
        } else c[st] += 1;
      }
    }
    return found;
  }
  function pickThree(list) {
    // 진짜 찾기 무늬는 여러 줄에서 잡힌다(n 이 크다). 글자·데이터 칸에서 우연히 잡힌 것은 n 이 작다.
    const maxN = Math.max(1, ...list.map((f) => f.n));
    const strong = list.filter((f) => f.n >= Math.max(2, maxN * 0.3)).sort((a, b) => b.n - a.n).slice(0, 10);
    const top = list.filter((f) => f.n >= 2).sort((a, b) => b.n - a.n).slice(0, 10);
    const cand = strong.length >= 3 ? strong : top.length >= 3 ? top : list.slice().sort((a, b) => b.n - a.n).slice(0, 10);
    const d = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
    let best = null, bs = 1e9;
    for (let i = 0; i < cand.length; i += 1) for (let j = i + 1; j < cand.length; j += 1) for (let k = j + 1; k < cand.length; k += 1) {
      const t = [cand[i], cand[j], cand[k]];
      const ms = t.map((f) => f.size), mm = (ms[0] + ms[1] + ms[2]) / 3;
      if (Math.max(...ms) > Math.min(...ms) * 1.6) continue;
      const s = [d(t[1], t[2]), d(t[0], t[2]), d(t[0], t[1])];
      const hi = s.indexOf(Math.max(...s)), [a, b] = s.filter((_, q) => q !== hi);
      if (Math.min(a, b) < mm * 10) continue;
      const score = Math.abs(a - b) / Math.max(a, b) + Math.abs(s[hi] - Math.hypot(a, b)) / s[hi] + (Math.max(...ms) - Math.min(...ms)) / mm * 0.3 + 0.15 * (1 - Math.min(t[0].n, t[1].n, t[2].n) / maxN);
      if (score < bs) { bs = score; best = { tl: t[hi], o: t.filter((_, q) => q !== hi) }; }
    }
    if (!best || bs > 0.5) return null;
    const [p, q] = best.o, tl = best.tl;
    const cross = (p.x - tl.x) * (q.y - tl.y) - (p.y - tl.y) * (q.x - tl.x);
    return cross > 0 ? { tl, tr: p, bl: q } : { tl, tr: q, bl: p };
  }
  // 정렬 무늬(오른쪽 아래 작은 네모): 예상 위치 주변 후보를 가까운 순으로 최대 3개
  function findAlign(B, w, h, ex, ey, m) {
    const R = Math.round(m * 6), found = [];
    for (let y = Math.max(1, Math.round(ey - R)); y < Math.min(h - 1, ey + R); y += 1) {
      for (let x = Math.max(1, Math.round(ex - R)); x < Math.min(w - 1, ex + R); x += 1) {
        if (B[y * w + x] !== 1 || B[y * w + x - 1] !== 0) continue;
        let z = x; while (z < w && B[y * w + z] === 1) z += 1;
        const run = z - x;
        if (Math.abs(run - m) > m * 0.6) continue;
        const cx = (x + z - 1) / 2;
        let u = y; while (u > 0 && B[(u - 1) * w + Math.round(cx)] === 1) u -= 1;
        let v = y; while (v < h - 1 && B[(v + 1) * w + Math.round(cx)] === 1) v += 1;
        if (Math.abs(v - u + 1 - m) > m * 0.6) continue;
        const cy = (u + v) / 2;
        // 5×5 무늬 확인: 안쪽 둘레(8칸)는 흰색, 바깥 둘레(16칸)는 검정. 한두 칸 어긋남은 봐준다
        const px = (a, b) => { const xx = Math.round(cx + a * m), yy = Math.round(cy + b * m); return xx >= 0 && yy >= 0 && xx < w && yy < h ? B[yy * w + xx] : -1; };
        let miss = 0;
        for (let b = -2; b <= 2; b += 1) for (let a = -2; a <= 2; a += 1) {
          if (!a && !b) continue;
          const want = Math.max(Math.abs(a), Math.abs(b)) === 1 ? 0 : 1;
          if (px(a, b) !== want) miss += 1;
        }
        if (miss > 2) continue;
        const dd = Math.hypot(cx - ex, cy - ey);
        if (!found.some((f) => Math.hypot(f.x - cx, f.y - cy) < m)) found.push({ x: cx, y: cy, d: dd + miss * m });
      }
    }
    return found.sort((a, b) => a.d - b.d).slice(0, 3);
  }
  // 네 점 대응으로 원근 변환(호모그래피)
  function homography(src, dst) {
    const A = [], bv = [];
    for (let i = 0; i < 4; i += 1) {
      const [u, v] = src[i], [x, y] = dst[i];
      A.push([u, v, 1, 0, 0, 0, -u * x, -v * x]); bv.push(x);
      A.push([0, 0, 0, u, v, 1, -u * y, -v * y]); bv.push(y);
    }
    for (let c = 0; c < 8; c += 1) {
      let p = c; for (let r = c + 1; r < 8; r += 1) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
      if (Math.abs(A[p][c]) < 1e-9) return null;
      [A[c], A[p]] = [A[p], A[c]]; [bv[c], bv[p]] = [bv[p], bv[c]];
      for (let r = 0; r < 8; r += 1) if (r !== c) { const f = A[r][c] / A[c][c]; for (let k = c; k < 8; k += 1) A[r][k] -= f * A[c][k]; bv[r] -= f * bv[c]; }
    }
    const H = bv.map((v, i) => v / A[i][i]);
    return (u, v) => { const z = H[6] * u + H[7] * v + 1; return [(H[0] * u + H[1] * v + H[2]) / z, (H[3] * u + H[4] * v + H[5]) / z]; };
  }
  function decodeBinary(B, w, h) {
    const f = pickThree(findFinders(B, w, h));
    if (!f) return null;
    const { tl, tr, bl } = f, m = (tl.size + tr.size + bl.size) / 3;
    const est = Math.round((Math.hypot(tr.x - tl.x, tr.y - tl.y) + Math.hypot(bl.x - tl.x, bl.y - tl.y)) / 2 / m) + 7;
    const dims = [];
    const base = est - ((est - 17) % 4 + 4) % 4 + (((est - 17) % 4 + 4) % 4 >= 2 ? 4 : 0);
    for (const dd of [0, -4, 4]) { const dm = base + dd; if (dm >= 21 && dm <= 57) dims.push(dm); }
    for (const dim of dims) {
      const brx = tr.x - tl.x + bl.x, bry = tr.y - tl.y + bl.y;
      const src = [[3.5, 3.5], [dim - 3.5, 3.5], [3.5, dim - 3.5]], dst = [[tl.x, tl.y], [tr.x, tr.y], [bl.x, bl.y]];
      const tries = [];
      if (dim > 21) {
        const k = 1 - 3 / (dim - 7);
        for (const al of findAlign(B, w, h, tl.x + k * (brx - tl.x), tl.y + k * (bry - tl.y), m)) tries.push([[dim - 6.5, dim - 6.5], [al.x, al.y]]);
      }
      tries.push([[dim - 3.5, dim - 3.5], [brx, bry]]);
      // 정렬 무늬가 없거나 못 찾으면(기울어진 작은 QR) 오른쪽 아래 모서리 추정을 조금씩 옮겨 본다
      if (tries.length === 1) for (const oy of [-1.5, 0, 1.5]) for (const ox of [-1.5, 0, 1.5]) if (ox || oy) tries.push([[dim - 3.5, dim - 3.5], [brx + ox * m, bry + oy * m]]);
      for (const [s4, d4] of tries) {
        const map = homography(src.concat([s4]), dst.concat([d4]));
        if (!map) continue;
        const get = (x, y) => { const [px, py] = map(x + 0.5, y + 0.5); const xi = Math.round(px), yi = Math.round(py); return xi < 0 || yi < 0 || xi >= w || yi >= h ? 0 : B[yi * w + xi]; };
        const text = decodeGrid(get, dim);
        if (text) return text;
      }
    }
    return null;
  }
  function decodeImage(src, maxSide) {
    const sw = src.videoWidth || src.naturalWidth || src.width, sh = src.videoHeight || src.naturalHeight || src.height;
    if (!sw || !sh) return null;
    const k = Math.min(1, (maxSide || 1200) / Math.max(sw, sh));
    const w = Math.max(1, Math.round(sw * k)), h = Math.max(1, Math.round(sh * k));
    const cv = document.createElement("canvas"); cv.width = w; cv.height = h;
    const ctx = cv.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(src, 0, 0, w, h);
    const px = ctx.getImageData(0, 0, w, h).data, gray = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i += 1) gray[i] = (px[i * 4] * 77 + px[i * 4 + 1] * 150 + px[i * 4 + 2] * 29) >> 8;
    const B = binarize(gray, w, h);
    let text = decodeBinary(B, w, h);
    if (text == null) { for (let i = 0; i < B.length; i += 1) B[i] ^= 1; text = decodeBinary(B, w, h); }   // 밝은 무늬·어두운 바탕
    return text;
  }

  /* ---------- 공개 함수 ---------- */
  let native;   // undefined: 아직 모름, null: 없음
  async function nativeDetector() {
    if (native !== undefined) return native;
    native = null;
    try {
      if ("BarcodeDetector" in window) {
        const f = window.BarcodeDetector.getSupportedFormats ? await window.BarcodeDetector.getSupportedFormats() : [];
        if (f.includes("qr_code")) native = new window.BarcodeDetector({ formats: ["qr_code"] });
      }
    } catch (_) { native = null; }
    return native;
  }
  // src: img·canvas·video. 반환: 글자 또는 ""
  async function read(src, maxSide) {
    const det = await nativeDetector();
    if (det) { try { const r = await det.detect(src); if (r && r[0] && r[0].rawValue) return r[0].rawValue; } catch (_) { /* 아래 해독기로 */ } }
    try { return decodeImage(src, maxSide) || ""; } catch (_) { return ""; }
  }
  const gtinOk = (s) => {
    if (!/^\d{8}$|^\d{12,14}$/.test(s)) return false;
    const d = s.split("").map(Number), chk = d.pop();
    let sum = 0; d.reverse().forEach((v, i) => { sum += v * (i % 2 ? 1 : 3); });
    return (10 - (sum % 10)) % 10 === chk;
  };
  // QR 글 → { gtin } / { url } / { text }
  function parse(text) {
    const s = String(text || "").trim();
    if (!s) return null;
    // GS1 디지털 링크(…/01/08801234567890…) · GS1 요소 문자열((01)0880…) · 바코드 숫자만
    const m = s.match(/\/01\/(\d{8,14})(?:[/?#]|$)/) || s.match(/^\(01\)(\d{14})/) || s.match(/^\x1d?01(\d{14})/) || s.match(/^(\d{8}|\d{12,14})$/);
    if (m && gtinOk(m[1])) {
      const g = m[1];
      return { gtin: g.length === 14 && g[0] === "0" ? g.slice(1) : g, raw: s };   // GTIN-14 앞의 0 → EAN-13
    }
    if (/^https?:\/\/[^\s]+$/i.test(s)) return { url: s, raw: s };
    if (/^www\.[^\s]+$/i.test(s)) return { url: `https://${s}`, raw: s };
    return { text: s.slice(0, 300), raw: s };
  }

  window.RamenQR = { read, parse, decodeImage, _decodeGrid: decodeGrid, _rs: rsCorrect };
})();
