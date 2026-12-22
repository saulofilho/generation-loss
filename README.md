# GENERATION LOSS

Run pictures and video through **simulated video gear** in the browser: a
digital camera and its codec, an NTSC composite signal, a VHS tape in a tired
deck, a TV that glitches, and a CRT. Nothing is drawn on top: each stage
simulates the gear, so the artifacts combine the way real ones did.

**Status: Phase 6 (timeline and export).** The app opens images, videos, the webcam and
seven test patterns, crops them, and runs them through simulated gear:

- **Digital camera and codec**: Bayer or 90s camcorder sensor, low-light
  grain, CCD smear; camera moves so stills have motion; DCT blocks with
  keyframes and motion-predicted frames, chroma subsampling, a bitrate cap,
  packet loss (green blocks, damage that rides the motion), datamosh,
  Video 1's two-colour blocks, recompressions. Formats: Webcam 2005, Video
  call, MiniDV, Early web, CD-ROM.
- **NTSC composite**: brightness and colour share one signal on a 3.58 MHz
  subcarrier: colour bleed, rainbows on fine stripes, crawling dots on colour
  edges, ringing, noise, hue error; notch or comb decoder.
- **Downscale** to a retro resolution, smooth or chunky.
- **VHS tape and deck**: SP/LP/EP, colour smear, FM noise; dropouts,
  scratches, creases and mold that live on the tape and come back in the same
  place; dirty and clogged heads, tracking bars, head-switching noise, up to
  three generations of dubs.
- **TV set**: snow and the colour killer on a weak signal, fine tuning
  (soft and faded one way, ringing and sound bars the other), ghosts,
  interference; vertical hold that rolls the picture, horizontal hold that
  tears it into diagonal bands, flagging; brightness and contrast.
- **CRT**: a beam that widens with brightness, scanline gaps, aperture
  grille, slot or shadow mask, glow, convergence error, curvature, vignette
  and phosphor persistence. **Integer** snaps the scanlines to whole screen
  pixels.

**Animate** pins whole looks to moments and moves between them, on stills and
videos. **Export** saves an MP4 (with the video's own sound), a GIF or a PNG,
and the frames in the file are the frames of the preview.

Stills run like a tape while the look moves. Three switchable themes:
**A · Signal bench**, **B · Late fee** and **C · Service manual**. The simulation stages land phase by phase; see
[PLAN.md](PLAN.md) and the [mood board](https://saulofilho.github.io/generation-loss/moodboard/).

Needs WebGPU: Chrome or Edge 113+, Safari 26+, Firefox 141+.

Everything runs in the page; media never leaves your computer.

## Run locally

```sh
python3 -m http.server 9023 --directory docs
```

Then open http://localhost:9023/. There is no build step: the site is plain
ES modules in `docs/`.

## Tests

```sh
npm install
npm test          # schema, presets, share links, geometry, timeline, GIF (Node)
npm run test:gpu  # the real page in headless Chrome with WebGPU
```

The GPU tests need Google Chrome installed. They measure: with every knob
healthy, each test pattern comes out unchanged (the CRT only scales it by a
whole number); chunky downscale equals the exact block average; smooth
downscale keeps 0.5 MHz (95%) and removes 4.2 MHz (3%) of the multiburst;
scanline gaps, and bloom filling them only on bright lines; the aperture
grille's R, G, B columns; curvature, glow and persistence; integer scale;
the same frame always rendering to the same pixels; share links; a 30 fps
video reaching the screen at full speed; and exported frames against the
preview's, byte for byte. Screenshots of the three themes go to `test-results/`.

## Layout

```
docs/index.html     the app
docs/app/schema.js  every control, in signal order (single source of truth)
docs/app/look.js    looks, presets, share links (pure, tested in Node)
docs/app/engine.js  WebGPU: source -> crop -> stages -> screen, read-back
docs/app/timeline.js keys, easings, interpolation (pure)
docs/app/export.js  PNG, GIF, MP4; gif.js is the GIF encoder
docs/vendor/        mediabunny (MPL-2.0), reads and writes MP4
docs/app/ui.js      sidebar built from the schema; app.css holds the themes
docs/moodboard/     the mood board
test/               unit tests, GPU tests, a small video fixture
```

## Credits

Inspired by [NTSCRT](https://github.com/finnmckenty/NTSCRT). Written from
scratch; no code is copied from it, ntsc-rs or librashader.
