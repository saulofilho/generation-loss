import { test } from "node:test";
import assert from "node:assert/strict";
import { STAGES, paramRef } from "../../docs/app/schema.js";
import {
  defaultLook, healthyLook, normalizeLook, setParam, isHealthy, diffFromDefault, looksEqual,
  toPreset, fromPreset, encodeShare, decodeShare, parseHash, buildHash,
} from "../../docs/app/look.js";

test("stage and param ids are unique", () => {
  const ids = STAGES.map((s) => s.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const s of STAGES) {
    const p = s.params.map((x) => x.id);
    assert.equal(new Set(p).size, p.length, s.id);
    assert.ok(!p.includes("on"), `${s.id} must not name a param "on"`);
  }
});

test("every default and healthy value is valid", () => {
  for (const s of STAGES) for (const p of s.params) {
    for (const v of [p.default, p.healthy]) {
      if (p.type === "range") {
        assert.ok(p.min < p.max, `${s.id}.${p.id} range`);
        assert.ok(v >= p.min && v <= p.max, `${s.id}.${p.id} = ${v}`);
      } else if (p.type === "choice") assert.ok(p.options.includes(v), `${s.id}.${p.id} = ${v}`);
      else assert.equal(typeof v, "boolean");
    }
    assert.ok(p.help && p.help.length > 5, `${s.id}.${p.id} help`);
  }
});

test("stages are declared in signal order with phases", () => {
  assert.deepEqual(STAGES.map((s) => s.id), ["crop", "digital", "ntsc", "downscale", "vcr", "tv", "crt"]);
  for (const s of STAGES) assert.ok(Number.isInteger(s.phase) && s.short && s.help, s.id);
});

test("parts-list refs are unique", () => {
  const refs = STAGES.flatMap((s, i) => s.params.map((_, j) => paramRef(i, j)));
  assert.equal(new Set(refs).size, refs.length);
  assert.equal(paramRef(0, 0), "R101");
});

test("the default look normalizes to itself", () => {
  const d = defaultLook();
  assert.deepEqual(normalizeLook(d), d);
  assert.ok(isHealthy(d, "crop"));
});

test("the healthy look is valid, all on, and healthy everywhere", () => {
  const h = healthyLook();
  assert.deepEqual(normalizeLook(h), h);
  for (const s of STAGES) { assert.equal(h[s.id].on, true, s.id); assert.ok(isHealthy(h, s.id), s.id); }
});

test("ready stages have params; the CRT opens with a visible look", () => {
  for (const s of STAGES) if (s.ready && s.id !== "crop") assert.ok(s.params.length > 0, s.id);
  const d = defaultLook();
  assert.ok(!isHealthy(d, "crt") && d.crt.on, "the default CRT should show something");
  assert.equal(d.downscale.width, "320");
});

test("normalizeLook clamps, drops unknowns and rejects bad choices", () => {
  const l = normalizeLook({
    crop: { on: false, zoom: 99, x: -3, aspect: "5:7", junk: 1 },
    nope: { on: true },
    ntsc: { on: "yes" },
  });
  assert.equal(l.crop.on, false);
  assert.equal(l.crop.zoom, 4);
  assert.equal(l.crop.x, 0);
  assert.equal(l.crop.aspect, "source");
  assert.ok(!("junk" in l.crop));
  assert.ok(!("nope" in l));
  assert.equal(l.ntsc.on, true); // default kept, "yes" is not a boolean
  assert.deepEqual(normalizeLook(null), defaultLook());
  assert.deepEqual(normalizeLook({ crop: { zoom: "2.5" } }).crop.zoom, 2.5);
  assert.deepEqual(normalizeLook({ crop: { zoom: "abc" } }).crop.zoom, 1);
});

test("setParam returns a new look and validates names", () => {
  const a = defaultLook();
  const b = setParam(a, "crop", "zoom", 2);
  assert.equal(a.crop.zoom, 1);
  assert.equal(b.crop.zoom, 2);
  assert.equal(setParam(a, "crop", "on", false).crop.on, false);
  assert.throws(() => setParam(a, "crop", "nope", 1));
  assert.throws(() => setParam(a, "nope", "zoom", 1));
});

test("diffFromDefault keeps only changes", () => {
  assert.deepEqual(diffFromDefault(defaultLook()), {});
  const l = setParam(setParam(defaultLook(), "crop", "aspect", "1:1"), "vcr", "on", true);
  assert.deepEqual(diffFromDefault(l), { crop: { aspect: "1:1" }, vcr: { on: true } });
  assert.deepEqual(diffFromDefault(healthyLook()).crt.scanlines, 0);
});

test("presets round-trip and refuse foreign files", () => {
  const l = setParam(defaultLook(), "crop", "zoom", 1.75);
  const json = JSON.parse(JSON.stringify(toPreset(l, "test")));
  assert.ok(looksEqual(fromPreset(json), l));
  assert.throws(() => fromPreset({ app: "other", version: 1, look: {} }));
  assert.throws(() => fromPreset({ app: "generation-loss", version: 999, look: {} }));
});

test("share links round-trip, stay short and survive garbage", () => {
  assert.equal(encodeShare(defaultLook()), "");
  const l = setParam(setParam(defaultLook(), "crop", "aspect", "9:16"), "crop", "y", 0.25);
  const s = encodeShare(l);
  assert.match(s, /^[A-Za-z0-9_-]+$/);
  assert.ok(s.length < 80, s);
  assert.ok(encodeShare(healthyLook()).length < 900);
  assert.ok(looksEqual(decodeShare(s), l));
  assert.equal(decodeShare("!!!not base64"), null);
  assert.deepEqual(decodeShare(""), defaultLook());
});

test("hash carries theme and look", () => {
  const l = setParam(defaultLook(), "crop", "aspect", "4:3");
  const h = buildHash("b", l);
  const p = parseHash(h);
  assert.equal(p.theme, "b");
  assert.ok(looksEqual(p.look, l));
  assert.deepEqual(parseHash("#t=z"), { theme: null, look: null, timeline: null, bundled: null, scene: null });
  assert.deepEqual(parseHash("#look=arcade&scene=sprite").bundled, "arcade");
  assert.equal(buildHash("a", defaultLook()), "#t=a");
});

import { vcrIdle, SPEEDS } from "../../docs/app/vcr.js";
import { stageById } from "../../docs/app/schema.js";
test("VCR: idle only with a lossless recorder and a perfect tape, whatever the cassette", () => {
  const P = stageById.vcr.params, h = healthyLook().vcr;
  assert.ok(vcrIdle(h, P));
  assert.ok(vcrIdle({ ...h, cassette: 42 }, P));
  assert.ok(!vcrIdle({ ...h, speed: "SP" }, P));
  assert.ok(!vcrIdle({ ...h, dropouts: 0.1 }, P));
  assert.ok(!vcrIdle(defaultLook().vcr, P));
  assert.deepEqual(Object.keys(SPEEDS), stageById.vcr.params.find((p) => p.id === "speed").options);
});

import { isIdle } from "../../docs/app/look.js";
import { syncState, lockRange, FIELD_LINES, LINE_US } from "../../docs/app/tv.js";
test("TV: idle only when healthy, whatever the ghost's delay", () => {
  const h = healthyLook();
  assert.ok(isIdle(h, "tv"));
  assert.ok(isIdle({ ...h, tv: { ...h.tv, ghostDelay: 5 } }, "tv"));
  assert.ok(!isIdle({ ...h, tv: { ...h.tv, signal: 0.9 } }, "tv"));
  assert.ok(!isIdle(defaultLook(), "tv"));
});
test("TV sync: locks inside the range, narrower on a weak signal; phases stay in range", () => {
  assert.ok(lockRange(0.2) < lockRange(1));
  const tv = (p) => ({ signal: 1, hhold: 0, vhold: 0, ...p });
  assert.deepEqual(syncState(tv({ vhold: 0.1, hhold: 0.1 }), 99), { roll: 0, rate: 0, shift: 0.4, slip: 0, phase: 0 });
  assert.ok(syncState(tv({ vhold: 0.1, signal: 0.2 }), 99).rate > 0);
  for (const f of [0, 1, 1e6, 123456789]) {
    const s = syncState(tv({ vhold: -0.7, hhold: 0.9 }), f);
    assert.ok(s.roll >= 0 && s.roll < FIELD_LINES, `roll ${s.roll}`);
    assert.ok(s.phase >= 0 && s.phase < LINE_US, `phase ${s.phase}`);
  }
});
