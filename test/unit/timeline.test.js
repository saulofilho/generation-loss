import test from "node:test";
import assert from "node:assert/strict";
import { defaultLook, setParam, buildHash, parseHash, toPreset } from "../../docs/app/look.js";
import { EASES, emptyTimeline, lookAt, moveKey, normalizeTimeline, packTimeline, removeKey, setEase, setKey } from "../../docs/app/timeline.js";

const D = defaultLook();
const two = (ease = "linear") => ({ on: true, length: 4, keys: [
  { t: 0, ease, look: setParam(setParam(setParam(D, "ntsc", "noise", 0), "ntsc", "decoder", "comb"), "digital", "gop", 1) },
  { t: 2, ease: "linear", look: setParam(setParam(setParam(D, "ntsc", "noise", 1), "ntsc", "decoder", "ideal"), "digital", "gop", 4) }] });

test("looks interpolate: numbers slide, whole numbers round, menus hold", () => {
  const tl = two();
  assert.equal(lookAt(tl, 0).ntsc.noise, 0);
  assert.ok(Math.abs(lookAt(tl, 1).ntsc.noise - 0.5) < 1e-9);
  assert.equal(lookAt(tl, 1.99).ntsc.decoder, "comb");
  assert.equal(lookAt(tl, 2).ntsc.decoder, "ideal");
  assert.ok(Number.isInteger(lookAt(tl, 0.9).digital.gop));
  assert.equal(lookAt(tl, 99).ntsc.noise, 1);
  assert.equal(lookAt({ ...tl, keys: tl.keys.slice(1) }, 0).ntsc.noise, 1, "before the first key it holds");
  assert.deepEqual(lookAt(emptyTimeline(), 1, D), D);
});

test("easings start at 0, end at 1 and never go back", () => {
  for (const [name, f] of Object.entries(EASES)) {
    if (name === "hold") { assert.equal(lookAt(two("hold"), 1.9).ntsc.noise, 0); continue; }
    assert.equal(f(0), 0); assert.equal(f(1), 1);
    for (let x = 0; x < 1; x += 0.01) assert.ok(f(x + 0.01) >= f(x), name);
  }
});

test("keys: one per frame, sorted, movable but never onto another", () => {
  let tl = { ...emptyTimeline(), on: true };
  tl = setKey(tl, 1, D); tl = setKey(tl, 0.501, D); tl = setKey(tl, 1.004, setParam(D, "tv", "ghost", 0.5));
  assert.deepEqual(tl.keys.map((k) => k.t), [0.5, 1]);
  assert.equal(tl.keys[1].look.tv.ghost, 0.5);
  assert.equal(moveKey(tl, 0, 1), tl);
  assert.deepEqual(moveKey(tl, 0, 2).keys.map((k) => k.t), [1, 2]);
  assert.equal(setEase(tl, 0, "hold").keys[0].ease, "hold");
  assert.equal(removeKey(tl, 0).keys.length, 1);
});

test("a timeline survives presets and links, and garbage does not get in", () => {
  const tl = normalizeTimeline(two("in-out")), packed = packTimeline(tl);
  assert.deepEqual(normalizeTimeline(JSON.parse(JSON.stringify(toPreset(D, "", packed)))["timeline"]), tl);
  const h = parseHash(buildHash("a", D, packed));
  assert.deepEqual(normalizeTimeline(h.timeline), tl);
  assert.equal(parseHash("#k=%%%").timeline, null);
  assert.deepEqual(normalizeTimeline("x"), emptyTimeline());
  const bad = normalizeTimeline({ on: 1, length: -3, keys: [{ t: -1 }, { t: "a" }, null, { t: 1, ease: "constructor", look: { ntsc: { noise: 99 } } }, { t: 1 }] });
  assert.deepEqual([bad.on, bad.length, bad.keys.length, bad.keys[0].ease, bad.keys[0].look.ntsc.noise], [false, 4, 1, "linear", 1]);
});
