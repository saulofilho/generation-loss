# GENERATION LOSS

Run pictures and video through **simulated video gear** in the browser: a
digital camera and its codec, an NTSC composite signal, a VHS tape in a tired
deck, a TV that glitches, and a CRT. Nothing is drawn on top: each stage
simulates the gear, so the artifacts combine the way real ones did.

Status: planning. See [PLAN.md](PLAN.md) for the design and phases, and the
[mood board](https://saulofilho.github.io/generation-loss/moodboard/) for the
three interface themes (Signal bench, Late fee, Service manual) that the site
will let you switch between.

Everything runs in the page; media never leaves your computer.

## Run locally

```sh
python3 -m http.server 9023 --directory docs
```

Then open http://localhost:9023/.

## Credits

Inspired by [NTSCRT](https://github.com/finnmckenty/NTSCRT). Written from
scratch; no code is copied from it, ntsc-rs or librashader.
