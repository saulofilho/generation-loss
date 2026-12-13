# GENERATION LOSS

Run pictures and video through **simulated video gear** in the browser: a
digital camera and its codec, an NTSC composite signal, a VHS tape in a tired
deck, a TV that glitches, and a CRT. Nothing is drawn on top: each stage
simulates the gear, so the artifacts combine the way real ones did.

**Status: Phase 0 (skeleton).** The app opens images, videos, the webcam and
six test patterns, crops them, and shows them through an empty chain in one
of three switchable themes: **A · Signal bench**, **B · Late fee** and
**C · Service manual**. The simulation stages land phase by phase; see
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
npm test          # schema, presets, share links, geometry (Node)
npm run test:gpu  # the real page in headless Chrome with WebGPU
```

The GPU tests need Google Chrome installed. They check that every test
pattern survives the chain unchanged, that the same frame renders to the same
pixels, the crop, share links, and that a 30 fps video reaches the screen at
full speed. Screenshots of the three themes go to `test-results/`.

## Layout

```
docs/index.html     the app
docs/app/schema.js  every control, in signal order (single source of truth)
docs/app/look.js    looks, presets, share links (pure, tested in Node)
docs/app/engine.js  WebGPU: source -> crop -> stages -> screen, read-back
docs/app/ui.js      sidebar built from the schema; app.css holds the themes
docs/moodboard/     the mood board
test/               unit tests, GPU tests, a small video fixture
```

## Credits

Inspired by [NTSCRT](https://github.com/finnmckenty/NTSCRT). Written from
scratch; no code is copied from it, ntsc-rs or librashader.
