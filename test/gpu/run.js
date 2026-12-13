// GPU tests: the real page in headless Chrome with WebGPU.
//   npm run test:gpu            (needs Google Chrome installed)
// Measured, not eyeballed: each check reads pixels back and compares numbers.
// Screenshots of each theme go to test-results/.

import http from "node:http";
import { readFile, mkdir } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const MIME = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json",
  ".mp4": "video/mp4", ".png": "image/png", ".svg": "image/svg+xml" };

function serve() {
  const srv = http.createServer(async (req, res) => {
    let path = decodeURIComponent(new URL(req.url, "http://x").pathname);
    const base = path.startsWith("/fixtures/") ? join(ROOT, "test") : join(ROOT, "docs");
    if (path.endsWith("/")) path += "index.html";
    const file = normalize(join(base, path));
    if (!file.startsWith(base)) { res.writeHead(403).end(); return; }
    try {
      const body = await readFile(file);
      res.writeHead(200, { "content-type": MIME[extname(file)] || "application/octet-stream", "accept-ranges": "none" });
      res.end(body);
    } catch { res.writeHead(404).end("not found"); }
  });
  return new Promise((ok) => srv.listen(0, "127.0.0.1", () => ok(srv)));
}

const results = [];
const only = process.argv[2] ? new RegExp(process.argv[2], "i") : null;
async function check(name, fn) {
  if (only && !only.test(name)) return;
  const t0 = Date.now();
  try { const note = await fn(); results.push({ name, ok: true }); console.log(`✔ ${name}${note ? ` — ${note}` : ""} (${Date.now() - t0} ms)`); }
  catch (e) { results.push({ name, ok: false }); console.log(`✖ ${name}\n    ${e.message}`); }
}
const assert = (c, msg) => { if (!c) throw new Error(msg); };

const srv = await serve();
const base = `http://127.0.0.1:${srv.address().port}/`;
await mkdir(join(ROOT, "test-results"), { recursive: true });
const browser = await chromium.launch({ channel: "chrome", headless: true,
  args: ["--enable-unsafe-webgpu", "--autoplay-policy=no-user-gesture-required"] });
const page = await browser.newPage({ viewport: { width: 1400, height: 900 }, deviceScaleFactor: 1 });
const errors = [];
page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
page.on("pageerror", (e) => errors.push(e.message));

const ready = () => page.waitForFunction(() => window.__gl && (window.__gl.engine || window.__gl.error), null, { timeout: 15000 });

// Helpers installed in the page once it has loaded.
const HELPERS = `(async () => {
  const L = await import("/app/look.js");
  window.__t = {
    healthy: (patch = {}) => {
      const h = L.healthyLook();
      for (const [k, v] of Object.entries(patch)) Object.assign(h[k], v);
      return h;
    },
    // set a look and a CRT scale, render once, read a texture
    async run(look, which = "final", crtScale = 2, maxW = 0) {
      const g = window.__gl;
      g.engine.setView({ crtScale });
      g.setLook(look); g.renderNow();
      return g.engine.readPixels(which, maxW);
    },
    lum: (img, x, y) => { const i = (y * img.width + x) * 4; return 0.299 * img.data[i] + 0.587 * img.data[i + 1] + 0.114 * img.data[i + 2]; },
    maxDiff(a, b) {
      if (a.width !== b.width || a.height !== b.height) return { size: [a.width, a.height, b.width, b.height] };
      let m = 0; for (let i = 0; i < a.data.length; i++) { const d = Math.abs(a.data[i] - b.data[i]); if (d > m) m = d; }
      return { max: m };
    },
  };
})()`;

async function load(hash = "") {
  await page.goto(`${base}${hash}`);
  await ready();
  await page.evaluate(HELPERS);
}

for (const t of ["a", "b", "c"]) {
  await check(`theme ${t.toUpperCase()} loads with WebGPU and no errors`, async () => {
    errors.length = 0;
    await load(`#t=${t}`);
    const info = await page.evaluate(() => ({ err: window.__gl.error, gpu: window.__gl.engine?.gpuName, theme: document.body.dataset.theme,
      stages: document.querySelectorAll(".stage").length, ready: document.querySelectorAll('.stage[data-ready="true"]').length }));
    assert(!info.err, info.err);
    assert(info.theme === t, `theme is ${info.theme}`);
    assert(info.stages === 7 && info.ready === 3, `${info.stages} stages, ${info.ready} ready`);
    await page.waitForTimeout(400);
    await page.screenshot({ path: join(ROOT, `test-results/theme-${t}.png`) });
    assert(errors.length === 0, errors.join(" | "));
    return info.gpu;
  });
}

await check("the healthy look leaves every pattern untouched (CRT = whole-number upscale)", async () => {
  const out = await page.evaluate(async () => {
    const T = window.__t, g = window.__gl, names = ["card", "sprite", "bars", "multiburst", "zoneplate", "ramp", "grid"], r = {};
    g.engine.debugIdentityPasses = 3;
    for (const n of names) {
      await g.setPattern(n);
      const src = await g.engine.readPixels("source");
      const fin = await T.run(T.healthy(), "final", 3, src.width);
      const big = await g.engine.readPixels("final");
      r[n] = { ...T.maxDiff(src, fin), size: [big.width, big.height] };
    }
    g.engine.debugIdentityPasses = 0;
    return r;
  });
  for (const [n, r] of Object.entries(out)) {
    assert(r.max !== undefined && r.max <= 1, `${n}: ${JSON.stringify(r)}`);
    assert(r.size[0] === 1920 && r.size[1] === 1440, `${n}: CRT output ${r.size}`);
  }
  return Object.entries(out).map(([n, r]) => `${n} Δ${r.max}`).join(", ");
});

await check("the default look renders the same frame to the same pixels", async () => {
  const r = await page.evaluate(async () => {
    const g = window.__gl, L = await import("/app/look.js");
    await g.setPattern("card");
    const a = await window.__t.run(L.defaultLook(), "final", 4);
    const b = await window.__t.run(L.defaultLook(), "final", 4);
    return { same: a.data.length === b.data.length && a.data.every((v, i) => v === b.data[i]), size: [a.width, a.height] };
  });
  assert(r.same, "two renders differ");
  assert(r.size[0] === 1280 && r.size[1] === 960, `size ${r.size}`);
  return `${r.size[0]} × ${r.size[1]}`;
});

await check("square crop takes the centre of a 4:3 source", async () => {
  const r = await page.evaluate(async () => {
    const T = window.__t, g = window.__gl; await g.setPattern("grid");
    const fin = await T.run(T.healthy({ crop: { aspect: "1:1" } }), "orig");
    const src = await g.engine.readPixels("source");
    let m = 0;
    for (let y = 0; y < fin.height; y++) for (let x = 0; x < fin.width; x++) for (let c = 0; c < 3; c++) {
      const d = Math.abs(fin.data[(y * fin.width + x) * 4 + c] - src.data[(y * src.width + x + 80) * 4 + c]); if (d > m) m = d;
    }
    return { size: [fin.width, fin.height], m };
  });
  assert(r.size[0] === 480 && r.size[1] === 480, `size ${r.size}`);
  assert(r.m <= 1, `crop differs by ${r.m}`);
});

await check("chunky downscale is the exact block average", async () => {
  const r = await page.evaluate(async () => {
    const T = window.__t, g = window.__gl; await g.setPattern("multiburst");
    const sig = await T.run(T.healthy({ downscale: { width: "320", mode: "chunky" } }), "signal");
    const src = await g.engine.readPixels("source");
    let m = 0;
    for (let y = 0; y < sig.height; y++) for (let x = 0; x < sig.width; x++) for (let c = 0; c < 3; c++) {
      let s = 0;
      for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) s += src.data[((2 * y + dy) * src.width + 2 * x + dx) * 4 + c];
      const d = Math.abs(sig.data[(y * sig.width + x) * 4 + c] - s / 4); if (d > m) m = d;
    }
    return { size: [sig.width, sig.height], m };
  });
  assert(r.size[0] === 320 && r.size[1] === 240, `size ${r.size}`);
  assert(r.m <= 1, `differs from the block average by ${r.m}`);
});

await check("smooth downscale keeps low frequencies and removes the ones that would alias", async () => {
  const r = await page.evaluate(async () => {
    const T = window.__t, g = window.__gl; await g.setPattern("multiburst");
    const P = await import("/app/patterns.js");
    const amp = (img) => {
      const groups = P.MULTIBURST_CYCLES.length, gw = img.width / (groups + 1), y = img.height >> 1, out = [];
      for (let k = 0; k < groups; k++) {
        const a = Math.round((k + 1.2) * gw), b = Math.round((k + 1.8) * gw);
        let lo = 255, hi = 0;
        for (let x = a; x < b; x++) { const v = img.data[(y * img.width + x) * 4]; lo = Math.min(lo, v); hi = Math.max(hi, v); }
        out.push((hi - lo) / 2);
      }
      return out;
    };
    const src = amp(await g.engine.readPixels("source"));
    const smooth = amp(await T.run(T.healthy({ downscale: { width: "320", mode: "smooth" } }), "signal"));
    const chunky = amp(await T.run(T.healthy({ downscale: { width: "320", mode: "chunky" } }), "signal"));
    return { mhz: P.MULTIBURST_MHZ, smooth: smooth.map((v, i) => v / src[i]), chunky: chunky.map((v, i) => v / src[i]) };
  });
  const s = r.smooth, last = s.length - 1;
  assert(s[0] >= 0.9, `0.5 MHz kept at ${s[0].toFixed(2)}`);
  assert(s[last] <= 0.1, `4.2 MHz still at ${s[last].toFixed(2)}`);
  assert(r.chunky[last] > s[last] + 0.2, `chunky should alias more: ${r.chunky[last].toFixed(2)} vs ${s[last].toFixed(2)}`);
  return r.mhz.map((m, i) => `${m} MHz ${s[i].toFixed(2)}`).join(", ");
});

// Depth of the gap between two scanlines, as min/max over one line period,
// at column x (screen px) around source line L, with k screen px per line.
const GAP = `(img, x, L, k) => {
  let lo = 1e9, hi = 0;
  for (let y = L * k; y < (L + 1) * k; y++) { const v = window.__t.lum(img, x, y + (k >> 1)); lo = Math.min(lo, v); hi = Math.max(hi, v); }
  return lo / hi;
}`;

await check("scanlines leave gaps, and beam bloom fills them only where it is bright", async () => {
  const r = await page.evaluate(async (GAP) => {
    const T = window.__t, g = window.__gl, gap = eval(GAP), k = 6; await g.setPattern("ramp");
    const look = (bloom) => T.healthy({ downscale: { width: "320", mode: "chunky" }, crt: { scanlines: 1, bloom } });
    const at = (img, sx) => gap(img, sx * k + (k >> 1), 20, k);
    const b0 = await T.run(look(0), "final", k), b1 = await T.run(look(1), "final", k);
    return { b0: [at(b0, 300), at(b0, 80)], b1: [at(b1, 300), at(b1, 80)] };
  }, GAP);
  const f = (a) => a.map((v) => v.toFixed(2)).join("/");
  assert(r.b0[0] < 0.65 && r.b0[1] < 0.65, `no bloom: gaps bright/dark ${f(r.b0)}, want < 0.65`);
  assert(Math.abs(r.b0[0] - r.b0[1]) < 0.06, `no bloom: gaps should not depend on brightness, ${f(r.b0)}`);
  assert(r.b1[0] > r.b1[1] + 0.15, `bloom: bright gap ${r.b1[0].toFixed(2)} should fill more than dark ${r.b1[1].toFixed(2)}`);
  return `gap min/max — no bloom ${f(r.b0)}, full bloom ${f(r.b1)} (bright/dark)`;
}, );

await check("the aperture grille lights one phosphor colour per screen column", async () => {
  const r = await page.evaluate(async () => {
    const T = window.__t, g = window.__gl; await g.setPattern("ramp");
    const img = await T.run(T.healthy({ crt: { mask: "aperture", maskStrength: 1 } }), "final", 3);
    const y = 30, seq = [];
    for (let x = 1890; x < 1899; x++) {
      const i = (y * img.width + x) * 4, c = [img.data[i], img.data[i + 1], img.data[i + 2]];
      seq.push(c.indexOf(Math.max(...c)) + (Math.max(...c) > 200 && c.filter((v) => v < 40).length === 2 ? 0 : 10));
    }
    return seq;
  });
  for (let i = 0; i < r.length; i++) assert(r[i] === (1890 + i) % 3, `column ${1890 + i}: ${r.join(",")}`);
  return r.map((c) => "RGB"[c]).join("");
});

await check("curvature bends the corners into the bezel and keeps the centre", async () => {
  const r = await page.evaluate(async () => {
    const T = window.__t, g = window.__gl; await g.setPattern("card");
    const flat = await T.run(T.healthy(), "final", 2), bent = await T.run(T.healthy({ crt: { curvature: 1 } }), "final", 2);
    const px = (img, x, y) => [...img.data.slice((y * img.width + x) * 4, (y * img.width + x) * 4 + 3)];
    return { corner: px(bent, 2, 2), centre: [px(flat, 640, 480), px(bent, 640, 480)] };
  });
  assert(r.corner.every((v) => v === 0), `corner is ${r.corner}`);
  assert(r.centre[0].every((v, i) => Math.abs(v - r.centre[1][i]) <= 2), `centre moved: ${JSON.stringify(r.centre)}`);
});

await check("glow spreads light from bright lines into dark areas", async () => {
  const r = await page.evaluate(async () => {
    const T = window.__t, g = window.__gl; await g.setPattern("grid");
    const off = await T.run(T.healthy(), "final", 2), on = await T.run(T.healthy({ crt: { glow: 1 } }), "final", 2);
    return { off: T.lum(off, 2 * 8, 2 * 8), on: T.lum(on, 2 * 8, 2 * 8), far: T.lum(on, 2 * 8 + 1, 2 * 24 + 1) };
  });
  assert(Math.abs(r.off - 16) <= 1, `without glow ${r.off}`);
  assert(r.on > r.off + 8, `with glow only ${r.on.toFixed(1)}`);
  return `dark cell ${r.off.toFixed(0)} → ${r.on.toFixed(0)}`;
});

await check("persistence keeps a trail of the previous frame", async () => {
  const r = await page.evaluate(async () => {
    const T = window.__t, g = window.__gl, run = async (p) => {
      await g.setPattern("card"); await T.run(T.healthy({ crt: { persistence: p } }), "final", 2);
      g.swapPattern("sprite"); return T.run(T.healthy({ crt: { persistence: p } }), "final", 2);
    };
    const a = await run(0.9), b = await run(0);
    let below = 0, sa = 0, sb = 0;
    for (let i = 0; i < a.data.length; i += 4) for (let c = 0; c < 3; c++) {
      if (a.data[i + c] < b.data[i + c] - 1) below++;
      sa += a.data[i + c]; sb += b.data[i + c];
    }
    const n = a.data.length / 4 * 3;
    return { below, ma: sa / n, mb: sb / n };
  });
  assert(r.below === 0, `${r.below} values darker than without persistence`);
  assert(r.ma > r.mb + 2, `mean ${r.ma.toFixed(1)} vs ${r.mb.toFixed(1)}`);
  return `mean ${r.mb.toFixed(1)} → ${r.ma.toFixed(1)}`;
});

await check("integer scale draws whole screen pixels per source pixel", async () => {
  const r = await page.evaluate(async () => {
    const g = window.__gl, L = await import("/app/look.js");
    await g.setPattern("sprite"); g.engine.setView({ crtScale: null }); g.setInteger(true); g.setLook(L.defaultLook()); g.renderNow();
    const out = { sig: g.engine.signalSize, scr: g.engine.screenSize, scale: g.engine.rect.scale };
    g.setInteger(false); g.renderNow();
    out.fit = g.engine.screenSize; out.canvas = [g.engine.canvas.width, g.engine.canvas.height];
    return out;
  });
  assert(r.scr.w % r.sig.w === 0 && r.scr.h % r.sig.h === 0, JSON.stringify(r));
  assert(r.scale === 1, `presented at ${r.scale}`);
  assert(r.fit.w >= r.scr.w, JSON.stringify(r));
  return `${r.sig.w}×${r.sig.h} → ${r.scr.w}×${r.scr.h} (integer), ${r.fit.w}×${r.fit.h} (fit)`;
});

await check("compare split renders", async () => {
  await page.evaluate(() => { window.__gl.setCompare(true); window.__gl.renderNow(); window.__gl.setCompare(false); });
  assert(errors.length === 0, errors.join(" | "));
});

await check("a share link restores the look and theme", async () => {
  await page.evaluate(() => { window.__gl.setTheme("b"); window.__gl.setLook({ crop: { aspect: "9:16", y: 0.3 }, crt: { mask: "slot" } }); });
  const url = page.url();
  await page.goto("about:blank"); await load(url.slice(base.length));
  const r = await page.evaluate(() => ({ t: document.body.dataset.theme, crop: window.__gl.look.crop, mask: window.__gl.look.crt.mask }));
  assert(r.t === "b", `theme ${r.t}`);
  assert(r.crop.aspect === "9:16" && r.crop.y === 0.3 && r.mask === "slot", JSON.stringify(r));
  await page.evaluate(async () => window.__gl.setLook((await import("/app/look.js")).defaultLook()));
});

await check("a video plays through the default look at full speed", async () => {
  const r = await page.evaluate(async () => {
    const g = window.__gl; g.engine.setView({ crtScale: null });
    await g.loadUrl("/fixtures/clip-320x240-30fps.mp4", "clip");
    const v = g.source.element;
    await new Promise((ok) => setTimeout(ok, 300));
    const f0 = g.stats.videoFrames, r0 = g.stats.rendered, t0 = performance.now();
    await new Promise((ok) => setTimeout(ok, 2000));
    const secs = (performance.now() - t0) / 1000;
    return { frames: g.stats.videoFrames - f0, renders: g.stats.rendered - r0, secs, paused: v.paused,
      screen: [g.engine.screenSize.w, g.engine.screenSize.h] };
  });
  assert(!r.paused, "video is paused");
  const fps = r.frames / r.secs;
  assert(fps >= 25, `only ${fps.toFixed(1)} video frames per second reached the page`);
  assert(r.renders >= r.frames * 0.9, `${r.renders} renders for ${r.frames} video frames`);
  return `${fps.toFixed(1)} fps at ${r.screen.join(" × ")}, ${r.renders} renders / ${r.frames} frames`;
});

await check("no console errors during the run", async () => assert(errors.length === 0, errors.join(" | ")));

await browser.close();
srv.close();
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
