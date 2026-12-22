import test from "node:test";
import assert from "node:assert/strict";
import { boxScale, buildPalette, encodeGif, gifDelays, gifSize, quantize } from "../../docs/app/gif.js";

const solid = (w, h, c) => { const a = new Uint8Array(w * h * 4); for (let i = 0; i < a.length; i += 4) a.set([...c, 255], i); return a; };

test("GIF delays never drift", () => {
  assert.deepEqual(gifDelays(3, 30), [3, 4, 3]);
  for (const fps of [10, 15, 30]) assert.equal(gifDelays(fps * 7, fps).reduce((a, b) => a + b), 700);
});

test("box scale keeps flat colours and averages light, not code values", () => {
  assert.deepEqual([...boxScale(solid(7, 5, [200, 10, 90]), 7, 5, 3, 2).slice(0, 3)], [200, 10, 90]);
  const lines = solid(4, 4, [0, 0, 0]); for (let y = 0; y < 4; y += 2) for (let x = 0; x < 4; x++) lines.set([255, 255, 255], (y * 4 + x) * 4);
  assert.equal(boxScale(lines, 4, 4, 2, 2)[0], Math.round(255 * 0.5 ** (1 / 2.2)));
  assert.deepEqual(gifSize(1280, 960, 480), { w: 480, h: 360 });
  assert.deepEqual(gifSize(320, 240, 480), { w: 320, h: 240 });
});

test("few colours stay exact; many are cut to 255 with a small error", () => {
  const p = buildPalette([solid(4, 4, [1, 2, 3]), solid(4, 4, [250, 2, 3])]);
  assert.ok(p.exact); assert.equal(p.colors.length, 2);
  const w = 64, h = 64, a = solid(w, h, [0, 0, 0]);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) a.set([x * 4, y * 4, (x + y) * 2], (y * w + x) * 4);
  const q = buildPalette([a]); assert.ok(!q.exact); assert.ok(q.colors.length <= 255);
  const idx = quantize(a, w, h, q, "none"); let e = 0;
  idx.forEach((k, i) => { for (let c = 0; c < 3; c++) e += Math.abs(q.colors[k][c] - a[i * 4 + c]); });
  assert.ok(e / idx.length / 3 < 9, `mean error ${e / idx.length / 3}`);
});

test("a still clip costs almost nothing after its first frame", () => {
  const f = solid(64, 64, [9, 9, 9]); f.set([200, 0, 0], 40);
  const one = encodeGif([f], 64, 64).bytes.length, ten = encodeGif(Array(10).fill(f), 64, 64).bytes.length;
  assert.ok((ten - one) / 9 < 130, `${(ten - one) / 9} bytes per repeated frame`);
});
