// Test patterns, generated in code. They are what the tests measure against
// (bandwidth, identity, crawl), so they draw exact pixel values: the stripes
// and ramps write ImageData directly, without anti-aliasing.

import { party, street } from "./scenes.js";

const TAU = Math.PI * 2;
export const PATTERN_W = 640, PATTERN_H = 480;

// 75% bars, in signal order.
const BARS = [[191, 191, 191], [191, 191, 0], [0, 191, 191], [0, 191, 0], [191, 0, 191], [191, 0, 0], [0, 0, 191]];

function canvas(w, h) {
  const c = typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(w, h) : Object.assign(document.createElement("canvas"), { width: w, height: h });
  return c;
}

function bars(c, w, h) {
  const x = c.getContext("2d");
  const bw = w / 7;
  BARS.forEach(([r, g, b], i) => { x.fillStyle = `rgb(${r},${g},${b})`; x.fillRect(Math.round(i * bw), 0, Math.round((i + 1) * bw) - Math.round(i * bw), Math.round(h * 0.67)); });
  const rev = [[0, 0, 191], [16, 16, 16], [191, 0, 191], [16, 16, 16], [0, 191, 191], [16, 16, 16], [191, 191, 191]];
  rev.forEach(([r, g, b], i) => { x.fillStyle = `rgb(${r},${g},${b})`; x.fillRect(Math.round(i * bw), Math.round(h * 0.67), Math.round((i + 1) * bw) - Math.round(i * bw), Math.round(h * 0.08)); });
  const y0 = Math.round(h * 0.75), bh = h - y0;
  const bottom = [[0, 33, 76, 1.25], [255, 255, 255, 1.25], [50, 0, 106, 1.25], [16, 16, 16, 1.25], [7, 7, 7, 0.33], [16, 16, 16, 0.34], [26, 26, 26, 0.33], [16, 16, 16, 1]];
  let px = 0; const unit = w / 7;
  for (const [r, g, b, u] of bottom) {
    const pw = Math.round(px + u * unit) - Math.round(px);
    x.fillStyle = `rgb(${r},${g},${b})`; x.fillRect(Math.round(px), y0, pw, bh); px += u * unit;
  }
}

// Bursts of stripes at rising frequency, in cycles per picture width. The
// active NTSC line lasts ~52.6 µs, so 52.6 cycles across the picture is
// 1 MHz. The groups sit at 0.5, 1, 2, 3, 3.58 (the subcarrier) and 4.2 MHz.
export const ACTIVE_LINE_US = 52.6;
export const MULTIBURST_MHZ = [0.5, 1, 2, 3, 3.58, 4.2];
export const MULTIBURST_CYCLES = MULTIBURST_MHZ.map((m) => m * ACTIVE_LINE_US);
function multiburst(c, w, h) {
  const x = c.getContext("2d"), img = x.createImageData(w, h), d = img.data;
  const groups = MULTIBURST_CYCLES.length, gw = w / (groups + 1);
  for (let px = 0; px < w; px++) {
    const g = Math.floor(px / gw) - 1;
    let v;
    if (g < 0) v = px < gw / 2 ? 235 : 16; // white and black reference
    else { const f = MULTIBURST_CYCLES[g] / w; v = Math.round(125.5 + 109.5 * Math.sin(TAU * f * px)); }
    for (let py = 0; py < h; py++) { const i = (py * w + px) * 4; d[i] = d[i + 1] = d[i + 2] = v; d[i + 3] = 255; }
  }
  x.putImageData(img, 0, 0);
}

function zoneplate(c, w, h) {
  const x = c.getContext("2d"), img = x.createImageData(w, h), d = img.data;
  const k = Math.PI / Math.max(w, h);
  for (let py = 0; py < h; py++) for (let px = 0; px < w; px++) {
    const dx = px - w / 2, dy = py - h / 2;
    const v = Math.round(127.5 + 127.5 * Math.cos(k * (dx * dx + dy * dy)));
    const i = (py * w + px) * 4; d[i] = d[i + 1] = d[i + 2] = v; d[i + 3] = 255;
  }
  x.putImageData(img, 0, 0);
}

function ramp(c, w, h) {
  const x = c.getContext("2d"), img = x.createImageData(w, h), d = img.data;
  const rows = [[1, 1, 1], [1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (let py = 0; py < h; py++) {
    const [r, g, b] = rows[Math.min(3, Math.floor(py / (h / 4)))];
    for (let px = 0; px < w; px++) {
      const v = Math.round(px * 255 / (w - 1)), i = (py * w + px) * 4;
      d[i] = v * r; d[i + 1] = v * g; d[i + 2] = v * b; d[i + 3] = 255;
    }
  }
  x.putImageData(img, 0, 0);
}

function grid(c, w, h) {
  const x = c.getContext("2d"), img = x.createImageData(w, h), d = img.data;
  for (let py = 0; py < h; py++) for (let px = 0; px < w; px++) {
    const on = px % 32 === 0 || py % 32 === 0 || (px % 32 === 16 && py % 32 === 16);
    const i = (py * w + px) * 4; d[i] = d[i + 1] = d[i + 2] = on ? 235 : 16; d[i + 3] = 255;
  }
  x.putImageData(img, 0, 0);
}

// Our own test card: bars, a name band, grey steps, a burst and two colour
// fields inside a circle on a grid.
function card(c, w, h) {
  const x = c.getContext("2d");
  x.fillStyle = "#6d6d6d"; x.fillRect(0, 0, w, h);
  x.fillStyle = "#e6e6e6";
  const g = h / 9;
  for (let gx = (w % g) / 2; gx < w; gx += g) x.fillRect(Math.round(gx), 0, 1, h);
  for (let gy = (h % g) / 2; gy < h; gy += g) x.fillRect(0, Math.round(gy), w, 1);
  const cx = w / 2, cy = h / 2, R = h * 0.44, top = cy - R;
  x.save(); x.beginPath(); x.arc(cx, cy, R, 0, TAU); x.clip();
  x.fillStyle = "#111"; x.fillRect(0, 0, w, h);
  const bw = 2 * R / 7;
  BARS.forEach(([r, gg, b], i) => { x.fillStyle = `rgb(${r},${gg},${b})`; x.fillRect(cx - R + i * bw, top, bw + 1, R * 0.62); });
  x.fillStyle = "#000"; x.fillRect(cx - R, top + R * 0.62, 2 * R, R * 0.36);
  x.fillStyle = "#fff"; x.font = `700 ${Math.round(R * 0.26)}px "Archivo Narrow", Arial, sans-serif`;
  x.textAlign = "center"; x.textBaseline = "middle"; x.fillText("GEN · LOSS", cx, top + R * 0.81);
  const sy = top + R * 0.98, sh = R * 0.34;
  for (let i = 0; i < 6; i++) { const v = Math.round(i * 255 / 5); x.fillStyle = `rgb(${v},${v},${v})`; x.fillRect(cx - R + i * 2 * R / 6, sy, 2 * R / 6 + 1, sh); }
  const my = sy + sh, mh = R * 0.34, gw = 2 * R / 5, per = [10, 7, 5, 3, 2];
  for (let gi = 0; gi < 5; gi++) for (let px = 0; px < gw; px++) {
    x.fillStyle = Math.floor(px / (per[gi] / 2)) % 2 ? "#f0f0f0" : "#101010";
    x.fillRect(Math.floor(cx - R + gi * gw + px), my, 1, mh);
  }
  x.fillStyle = "#d2401c"; x.fillRect(cx - R, my + mh, R, R);
  x.fillStyle = "#1c3fd2"; x.fillRect(cx, my + mh, R, R);
  x.restore();
  x.strokeStyle = "#fff"; x.lineWidth = 4; x.beginPath(); x.arc(cx, cy, R, 0, TAU); x.stroke();
}

// A pixel-art sprite on a dark ground: what a console sent to a TV. Bright,
// hard edges on black are where the tube shows most. Our own character: a
// little cassette with eyes, its reels below.
export const SPRITE = [
  "..oooooooooooo..",
  ".oooooooooooooo.",
  ".occcccccccccco.",
  ".oc.ww....ww.co.",
  ".oc.wk....wk.co.",
  ".oc....kk....co.",
  ".occcccccccccco.",
  ".oooooooooooooo.",
  ".oo..ww..ww..oo.",
  ".oo..ww..ww..oo.",
  ".oooooooooooooo.",
  "..oooooooooooo..",
];
const SPRITE_INK = { o: "#ff7a1a", c: "#f6efdc", w: "#ffffff", k: "#101010" };

function sprite(c, w, h) {
  const x = c.getContext("2d");
  x.fillStyle = "#0a0b1a"; x.fillRect(0, 0, w, h);
  const star = (sx, sy, col) => { x.fillStyle = col; x.fillRect(sx, sy, 4, 4); };
  for (let i = 0; i < 40; i++) star((i * 157) % w & ~3, (i * 89 + 23) % Math.round(h * 0.6) & ~3, i % 5 ? "#5a5f8a" : "#ffffff");
  const put = (ox, oy, px) => {
    SPRITE.forEach((row, ry) => [...row].forEach((ch, rx) => {
      if (SPRITE_INK[ch]) { x.fillStyle = SPRITE_INK[ch]; x.fillRect(ox + rx * px, oy + ry * px, px, px); }
    }));
  };
  put(Math.round(w / 2 - 64), Math.round(h * 0.3), 8);
  put(Math.round(w * 0.12), Math.round(h * 0.62), 4);
  put(Math.round(w * 0.76), Math.round(h * 0.6), 4);
  x.fillStyle = "#2e7d32"; x.fillRect(0, Math.round(h * 0.82), w, h);
  x.fillStyle = "#56c25a"; x.fillRect(0, Math.round(h * 0.82), w, 8);
  for (let gx = 0; gx < w; gx += 32) { x.fillStyle = "#1b4d1e"; x.fillRect(gx, Math.round(h * 0.82) + 16, 16, 8); }
  x.fillStyle = "#ffffff"; x.font = `700 ${Math.round(h / 20)}px "IBM Plex Mono", monospace`;
  x.textAlign = "left"; x.textBaseline = "top"; x.fillText("1UP 004270", Math.round(w * 0.05), Math.round(h * 0.05));
  x.fillStyle = "#ffd23a"; x.textAlign = "right"; x.fillText("HI 010000", Math.round(w * 0.95), Math.round(h * 0.05));
}

export const PATTERNS = {
  party: { label: "Party", draw: party },
  street: { label: "Night street", draw: street },
  card: { label: "Test card", draw: card },
  sprite: { label: "Sprite", draw: sprite },
  bars: { label: "Colour bars", draw: bars },
  multiburst: { label: "Multiburst", draw: multiburst },
  zoneplate: { label: "Zone plate", draw: zoneplate },
  ramp: { label: "Ramps", draw: ramp },
  grid: { label: "Grid", draw: grid },
};

export function drawPattern(name, w = PATTERN_W, h = PATTERN_H) {
  const p = PATTERNS[name];
  if (!p) throw new Error(`unknown pattern ${name}`);
  const c = canvas(w, h);
  p.draw(c, w, h);
  return c;
}
