// A GIF encoder. Pure: runs in a worker, in Node, anywhere.
// One palette for the whole clip (median cut), so colours do not flicker from
// frame to frame; ordered or error-diffusion dither; pixels that did not
// change since the last frame are left transparent, which is most of the
// saving a GIF can get.

// ---- scale: box average in linear light (so scanlines keep their brightness) ----
const TO_LIN = Float32Array.from({ length: 256 }, (_, i) => (i / 255) ** 2.2);
const TO_GAMMA = Uint8ClampedArray.from({ length: 4097 }, (_, i) => Math.round(255 * (i / 4096) ** (1 / 2.2)));

export function gifSize(w, h, width) {
  if (!(width > 0) || width >= w) return { w, h };
  return { w: Math.round(width), h: Math.max(1, Math.round(h * width / w)) };
}

export function boxScale(src, w, h, W, H) {
  if (w === W && h === H) return src;
  // horizontal then vertical, with fractional edges
  const spans = (n, N) => Array.from({ length: N }, (_, i) => {
    const a = i * n / N, b = (i + 1) * n / N, s = [];
    for (let k = Math.floor(a); k < Math.min(n, Math.ceil(b - 1e-9)); k++) s.push([k, Math.min(b, k + 1) - Math.max(a, k)]);
    const sum = s.reduce((t, x) => t + x[1], 0);
    return s.map(([k, wgt]) => [k, wgt / sum]);
  });
  const sx = spans(w, W), sy = spans(h, H);
  const mid = new Float32Array(W * h * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < W; x++) {
    let r = 0, g = 0, b = 0;
    for (const [k, q] of sx[x]) { const i = (y * w + k) * 4; r += TO_LIN[src[i]] * q; g += TO_LIN[src[i + 1]] * q; b += TO_LIN[src[i + 2]] * q; }
    const o = (y * W + x) * 3; mid[o] = r; mid[o + 1] = g; mid[o + 2] = b;
  }
  const out = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let r = 0, g = 0, b = 0;
    for (const [k, q] of sy[y]) { const i = (k * W + x) * 3; r += mid[i] * q; g += mid[i + 1] * q; b += mid[i + 2] * q; }
    const o = (y * W + x) * 4;
    out[o] = TO_GAMMA[Math.round(r * 4096)]; out[o + 1] = TO_GAMMA[Math.round(g * 4096)]; out[o + 2] = TO_GAMMA[Math.round(b * 4096)]; out[o + 3] = 255;
  }
  return out;
}

// ---- palette ----
// Up to `max` colours for a set of RGBA frames. A clip with that few colours
// keeps them exactly.
export function buildPalette(frames, max = 255) {
  const exact = new Set(), n = new Float64Array(32768), sum = new Float64Array(32768 * 3);
  for (const f of frames) for (let i = 0; i < f.length; i += 4) {
    const r = f[i], g = f[i + 1], b = f[i + 2];
    if (exact.size <= max) exact.add((r << 16) | (g << 8) | b);
    const k = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
    n[k]++; sum[k * 3] += r; sum[k * 3 + 1] += g; sum[k * 3 + 2] += b;
  }
  if (exact.size <= max) return { exact: true, colors: [...exact].map((c) => [c >> 16, (c >> 8) & 255, c & 255]) };

  const pts = [];
  for (let k = 0; k < 32768; k++) if (n[k]) pts.push({ n: n[k], c: [sum[k * 3] / n[k], sum[k * 3 + 1] / n[k], sum[k * 3 + 2] / n[k]] });
  const W = [0.55, 0.75, 0.4]; // the eye's rough sensitivity, for choosing the axis
  const box = (p) => {
    let best = -1, axis = 0;
    const count = p.reduce((s, q) => s + q.n, 0);
    for (let a = 0; a < 3; a++) {
      const mean = p.reduce((s, q) => s + q.c[a] * q.n, 0) / count;
      const v = p.reduce((s, q) => s + (q.c[a] - mean) ** 2 * q.n, 0) * W[a];
      if (v > best) { best = v; axis = a; }
    }
    return { p, count, axis, err: p.length > 1 ? best : 0 };
  };
  const boxes = [box(pts)];
  while (boxes.length < max) {
    let bi = 0; for (let i = 1; i < boxes.length; i++) if (boxes[i].err > boxes[bi].err) bi = i;
    const b = boxes[bi]; if (b.err <= 0) break;
    b.p.sort((x, y) => x.c[b.axis] - y.c[b.axis]);
    let acc = 0, cut = 1;
    for (let i = 0; i < b.p.length - 1; i++) { acc += b.p[i].n; cut = i + 1; if (acc >= b.count / 2) break; }
    boxes.splice(bi, 1, box(b.p.slice(0, cut)), box(b.p.slice(cut)));
  }
  return { exact: false, colors: boxes.map((b) => [0, 1, 2].map((a) => Math.round(b.p.reduce((s, q) => s + q.c[a] * q.n, 0) / b.count))) };
}

function nearestTable(colors) {
  const lut = new Int16Array(262144).fill(-1); // 6 bits a channel, filled on demand
  return (r, g, b) => {
    const k = ((r >> 2) << 12) | ((g >> 2) << 6) | (b >> 2);
    if (lut[k] >= 0) return lut[k];
    const R = (r & 252) + 2, G = (g & 252) + 2, B = (b & 252) + 2;
    let best = 0, bd = Infinity;
    for (let i = 0; i < colors.length; i++) {
      const c = colors[i], d = 0.3 * (c[0] - R) ** 2 + 0.59 * (c[1] - G) ** 2 + 0.11 * (c[2] - B) ** 2;
      if (d < bd) { bd = d; best = i; }
    }
    return (lut[k] = best);
  };
}

const BAYER = (() => { let m = [[0]]; while (m.length < 8) { const n = m.length; m = Array.from({ length: 2 * n }, (_, y) => Array.from({ length: 2 * n }, (_, x) => 4 * m[y % n][x % n] + [[0, 2], [3, 1]][y < n ? 0 : 1][x < n ? 0 : 1])); } return m.flat().map((v) => (v + 0.5) / 64 - 0.5); })();
const clamp = (v) => (v < 0 ? 0 : v > 255 ? 255 : v);

// RGBA → palette indices. dither: "ordered" | "diffusion" | "none"
export function quantize(rgba, w, h, palette, dither, nearest = nearestTable(palette.colors)) {
  const out = new Uint8Array(w * h);
  if (palette.exact) {
    const map = new Map(palette.colors.map((c, i) => [(c[0] << 16) | (c[1] << 8) | c[2], i]));
    for (let i = 0, j = 0; j < out.length; i += 4, j++) out[j] = map.get((rgba[i] << 16) | (rgba[i + 1] << 8) | rgba[i + 2]);
    return out;
  }
  if (dither === "diffusion") {
    let row = new Float32Array((w + 2) * 3), next = new Float32Array((w + 2) * 3);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4, e = (x + 1) * 3;
        const r = clamp(rgba[i] + row[e]), g = clamp(rgba[i + 1] + row[e + 1]), b = clamp(rgba[i + 2] + row[e + 2]);
        const k = nearest(r | 0, g | 0, b | 0), c = palette.colors[k]; out[y * w + x] = k;
        const d = [r - c[0], g - c[1], b - c[2]];
        for (let a = 0; a < 3; a++) { row[e + 3 + a] += d[a] * 7 / 16; next[e - 3 + a] += d[a] * 3 / 16; next[e + a] += d[a] * 5 / 16; next[e + 3 + a] += d[a] / 16; }
      }
      [row, next] = [next, row]; next.fill(0);
    }
    return out;
  }
  const amp = dither === "ordered" ? 24 : 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4, t = BAYER[(y & 7) * 8 + (x & 7)] * amp;
    out[y * w + x] = nearest(clamp(rgba[i] + t) | 0, clamp(rgba[i + 1] + t) | 0, clamp(rgba[i + 2] + t) | 0);
  }
  return out;
}

// ---- container ----
class Bytes {
  constructor() { this.b = new Uint8Array(1 << 16); this.n = 0; }
  need(k) { if (this.n + k > this.b.length) { const b = new Uint8Array(Math.max(this.b.length * 2, this.n + k)); b.set(this.b); this.b = b; } }
  u8(...v) { this.need(v.length); for (const x of v) this.b[this.n++] = x; }
  u16(v) { this.u8(v & 255, (v >> 8) & 255); }
  str(s) { for (const c of s) this.u8(c.charCodeAt(0)); }
  done() { return this.b.slice(0, this.n); }
}

const dict = new Int32Array(4096 * 256);
function lzw(out, idx, minBits) {
  out.u8(minBits);
  const clear = 1 << minBits, eoi = clear + 1;
  let bits = minBits + 1, next = eoi + 1, acc = 0, nb = 0;
  const block = new Uint8Array(255); let bn = 0;
  const flush = () => { if (bn) { out.u8(bn); out.need(bn); out.b.set(block.subarray(0, bn), out.n); out.n += bn; bn = 0; } };
  const emit = (code) => { acc |= code << nb; nb += bits; while (nb >= 8) { block[bn++] = acc & 255; if (bn === 255) flush(); acc >>>= 8; nb -= 8; } };
  dict.fill(0); emit(clear);
  let prev = idx[0];
  for (let i = 1; i < idx.length; i++) {
    const c = idx[i], k = prev * 256 + c;
    if (dict[k]) { prev = dict[k]; continue; }
    emit(prev);
    if (next < 4096) { dict[k] = next++; if (next - 1 === 1 << bits && bits < 12) bits++; }
    else { emit(clear); dict.fill(0); bits = minBits + 1; next = eoi + 1; }
    prev = c;
  }
  emit(prev); emit(eoi);
  if (nb > 0) { block[bn++] = acc & 255; }
  flush(); out.u8(0);
}

// GIF time is in hundredths of a second: rounds the running total, so 30 fps
// becomes 3, 3, 4 and a clip never drifts.
export function gifDelays(n, fps) {
  return Array.from({ length: n }, (_, i) => Math.round((i + 1) * 100 / fps) - Math.round(i * 100 / fps));
}

// frames: RGBA arrays of w × h. loops: 0 = forever, else how many times it plays.
export function encodeGif(frames, w, h, { fps = 15, loops = 0, dither = "ordered", onProgress } = {}) {
  const pal = buildPalette(frames), nearest = nearestTable(pal.colors);
  const T = pal.colors.length; // the transparent index
  let bits = 1; while (1 << bits < T + 1) bits++;
  const size = 1 << bits, out = new Bytes(), delays = gifDelays(frames.length, fps);
  out.str("GIF89a"); out.u16(w); out.u16(h); out.u8(0x80 | ((bits - 1) << 4) | (bits - 1), 0, 0);
  for (let i = 0; i < size; i++) out.u8(...(pal.colors[i] ?? [0, 0, 0]));
  if (loops !== 1) { out.u8(0x21, 0xff, 11); out.str("NETSCAPE2.0"); out.u8(3, 1); out.u16(loops === 0 ? 0 : loops - 1); out.u8(0); }
  let last = null;
  frames.forEach((f, n) => {
    const idx = quantize(f, w, h, pal, dither, nearest);
    let coded = idx;
    if (last) { coded = new Uint8Array(idx.length); for (let i = 0; i < idx.length; i++) coded[i] = idx[i] === last[i] ? T : idx[i]; }
    out.u8(0x21, 0xf9, 4, (1 << 2) | (last ? 1 : 0)); out.u16(delays[n]); out.u8(T, 0);
    out.u8(0x2c); out.u16(0); out.u16(0); out.u16(w); out.u16(h); out.u8(0);
    lzw(out, coded, Math.max(2, bits));
    last = idx; onProgress?.((n + 1) / frames.length);
  });
  out.u8(0x3b);
  return { bytes: out.done(), colors: pal.colors.length, exact: pal.exact };
}
