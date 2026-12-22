import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { STAGES } from "../../docs/app/schema.js";
import { defaultLook, looksEqual, setParam } from "../../docs/app/look.js";
import { GROUPS, LOOKS, openLook } from "../../docs/app/looks.js";
import { stale } from "../../tools/stamp.mjs";

test("bundled looks: every value is one the schema accepts, as written", () => {
  assert.ok(LOOKS.length >= 20);
  assert.equal(new Set(LOOKS.map((l) => l.id)).size, LOOKS.length);
  for (const l of LOOKS) {
    assert.ok(GROUPS.some((g) => g.id === l.group), l.id);
    for (const d of [l.look, ...(l.keys ?? []).map((k) => k[2])]) for (const [stage, vals] of Object.entries(d)) {
      const s = STAGES.find((x) => x.id === stage); assert.ok(s, `${l.id}: stage ${stage}`);
      assert.notEqual(stage, "crop", `${l.id} must leave the crop alone`);
      for (const [k, v] of Object.entries(vals)) if (k !== "on") {
        const p = s.params.find((x) => x.id === k); assert.ok(p, `${l.id}: ${stage}.${k}`);
        assert.ok(p.type === "range" ? v >= p.min && v <= p.max : p.options.includes(v), `${l.id}: ${stage}.${k} = ${v}`);
      }
    }
    assert.ok(existsSync(new URL(`../../docs/looks/${l.id}.webp`, import.meta.url)), `${l.id} has no thumbnail: npm run looks`);
  }
});

test("bundled looks all differ, keep the crop, and move only when they have keys", () => {
  const all = LOOKS.map((l) => openLook(l.id));
  all.forEach((a, i) => all.forEach((b, j) => { if (i < j) assert.ok(!looksEqual(a.look, b.look) || a.timeline.on !== b.timeline.on, `${LOOKS[i].id} = ${LOOKS[j].id}`); }));
  const cur = setParam(defaultLook(), "crop", "zoom", 2);
  for (const l of LOOKS) {
    const o = openLook(l.id, cur);
    assert.equal(o.look.crop.zoom, 2); assert.equal(o.timeline.on, Boolean(l.keys));
    assert.ok(o.timeline.keys.every((k) => k.look.crop.zoom === 2)); assert.equal(o.timeline.keys.length, l.keys?.length ?? 0);
  }
  assert.equal(openLook("nope"), null);
});

test("the pages carry the current versions and gallery (npm run build)", () => assert.deepEqual(stale(), []));
