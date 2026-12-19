import { test } from "node:test";
import assert from "node:assert/strict";
import { cropRect, fitRect, MAX_WORK_EDGE } from "../../docs/app/geometry.js";

const C = (o) => Object.assign({ aspect: "source", zoom: 1, x: 0.5, y: 0.5 }, o);

test("healthy crop is the whole source", () => {
  assert.deepEqual(cropRect(640, 480, C()), { ox: 0, oy: 0, ew: 1, eh: 1, outW: 640, outH: 480 });
});

test("square crop of a 4:3 source is centred", () => {
  const r = cropRect(640, 480, C({ aspect: "1:1" }));
  assert.equal(r.outW, 480); assert.equal(r.outH, 480);
  assert.equal(r.ox * 640, 80); assert.equal(r.oy, 0);
});

test("portrait crop and zoom", () => {
  const r = cropRect(1920, 1080, C({ aspect: "9:16", zoom: 2 }));
  assert.equal(r.outH, 540);
  assert.equal(r.outW, Math.round(1080 * 9 / 16 / 2));
});

test("crop stays inside the source", () => {
  const r = cropRect(640, 480, C({ aspect: "1:1", x: 0 }));
  assert.equal(r.ox, 0);
  const s = cropRect(640, 480, C({ zoom: 2, x: 1, y: 1 }));
  assert.equal(s.ox, 0.5); assert.equal(s.oy, 0.5);
});

test("huge sources are capped", () => {
  const r = cropRect(7680, 4320, C());
  assert.equal(r.outW, MAX_WORK_EDGE);
  assert.equal(r.outH, Math.round(4320 * MAX_WORK_EDGE / 7680));
});

test("fitRect letterboxes and snaps to integers", () => {
  assert.deepEqual(fitRect(320, 240, 1000, 1000), { x: 0, y: 125, w: 1000, h: 750, scale: 1000 / 320 });
  const r = fitRect(320, 240, 1000, 1000, 0, true);
  assert.equal(r.scale, 3); assert.equal(r.w, 960); assert.equal(r.x, 20);
  assert.equal(fitRect(320, 240, 200, 200, 0, true).scale, 200 / 320); // smaller than the view: no snap
});

import { downscaleSize, crtScale, MAX_CRT_EDGE } from "../../docs/app/geometry.js";

test("downscale keeps the shape and never scales up", () => {
  assert.deepEqual(downscaleSize(640, 480, "320"), { w: 320, h: 240 });
  assert.deepEqual(downscaleSize(1920, 1080, "256"), { w: 256, h: 144 });
  assert.deepEqual(downscaleSize(640, 480, "source"), { w: 640, h: 480 });
  assert.deepEqual(downscaleSize(300, 200, "320"), { w: 300, h: 200 });
});

test("CRT scale: export, fit and integer", () => {
  assert.deepEqual(crtScale(320, 240, 4), { k: 4, w: 1280, h: 960 });
  const f = crtScale(320, 240, "fit", 1000, 700);
  assert.equal(f.h, 700); assert.equal(f.w, Math.round(320 * 700 / 240));
  assert.deepEqual(crtScale(320, 240, "integer", 1000, 700), { k: 2, w: 640, h: 480 });
  assert.equal(crtScale(320, 240, "integer", 100, 100).k, 1);
  const big = crtScale(1920, 1080, 4);
  assert.ok(big.w <= MAX_CRT_EDGE && big.k === 2, JSON.stringify(big));
});

import { ntscSamples, ACTIVE_SAMPLES } from "../../docs/app/ntsc.js";
test("NTSC samples per line: 754 at 4:3 and wider, fewer for narrower pictures", () => {
  assert.equal(ACTIVE_SAMPLES, 754);
  assert.equal(ntscSamples(640, 480), 754);
  assert.equal(ntscSamples(1920, 1080), 754);
  assert.equal(ntscSamples(480, 480), Math.round(754 * 0.75));
  assert.ok(ntscSamples(1, 1000) >= 16);
});
