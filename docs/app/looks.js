// The looks that come with the app. Pure data: each is what differs from the
// defaults. A look never touches the crop, which belongs to your picture.
//   scene: the picture its thumbnail uses   frame: the moment it was taken
//   keys:  [seconds, ease, what changes from `look`], for looks that move

import { STAGES } from "./schema.js";
import { defaultLook, normalizeLook } from "./look.js";
import { emptyTimeline, normalizeTimeline } from "./timeline.js";

const cable = { on: false };                    // no composite signal
const strong = { signal: 1 };                   // no antenna in the way
const format = (name, more = {}) => ({ on: true, ...STAGES.find((s) => s.id === "digital").formats.find((f) => f.name === name).values, ...more });

export const GROUPS = [
  { id: "air", name: "Off the air" },
  { id: "tape", name: "On tape" },
  { id: "camera", name: "Cameras and codecs" },
  { id: "screen", name: "Plugged straight in" },
  { id: "broken", name: "Something is wrong" },
];

export const LOOKS = [
  // ---- off the air ----
  { id: "good-reception", group: "air", name: "Good reception", scene: "party", note: "A strong station on a good set.",
    look: { ntsc: { decoder: "comb", noise: 0.03, ringing: 0.25 }, downscale: { width: "480" }, tv: { signal: 0.98 }, crt: { scanlines: 0.6, curvature: 0.15 } } },
  { id: "rabbit-ears", group: "air", name: "Rabbit ears", scene: "party", note: "Snow, and a ghost from the building opposite.",
    look: { tv: { signal: 0.62, ghost: 0.4, ghostDelay: 2.2, flagging: 0.12 } } },
  { id: "last-channel", group: "air", name: "Last channel on the dial", scene: "party", note: "Too weak to hold its colour.",
    look: { tv: { signal: 0.26, ghost: 0.2, flagging: 0.35 } } },
  { id: "two-stations", group: "air", name: "Between two stations", scene: "party", note: "Tuned to neither: ringing, sound bars, stripes.",
    look: { tv: { signal: 0.75, tuning: -0.6, interference: 0.45, ghost: 0.25, ghostDelay: 4.5 } } },
  { id: "kitchen-portable", group: "air", name: "Kitchen portable", scene: "party", note: "Small, round, black and white.",
    look: { ntsc: { saturation: 0, lumaBw: 3, noise: 0.15 }, tv: { signal: 0.8, contrast: 1.1 }, crt: { mask: "none", scanlines: 0.55, softness: 0.6, curvature: 0.75, vignette: 0.7, glow: 0.45 } } },

  // ---- on tape ----
  { id: "friday-rental", group: "tape", name: "Friday rental", scene: "street", note: "SP, played two hundred times.",
    look: { tv: strong, vcr: { on: true, speed: "SP", noise: 0.35, dropouts: 0.35, scratches: 0.25, jitter: 0.35, cassette: 21 } } },
  { id: "six-hours", group: "tape", name: "Six hours on one tape", scene: "party", note: "EP: soft, noisy, everything fits.",
    look: { tv: { signal: 0.88 }, vcr: { on: true, speed: "EP", noise: 0.55, dropouts: 0.3, headDirt: 0.2, jitter: 0.45, sharpness: 0.5, cassette: 12 } } },
  { id: "third-copy", group: "tape", name: "Copy of a copy of a copy", scene: "party", note: "Three generations from the original.",
    look: { tv: strong, vcr: { on: true, speed: "LP", generations: 3, noise: 0.4, dropouts: 0.4, jitter: 0.5, skew: 0.6, sharpness: 0.55, cassette: 33 } } },
  { id: "garage-tape", group: "tape", name: "Found in the garage", scene: "party", frame: 38, note: "Mold, creases, no compensator.",
    look: { tv: strong, vcr: { on: true, speed: "LP", noise: 0.5, dropouts: 0.75, scratches: 0.6, creases: 0.65, mold: 0.75, headDirt: 0.35, jitter: 0.6, skew: 0.7, doc: "off", cassette: 58 } } },
  { id: "adjust-tracking", group: "tape", name: "Adjust your tracking", scene: "street", note: "Recorded on somebody else's machine.",
    look: { tv: strong, vcr: { on: true, speed: "SP", tracking: 0.32, noise: 0.4, jitter: 0.5, skew: 0.55, headSwitch: 0.9 } } },
  { id: "school-tape", group: "tape", name: "Wheeled in on a cart", scene: "street", note: "The school's deck, the school's set.",
    look: { ntsc: { hue: -14, saturation: 0.8 }, tv: { signal: 1, contrast: 0.88, brightness: 0.06 }, vcr: { on: true, speed: "LP", generations: 2, noise: 0.35, headDirt: 0.45, scratches: 0.3 }, crt: { mask: "slot", convergence: 0.55, curvature: 0.45 } } },

  // ---- cameras and codecs ----
  { id: "camcorder-94", group: "camera", name: "Camcorder, 1994", scene: "party", note: "One chip, shaky hands, straight to VHS.",
    look: { digital: { on: true, sensor: "camcorder", noise: 0.3, smear: 0.1, move: "shake", moveAmount: 0.45, width: "480", codec: "none" }, tv: strong, vcr: { on: true, speed: "SP", noise: 0.3, dropouts: 0.2, sharpness: 0.45 } } },
  { id: "minidv", group: "camera", name: "MiniDV holiday", scene: "street", note: "Digital at last: 4:1:1 and a CCD streak.",
    look: { digital: format("MiniDV", { smear: 0.35 }), ntsc: { decoder: "comb", noise: 0.02 }, downscale: { width: "640" }, tv: strong, crt: { scanlines: 0.45 } } },
  { id: "webcam-2005", group: "camera", name: "Webcam, 2005", scene: "party", note: "320 across, by the light of the monitor.",
    look: { digital: format("Webcam 2005", { noise: 0.55, move: "shake", moveAmount: 0.15 }), ntsc: cable, tv: strong, crt: { scanlines: 0.15, mask: "shadow", maskStrength: 0.2, curvature: 0, vignette: 0.1 } } },
  { id: "buffering-98", group: "camera", name: "Buffering, 1998", scene: "street", note: "The size of a stamp, forty kilobits.",
    look: { digital: format("Early web", { move: "pan", moveAmount: 0.35 }), ntsc: cable, tv: strong, crt: { on: false } } },
  { id: "bad-connection", group: "camera", name: "Bad connection", scene: "party", frame: 40, note: "Lost packets. Can you hear me?",
    look: { digital: format("Video call", { loss: 0.45, move: "shake", moveAmount: 0.6, quality: 35 }), ntsc: cable, downscale: { width: "source" }, tv: strong, crt: { on: false } } },
  { id: "reposted", group: "camera", name: "Reposted ten times", scene: "party", note: "Saved, uploaded, saved, uploaded.",
    look: { digital: { on: true, sensor: "ideal", noise: 0, width: "480", codec: "dct", quality: 12, bitrate: 0, gop: 1, range: 0, generations: 10 }, ntsc: cable, downscale: { width: "source" }, tv: strong, crt: { on: false } } },
  { id: "car-park", group: "camera", name: "Car park, camera 3", scene: "street", note: "Security tape, reused every week.",
    look: { digital: { on: true, sensor: "bayer", noise: 0.8, smear: 0.4, width: "320", codec: "none" }, ntsc: { saturation: 0 }, tv: strong, vcr: { on: true, speed: "EP", noise: 0.6, headDirt: 0.4, dropouts: 0.5, scratches: 0.4, cassette: 3 }, crt: { mask: "none", softness: 0.5, curvature: 0.4 } } },

  // ---- plugged straight in ----
  { id: "console", group: "screen", name: "Console on the family set", scene: "sprite", note: "256 pixels through a composite lead.",
    look: { downscale: { width: "256", mode: "chunky" }, tv: strong, ntsc: { noise: 0.04 }, crt: { mask: "slot", maskStrength: 0.45, scanlines: 0.75, glow: 0.45, curvature: 0.35 } } },
  { id: "arcade", group: "screen", name: "Arcade tube", scene: "sprite", note: "RGB, no composite, driven hard.",
    look: { ntsc: cable, downscale: { width: "320", mode: "chunky" }, tv: strong, crt: { scanlines: 0.9, bloom: 0.55, glow: 0.65, mask: "aperture", maskStrength: 0.5, gain: 1.5, curvature: 0.3 } } },
  { id: "studio-monitor", group: "screen", name: "Studio monitor", scene: "street", note: "Flat, sharp, dark between the lines.",
    look: { ntsc: cable, downscale: { width: "360" }, tv: strong, crt: { scanlines: 0.95, bloom: 0.25, softness: 0.2, glow: 0.12, maskStrength: 0.5, curvature: 0, vignette: 0, gain: 1.5 } } },
  { id: "cd-rom", group: "screen", name: "CD-ROM encyclopedia", scene: "party", note: "Two colours to a block, 160 across.",
    look: { digital: format("CD-ROM"), ntsc: cable, tv: strong, crt: { scanlines: 0, softness: 0, mask: "shadow", maskStrength: 0.25, curvature: 0.1, glow: 0.15, gain: 1.05 } } },
  { id: "computer-lab", group: "screen", name: "Computer lab", scene: "street", note: "A tired monitor with drifting beams.",
    look: { ntsc: cable, downscale: { width: "360", mode: "chunky" }, tv: { signal: 1, contrast: 0.9, brightness: 0.05 }, crt: { convergence: 0.9, mask: "shadow", maskStrength: 0.45, scanlines: 0.4, softness: 0.45, curvature: 0.55, persistence: 0.6 } } },

  // ---- something is wrong ----
  { id: "vertical-hold", group: "broken", name: "Vertical hold", scene: "party", frame: 21, note: "It rolls until someone gets up.",
    look: { tv: { signal: 0.85, vhold: 0.28, flagging: 0.1 } } },
  { id: "horizontal-hold", group: "broken", name: "Horizontal hold", scene: "party", note: "Torn into slanted bands.",
    look: { tv: { signal: 0.8, hhold: 0.34 } } },
  { id: "clogged-head", group: "broken", name: "Clogged head", scene: "street", frame: 42, note: "One head plays snow over the other.",
    look: { tv: strong, vcr: { on: true, speed: "LP", clogs: 0.9, headDirt: 0.8, noise: 0.5, dropouts: 0.6 } } },
  { id: "dropped-keyframes", group: "broken", name: "Dropped keyframes", scene: "party", frame: 44, note: "Old pixels, new motion.",
    look: { digital: { on: true, sensor: "ideal", noise: 0, move: "swirl", moveAmount: 0.8, width: "480", codec: "dct", quality: 8, bitrate: 60, gop: 12, range: 8, loss: 0.25, datamosh: "on" }, ntsc: cable, downscale: { width: "source" }, tv: strong, crt: { on: false } } },
  { id: "losing-the-station", group: "broken", name: "Losing the station", scene: "street", frame: 88, note: "It was fine a moment ago.",
    look: { tv: { signal: 0.95 } },
    keys: [[0, "in", {}], [2.6, "linear", { tv: { signal: 0.3, flagging: 0.6, ghost: 0.3, vhold: 0.12 } }], [3.4, "out", { tv: { signal: 0.05, flagging: 1, ghost: 0.3, vhold: 0.5 } }]] },
  { id: "tape-eaten", group: "broken", name: "The deck is eating it", scene: "party", frame: 80, note: "Press stop. Press stop.",
    look: { tv: strong, vcr: { on: true, speed: "SP", noise: 0.3 } },
    keys: [[0, "in", {}], [2.4, "linear", { vcr: { noise: 0.6, tracking: 0.5, jitter: 0.9, creases: 0.7, skew: 0.9 } }], [3.6, "hold", { vcr: { noise: 1, tracking: 1, jitter: 1, creases: 1, skew: 1, clogs: 0.8, dropouts: 1 } }]] },
  { id: "warming-up", group: "broken", name: "Warming up", scene: "party", frame: 52, note: "Give the tube a few seconds.",
    look: {},
    keys: [[0, "in-out", { tv: { brightness: -0.5, contrast: 0.5 }, crt: { gain: 0.5, softness: 1, glow: 0.9, convergence: 1 } }], [3, "linear", {}]] },
];

const merge = (a, b) => { const out = structuredClone(a); for (const [k, v] of Object.entries(b)) out[k] = { ...out[k], ...v }; return out; };

// { look, timeline } of a bundled look, keeping the crop of `current`.
export function openLook(id, current = defaultLook()) {
  const l = LOOKS.find((x) => x.id === id);
  if (!l) return null;
  const full = (d) => normalizeLook({ ...d, crop: current.crop });
  const look = full(l.look);
  const timeline = l.keys ? normalizeTimeline({ on: true, length: 4, keys: l.keys.map(([t, ease, d]) => ({ t, ease, look: full(merge(l.look, d)) })) }) : emptyTimeline();
  return { look: l.keys ? timeline.keys[0].look : look, timeline };
}
