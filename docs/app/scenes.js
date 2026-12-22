// Two pictures of our own to run through the gear, drawn in code: a birthday
// party on a camcorder (saturated reds, candles, a chequered cloth) and a
// street at night (lamps, wet road, deep darks). Test patterns measure; these
// show what the gear does to a picture.

const TAU = Math.PI * 2;
const rnd = (i) => { const s = Math.sin(i * 127.1 + 11.7) * 43758.5453; return s - Math.floor(s); };

function oval(x, cx, cy, rx, ry, fill, rot = 0) { x.fillStyle = fill; x.beginPath(); x.ellipse(cx, cy, rx, ry, rot, 0, TAU); x.fill(); }
function poly(x, pts, fill) { x.fillStyle = fill; x.beginPath(); pts.forEach(([a, b], i) => (i ? x.lineTo(a, b) : x.moveTo(a, b))); x.closePath(); x.fill(); }
function glow(x, cx, cy, r, color, alpha = 1) {
  const g = x.createRadialGradient(cx, cy, 0, cx, cy, r);
  g.addColorStop(0, color); g.addColorStop(1, "rgba(0,0,0,0)");
  x.save(); x.globalCompositeOperation = "lighter"; x.globalAlpha = alpha; x.fillStyle = g; x.fillRect(cx - r, cy - r, 2 * r, 2 * r); x.restore();
}
const lin = (x, x0, y0, x1, y1, ...stops) => { const g = x.createLinearGradient(x0, y0, x1, y1); stops.forEach((c, i) => g.addColorStop(i / (stops.length - 1), c)); return g; };

export function party(c, w, h) {
  const x = c.getContext("2d"); x.save(); x.scale(w / 640, h / 480);
  // wall with a striped paper
  x.fillStyle = lin(x, 0, 0, 640, 330, "#c9a36a", "#e0bd84", "#a97f4e"); x.fillRect(0, 0, 640, 480);
  x.fillStyle = "rgba(120,70,40,.16)"; for (let i = 0; i < 640; i += 26) x.fillRect(i, 0, 9, 330);
  // window, overexposed
  x.fillStyle = "#6d4527"; x.fillRect(36, 44, 172, 190);
  x.fillStyle = lin(x, 0, 52, 0, 226, "#ffffff", "#eaf6ff", "#cfe8c8"); x.fillRect(46, 54, 152, 170);
  x.save(); x.beginPath(); x.rect(46, 54, 152, 170); x.clip();
  oval(x, 88, 210, 52, 30, "#8fbf76"); oval(x, 168, 218, 46, 34, "#75ab62");
  x.restore();
  x.fillStyle = "#ffffff"; x.fillRect(46, 226, 152, 6);
  x.fillStyle = "#6d4527"; x.fillRect(118, 54, 8, 170); x.fillRect(46, 134, 152, 7);
  poly(x, [[24, 34], [92, 34], [66, 150], [30, 246]], "#b3342b"); poly(x, [[220, 34], [152, 34], [178, 150], [214, 246]], "#a32c25");
  glow(x, 122, 130, 210, "rgba(120,110,90,1)", 0.55);
  // bunting
  x.strokeStyle = "#f4ead2"; x.lineWidth = 2; x.beginPath(); x.moveTo(210, 18); x.quadraticCurveTo(420, 96, 650, 8); x.stroke();
  const flags = ["#d7263d", "#f2b91d", "#1f7ac4", "#2f9c56", "#e85d9a"];
  for (let i = 0; i < 11; i++) { const t = (i + 0.5) / 11, X = 210 * (1 - t) ** 2 + 840 * t * (1 - t) + 650 * t * t, Y = 18 * (1 - t) ** 2 + 192 * t * (1 - t) + 8 * t * t; poly(x, [[X - 15, Y], [X + 15, Y], [X, Y + 32]], flags[i % 5]); }
  // balloons
  for (const [bx, by, r, a, b] of [[548, 170, 44, "#ff5a4a", "#c40f1f"], [600, 236, 38, "#ffe066", "#e8a80c"], [492, 232, 36, "#5fb4ff", "#1351b4"]]) {
    x.strokeStyle = "rgba(255,255,255,.55)"; x.lineWidth = 1.5; x.beginPath(); x.moveTo(bx, by + r); x.quadraticCurveTo(bx - 14, 330, 556, 390); x.stroke();
    const g = x.createRadialGradient(bx - r * 0.35, by - r * 0.45, r * 0.1, bx, by, r * 1.25); g.addColorStop(0, a); g.addColorStop(1, b);
    oval(x, bx, by, r, r * 1.2, g); oval(x, bx - r * 0.36, by - r * 0.5, r * 0.15, r * 0.26, "rgba(255,255,255,.9)", 0.5);
    poly(x, [[bx - 5, by + r * 1.18 + 7], [bx + 5, by + r * 1.18 + 7], [bx, by + r * 1.18]], b);
  }
  // the guest of honour: a ginger cat in a paper hat
  oval(x, 332, 344, 84, 92, lin(x, 250, 260, 410, 400, "#e58a35", "#b85e1c"));
  poly(x, [[266, 226], [276, 154], [322, 196]], "#d97a2a"); poly(x, [[398, 226], [388, 154], [342, 196]], "#c96d22");
  poly(x, [[276, 214], [281, 174], [308, 198]], "#f2b3a0"); poly(x, [[388, 214], [383, 174], [356, 198]], "#f2b3a0");
  oval(x, 332, 240, 72, 60, lin(x, 262, 190, 402, 300, "#f09a42", "#cf7426"));
  x.strokeStyle = "#a9551a"; x.lineWidth = 6; x.lineCap = "round";
  for (const [a, b, d, e] of [[332, 186, 332, 206], [312, 190, 316, 207], [352, 190, 348, 207], [264, 236, 282, 240], [266, 254, 283, 254], [400, 236, 382, 240], [398, 254, 381, 254]]) { x.beginPath(); x.moveTo(a, b); x.lineTo(d, e); x.stroke(); }
  oval(x, 332, 268, 32, 23, "#fbe6cc");
  for (const ex of [304, 360]) { oval(x, ex, 236, 14, 15, "#f6f2cf"); oval(x, ex, 236, 11, 14, "#6fb04a"); oval(x, ex, 236, 4.5, 12, "#111"); oval(x, ex - 4, 230, 3.4, 3.4, "#fff"); }
  poly(x, [[325, 257], [339, 257], [332, 265]], "#d8606a");
  x.strokeStyle = "#7a3b18"; x.lineWidth = 2.5; x.beginPath(); x.moveTo(332, 265); x.quadraticCurveTo(330, 277, 319, 275); x.moveTo(332, 265); x.quadraticCurveTo(334, 277, 345, 275); x.stroke();
  x.strokeStyle = "#fff3dc"; x.lineWidth = 1.4; for (const s of [-1, 1]) for (const k of [-1, 0, 1]) { x.beginPath(); x.moveTo(332 + s * 30, 267 + k * 4); x.lineTo(332 + s * 88, 262 + k * 13); x.stroke(); }
  poly(x, [[300, 194], [364, 194], [336, 100]], "#1f7ac4"); poly(x, [[307, 172], [357, 172], [352, 157], [312, 157]], "#f2b91d"); poly(x, [[320, 141], [348, 141], [344, 127], [325, 127]], "#d7263d");
  oval(x, 336, 98, 10, 10, "#fff3dc");
  // table and chequered cloth
  x.save(); x.beginPath(); x.rect(0, 372, 640, 108); x.clip(); x.fillStyle = "#f3ead8"; x.fillRect(0, 372, 640, 108);
  for (let r = 0; r < 7; r++) for (let q = -16; q < 16; q++) {
    const y0 = 372 + r * r * 2.3 + r * 5, y1 = 372 + (r + 1) ** 2 * 2.3 + (r + 1) * 5, s0 = 26 + (y0 - 372) * 0.22, s1 = 26 + (y1 - 372) * 0.22;
    if ((r + q) & 1) poly(x, [[320 + q * s0, y0], [320 + (q + 1) * s0, y0], [320 + (q + 1) * s1, y1], [320 + q * s1, y1]], "#c22b35");
  }
  x.restore();
  // cake
  oval(x, 332, 436, 128, 22, "#d9d4c8"); oval(x, 332, 432, 122, 19, "#ffffff");
  x.fillStyle = lin(x, 236, 0, 428, 0, "#8a4a26", "#b06a38", "#6e3719"); x.fillRect(236, 366, 192, 62); oval(x, 332, 428, 96, 15, "#8a4a26");
  x.fillStyle = "#fff1dd"; x.fillRect(236, 392, 192, 8);
  oval(x, 332, 366, 96, 17, "#ff9fc2"); x.fillStyle = "#ff8ab5"; for (let i = 0; i < 9; i++) { const X = 247 + i * 21.3, L = 12 + rnd(i) * 16; x.beginPath(); x.roundRect(X - 10, 364, 20, L, 10); x.fill(); }
  oval(x, 332, 364, 88, 13, "#ffb9d3");
  for (let i = 0; i < 5; i++) {
    const X = 276 + i * 28, Y = 360 + (i % 2) * 6;
    x.fillStyle = ["#1f7ac4", "#f2b91d", "#2f9c56", "#d7263d", "#7a4fc0"][i]; x.fillRect(X - 3.5, Y - 40, 7, 40);
    x.fillStyle = "rgba(255,255,255,.7)"; for (let k = 0; k < 4; k++) x.fillRect(X - 3.5, Y - 38 + k * 10, 7, 3);
    glow(x, X, Y - 52, 44, "rgba(255,170,60,1)", 0.6); oval(x, X, Y - 51, 5, 11, "#ffb52e"); oval(x, X, Y - 48, 2.8, 7, "#ffffff");
  }
  // a present
  x.fillStyle = "#1c8f6b"; x.fillRect(58, 356, 104, 76); x.fillStyle = "#14715a"; x.fillRect(58, 356, 104, 14); x.fillStyle = "#ffe27a"; x.fillRect(102, 356, 16, 76); oval(x, 94, 348, 19, 10, "#ffe27a", 0.4); oval(x, 126, 348, 19, 10, "#f2c93a", -0.4);
  // the camcorder's date
  x.font = '700 19px "IBM Plex Mono", Menlo, monospace'; x.textBaseline = "alphabetic"; x.textAlign = "left";
  for (const [t, y] of [["PM 4:12", 436], ["MAY 14 1994", 458]]) { x.fillStyle = "#101010"; x.fillText(t, 32, y + 2); x.fillStyle = "#ffffff"; x.fillText(t, 30, y); }
  x.restore();
}

export function street(c, w, h) {
  const x = c.getContext("2d"); x.save(); x.scale(w / 640, h / 480);
  x.fillStyle = lin(x, 0, 0, 0, 300, "#080b1c", "#141a38", "#33294a"); x.fillRect(0, 0, 640, 480);
  for (let i = 0; i < 46; i++) { x.fillStyle = `rgba(220,226,255,${0.3 + 0.6 * rnd(i)})`; x.fillRect(rnd(i + 60) * 640, rnd(i + 120) * 130, 1.6, 1.6); }
  oval(x, 414, 66, 21, 21, "#f4f0da"); glow(x, 414, 66, 74, "rgba(120,120,110,1)", 0.7);
  // far blocks
  let X = 180; for (let i = 0; X < 480; i++) { const bw = 34 + rnd(i + 3) * 34, bh = 70 + rnd(i + 9) * 90; x.fillStyle = i % 2 ? "#151831" : "#1b1d3a"; x.fillRect(X, 300 - bh, bw, bh);
    for (let a = 5; a < bw - 6; a += 10) for (let b = 8; b < bh - 8; b += 13) if (rnd(X + a * 7 + b * 3) > 0.62) { x.fillStyle = rnd(a + b) > 0.3 ? "#e9b45c" : "#9fc4e8"; x.fillRect(X + a, 300 - bh + b, 5, 7); } X += bw; }
  // near buildings in perspective
  poly(x, [[0, 0], [206, 118], [206, 312], [0, 388]], "#2a1f2e"); poly(x, [[640, 0], [446, 128], [446, 312], [640, 388]], "#1f2436");
  for (const [side, col] of [[0, "#e8b766"], [1, "#a7c6e2"]]) for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) {
    const u0 = i / 4 + 0.05, u1 = u0 + 0.13, m = (u) => (side ? 640 - 194 * u : 206 * u), yy = (u, v) => (118 * u) + v * (1 - u * 0.52);
    poly(x, [[m(u0), yy(u0, 30 + j * 70)], [m(u1), yy(u1, 30 + j * 70)], [m(u1), yy(u1, 74 + j * 70)], [m(u0), yy(u0, 74 + j * 70)]], rnd(i * 5 + j + side * 31) < 0.4 ? "#15121f" : col);
  }
  // road, wet
  poly(x, [[0, 388], [206, 312], [446, 312], [640, 388], [640, 480], [0, 480]], "#14141c"); poly(x, [[150, 332], [500, 332], [640, 440], [640, 480], [0, 480], [0, 440]], lin(x, 0, 330, 0, 480, "#1e1d2a", "#0d0d14"));
  for (let i = 0; i < 5; i++) { const y = 340 + i * i * 6 + i * 5, s = 3 + i * 3.4; poly(x, [[322 - s, y], [322 + s, y], [322 + s * 1.3, y + 5 + i * 4], [322 - s * 1.3, y + 5 + i * 4]], "#c9b98a"); }
  // shops
  poly(x, [[14, 252], [178, 250], [178, 316], [14, 372]], "#ffd98f"); for (let i = 0; i < 9; i++) { x.fillStyle = ["#a33", "#246", "#371", "#742"][i % 4]; x.fillRect(24 + i * 17, 288 + (i % 3) * 5, 11, 32); }
  x.fillStyle = "#c81e35"; x.fillRect(8, 206, 178, 42); x.strokeStyle = "#ffd9c0"; x.lineWidth = 3; x.strokeRect(12, 210, 170, 34);
  x.textAlign = "center"; x.textBaseline = "middle"; x.font = '700 25px "Archivo Narrow", Arial, sans-serif'; x.fillStyle = "#fff4e0"; x.fillText("LATE FEE VIDEO", 97, 228);
  glow(x, 97, 236, 150, "rgba(170,40,40,1)", 0.55);
  poly(x, [[626, 262], [476, 256], [476, 314], [626, 366]], "#bfe9ff"); x.fillStyle = "#23323f"; for (let i = 0; i < 3; i++) { oval(x, 506 + i * 40, 300 + i * 6, 9, 9, "#2a2430"); x.fillStyle = "#2a2430"; x.fillRect(497 + i * 40, 306 + i * 6, 18, 24 + i * 4); }
  x.fillStyle = "#0e7f72"; x.fillRect(470, 212, 160, 40); x.fillStyle = "#eafff6"; x.fillText("NOODLES 24H", 550, 233); glow(x, 550, 240, 140, "rgba(20,120,110,1)", 0.55);
  // reflections
  x.save(); x.globalCompositeOperation = "lighter";
  for (const [a, b, col] of [[96, 90, "#5a1420"], [550, 80, "#0d4a44"], [250, 16, "#6b5224"], [420, 16, "#6b5224"]]) for (let y = 384; y < 480; y += 5) { x.globalAlpha = 0.75 * (1 - (y - 384) / 110); x.fillStyle = col; x.fillRect(a - b + rnd(y + a) * 22, y, b * 1.7, 3); }
  x.restore();
  // lamps
  for (const [lx, ly, s] of [[250, 176, 0.8], [420, 176, 0.8], [292, 236, 0.45], [380, 236, 0.45]]) { x.fillStyle = "#0a0a10"; x.fillRect(lx - 2.5 * s, ly, 5 * s, 330 - ly + (1 - s) * -20); oval(x, lx, ly, 10 * s, 7 * s, "#fffbe8"); glow(x, lx, ly, 74 * s, "rgba(255,180,80,1)", 0.75); }
  // a car leaving, another arriving
  x.fillStyle = "#6e1620"; x.beginPath(); x.roundRect(370, 366, 134, 46, 10); x.fill(); x.fillStyle = "#4d0f17"; x.beginPath(); x.roundRect(390, 336, 94, 38, 12); x.fill();
  x.fillStyle = "#93a3bd"; x.beginPath(); x.roundRect(399, 342, 76, 24, 6); x.fill(); x.fillStyle = "#0a0a0e"; x.fillRect(380, 408, 24, 15); x.fillRect(470, 408, 24, 15); x.fillStyle = "#e9e4d0"; x.fillRect(420, 388, 34, 13);
  for (const tx of [384, 490]) { x.fillStyle = "#ff4a3c"; x.fillRect(tx - 9, 380, 18, 9); glow(x, tx, 384, 46, "rgba(255,30,20,1)", 0.75); }
  x.fillStyle = "#1c2a40"; x.beginPath(); x.roundRect(222, 344, 62, 27, 6); x.fill(); x.fillStyle = "#101a2a"; x.beginPath(); x.roundRect(231, 330, 44, 19, 6); x.fill();
  for (const hx of [230, 276]) { oval(x, hx, 357, 5.5, 5.5, "#ffffff"); glow(x, hx, 357, 52, "rgba(255,240,200,1)", 0.85); }
  x.restore();
}
