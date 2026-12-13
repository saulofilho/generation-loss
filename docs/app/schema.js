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
    id: "downscale", label: "Downscale", short: "DOWNSCALE", phase: 1, ready: true, defaultOn: true,
    help: "The retro resolution the tube sees.",
    params: [
      { id: "width", label: "Width", type: "choice", default: "320", healthy: "source",
        options: ["source", "256", "320", "360", "480", "512", "640", "720"],
        help: "Pixels per line: 256 for a SNES, 320 for VGA, 640 for a sharp studio feed. The height follows the picture's shape." },
      { id: "mode", label: "Filter", type: "choice", default: "smooth", healthy: "smooth", options: ["smooth", "chunky"],
        help: "Smooth filters fine detail away first, steady on video; Chunky averages each block, hard pixel edges." },
    ],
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
    id: "crt", label: "CRT", short: "CRT", phase: 1, ready: true, defaultOn: true,
    help: "The tube: beam, scanlines, phosphor mask, glow, curvature.",
    params: [
      { id: "scanlines", label: "Scanlines", type: "range", min: 0, max: 1, step: 0.01, default: 0.7, healthy: 0,
        help: "How much the beam narrows between lines: 0 is a flat picture, 1 leaves dark gaps." },
      { id: "bloom", label: "Beam bloom", type: "range", min: 0, max: 1, step: 0.01, default: 0.35, healthy: 0,
        help: "Bright lines widen and fill their gaps, dark lines stay thin, as a real beam does." },
      { id: "softness", label: "Softness", type: "range", min: 0, max: 1, step: 0.01, default: 0.35, healthy: 0,
        help: "Spreads the beam sideways: softens hard pixel edges along each line." },
      { id: "mask", label: "Mask", type: "choice", default: "aperture", healthy: "none",
        options: ["none", "aperture", "slot", "shadow"],
        help: "The phosphor pattern: aperture grille stripes, slot mask bricks or shadow mask dots." },
      { id: "maskStrength", label: "Mask strength", type: "range", min: 0, max: 1, step: 0.01, default: 0.35, healthy: 0,
        help: "How dark the gaps between phosphors are." },
      { id: "glow", label: "Glow", type: "range", min: 0, max: 1, step: 0.01, default: 0.3, healthy: 0,
        help: "Halation: light scattered in the glass around bright parts." },
      { id: "convergence", label: "Convergence error", type: "range", min: 0, max: 1, step: 0.01, default: 0, healthy: 0,
        help: "Red and blue beams miss green: colour fringes on edges, up to one source pixel." },
      { id: "curvature", label: "Curvature", type: "range", min: 0, max: 1, step: 0.01, default: 0.2, healthy: 0,
        help: "The bulge of the glass; corners round off into the bezel." },
      { id: "vignette", label: "Vignette", type: "range", min: 0, max: 1, step: 0.01, default: 0.3, healthy: 0,
        help: "Darker towards the edges, where the beam lands at an angle." },
      { id: "persistence", label: "Persistence", type: "range", min: 0, max: 0.9, step: 0.01, default: 0.15, healthy: 0,
        help: "Phosphors keep glowing: moving bright things leave a short trail." },
      { id: "gain", label: "Brightness", type: "range", min: 0.5, max: 2, step: 0.01, default: 1.2, healthy: 1,
        help: "Drive the tube harder to make up for dark gaps and mask." },
      { id: "scale", label: "Export scale", type: "range", min: 2, max: 8, step: 1, default: 4, healthy: 4, unit: "×",
        help: "Screen pixels per source pixel in exports. The preview uses your screen's own pixels." },
    ],
  },
];

export const stageById = Object.fromEntries(STAGES.map((s) => [s.id, s]));

// Short reference code for a control, as in a service manual's parts list:
// R + stage number + param number (R101 = stage 1, param 1).
export function paramRef(stageIndex, paramIndex) {
  return `R${stageIndex + 1}${String(paramIndex + 1).padStart(2, "0")}`;
}
