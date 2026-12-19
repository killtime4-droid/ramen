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

  window.RamenThumbs = { put, get, remove, all, placeholder, canvasThumb, make };
})();
