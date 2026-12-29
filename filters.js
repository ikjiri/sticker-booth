// 사진 필터. 입력: 회색조 Float32Array(0=검정, 255=흰색) → 출력: 점(1=검정, 0=흰색)
// 새 필터를 만들려면 FILTERS 에 { id, name, run } 하나를 추가하면 됩니다.

const clamp = v => v < 0 ? 0 : v > 255 ? 255 : v;

function blur(g, w, h, r) {
  const pass = (src, n, m, a, b) => {
    const out = new Float32Array(src.length);
    for (let j = 0; j < m; j++) {
      let sum = 0;
      const at = i => src[j * b + Math.min(n - 1, Math.max(0, i)) * a];
      for (let i = -r; i <= r; i++) sum += at(i);
      for (let i = 0; i < n; i++) { out[j * b + i * a] = sum / (2 * r + 1); sum += at(i + r + 1) - at(i - r); }
    }
    return out;
  };
  return pass(pass(g, w, h, 1, w), h, w, w, 1);
}

function edges(g, w, h) {
  const out = new Float32Array(g.length);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    const gx = g[i - w + 1] + 2 * g[i + 1] + g[i + w + 1] - g[i - w - 1] - 2 * g[i - 1] - g[i + w - 1];
    const gy = g[i + w - 1] + 2 * g[i + w] + g[i + w + 1] - g[i - w - 1] - 2 * g[i - w] - g[i - w + 1];
    out[i] = Math.hypot(gx, gy);
  }
  return out;
}

const curve = (g, f) => g.map(v => clamp(f(v / 255) * 255));
const contrast = k => v => (v - 0.5) * k + 0.5;

// 자잘한 점으로 명암 표현
function floyd(g, w, h) {
  const a = Float32Array.from(g), out = new Uint8Array(g.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, black = a[i] < 128, e = a[i] - (black ? 0 : 255);
    out[i] = black ? 1 : 0;
    if (x + 1 < w) a[i + 1] += e * 7 / 16;
    if (y + 1 < h) { if (x) a[i + w - 1] += e * 3 / 16; a[i + w] += e * 5 / 16; if (x + 1 < w) a[i + w + 1] += e / 16; }
  }
  return out;
}

// 대비가 강한 점 처리
function atkinson(g, w, h) {
  const a = Float32Array.from(g), out = new Uint8Array(g.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, black = a[i] < 128, e = (a[i] - (black ? 0 : 255)) / 8;
    out[i] = black ? 1 : 0;
    if (x + 1 < w) a[i + 1] += e;
    if (x + 2 < w) a[i + 2] += e;
    if (y + 1 < h) { if (x) a[i + w - 1] += e; a[i + w] += e; if (x + 1 < w) a[i + w + 1] += e; }
    if (y + 2 < h) a[i + 2 * w] += e;
  }
  return out;
}

// 45도로 기울어진 망점
function halftone(g, w, h, cell) {
  const out = new Uint8Array(g.length), k = Math.PI * 2 / cell * Math.SQRT1_2;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const t = (Math.cos((x + y) * k) + Math.cos((x - y) * k)) / 4 + 0.5;
    out[y * w + x] = g[y * w + x] / 255 < 0.06 + t * 0.88 ? 1 : 0;
  }
  return out;
}

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

export const FILTERS = [
  { id: 'soft', name: '뽀샤시', run(g, w, h) {
    const b = blur(g, w, h, 3);
    return floyd(curve(g.map((v, i) => v * 0.45 + b[i] * 0.55), v => Math.pow(v, 0.62) * 1.06), w, h);
  } },
  { id: 'plain', name: '기본', run: (g, w, h) => floyd(curve(g, v => Math.pow(v, 0.82)), w, h) },
  { id: 'comic', name: '만화책', run(g, w, h) {
    const s = blur(g, w, h, 1), e = edges(s, w, h);
    const tone = s.map(v => v < 62 ? 0 : v < 125 ? 140 : v < 165 ? 205 : 255);
    const out = halftone(tone, w, h, 5);
    for (let i = 0; i < out.length; i++) if (e[i] > 120) out[i] = 1;
    return out;
  } },
  { id: 'news', name: '학교신문', run: (g, w, h) => halftone(curve(g, v => contrast(1.25)(Math.pow(v, 0.78))), w, h, 6) },
  { id: 'sketch', name: '미술시간', run(g, w, h) {
    const b = blur(blur(g.map(v => 255 - v), w, h, 5), w, h, 5);
    return floyd(g.map((v, i) => clamp(Math.pow(Math.min(1, v / Math.max(1, 255 - b[i])), 5) * 255)), w, h);
  } },
  { id: 'pixel', name: '컴퓨터실', run(g, w, h) {
    const n = 4, b = blur(g, w, h, 2), out = new Uint8Array(g.length);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const cx = Math.floor(x / n), cy = Math.floor(y / n);
      const v = b[Math.min(h - 1, cy * n + 2) * w + Math.min(w - 1, cx * n + 2)] / 255;
      out[y * w + x] = contrast(1.3)(Math.pow(v, 0.8)) < (BAYER[(cy % 4) * 4 + cx % 4] + 0.5) / 16 ? 1 : 0;
    }
    return out;
  } },
  { id: 'bold', name: '졸업앨범', run: (g, w, h) => atkinson(curve(g, v => contrast(1.35)(Math.pow(v, 0.8))), w, h) },
];

// 캔버스 → 회색조. 조명이 어둡거나 밝아도 비슷하게 나오도록 명암 범위를 자동으로 맞춘다.
export function toGray(canvas, brightness = 0) {
  const { width: w, height: h } = canvas;
  const d = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h).data;
  const g = new Float32Array(w * h), hist = new Uint32Array(256);
  for (let i = 0; i < g.length; i++) {
    g[i] = d[i * 4] * 0.3 + d[i * 4 + 1] * 0.59 + d[i * 4 + 2] * 0.11;
    hist[g[i] | 0]++;
  }
  let lo = 0, hi = 255, n = 0;
  while (lo < 90 && (n += hist[lo]) < g.length * 0.015) lo++;
  n = 0;
  while (hi > 150 && (n += hist[hi]) < g.length * 0.015) hi--;
  const k = 255 / (hi - lo);
  for (let i = 0; i < g.length; i++) g[i] = clamp((g[i] - lo) * k + brightness);
  return g;
}

export function applyFilter(canvas, id, brightness) {
  const f = FILTERS.find(x => x.id === id) || FILTERS[0];
  return f.run(toGray(canvas, brightness), canvas.width, canvas.height);
}

export function dotsToImage(bits, w, h) {
  const im = new ImageData(w, h);
  const px = new Uint32Array(im.data.buffer);
  for (let i = 0; i < bits.length; i++) px[i] = bits[i] ? 0xff141414 : 0xffffffff;
  return im;
}
