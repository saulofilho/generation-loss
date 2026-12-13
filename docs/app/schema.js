// The single source of truth for every control.
// The sidebar, presets, share links and (later) keyframes and the CLI are all
// built from this list. Stages run top to bottom in signal order.
//
// A param:
//   id, label, type ('range' | 'choice' | 'bool'), default, healthy,
//   range: min, max, step, unit   choice: options
//   help: one line, shown as a tooltip and in the manual theme
//
// `healthy` is the value at which the param leaves the picture untouched.
// A stage whose params are all healthy must be an identity (tested).
//
// `ready: false` stages are declared now so presets stay stable, but the
// engine skips them until their phase lands.

export const SCHEMA_VERSION = 1;

export const STAGES = [
  {
    id: "crop", label: "Crop", short: "CROP", phase: 0, ready: true, defaultOn: true,
    help: "Cuts the picture to a shape before anything else sees it.",
    params: [
      { id: "aspect", label: "Aspect", type: "choice", default: "source", healthy: "source",
        options: ["source", "4:3", "1:1", "3:4", "16:9", "9:16", "2:1", "1:2"],
        help: "The shape of the picture after the crop." },
      { id: "zoom", label: "Zoom", type: "range", min: 1, max: 4, step: 0.01, default: 1, healthy: 1, unit: "×",
        help: "Zooms in, to cut black borders." },
      { id: "x", label: "Center X", type: "range", min: 0, max: 1, step: 0.001, default: 0.5, healthy: 0.5,
        help: "Where the crop sits, left to right." },
      { id: "y", label: "Center Y", type: "range", min: 0, max: 1, step: 0.001, default: 0.5, healthy: 0.5,
        help: "Where the crop sits, top to bottom." },
    ],
  },
  {
    id: "digital", label: "Digital video", short: "CAMERA", phase: 5, ready: false, defaultOn: false,
    help: "A digital camera and its codec, ahead of the analog signal.",
    params: [],
  },
  {
    id: "ntsc", label: "NTSC signal", short: "NTSC ENC", phase: 2, ready: false, defaultOn: true,
    help: "The composite signal: chroma bleed, dot crawl, ringing, noise.",
    params: [],
  },
  {
    id: "downscale", label: "Downscale", short: "DOWNSCALE", phase: 1, ready: false, defaultOn: true,
    help: "The retro resolution the tube sees.",
    params: [],
  },
  {
    id: "vcr", label: "VCR", short: "VCR REC/PB", phase: 3, ready: false, defaultOn: false,
    help: "A VHS tape recorded and played back by a simulated deck.",
    params: [],
  },
  {
    id: "tv", label: "TV set", short: "TV", phase: 4, ready: false, defaultOn: true,
    help: "Tuner, sync and decoder: rolling, tearing, snow.",
    params: [],
  },
  {
    id: "crt", label: "CRT", short: "CRT", phase: 1, ready: false, defaultOn: true,
    help: "The tube: beam, scanlines, phosphor mask, glow, curvature.",
    params: [],
  },
];

export const stageById = Object.fromEntries(STAGES.map((s) => [s.id, s]));

// Short reference code for a control, as in a service manual's parts list:
// R + stage number + param number (R101 = stage 1, param 1).
export function paramRef(stageIndex, paramIndex) {
  return `R${stageIndex + 1}${String(paramIndex + 1).padStart(2, "0")}`;
}
