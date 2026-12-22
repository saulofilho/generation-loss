# GENERATION LOSS (working name): plan

A browser tool that runs images and video through **simulated video gear**: a
digital camera and its codec, an NTSC composite signal, a VHS tape in a VCR, a
TV set that glitches, and a CRT screen. Inspired by NTSCRT (finnmckenty, MIT),
but written from scratch for the web: no install, a site on GitHub Pages, and
exports of PNG, GIF and MP4 from the page.

The rule that makes it good: **nothing is drawn on top**. Each stage simulates
the gear, so the artifacts come out of the simulation and combine the way real
ones did (a dropout on the tape is then smeared by the TV's chroma filter, then
lit by the CRT's phosphors).

**The whole project is in English** (code, docs, UI, site). The folder name is
provisional until a name is chosen (see "Names" at the end). Dev port: **9023**.

## The chain

```
source (image / video / webcam)
  → crop
  → digital camera + codec      (sensor, DCT, keyframes, packet loss, datamosh)
  → NTSC encode at 4×fsc        (YIQ, 3.58 MHz subcarrier, composite noise)
  → downscale to retro width    (256 / 320 / 640 / any)
  → VHS record + playback       (FM luma, color-under, tape surface, heads, servo)
  → TV                          (RF tuner, sync, vertical hold, snow, decoder)
  → CRT                         (beam, scanlines, mask, glow, curvature, persistence)
  → screen / export
```

Every stage can be switched off, and with every knob "healthy" a stage leaves
the picture untouched (tested).

## Platform: WebGPU in the browser

- **WebGPU compute** for the signal stages. Analog signal work is 1D and
  sequential along a scanline (IIR filters, FM demod, sync), so the natural
  shape is **one GPU thread per scanline**, ~480 lines × a few hundred frames.
  Fragment shaders can't do that well; compute can.
- **Fragment shaders** for the CRT (2D, per pixel) and the final composite.
- **WebCodecs** to decode video frame by frame (exact seeking) and to encode
  MP4 (H.264) out; `mediabunny` (or `mp4-muxer`) muxes it with the source audio.
- **GIF**: own encoder in a Worker (median-cut palette per clip + ordered or
  error-diffusion dither, options exposed).
- WebGPU is in Chrome/Edge, Safari 26 and Firefox 141+. No fallback renderer:
  the page says so clearly when WebGPU is missing.

### Determinism

Same settings + same source + same frame number → **same pixels**. All noise
comes from a seeded hash (`pcg3d(seed, frame, line)`), never `Math.random`.
This makes preview = export, presets reproducible, and the tests possible.

### One schema for every control

Each stage declares its parameters once (`id`, range, default, healthy value,
unit, one-line meaning, which switch gates it). From that single schema come:
the sidebar UI, preset JSON, keyframe interpolation, URL sharing and, later,
the CLI/MCP `describe` command.

## Stages in detail

### 1. Digital camera + codec
- **Sensor**: 3-chip, Bayer mosaic (webcam: zipper + false color), or 90s
  1-chip camcorder (line-delayed color, edge fringes). Sensor noise and
  low-light gain grain, vertical smear on highlights.
- **Codec**: 8×8 (or 4/16) DCT with quality tables, chroma subsampling, I/P
  frames with block-matching motion; **packet loss** that persists until the
  next keyframe; **datamosh** (drop the I-frame, keep the vectors); added motion
  (pan/zoom/swirl) so stills can datamosh. A "Video 1" mode: two-color 4×4
  blocks, 15-bit color. Bitrate budget with a buffer.
- **Generations**: recompress N times with a small shift each time.
- Formats as presets: Webcam 2005, Video call, MiniDV, Early web, CD-ROM.

### 2. NTSC composite signal
- RGB → YIQ, modulate I/Q on the subcarrier, sampled at **4×fsc (14.318 MHz),
  910 samples per line**, with the correct phase advance per line and frame so
  dot crawl crawls.
- Decoder choice: notch filter (cheap TV: rainbows on fine stripes) or comb
  filter (cleaner, hanging dots on vertical color edges).
- Chroma bandwidth limits (I 1.3 MHz, Q 0.4 MHz), chroma delay, ringing from
  sharp lowpass filters, composite noise, snow, phase error (hue shift).

### 3. VHS tape + VCR
- **Recording as VHS records**: luma FM-modulated (3.4–4.4 MHz deviation) with
  limited bandwidth (~3 MHz → ~240 TV lines); chroma heterodyned down to
  **629 kHz color-under** (~0.5 MHz bandwidth: the color smear).
- **The tape is a surface**: a 2D defect map in tape coordinates (slanted
  helical tracks), seeded per cassette. Oxide flaws (dropouts with a spark),
  scratches at fixed heights, creases, mold bands, Vaseline. Because they live
  on the tape, they **come back in the same place** and sweep through the
  picture as the heads cross them.
- **Two heads with a history**: each head has its own dirt and wear, so
  alternate fields differ; clogs build up from a shedding tape and knock loose.
  Head-switching noise at the bottom of the frame.
- **Transport**: tracking servo following the control track, tension skew at
  the top, sticky-tape lurch, worn-transport wobble (wow/flutter on H timing),
  tracking knob that brings in noise bars, search mode.
- **Speeds** SP / LP / EP (narrower tracks → more noise and crosstalk).
- **Generations**: dub tape to tape over composite, up to 3 times.
- Tape and deck presets: Brand new, Used, Worn, Moldy, Chewed, Bootleg… /
  Clean, Dirty heads, Worn transport, Neglected.

### 4. TV set
- **RF input**: the signal through an antenna socket (console-style): tuner
  noise, edge fringes that crawl, mistuning (haze, color that fades and drops).
- **Sync circuits simulated**: losing H-sync tears lines; losing V-sync makes
  the picture roll; a weak signal bends the top (flagging). With healthy knobs,
  untouched.
- Color, sharpness, tuner smear.

### 5. CRT
- Own shaders (no RetroArch code): beam profile that widens with brightness
  (scanlines thin in darks, bloom in whites), aperture grille / slot / shadow
  mask, halation and glow, barrel curvature with vignette and rounded corners,
  phosphor persistence (short trail), convergence error, interlace.
- **Integer scale** and a "snap to scanline grid" size for exports.

## The app

- One page: preview on the left with a **compare split** (drag the line),
  sidebar on the right in signal order, a transport bar for video, a timeline
  that opens with **Animate**.
- **Timeline**: keyframes per look, easings (linear, in, out, in-out, hold),
  length and fps; scrubbing a video seeks the footage.
- **Export**: PNG (frame), Viewport (what the preview shows, zoom and all),
  MP4 with audio, GIF (own width/fps, size estimate). Loop count.
- **Presets** as JSON (whole setup + timeline), bundled looks, a share link
  (settings in the URL hash, never the media).
- Drop a file, or use the **webcam** live (a thing a web version can do that is
  fun: your face through a moldy tape in real time).
- Media never leaves the computer: everything runs in the page.

## Testing: measured, not eyeballed

Test patterns are generated in code: SMPTE bars, multiburst, zone plate,
pluge, a 1-pixel grid, a still photo, a short moving clip.

- **Healthy = identity**: each stage with healthy values returns the input
  within 1/255.
- **Bandwidth is measured**: run the multiburst through NTSC and VHS and check
  the response at each frequency against the target curves (VHS luma −3 dB near
  3 MHz, color-under ~0.5 MHz).
- **Determinism**: render the same frame twice → byte-identical.
- **Tape memory**: a flaw at tape position T appears at the same picture spot
  every time the tape passes T.
- **Golden frames**: a few hashed renders per preset to catch regressions.
- Tests run headless in Chrome (Playwright) against the same engine module.

## Phases

Each phase ends with something usable, tested, and shown on the page.

| Phase | What | Done when |
|---|---|---|
| 0 ✅ | Skeleton: WebGPU setup, load image/video/webcam, pass-through chain, compare split, param schema → sidebar, preset JSON, test patterns, Playwright harness | A dropped video plays through an empty chain at full speed, tests green |
| 1 ✅ | **CRT** + downscale (chunky/smooth) + integer scale | A sprite on a dark background looks like a real TV close-up |
| 2 ✅ | **NTSC** composite encode/decode, notch/comb, noise, dot crawl | Multiburst and bars measure right; dot crawl moves |
| 3 ✅ | **VHS + VCR**: FM luma, color-under, tape surface, heads, servo, speeds, generations | Flaws repeat at the same tape spot; bandwidth tests pass |
| 4 ✅ | **TV**: RF, sync loss, rolling, tearing, snow, mistuning | Healthy = identity; each glitch reachable from one knob |
| 5 ✅ | **Digital camera + codec**: sensor, DCT, I/P frames, loss, datamosh, Video 1 | The format presets read as their era at a glance |
| 6 ✅ | **Timeline + export**: keyframes, MP4 with audio, GIF, PNG, Viewport | Export frame = preview frame, byte for byte |
| 7 | **Site + looks**: landing page, 20+ bundled looks, share links, README; version the module URLs (an import map) so a deploy never mixes old and new modules from the browser cache | Published on GitHub Pages |
| 8 | *(optional)* **CLI + MCP**: the engine in Node/Deno with Dawn (`webgpu` package), `render`, `describe`, `looks`, and an MCP server so Claude can build looks | `claude mcp add` works and renders a clip |

Phase 1 comes first because the CRT is the most visible payoff and it forces
the preview, scaling and export-size questions early.

### Phase 0 notes (done 2026-12-12)

- Plain ES modules in `docs/`, no build step. Textures hold gamma-encoded
  values; the canvas format is non-sRGB, so values reach the screen as stored.
- Work textures are `rgba16float` (ping-pong pair); stages are compute passes.
  An identity stage exists only as a test hook (`engine.debugIdentityPasses`).
- Crop is the first real stage (aspect, zoom, centre). The work picture is
  capped at 2048 px on its long edge.
- Video frame index = round(mediaTime × 30), the `frame` every stage seeds from.
- Tests: `npm test` (Node, 17) and `npm run test:gpu` (headless Chrome with
  WebGPU, 10): identity Δ0 on all six patterns, determinism, crop, share link,
  video at 30 fps with one render per frame, no console errors.
- Theme buttons use `data-pick`, never `data-theme`: theme tokens are scoped
  by `[data-theme=…]`, and a button carrying that attribute picks them up.

### Phase 1 notes (done 2026-12-13)

- **Downscale**: width presets 256-720 (height from the picture's shape,
  never upscales). Chunky = exact area average; Smooth = Gaussian prefilter,
  sigma 0.6 output px. Measured on the multiburst at 640 → 320: 0.5 MHz 0.95,
  1 MHz 0.83, 2 MHz 0.45, 3 MHz 0.18, 3.58 MHz 0.09, 4.2 MHz 0.03.
- **CRT** in one compute pass, in linear light (gamma 2.2 decode/encode):
  barrel curvature with rounded, anti-aliased corners; two nearest scanlines
  lit by a Gaussian beam, sigma 0.25 line, widening to 0.5 with
  bloom × sqrt(luma); sideways Gaussian (softness) and per-channel offset
  (convergence); aperture / slot / shadow mask with brightness compensation;
  glow from a separable blur of the lines in linear light; vignette; gain;
  persistence = max(new, previous × p) from a two-texture history.
- All healthy = nearest-neighbour upscale by a whole number (Δ0 on all seven
  patterns).
- Preview draws the tube at the screen's own pixels ("fit"), or the largest
  whole multiple ("integer", toolbar). Exports will use **Export scale**
  (2-8×, default 4). Output capped at 4096 px.
- Scopes (theme A) read the signal going into the tube, not the tube.
- New test pattern: **Sprite**, our own pixel cassette on a dark ground.

### Phase 2 notes (done 2026-12-19)

- **Real sample grid**: 4 × fsc = 14.318 MHz, 754 samples per active line
  whatever the picture's width (narrower than 4:3 uses fewer, as a pillarbox
  would). All filters are set in MHz, so artifacts keep their real size.
  Lines are the picture's own rows. Lives in `docs/app/ntsc.js`, 5 compute
  passes: resample → transmit → separate → demodulate → output.
- **Transmit**: Y low-pass (Gaussian at the −3 dB point; **Ringing** blends in
  a Lanczos-windowed sinc that overshoots), I at the chroma bandwidth and Q at
  0.4/1.3 of it, QAM on the subcarrier (a quarter turn per sample, half a turn
  per line and per frame), noise.
- **Decoders**: *ideal* (no crosstalk), *notch* (9-tap band-pass
  ((1 − cos 4πf/FS)/2)²: exactly 0 at DC, 1 at fsc) and *1H comb* (half the
  difference with the line above, minus its own 0.6 MHz low-pass so vertical
  luma change goes back to luma). A first Gaussian band-pass leaked 15% of
  flat luma into chroma; a 1 MHz give-back still let dots through on vertical
  edges. Both measured, both replaced.
- **TV side**: synchronous demodulation, peaking (TV sharpness), chroma
  delay, hue error, saturation.
- Healthy (ideal decoder, 6 MHz luma, 2 MHz chroma, no ringing, noise, delay
  or hue) skips the stage: the picture is untouched.
- Measured: bars within 0/255 through a clean broadcast link; multiburst luma
  ideal 1.00 0.98 0.93 0.84 0.77 0.74 vs notch 0.99 0.95 0.61 0.12 0.06 0.20
  (0.5 … 4.2 MHz), rainbow strength 76 at 3.58 MHz vs 0 ideal; frame-to-frame
  luma change at the yellow|cyan edge notch 16.9, comb 2.0, flat 0; 0.5 µs
  delay = 6.09 px (want 6.08); hue 33° → 31.6°.

### Phase 3 notes (done 2026-12-19)

- `docs/app/vcr.js`, after the downscale, on the same 754-sample grid as the
  NTSC stage. 240p model: every picture row is a line of a field (240 visible
  from line 21 of 262.5), every frame a field, heads A and B in turn.
- **Record**: luma through a 3-lobe Lanczos low-pass (SP 3.0, LP 2.7, EP
  2.4 MHz; FM luma rolls off steeply, a Gaussian let 0.5 through at 4.2 MHz),
  streaky FM noise; chroma at 0.5 MHz (colour-under) with blotchy noise and a
  hue wobble per line. **Playback**: sharpness, 1H chroma comb (colour smears
  down a line), chroma 0.12 µs late.
- **The tape is a surface** in µm: along the track A = s · 97 mm + track ·
  pitch · cot 5.96°, across C = track · pitch (58 / 29 / 19.3 µm). Heads read
  5.8 µm per µs. Specks are *dropouts* (short, the compensator fills them from
  the line above and leaves a spark); scratches, creases and mold are *damage*
  (contact lost over many lines: noise the compensator cannot hide). A crease
  climbs 1.5 lines per field at SP, a third of that at EP; scratches stay at
  their height; rewinding replays every flaw exactly.
- **Deck**: head A twice as dirty as B; clogs per head in 12-field windows;
  tracking error grows along the field, so the noise bar sits at the bottom
  (+) or the top (−); transport wobble shifts lines and drifts the tracking;
  tension skew bends the top; head switching shifts and dirties the bottom 6
  lines. Generations 1–3, each on another tape (its own flaws).
- **Stills run like a tape**: while the NTSC or VCR stage is not healthy, a
  still's frame counter advances 30 per second (`__gl.freeze()` stops it for
  tests). The VCR stays off in the default look; turn it on in the sidebar.
- Measured: SP 1.00 1.00 0.96 0.58 0.27 0.06 and EP 1.00 1.00 0.84 0.22 0.02
  0.01 on the multiburst (0.5 … 4.2 MHz); colour edge 9 px vs luma 2 px;
  crease −18 rows in 6 frames at SP, −6 at EP (want −18.0, −6.0); dropout
  pixels 3045 with the compensator off, 108 (sparks) on; head switch from row
  469 of 480; 2 MHz 105.5 → 101.5 → 98.0 and noise 3.2 → 4.4 → 5.3 over three
  generations; 30 renders/s with three generations.

### Phase 4 notes (done 2026-12-21)

- `docs/app/tv.js`, after the VCR: one compute pass per pixel, in µs along
  the line (52.6 active, 63.5 whole, 10.9 of blanking before) and field lines
  (240 visible from line 21 of 262.5). No resampling, so an idle look stays
  exact.
- **Sync**: lock range 0.15 × (0.3 + 0.7 × signal). Vertical hold past it
  rolls the picture at (|v| − lock) × 40 lines per frame with the 22.5-line
  blanking bar running through. Horizontal hold inside it shifts the picture
  (4 µs per unit); past it the line slips 4 × (|h| − lock)² µs per line, so
  the picture shears into diagonal bands, one just past lock and a dozen at
  the end. Flagging bends the top. Roll and slip phases are reduced on the
  CPU in double precision.
- **Tuner**: fine tuning + softens (−3 dB from 4.2 down to 0.8 MHz) and fades
  the colour (× 1 − t); − rings, sends edge detail into the chroma on the
  subcarrier's phase (fringes that crawl) and drifts three sound bars.
  Ghost = (direct + g · late) / (1 + g), late by 0.5–6 µs. Interference: a
  1.7 MHz diagonal beat. Snow with ~4 MHz of bandwidth (correlated over
  0.12 µs, whatever the width), amplitude (1 − signal)^1.3, coloured
  confetti until the colour killer cuts in below ~0.3, flickering at the edge.
- **Knobs**: brightness and contrast.
- `inert` params (VCR cassette, ghost delay) and `isIdle()`: a stage is
  skipped when every param but the inert ones is healthy.
- Default look: signal 0.92, a touch of snow.
- Measured: luma σ 0.0 → 3.2 → 19.3 → 36.3 → 56.1 for signal 1, 0.9, 0.6,
  0.35, 0.15, colour 78 at 0.6 and 0.0 at 0.15; 3 MHz 0.78 → 0.51 → 0.09 at
  tuning +0.3/+0.6/+0.9, colour × 0.40 at +0.6; ghost at 37 px for 3 µs (want
  36.5); interference every 7 px (want 7.2); blanking bar 45 rows (want 45.0),
  −28 rows per frame (want −28.0); H hold 0.1 shifts every row 5 px (want 5);
  brightness/contrast fit 0.800 · in + 25.4 (want 0.8, 25.5).

### Phase 5 notes (done 2026-12-21)

- `docs/app/digital.js`, right after the crop. A `DigitalStage` object keeps
  the codec's state between renders.
- **Sensor** at the capture width (smooth downscale first): camera move
  (pan, zoom, swirl, shake; affine plus swirl, computed per frame on the
  CPU), ideal / Bayer RGGB with bilinear demosaic / 90s camcorder (colour
  from two lines and three pixels, half a pixel late), low-light grain added
  at the photosites, CCD smear down columns with clipped highlights (luma
  over 0.95; a first version counted anything over 0.9 and streaked the
  whole test card).
- **DCT codec**: 16 × 16 macroblocks, integer vectors by a coarse-to-fine
  search (every second vector, then the 8 around the best; SAD on every
  second pixel plus a vector cost); 8 × 8 DCT of Y, Cb, Cr at 4:4:4 / 4:2:2 /
  4:2:0 / 4:1:1, JPEG Annex K tables scaled by quality; bits estimated per
  coefficient and per coded block; a rate controller on the GPU (scale ×
  √(bits / target) per frame, clamped) under a bitrate cap.
- **Two references**: the encoder's and the decoder's. Lost packets (runs of
  8 macroblocks) decode green on a keyframe (zeroed YCbCr) and stale after;
  the encoder never knows, so the damage rides the vectors until the next
  keyframe. Datamosh drops every keyframe after the first: the encoder
  moves on, the decoder keeps the old pixels.
- **Video 1**: 4 × 4 blocks, one or two RGB555 colours split at the mean
  brightness; blocks close to the encoder's last picture are skipped.
- **Recompressions**: extra keyframe encodes, the grid shifted 3 px each.
- **Time**: the next frame predicts from the last; the same frame again is
  the cached result; anything else restarts the chain on a keyframe (as a
  player does after a seek). A still replays up to 4 skipped frames, so the
  chain does not depend on the preview's speed.
- **Formats** (`formats` on the stage in the schema, a menu at the top of
  the stage): Webcam 2005, Video call, MiniDV, Early web, CD-ROM. The menu
  shows "Custom" once a knob moves off a format.
- Measured: PSNR 26.0 → 31.3 → 33.9 → 37.5 dB for quality 10 → 90; colour
  error at a vertical edge 0.3 (4:4:4) to 38.8 (4:1:1); 81% of 453 textured
  macroblocks carry the pan's (−2, 0); loss: 23% green on the keyframe,
  damage growing 15% → 28% until the next keyframe; datamosh 6.9–7.1 dB
  against the new scene where the keyframe gives 29.5–31.2 dB; 103% of a
  200 kbit/s budget spent at 320 × 240, quantizer × 2.48 panning vs × 0.31
  still; Bayer false colour 39.9 vs 0.0; smear lifts the most-clipped column
  by 93 where a clean column moves 3; Video 1 ≤ 2 colours a block, all
  15-bit; 32.5 → 26.7 dB over 1 → 8 encodes; chains replay exactly.
  Per frame on this Mac: Video call 8.0 ms, Webcam 2.7, Early web 2.3,
  MiniDV 1.9, CD-ROM 0.7.

### Phase 6 notes (done 2026-12-22)

- **Timeline** (`docs/app/timeline.js`, pure): a key is a whole look at a
  moment on the 30 fps grid, plus the easing to the next one (linear, in,
  out, in-out, hold). Numbers interpolate, whole-number params round, menus
  and switches hold. Stills loop over a length you set (up to 60 s); a video
  brings its own. Changing any control away from a key makes a key there and
  pauses. Keys drag, move with the arrow keys, go with Delete. Presets and
  share links carry them (`k=` in the hash). The webcam has no timeline.
- **Export** (`docs/app/export.js`): PNG at the export scale, PNG of the
  view, GIF, MP4. The clip runs from its first frame, in order, through the
  same engine; each picture is read back and handed to the encoder.
  - *Preview = export*: measured, 0 bytes differ over 15 frames of a still
    with every stage on and trails, and over 12 frames of a 640 × 480 video.
  - It holds for a preview that shows every frame. If the preview drops
    frames, or starts midway, the codec and the phosphor have another past.
  - The PNG of a frame has no phosphor trail (the tube is redrawn at another
    size).
  - Files that do not say their colour space: the browser's player guesses
    BT.601 or 709 by size, its decoder always 709. The export tells the
    decoder what the player guessed, and asks for the hardware decoder: a
    software-decoded frame gets its colour upsampled differently (videos too
    small for the hardware, like 320 × 240: 1.8/255 on average).
- **MP4**: H.264 through WebCodecs, else HEVC, AV1 or VP9; muxed by mediabunny
  (vendored in `docs/vendor`, MPL-2.0, loaded on demand). AAC, MP3 and Opus
  sound is copied packet by packet, not encoded again; anything else becomes
  AAC. Video keeps its own frame times.
- **GIF** (`docs/app/gif.js`, own, in a worker): one median-cut palette per
  clip (exact when 255 colours are enough), ordered / diffusion / no dither,
  unchanged pixels transparent, box scaling in linear light. Size estimate
  from the first five frames (526 KB for a real 524).
- **Engine**: drawing the same frame twice no longer fades the phosphor's
  trail, and a jump in time drops it. The codec's stream survives a knob
  turning, so digital params can be keyframed.
- Bug the tests caught: the engine refused decoded frames (they have no
  `readyState`) and a video export repeated the preview's last picture.

### Phase 7 notes (done)

- **The app moved to `docs/studio/`**; the home page is `docs/index.html`.
  Old share links (`#…l=` or `#…k=`) are forwarded to `studio/`.
- **Looks** (`docs/app/looks.js`): 30, as differences from the defaults, in
  five groups; three move with the timeline. A look keeps the visitor's crop.
  `#look=<id>&scene=<pattern>` opens one. Thumbnails come from the app's own
  engine (`tools/render-looks.mjs`).
- **Scenes** (`docs/app/scenes.js`): a birthday party and a street at night,
  drawn in code. Test patterns measure; scenes show what the gear does to a
  picture. The party is now what the app opens with.
- **Versions** (`tools/stamp.mjs`): an import map gives each module
  `?v=<hash>`; styles and entry modules carry it too. Workers do not see
  import maps, so the GIF worker passes on the version of `export.js`, which
  also covers `gif.js` and `gif-worker.js`. Stale stamps fail `npm test`.
- **Home page**: the real engine plays eight looks. Without WebGPU, or with
  reduced motion, it shows the stills.
- Still open: only Chrome on a Mac was tested, and `docs/sources.md` is not
  written.

## Licensing and credits

- Written from scratch. NTSCRT (MIT), ntsc-rs and librashader (MPL-2.0) are
  references for **what** to simulate; no code is copied. If any algorithm is
  ported later, check that project's license first and credit it in
  `LICENSING.md`.
- Technical sources go in `docs/sources.md` (NTSC/SMPTE 170M, VHS format
  specs, service manuals), so every number in the code has a citation.

## Look: all three directions, switchable

The mood board (`docs/moodboard/`) proposed three directions. **All three
ship**, as themes the visitor switches between on the site:

- **A · Signal bench**: rack units, LEDs, live waveform monitor + vectorscope.
- **B · Late fee**: an invented video store: spines, stickers, tape counter.
- **C · Service manual**: paper, block diagram, parts-list controls, figures.

Consequences for the build:

- The app's structure (preview, stages in signal order, timeline, export) is
  one HTML tree; a theme changes CSS tokens, fonts and a few theme-only
  decorations (A's scopes panel, B's shelf, C's block diagram), never the
  controls or the engine.
- The param schema stays the single source: each theme only decides how a
  control looks (A: knob + readout, B: typed label, C: parts-list row).
- The chosen theme is kept in `localStorage` and in the share link.
- The six rules from the mood board apply to every theme (picture is the
  hero, dark well around the preview, no glitch on the UI, no real brands).

## Open decisions

- **Name** (below).
- **Repo**: github.com/saulofilho/generation-loss, Pages from `main` `/docs`.

## Names

Ideas: **GENERATION LOSS**, **TRACKING**, **DUB**, **COLOR-UNDER**,
**HEAD CLOG**, **4×FSC**, **SP/LP/EP**, **BLUE SCREEN AT 3AM**.
