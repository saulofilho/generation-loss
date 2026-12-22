// The timeline: whole looks pinned to moments, and what lies between them.
// Pure data, no DOM.
//
//   { on: true, length: 4, keys: [{ t: 0, ease: "linear", look }, ...] }
//
// t is in seconds, always on the 30-per-second frame grid. `ease` shapes the
// way from this key to the next. Numbers are interpolated (whole-number
// params are rounded); switches and menus hold until the next key.
// `length` is the loop of a still; a video brings its own.

import { STAGES } from "./schema.js";
import { defaultLook, diffFromDefault, normalizeLook } from "./look.js";

export const FPS = 30;
export const MAX_LENGTH = 60;
export const MAX_KEYS = 200;

export const EASES = {
  linear: (x) => x,
  in: (x) => x * x * x,
  out: (x) => 1 - (1 - x) ** 3,
  "in-out": (x) => (x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2),
  hold: () => 0,
};

export const snap = (t) => Math.round(t * FPS) / FPS;
const same = (a, b) => Math.round(a * FPS) === Math.round(b * FPS);

export function emptyTimeline() { return { on: false, length: 4, keys: [] }; }

export function cleanLength(v) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.min(MAX_LENGTH, Math.max(1 / FPS, snap(n))) : 4;
}

// Accepts anything; returns a valid timeline, keys in order, one per frame.
export function normalizeTimeline(input) {
  const tl = emptyTimeline();
  if (!input || typeof input !== "object") return tl;
  tl.on = input.on === true;
  if (input.length !== undefined) tl.length = cleanLength(input.length);
  for (const k of (Array.isArray(input.keys) ? input.keys : []).slice(0, MAX_KEYS)) {
    if (!k || typeof k.t !== "number" || !Number.isFinite(k.t) || k.t < 0) continue;
    const t = snap(k.t);
    if (tl.keys.some((o) => same(o.t, t))) continue;
    tl.keys.push({ t, ease: Object.hasOwn(EASES, k.ease) ? k.ease : "linear", look: normalizeLook(k.look) });
  }
  tl.keys.sort((a, b) => a.t - b.t);
  return tl;
}

// Short form for files and links: each key's look as its difference from the defaults.
export function packTimeline(tl) {
  return { on: tl.on, length: tl.length, keys: tl.keys.map((k) => ({ t: Number(k.t.toFixed(4)), ease: k.ease, look: diffFromDefault(k.look) })) };
}

export const keyIndexAt = (tl, t) => tl.keys.findIndex((k) => same(k.t, t));

// Writes a look at t: into the key that is there, or into a new one.
export function setKey(tl, t, look) {
  const i = keyIndexAt(tl, t);
  if (i >= 0) return { ...tl, keys: tl.keys.map((k, j) => (j === i ? { ...k, look } : k)) };
  if (tl.keys.length >= MAX_KEYS) return tl;
  const before = tl.keys.filter((k) => k.t < t).at(-1);
  return { ...tl, keys: [...tl.keys, { t: snap(t), ease: before?.ease ?? "linear", look }].sort((a, b) => a.t - b.t) };
}

export const removeKey = (tl, i) => ({ ...tl, keys: tl.keys.filter((_, j) => j !== i) });
export const setEase = (tl, i, ease) => ({ ...tl, keys: tl.keys.map((k, j) => (j === i ? { ...k, ease } : k)) });

// Moves a key; refuses (returns the same timeline) when another key is there.
export function moveKey(tl, i, t) {
  t = snap(Math.max(0, t));
  if (tl.keys.some((k, j) => j !== i && same(k.t, t))) return tl;
  return { ...tl, keys: tl.keys.map((k, j) => (j === i ? { ...k, t } : k)).sort((a, b) => a.t - b.t) };
}

export const animates = (tl) => tl.on && tl.keys.length > 0;

// The look at time t. Before the first key and after the last, that key holds.
export function lookAt(tl, t, fallback = defaultLook()) {
  const K = tl.keys;
  if (!K.length) return fallback;
  t = Math.round(t * 1e6) / 1e6; // players report time to the microsecond, files more finely
  // half a frame of slack: a video's timestamps are not exactly on our grid
  let i = -1;
  while (i + 1 < K.length && K[i + 1].t <= t + 0.25 / FPS) i++;
  if (i < 0) return K[0].look;
  if (i === K.length - 1) return K[i].look;
  const a = K[i], b = K[i + 1];
  const x = EASES[a.ease](Math.min(1, Math.max(0, (t - a.t) / (b.t - a.t))));
  if (x === 0) return a.look;
  const out = structuredClone(a.look);
  for (const s of STAGES) for (const p of s.params) {
    if (p.type !== "range") continue;
    const v = a.look[s.id][p.id] + (b.look[s.id][p.id] - a.look[s.id][p.id]) * x;
    out[s.id][p.id] = Number.isInteger(p.step) && p.step >= 1 ? Math.round(v) : v;
  }
  return out;
}
