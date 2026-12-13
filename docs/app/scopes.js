// Theme A's waveform monitor and vectorscope, drawn from a small read-back
// of the processed picture. They show the signal you are damaging.

export function drawWaveform(cv, img, ink = "141,255,158") {
  const c = cv.getContext("2d"), W = cv.width, H = cv.height, { width: w, height: h, data: d } = img;
  c.fillStyle = "#050605"; c.fillRect(0, 0, W, H);
  c.strokeStyle = `rgba(${ink},.2)`; c.lineWidth = 1;
  c.font = "10px 'IBM Plex Mono', monospace"; c.fillStyle = `rgba(${ink},.45)`;
  for (let i = 0; i <= 4; i++) {
    const y = Math.round(8 + i * (H - 16) / 4) + 0.5;
    c.beginPath(); c.moveTo(0, y); c.lineTo(W, y); c.stroke();
    c.fillText(String(100 - i * 25), 3, y - 2);
  }
  c.fillStyle = `rgba(${ink},.2)`;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const p = (y * w + x) * 4, L = 0.299 * d[p] + 0.587 * d[p + 1] + 0.114 * d[p + 2];
    c.fillRect(x * W / w, 8 + (1 - L / 255) * (H - 16), 1.5, 1.5);
  }
}

export function drawVectorscope(cv, img, ink = "141,255,158") {
  const c = cv.getContext("2d"), W = cv.width, H = cv.height, { width: w, height: h, data: d } = img;
  const cx = W / 2, cy = H / 2, R = W * 0.44;
  c.fillStyle = "#050605"; c.fillRect(0, 0, W, H);
  c.strokeStyle = `rgba(${ink},.2)`; c.lineWidth = 1;
  c.beginPath(); c.arc(cx, cy, R, 0, Math.PI * 2);
  c.moveTo(cx - R, cy); c.lineTo(cx + R, cy); c.moveTo(cx, cy - R); c.lineTo(cx, cy + R); c.stroke();
  c.fillStyle = `rgba(${ink},.3)`;
  for (let i = 0; i < w * h; i++) {
    const p = i * 4, r = d[p], g = d[p + 1], b = d[p + 2];
    const I = 0.596 * r - 0.274 * g - 0.322 * b, Q = 0.211 * r - 0.523 * g + 0.312 * b;
    c.fillRect(cx + I / 160 * R, cy - Q / 160 * R, 1.4, 1.4);
  }
}
