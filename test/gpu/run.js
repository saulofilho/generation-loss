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
// A filter ("digital") or a part ("--part=1"): 1 is the stages, 2 is video,
// timeline and export, 3 is the site. The page always loads first.
const part = process.argv.find((a) => a.startsWith("--part="))?.slice(7), filter = process.argv.slice(2).find((a) => !a.startsWith("--"));
const LATE = /^(Export|Timeline|a video plays|a still runs)/, ALWAYS = /console errors|theme/i;
const only = filter ? new RegExp(filter, "i") : part ? { test: (n) => (n.startsWith("Site") ? "3" : LATE.test(n) ? "2" : "1") === part } : null;
async function check(name, fn) {
  if (only && !ALWAYS.test(name) && !only.test(name)) return;
  const t0 = Date.now(); let timer;
  try { const note = await Promise.race([fn(), new Promise((_, no) => { timer = setTimeout(() => no(new Error("timed out after 60 s")), 60000); })]); results.push({ name, ok: true }); console.log(`✔ ${name}${note ? ` — ${note}` : ""} (${Date.now() - t0} ms)`); }
  catch (e) { results.push({ name, ok: false }); console.log(`✖ ${name}\n    ${e.message}`); }
  finally { clearTimeout(timer); }
}
const assert = (c, msg) => { if (!c) throw new Error(msg); };

const srv = await serve();
const site = `http://127.0.0.1:${srv.address().port}/`, base = site + "studio/";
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
  window.__gl.freeze?.(true);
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
    assert(info.stages === 7 && info.ready === 7, `${info.stages} stages, ${info.ready} ready`);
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

// ---- NTSC (Phase 2) ----
// A clean broadcast link: notch decoder, broadcast bandwidths, nothing else.
const NT = `(p = {}) => window.__t.healthy({ ntsc: Object.assign({ decoder: "notch", lumaBw: 4.2, chromaBw: 1.3, ringing: 0,
  sharpen: 0, noise: 0, chromaDelay: 0, hue: 0, saturation: 1 }, p) })`;
const YIQ = `(img, x, y) => { const i = (y * img.width + x) * 4, r = img.data[i], g = img.data[i + 1], b = img.data[i + 2];
  return [0.299 * r + 0.587 * g + 0.114 * b, 0.5959 * r - 0.2746 * g - 0.3213 * b, 0.2115 * r - 0.5227 * g + 0.3112 * b]; }`;

await check("NTSC: colour bars survive a clean broadcast link", async () => {
  const r = await page.evaluate(async ([NT]) => {
    const T = window.__t, g = window.__gl, nt = eval(NT); await g.setPattern("bars");
    const src = await g.engine.readPixels("source"), out = await T.run(nt(), "signal");
    let m = 0;
    for (let b = 0; b < 7; b++) {
      const x = Math.round((b + 0.5) * 640 / 7), y = 100, i = (y * 640 + x) * 4;
      for (let c = 0; c < 3; c++) m = Math.max(m, Math.abs(out.data[i + c] - src.data[i + c]));
    }
    return { m, n: g.engine.ntscSamples };
  }, [NT]);
  assert(r.n === 754, `${r.n} samples per line`);
  assert(r.m <= 8, `bar centres off by ${r.m}`);
  return `754 samples/line, bar centres within ${r.m}/255`;
});

await check("NTSC: luma bandwidth and the notch measured on the multiburst", async () => {
  const r = await page.evaluate(async ([NT, YIQ]) => {
    const T = window.__t, g = window.__gl, nt = eval(NT), yiq = eval(YIQ); await g.setPattern("multiburst");
    const P = await import("/app/patterns.js");
    const amp = (img) => {
      const groups = P.MULTIBURST_CYCLES.length, gw = img.width / (groups + 1), y = img.height >> 1, out = [];
      for (let k = 0; k < groups; k++) {
        let lo = 255, hi = 0, cs = 0, cn = 0;
        for (let x = Math.round((k + 1.25) * gw); x < Math.round((k + 1.75) * gw); x++) {
          const [Y, I, Q] = yiq(img, x, y); lo = Math.min(lo, Y); hi = Math.max(hi, Y); cs += Math.hypot(I, Q); cn++;
        }
        out.push({ a: (hi - lo) / 2, c: cs / cn });
      }
      return out;
    };
    const src = amp(await g.engine.readPixels("source"));
    const ideal = amp(await T.run(nt({ decoder: "ideal" }), "signal"));
    const notch = amp(await T.run(nt(), "signal"));
    return { mhz: P.MULTIBURST_MHZ, ideal: ideal.map((v, i) => v.a / src[i].a), notch: notch.map((v, i) => v.a / src[i].a),
      cIdeal: ideal.map((v) => v.c), cNotch: notch.map((v) => v.c) };
  }, [NT, YIQ]);
  const f = (a) => a.map((v) => v.toFixed(2)).join(" ");
  const k358 = r.mhz.indexOf(3.58), last = r.mhz.length - 1;
  assert(r.ideal[0] >= 0.9, `0.5 MHz at ${r.ideal[0].toFixed(2)}`);
  assert(r.ideal[last] > 0.3 && r.ideal[last] < 0.85, `4.2 MHz at ${r.ideal[last].toFixed(2)} (−3 dB filter, plus resampling)`);
  for (let i = 1; i < r.ideal.length; i++) assert(r.ideal[i] <= r.ideal[i - 1] + 0.03, `ideal response not falling: ${f(r.ideal)}`);
  assert(r.notch[k358] < 0.35 && r.notch[k358] < r.ideal[k358] - 0.3, `notch at 3.58 MHz ${r.notch[k358].toFixed(2)} vs ideal ${r.ideal[k358].toFixed(2)}`);
  assert(r.cIdeal[k358] < 2, `ideal decoder made colour from grey stripes: ${r.cIdeal[k358].toFixed(1)}`);
  assert(r.cNotch[k358] > 10, `notch decoder should show rainbows at 3.58 MHz: ${r.cNotch[k358].toFixed(1)}`);
  return `ideal ${f(r.ideal)} · notch ${f(r.notch)} · rainbow at 3.58 MHz ${r.cNotch[k358].toFixed(0)} vs ${r.cIdeal[k358].toFixed(1)}`;
});

await check("NTSC: dots crawl on colour edges with a notch, and a comb cancels them on vertical edges", async () => {
  const r = await page.evaluate(async ([NT, YIQ]) => {
    const T = window.__t, g = window.__gl, nt = eval(NT), yiq = eval(YIQ); await g.setPattern("bars");
    const diff = async (look) => {
      g.engine.frame = 0; const a = await T.run(look, "signal");
      g.engine.frame = 1; const b = await T.run(look, "signal");
      g.engine.frame = 0;
      const win = (x0, x1) => { let s = 0, n = 0; for (let y = 90; y < 110; y++) for (let x = x0; x < x1; x++) { s += Math.abs(yiq(a, x, y)[0] - yiq(b, x, y)[0]); n++; } return s / n; };
      const e = Math.round(2 * 640 / 7);
      return { edge: win(e - 4, e + 4), flat: win(e + 20, e + 40) };
    };
    return { notch: await diff(nt()), comb: await diff(nt({ decoder: "comb" })) };
  }, [NT, YIQ]);
  assert(r.notch.edge > 3, `notch: edge changes only ${r.notch.edge.toFixed(2)} between frames`);
  assert(r.notch.flat < r.notch.edge / 3, `notch: flat area crawls too (${r.notch.flat.toFixed(2)})`);
  assert(r.comb.edge < r.notch.edge / 3, `comb edge ${r.comb.edge.toFixed(2)} vs notch ${r.notch.edge.toFixed(2)}`);
  return `frame-to-frame luma change at the yellow|cyan edge: notch ${r.notch.edge.toFixed(1)}, comb ${r.comb.edge.toFixed(1)}; flat ${r.notch.flat.toFixed(1)}`;
});

await check("NTSC: chroma delay, hue error and saturation do what they say", async () => {
  const r = await page.evaluate(async ([NT, YIQ]) => {
    const T = window.__t, g = window.__gl, nt = eval(NT), yiq = eval(YIQ); await g.setPattern("bars");
    const edgeAt = (img) => {
      // where I crosses halfway between the green and magenta bars
      const e = Math.round(4 * 640 / 7), y = 100, a = yiq(img, e - 30, y)[1], b = yiq(img, e + 30, y)[1], mid = (a + b) / 2;
      for (let x = e - 30; x < e + 30; x++) {
        const v0 = yiq(img, x, y)[1] - mid, v1 = yiq(img, x + 1, y)[1] - mid;
        if (v0 <= 0 && v1 > 0 || v0 >= 0 && v1 < 0) return x + v0 / (v0 - v1);
      }
      return NaN;
    };
    const hueOf = (img) => { const [, I, Q] = yiq(img, Math.round(5.5 * 640 / 7), 100); return Math.atan2(Q, I) * 180 / Math.PI; };
    const satOf = (img) => { const [, I, Q] = yiq(img, Math.round(5.5 * 640 / 7), 100); return Math.hypot(I, Q); };
    const base = await T.run(nt(), "signal");
    const late = await T.run(nt({ chromaDelay: 0.5 }), "signal");
    const turned = await T.run(nt({ hue: 33 }), "signal");
    const grey = await T.run(nt({ saturation: 0 }), "signal");
    return { shift: edgeAt(late) - edgeAt(base), dh: hueOf(turned) - hueOf(base), s0: satOf(grey), s1: satOf(base) };
  }, [NT, YIQ]);
  const want = 0.5 * 640 / 52.6;
  assert(Math.abs(r.shift - want) < 1.5, `0.5 µs delay moved colour ${r.shift.toFixed(2)} px, want ${want.toFixed(2)}`);
  let dh = ((r.dh + 540) % 360) - 180;
  assert(Math.abs(dh - 33) < 4, `hue turned ${dh.toFixed(1)}°, want 33°`);
  assert(r.s0 < 2 && r.s1 > 40, `saturation 0 leaves ${r.s0.toFixed(1)} (from ${r.s1.toFixed(1)})`);
  return `delay ${r.shift.toFixed(2)} px (want ${want.toFixed(2)}), hue ${dh.toFixed(1)}°`;
});

await check("NTSC: noise grows with the knob and changes every frame", async () => {
  const r = await page.evaluate(async ([NT, YIQ]) => {
    const T = window.__t, g = window.__gl, nt = eval(NT), yiq = eval(YIQ); await g.setPattern("bars");
    const std = (img) => { let s = 0, s2 = 0, n = 0; for (let y = 80; y < 120; y++) for (let x = 25; x < 65; x++) { const v = yiq(img, x, y)[0]; s += v; s2 += v * v; n++; } return Math.sqrt(s2 / n - (s / n) ** 2); };
    const clean = await T.run(nt(), "signal"), noisy = await T.run(nt({ noise: 1 }), "signal");
    g.engine.frame = 1; const next = await T.run(nt({ noise: 1 }), "signal"); g.engine.frame = 0;
    let differ = 0; for (let i = 0; i < noisy.data.length; i++) if (noisy.data[i] !== next.data[i]) differ++;
    return { clean: std(clean), noisy: std(noisy), differ: differ / noisy.data.length };
  }, [NT, YIQ]);
  assert(r.clean < 0.6, `clean std ${r.clean.toFixed(2)}`);
  assert(r.noisy > 4, `noise 1 std only ${r.noisy.toFixed(2)}`);
  assert(r.differ > 0.3, `only ${(r.differ * 100).toFixed(0)}% of values change between frames`);
  return `σ ${r.clean.toFixed(2)} → ${r.noisy.toFixed(2)}`;
});

await check("NTSC: a portrait picture uses fewer samples per line (pillarbox)", async () => {
  const n = await page.evaluate(async ([NT]) => {
    const T = window.__t, g = window.__gl, nt = eval(NT); await g.setPattern("card");
    const look = nt(); look.crop.aspect = "9:16";
    await T.run(look, "signal"); return g.engine.ntscSamples;
  }, [NT]);
  assert(n === Math.round(754 * (9 / 16) / (4 / 3)), `${n} samples`);
  return `${n} samples per line`;
});

// ---- VCR (Phase 3) ----
// A clean SP recording: band limits and colour-under only, every flaw off.
const VC = `(p = {}) => window.__t.healthy({ vcr: Object.assign({ speed: "SP", generations: 1, noise: 0, dropouts: 0, scratches: 0,
  creases: 0, mold: 0, headDirt: 0, clogs: 0, tracking: 0, jitter: 0, skew: 0, headSwitch: 0, sharpness: 0, doc: "on" }, p) })`;
// per-row mean |a - b| of luma
const ROWDIFF = `(a, b) => { const r = []; for (let y = 0; y < a.height; y++) { let s = 0; for (let x = 0; x < a.width; x++) { const i = (y * a.width + x) * 4;
  s += Math.abs(0.299 * (a.data[i] - b.data[i]) + 0.587 * (a.data[i + 1] - b.data[i + 1]) + 0.114 * (a.data[i + 2] - b.data[i + 2])); } r.push(s / a.width); } return r; }`;

await check("VCR: luma bandwidth by speed, and the colour-under smear", async () => {
  const r = await page.evaluate(async ([VC, YIQ]) => {
    const T = window.__t, g = window.__gl, vc = eval(VC), yiq = eval(YIQ);
    const P = await import("/app/patterns.js");
    await g.setPattern("multiburst");
    const amp = (img) => {
      const groups = P.MULTIBURST_CYCLES.length, gw = img.width / (groups + 1), y = img.height >> 1, out = [];
      for (let k = 0; k < groups; k++) {
        let lo = 255, hi = 0;
        for (let x = Math.round((k + 1.25) * gw); x < Math.round((k + 1.75) * gw); x++) { const Y = yiq(img, x, y)[0]; lo = Math.min(lo, Y); hi = Math.max(hi, Y); }
        out.push((hi - lo) / 2);
      }
      return out;
    };
    const src = amp(await g.engine.readPixels("source"));
    const sp = amp(await T.run(vc(), "signal")).map((v, i) => v / src[i]);
    const ep = amp(await T.run(vc({ speed: "EP" }), "signal")).map((v, i) => v / src[i]);
    await g.setPattern("bars");
    const width = (img, ch) => {
      // 10-90% width of the green|magenta edge on channel ch (0 Y, 1 I)
      const e = Math.round(4 * 640 / 7), y = 100, a = yiq(img, e - 40, y)[ch], b = yiq(img, e + 40, y)[ch];
      let x10 = NaN, x90 = NaN;
      for (let x = e - 40; x < e + 40; x++) { const f = (yiq(img, x, y)[ch] - a) / (b - a); if (isNaN(x10) && f > 0.1) x10 = x; if (isNaN(x90) && f > 0.9) x90 = x; }
      return x90 - x10;
    };
    const srcImg = await g.engine.readPixels("source"), vhs = await T.run(vc(), "signal");
    return { mhz: P.MULTIBURST_MHZ, sp, ep, cSrc: width(srcImg, 1), cVhs: width(vhs, 1), yVhs: width(vhs, 0) };
  }, [VC, YIQ]);
  const f = (a) => a.map((v) => v.toFixed(2)).join(" ");
  const k3 = r.mhz.indexOf(3), last = r.mhz.length - 1;
  assert(r.sp[0] > 0.9 && r.ep[0] > 0.9, `0.5 MHz: SP ${r.sp[0].toFixed(2)}, EP ${r.ep[0].toFixed(2)}`);
  assert(r.sp[k3] > 0.4 && r.sp[k3] < 0.8, `SP at 3 MHz ${r.sp[k3].toFixed(2)} (−3 dB filter there)`);
  assert(r.ep[k3] < r.sp[k3] - 0.08, `EP at 3 MHz ${r.ep[k3].toFixed(2)} vs SP ${r.sp[k3].toFixed(2)}`);
  assert(r.sp[last] < 0.3, `SP still passes 4.2 MHz: ${r.sp[last].toFixed(2)}`);
  assert(r.cVhs >= 6 && r.cVhs > 3 * Math.max(1, r.cSrc), `colour edge ${r.cVhs} px (source ${r.cSrc})`);
  assert(r.yVhs * 2 <= r.cVhs, `luma edge ${r.yVhs} px should stay sharper than colour ${r.cVhs} px`);
  return `SP ${f(r.sp)} · EP ${f(r.ep)} · colour edge ${r.cSrc} → ${r.cVhs} px, luma ${r.yVhs} px`;
});

await check("VCR: a crease climbs 1.5 lines per field at SP and three times slower at EP", async () => {
  const r = await page.evaluate(async ([VC, ROWDIFF]) => {
    const T = window.__t, g = window.__gl, vc = eval(VC), rowdiff = eval(ROWDIFF); await g.setPattern("ramp");
    const profile = async (speed, f) => {
      g.engine.frame = f;
      const clean = await T.run(vc({ speed }), "signal"), hit = await T.run(vc({ speed, creases: 1 }), "signal");
      return rowdiff(hit, clean);
    };
    const shift = (a, b) => { // best row shift taking a to b
      let best = 0, bv = -1;
      for (let s = -40; s <= 40; s++) { let v = 0; for (let y = 0; y < a.length; y++) { const z = y + s; if (z >= 0 && z < b.length) v += a[y] * b[z]; } if (v > bv) { bv = v; best = s; } }
      return best;
    };
    const out = {};
    for (const sp of ["SP", "EP"]) { const a = await profile(sp, 40), b = await profile(sp, 46); out[sp] = { shift: shift(a, b), energy: a.reduce((x, y) => x + y, 0) }; }
    g.engine.frame = 0;
    return out;
  }, [VC, ROWDIFF]);
  const rows = (pitch) => -pitch * 9.58 / 97000 * 262.5 * (480 / 240) * 6;
  assert(r.SP.energy > 50 && r.EP.energy > 50, `no crease in view: SP ${r.SP.energy.toFixed(0)}, EP ${r.EP.energy.toFixed(0)}`);
  assert(Math.abs(r.SP.shift - rows(58)) <= 1.5, `SP moved ${r.SP.shift} rows in 6 frames, want ${rows(58).toFixed(1)}`);
  assert(Math.abs(r.EP.shift - rows(19.3)) <= 1.5, `EP moved ${r.EP.shift} rows in 6 frames, want ${rows(19.3).toFixed(1)}`);
  return `6 frames: SP ${r.SP.shift} rows (want ${rows(58).toFixed(1)}), EP ${r.EP.shift} (want ${rows(19.3).toFixed(1)})`;
});

await check("VCR: scratches sit at fixed heights, and a rewound tape replays the same flaws", async () => {
  const r = await page.evaluate(async ([VC, ROWDIFF]) => {
    const T = window.__t, g = window.__gl, vc = eval(VC), rowdiff = eval(ROWDIFF); await g.setPattern("ramp");
    const rowsOf = async (f) => {
      g.engine.frame = f; const clean = await T.run(vc(), "signal"), hit = await T.run(vc({ scratches: 1 }), "signal");
      return rowdiff(hit, clean).map((v, y) => [v, y]).filter(([v]) => v > 1).map(([, y]) => y);
    };
    const frames = [await rowsOf(3), await rowsOf(17), await rowsOf(31)];
    const a = [...new Set(frames.flat())].sort((x, y) => x - y), b = frames[0].filter((y) => frames[1].includes(y) && frames[2].includes(y));
    const look = vc({ dropouts: 1, scratches: 0.5, creases: 0.5, mold: 0.5, noise: 0.5 });
    g.engine.frame = 9; const p1 = await T.run(look, "signal");
    g.engine.frame = 10; const p2 = await T.run(look, "signal");
    g.engine.frame = 9; const p3 = await T.run(look, "signal");
    g.engine.frame = 0;
    let same = 0, moved = 0;
    for (let i = 0; i < p1.data.length; i++) { if (p1.data[i] !== p3.data[i]) same++; if (p1.data[i] !== p2.data[i]) moved++; }
    return { a, b, same, moved: moved / p1.data.length };
  }, [VC, ROWDIFF]);
  // 6 scratches at most, 2 picture rows per line at 480 rows: never more than 12 rows over 3 frames
  assert(r.a.length > 0 && r.a.length <= 12, `scratched rows over three frames: ${r.a}`);
  assert(r.b.length >= 2, `no row scratched on all three frames: ${r.a}`);
  assert(r.same === 0, `replaying frame 9 changed ${r.same} values`);
  assert(r.moved > 0.05, `frames 9 and 10 differ in only ${(r.moved * 100).toFixed(1)}%`);
  return `rows ${r.a.join(",")} over frames 3, 17, 31 (${r.b.length} on all three); replay identical`;
});

await check("VCR: the dropout compensator hides dropouts behind the line above", async () => {
  const r = await page.evaluate(async ([VC, YIQ]) => {
    const T = window.__t, g = window.__gl, vc = eval(VC), yiq = eval(YIQ); await g.setPattern("ramp");
    g.engine.frame = 4;
    const clean = await T.run(vc(), "signal");
    const count = (img) => { let n = 0; for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) if (yiq(img, x, y)[0] - yiq(clean, x, y)[0] > 40) n++; return n; };
    const off = count(await T.run(vc({ dropouts: 1, doc: "off" }), "signal"));
    const on = count(await T.run(vc({ dropouts: 1, doc: "on" }), "signal"));
    g.engine.frame = 0;
    return { off, on };
  }, [VC, YIQ]);
  assert(r.off > 200, `only ${r.off} bright dropout pixels with the compensator off`);
  assert(r.on * 4 < r.off, `compensator on still leaves ${r.on} (off ${r.off})`);
  return `bright dropout pixels: off ${r.off}, on ${r.on} (sparks only)`;
});

await check("VCR: tracking error puts the noise bar at the bottom (+) or the top (−)", async () => {
  const r = await page.evaluate(async ([VC, ROWDIFF]) => {
    const T = window.__t, g = window.__gl, vc = eval(VC), rowdiff = eval(ROWDIFF); await g.setPattern("ramp");
    g.engine.frame = 2;
    const clean = await T.run(vc(), "signal");
    const thirds = async (tracking) => { const d = rowdiff(await T.run(vc({ tracking }), "signal"), clean), n = d.length / 3;
      const sum = (a, b) => d.slice(a, b).reduce((x, y) => x + y, 0) / n; return [sum(0, n), sum(n, 2 * n), sum(2 * n, 3 * n)]; };
    const out = { zero: await thirds(0), plus: await thirds(0.5), minus: await thirds(-0.5) };
    g.engine.frame = 0;
    return out;
  }, [VC, ROWDIFF]);
  const f = (a) => a.map((v) => v.toFixed(1)).join("/");
  assert(r.zero.every((v) => v === 0), `tracking 0 not clean: ${f(r.zero)}`);
  assert(r.plus[2] > 10 && r.plus[0] < 1, `+0.5: ${f(r.plus)}`);
  assert(r.minus[0] > 10 && r.minus[2] < 1, `−0.5: ${f(r.minus)}`);
  return `top/middle/bottom noise: +0.5 ${f(r.plus)}, −0.5 ${f(r.minus)}`;
});

await check("VCR: head switching touches only the bottom lines; dubs lose detail and gain noise", async () => {
  const r = await page.evaluate(async ([VC, ROWDIFF, YIQ]) => {
    const T = window.__t, g = window.__gl, vc = eval(VC), rowdiff = eval(ROWDIFF), yiq = eval(YIQ); await g.setPattern("multiburst");
    g.engine.frame = 6;
    const d = rowdiff(await T.run(vc({ headSwitch: 1 }), "signal"), await T.run(vc(), "signal"));
    let first = d.findIndex((v) => v > 0);
    const P = await import("/app/patterns.js");
    const k2 = P.MULTIBURST_MHZ.indexOf(2), groups = P.MULTIBURST_MHZ.length;
    const amp = (img) => { const gw = img.width / (groups + 1), y = img.height >> 1; let lo = 255, hi = 0;
      for (let x = Math.round((k2 + 1.25) * gw); x < Math.round((k2 + 1.75) * gw); x++) { const Y = yiq(img, x, y)[0]; lo = Math.min(lo, Y); hi = Math.max(hi, Y); } return (hi - lo) / 2; };
    const dub = [], sigma = [];
    for (const gen of [1, 2, 3]) {
      dub.push(amp(await T.run(vc({ generations: gen }), "signal")));
      const clean = await T.run(vc({ generations: gen }), "signal"), noisy = await T.run(vc({ generations: gen, noise: 0.5 }), "signal");
      const d = rowdiff(noisy, clean); sigma.push(d.reduce((a, b) => a + b, 0) / d.length);
    }
    g.engine.frame = 0;
    return { first, h: d.length, dub, sigma };
  }, [VC, ROWDIFF, YIQ]);
  const firstWant = Math.floor((255.5 - 21) * r.h / 240);
  assert(r.first >= firstWant - 1, `head switch reaches row ${r.first} of ${r.h}`);
  assert(r.dub[1] < r.dub[0] && r.dub[2] < r.dub[1], `2 MHz by generation ${r.dub.map((v) => v.toFixed(1))}`);
  assert(r.sigma[2] > r.sigma[0] * 1.3, `noise by generation ${r.sigma.map((v) => v.toFixed(2))}`);
  return `head switch from row ${r.first}/${r.h}; 2 MHz ${r.dub.map((v) => v.toFixed(1)).join(" → ")}; noise ${r.sigma.map((v) => v.toFixed(1)).join(" → ")}`;
});

// ---- TV (Phase 4) ----
const TVL = `(p = {}) => window.__t.healthy({ tv: Object.assign({}, p) })`;
const XSHIFT = `(a, b, y, range = 60) => { // best horizontal shift taking row y of a to row y of b
  let best = 0, bv = -Infinity; const lum = (img, x) => { const i = (y * img.width + x) * 4; return 0.299 * img.data[i] + 0.587 * img.data[i + 1] + 0.114 * img.data[i + 2]; };
  for (let s = -range; s <= range; s++) { let v = 0, n = 0; for (let x = range; x < a.width - range; x++) { const d = lum(a, x) - lum(b, x + s); v -= d * d; n++; } v /= n; if (v > bv) { bv = v; best = s; } }
  return best; }`;

await check("TV: snow grows as the signal weakens, and the colour killer drops the colour", async () => {
  const r = await page.evaluate(async ([TVL, YIQ]) => {
    const T = window.__t, g = window.__gl, tv = eval(TVL), yiq = eval(YIQ); await g.setPattern("bars");
    g.engine.frame = 3;
    const stat = (img) => { let s = 0, s2 = 0, n = 0, c = 0; for (let y = 80; y < 120; y++) for (let x = 100; x < 160; x++) { const [Y, I, Q] = yiq(img, x, y); s += Y; s2 += Y * Y; c += Math.hypot(I, Q); n++; } return { sd: Math.sqrt(Math.max(0, s2 / n - (s / n) ** 2)), chroma: c / n }; };
    const out = {};
    for (const signal of [1, 0.9, 0.6, 0.35, 0.15]) out[signal] = stat(await T.run(tv({ signal }), "signal"));
    g.engine.frame = 0;
    return out;
  }, [TVL, YIQ]);
  const sd = [1, 0.9, 0.6, 0.35, 0.15].map((k) => r[k].sd);
  for (let i = 1; i < sd.length; i++) assert(sd[i] > sd[i - 1], `snow not growing: ${sd.map((v) => v.toFixed(1))}`);
  assert(r[1].sd < 0.6, `strong signal noisy: ${r[1].sd.toFixed(2)}`);
  assert(r[0.6].chroma > 30, `colour gone too early at 0.6: ${r[0.6].chroma.toFixed(1)}`);
  assert(r[0.15].chroma < 1, `colour killer left ${r[0.15].chroma.toFixed(1)} at 0.15`);
  return `luma σ ${sd.map((v) => v.toFixed(1)).join(" → ")} (signal 1 → 0.15); colour ${r[0.6].chroma.toFixed(0)} at 0.6, ${r[0.15].chroma.toFixed(1)} at 0.15`;
});

await check("TV: fine tuning one way softens and fades, the other way rings", async () => {
  const r = await page.evaluate(async ([TVL, YIQ]) => {
    const T = window.__t, g = window.__gl, tv = eval(TVL), yiq = eval(YIQ);
    const P = await import("/app/patterns.js"); await g.setPattern("multiburst");
    const k3 = P.MULTIBURST_MHZ.indexOf(3), groups = P.MULTIBURST_MHZ.length;
    const amp = (img) => { const gw = img.width / (groups + 1), y = img.height >> 1; let lo = 255, hi = 0;
      for (let x = Math.round((k3 + 1.25) * gw); x < Math.round((k3 + 1.75) * gw); x++) { const Y = yiq(img, x, y)[0]; lo = Math.min(lo, Y); hi = Math.max(hi, Y); } return (hi - lo) / 2; };
    const src = amp(await g.engine.readPixels("source"));
    const resp = []; for (const t of [0.3, 0.6, 0.9]) resp.push(amp(await T.run(tv({ tuning: t }), "signal")) / src);
    await g.setPattern("bars");
    const sat = async (t) => { const img = await T.run(tv({ tuning: t }), "signal"); const [, I, Q] = yiq(img, Math.round(5.5 * 640 / 7), 100); return Math.hypot(I, Q); };
    const s0 = await sat(0), s6 = await sat(0.6);
    // overshoot past the edges of the grid's lines
    await g.setPattern("grid");
    const peak = async (t) => { const img = await T.run(tv({ tuning: t }), "signal"); let m = 0; for (let x = 0; x < img.width; x++) m = Math.max(m, yiq(img, x, 240)[0]); let lo = 255; for (let x = 0; x < img.width; x++) lo = Math.min(lo, yiq(img, x, 240)[0]); return [m, lo]; };
    return { resp, s0, s6, clean: await peak(0), ring: await peak(-0.8) };
  }, [TVL, YIQ]);
  assert(r.resp[0] > r.resp[1] && r.resp[1] > r.resp[2], `3 MHz not falling with +tuning: ${r.resp.map((v) => v.toFixed(2))}`);
  assert(r.resp[2] < 0.2, `still sharp at +0.9: ${r.resp[2].toFixed(2)}`);
  assert(Math.abs(r.s6 / r.s0 - 0.4) < 0.05, `colour at +0.6 is ${(r.s6 / r.s0).toFixed(2)} of normal, want 0.40`);
  assert(r.ring[0] > r.clean[0] + 10 || r.ring[1] < r.clean[1] - 10, `no overshoot at −0.8: ${r.ring} vs ${r.clean}`);
  return `3 MHz ${r.resp.map((v) => v.toFixed(2)).join(" → ")} at +0.3/+0.6/+0.9; colour ×${(r.s6 / r.s0).toFixed(2)} at +0.6; range ${r.clean.map((v) => v.toFixed(0)).join("–")} → ${r.ring.map((v) => v.toFixed(0)).join("–")} at −0.8`;
});

await check("TV: a ghost lands at its delay, interference at its frequency", async () => {
  const r = await page.evaluate(async ([TVL, YIQ]) => {
    const T = window.__t, g = window.__gl, tv = eval(TVL), yiq = eval(YIQ); await g.setPattern("card"); // not periodic, unlike the grid
    g.engine.frame = 2;
    const clean = await T.run(tv(), "signal"), ghosted = await T.run(tv({ ghost: 0.6, ghostDelay: 3 }), "signal");
    // received = (direct + 0.6 · late) / 1.6: what is left of 1.6 · received − direct is the
    // late copy; find the shift that matches it best
    const y = 230, lum = (img, x) => yiq(img, x, y)[0];
    let best = 0, bv = Infinity;
    for (let s = 1; s < 60; s++) { let v = 0; for (let x = 60; x < 600; x++) { const e = lum(ghosted, x) * 1.6 - lum(clean, x) - 0.6 * lum(clean, x - s); v += e * e; } if (v < bv) { bv = v; best = s; } }
    const inter = await T.run(tv({ interference: 1 }), "signal");
    // dominant period of the difference along a row (autocorrelation)
    const d = []; for (let x = 0; x < 640; x++) d.push(lum(inter, x) - lum(clean, x));
    let per = 0, pv = -Infinity;
    for (let s = 4; s < 60; s++) { let v = 0; for (let x = 0; x + s < 640; x++) v += d[x] * d[x + s]; if (v > pv) { pv = v; per = s; } }
    g.engine.frame = 0;
    return { ghost: best, period: per };
  }, [TVL, YIQ]);
  const want = 3 * 640 / 52.6, wantP = 640 / 52.6 / 1.7;
  assert(Math.abs(r.ghost - want) <= 1, `ghost at ${r.ghost} px, want ${want.toFixed(1)}`);
  assert(Math.abs(r.period - wantP) <= 1, `interference period ${r.period} px, want ${wantP.toFixed(1)}`);
  return `ghost at ${r.ghost} px (want ${want.toFixed(1)}), interference every ${r.period} px (want ${wantP.toFixed(1)})`;
});

await check("TV: vertical hold rolls the picture past its lock range, sooner on a weak signal", async () => {
  const r = await page.evaluate(async ([TVL, ROWDIFF]) => {
    const T = window.__t, g = window.__gl, tv = eval(TVL); await g.setPattern("card");
    const TVM = await import("/app/tv.js");
    const black = (img) => { let n = 0; for (let y = 0; y < img.height; y++) { let s = 0; for (let x = 0; x < img.width; x++) s += img.data[(y * img.width + x) * 4 + 1]; if (s === 0) n++; } return n; };
    const src = await g.engine.readPixels("source");
    const same = (a, b) => { for (let i = 0; i < a.data.length; i++) if (a.data[i] !== b.data[i]) return false; return true; };
    g.engine.frame = 10; const locked = await T.run(tv({ vhold: 0.1 }), "signal");
    g.engine.frame = 10; const weak = await T.run(tv({ vhold: 0.1, signal: 0.3 }), "signal");
    const v = 0.5, f0 = 10, f1 = 11;
    g.engine.frame = f0; const a = await T.run(tv({ vhold: v }), "signal");
    g.engine.frame = f1; const b = await T.run(tv({ vhold: v }), "signal");
    // the blanking bar's top row in each frame
    const barTop = (img) => { const rows = []; for (let y = 0; y < img.height; y++) { let s = 0; for (let x = 0; x < img.width; x++) s += img.data[(y * img.width + x) * 4 + 1]; rows.push(s === 0); } for (let y = 0; y < img.height; y++) if (rows[y] && !rows[(y - 1 + img.height) % img.height]) return y; return -1; };
    const rate = TVM.syncState({ vhold: v, hhold: 0, signal: 1 }, 0).rate;
    g.engine.frame = 0;
    return { lockedSame: same(locked, src), weakSame: same(weak, src), bar: black(a), t0: barTop(a), t1: barTop(b), rate, h: a.height };
  }, [TVL, ROWDIFF]);
  const barWant = (262.5 - 240) * r.h / 240, step = -r.rate * r.h / 240;
  let moved = r.t1 - r.t0; if (moved > r.h / 2) moved -= r.h; if (moved < -r.h / 2) moved += r.h;
  assert(r.lockedSame, "vhold 0.1 on a strong signal moved the picture");
  assert(!r.weakSame, "vhold 0.1 on a weak signal (0.3) should roll");
  assert(Math.abs(r.bar - barWant) <= 2, `blanking bar ${r.bar} rows, want ${barWant.toFixed(1)}`);
  assert(Math.abs(moved - step) <= 1.5, `bar moved ${moved} rows in a frame, want ${step.toFixed(1)}`);
  return `bar ${r.bar} rows (want ${barWant.toFixed(1)}), ${moved} rows per frame (want ${step.toFixed(1)})`;
});

await check("TV: horizontal hold shifts the picture inside its lock range and tears it past it", async () => {
  const r = await page.evaluate(async ([TVL, XSHIFT]) => {
    const T = window.__t, g = window.__gl, tv = eval(TVL), xshift = eval(XSHIFT); await g.setPattern("card");
    g.engine.frame = 4;
    const src = await g.engine.readPixels("source"), lockedImg = await T.run(tv({ hhold: 0.1 }), "signal");
    const rows = [120, 240, 360], locked = rows.map((y) => xshift(src, lockedImg, y));
    const torn = await T.run(tv({ hhold: 0.5 }), "signal"), tears = rows.map((y) => xshift(src, torn, y, 120));
    g.engine.frame = 0;
    return { locked, tears };
  }, [TVL, XSHIFT]);
  const want = Math.round(0.1 * 4 * 640 / 52.6);
  assert(r.locked.every((s) => Math.abs(s - want) <= 1), `locked shift ${r.locked}, want ${want} on every row`);
  const spread = Math.max(...r.tears) - Math.min(...r.tears);
  assert(spread >= 20, `past lock, rows shifted ${r.tears}: not torn`);
  return `locked: ${r.locked.join("/")} px (want ${want}); past lock: ${r.tears.join("/")} px`;
});

await check("TV: brightness and contrast are a straight line on the ramp", async () => {
  const r = await page.evaluate(async ([TVL, YIQ]) => {
    const T = window.__t, g = window.__gl, tv = eval(TVL), yiq = eval(YIQ); await g.setPattern("ramp");
    const src = await g.engine.readPixels("source"), out = await T.run(tv({ brightness: 0.1, contrast: 0.8 }), "signal");
    // least-squares fit out = a·src + b over mid-grey pixels of one row
    let n = 0, sx = 0, sy = 0, sxx = 0, sxy = 0; const y = 60;
    for (let x = 0; x < src.width; x++) { const a = yiq(src, x, y)[0], b = yiq(out, x, y)[0]; if (a < 30 || a > 220) continue; n++; sx += a; sy += b; sxx += a * a; sxy += a * b; }
    const slope = (n * sxy - sx * sy) / (n * sxx - sx * sx), off = (sy - slope * sx) / n;
    return { slope, off };
  }, [TVL, YIQ]);
  assert(Math.abs(r.slope - 0.8) < 0.02, `slope ${r.slope.toFixed(3)}, want 0.8`);
  assert(Math.abs(r.off - 25.5) < 2, `offset ${r.off.toFixed(1)}, want 25.5`);
  return `out = ${r.slope.toFixed(3)} · in + ${r.off.toFixed(1)} (want 0.8, 25.5)`;
});

// ---- Digital (Phase 5) ----
// A clean camera and codec: ideal sensor, no move, full size, DCT at fixed quality.
const DG = `(p = {}) => window.__t.healthy({ digital: Object.assign({ sensor: "ideal", noise: 0, smear: 0, move: "none", moveAmount: 0.5,
  width: "source", codec: "dct", quality: 50, bitrate: 0, gop: 30, chroma: "4:2:0", range: 12, loss: 0, datamosh: "off", generations: 1 }, p) })`;
const PSNR = `(a, b, x0 = 0, y0 = 0, x1 = a.width, y1 = a.height) => { let s = 0, n = 0;
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) for (let c = 0; c < 3; c++) { const i = (y * a.width + x) * 4 + c, d = a.data[i] - b.data[i]; s += d * d; n++; }
  return 10 * Math.log10(255 * 255 / Math.max(1e-9, s / n)); }`;
// Renders frames f0..f1 in order, returns the last picture.
const SEQ = `async (look, f0, f1, each) => { const g = window.__gl, T = window.__t; let img;
  for (let f = f0; f <= f1; f++) { g.engine.frame = f; img = await T.run(look, "signal"); if (each) await each(f, img); } return img; }`;

await check("Digital: quality buys fidelity, and low quality shows the 8 × 8 grid", async () => {
  const r = await page.evaluate(async ([DG, PSNR]) => {
    const T = window.__t, g = window.__gl, dg = eval(DG), psnr = eval(PSNR); await g.setPattern("card");
    const src = await g.engine.readPixels("source"), out = {};
    g.engine.frame = 0;
    for (const q of [10, 30, 60, 90]) out[q] = psnr(await T.run(dg({ quality: q }), "signal"), src);
    // blockiness on the ramp: steps across block edges vs inside blocks
    await g.setPattern("ramp");
    const img = await T.run(dg({ quality: 5 }), "signal");
    let edge = 0, inner = 0, ne = 0, ni = 0;
    for (let y = 8; y < 200; y++) for (let x = 1; x < 639; x++) {
      const i = (y * 640 + x) * 4, d = Math.abs(img.data[i + 1] - img.data[i - 3]);
      if (x % 8 === 0) { edge += d; ne++; } else { inner += d; ni++; }
    }
    out.block = (edge / ne) / Math.max(1e-3, inner / ni);
    return out;
  }, [DG, PSNR]);
  const q = [10, 30, 60, 90].map((k) => r[k]);
  for (let i = 1; i < q.length; i++) assert(q[i] > q[i - 1], `PSNR not rising with quality: ${q.map((v) => v.toFixed(1))}`);
  assert(r.block > 2, `block edges only ${r.block.toFixed(2)}× the steps inside`);
  return `PSNR ${q.map((v) => v.toFixed(1)).join(" → ")} dB (quality 10 → 90); at quality 5 block edges step ${r.block.toFixed(1)}× more`;
});

await check("Digital: chroma subsampling widens colour edges the way it says", async () => {
  const r = await page.evaluate(async ([DG, YIQ]) => {
    const T = window.__t, g = window.__gl, dg = eval(DG), yiq = eval(YIQ); await g.setPattern("bars");
    g.engine.frame = 0;
    // colour difference from the source, averaged near the green|magenta edge (x) ...
    const src = await g.engine.readPixels("source");
    const err = (img) => { let s = 0, n = 0; const e = Math.round(4 * 640 / 7); for (let y = 60; y < 140; y++) for (let x = e - 6; x < e + 6; x++) { const a = yiq(img, x, y), b = yiq(src, x, y); s += Math.hypot(a[1] - b[1], a[2] - b[2]); n++; } return s / n; };
    const out = {};
    for (const c of ["4:4:4", "4:2:2", "4:2:0", "4:1:1"]) out[c] = err(await T.run(dg({ chroma: c, quality: 95 }), "signal"));
    return out;
  }, [DG, YIQ]);
  const f = (k) => r[k].toFixed(1);
  assert(r["4:4:4"] < r["4:2:2"] && r["4:2:2"] < r["4:1:1"], `colour error at a vertical edge: 4:4:4 ${f("4:4:4")}, 4:2:2 ${f("4:2:2")}, 4:1:1 ${f("4:1:1")}`);
  assert(Math.abs(r["4:2:2"] - r["4:2:0"]) < 0.25 * r["4:2:2"], `4:2:0 and 4:2:2 should halve the same way across: ${f("4:2:2")} vs ${f("4:2:0")}`);
  return `colour error at a vertical edge: 4:4:4 ${f("4:4:4")}, 4:2:2 ${f("4:2:2")}, 4:2:0 ${f("4:2:0")}, 4:1:1 ${f("4:1:1")}`;
});

await check("Digital: predicted frames find the camera's pan in their motion vectors", async () => {
  const r = await page.evaluate(async ([DG, SEQ, PSNR]) => {
    const T = window.__t, g = window.__gl, dg = eval(DG), seq = eval(SEQ), psnr = eval(PSNR); await g.setPattern("card");
    const D = await import("/app/digital.js");
    // 0.58: the pan moves the picture 2 px a frame (Δtx / zoom), a whole number
    const A = 0.58, look = dg({ move: "pan", moveAmount: A, gop: 300 });
    const img = await seq(look, 30, 33);
    const mv = await g.engine.digital.readVectors();
    const a = D.cameraMove("pan", A, 32, 640, 480), b = D.cameraMove("pan", A, 33, 640, 480);
    const want = Math.round((b.tx - a.tx) / b.a);
    // only blocks with texture can tell where they came from
    const mbW = 40, mbH = 30; let hits = 0, n = 0; const other = {};
    for (let my = 2; my < mbH - 2; my++) for (let mx = 2; mx < mbW - 2; mx++) {
      let s = 0, s2 = 0; for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const v = img.data[((my * 16 + y) * 640 + mx * 16 + x) * 4 + 1]; s += v; s2 += v * v; }
      if (s2 / 256 - (s / 256) ** 2 < 200) continue;
      const i = (my * mbW + mx) * 2; n++;
      if (mv[i] === want && mv[i + 1] === 0) hits++; else { const k = mv[i] + "," + mv[i + 1]; other[k] = (other[k] || 0) + 1; }
    }
    return { want, n, hits: hits / n, other: Object.entries(other).sort((x, y) => y[1] - x[1]).slice(0, 3) };
  }, [DG, SEQ, PSNR]);
  assert(r.hits > 0.6, `only ${(r.hits * 100).toFixed(0)}% of inner blocks point at (${r.want}, 0); others ${JSON.stringify(r.other)}`);
  return `${(r.hits * 100).toFixed(0)}% of ${r.n} textured macroblocks carry the pan's vector (${r.want}, 0)`;
});

await check("Digital: lost packets decode green on a keyframe and stay stale until the next one", async () => {
  const r = await page.evaluate(async ([DG, SEQ]) => {
    const T = window.__t, g = window.__gl, dg = eval(DG), seq = eval(SEQ); await g.setPattern("card");
    const green = (img) => { let n = 0; for (let i = 0; i < img.data.length; i += 4) if (img.data[i] < 8 && Math.abs(img.data[i + 1] - 135) < 6 && img.data[i + 2] < 8) n++; return n / (img.data.length / 4); };
    const diff = (a, b) => { let n = 0; for (let i = 0; i < a.data.length; i++) if (Math.abs(a.data[i] - b.data[i]) > 2) n++; return n / a.data.length; };
    const lossy = dg({ loss: 1, gop: 8, move: "pan", moveAmount: 0.3 }), clean = dg({ gop: 8, move: "pan", moveAmount: 0.3 });
    const out = { green: [], diff: [] };
    // keyframe at 16, damage through 23, keyframe at 24
    const keep = {};
    await seq(clean, 16, 24, async (f, img) => { keep[f] = img; });
    await seq(lossy, 16, 24, async (f, img) => { out.green.push(green(img)); out.diff.push(diff(img, keep[f])); });
    return out;
  }, [DG, SEQ]);
  const f = (a) => a.map((v) => (v * 100).toFixed(0) + "%").join(" ");
  assert(r.green[0] > 0.05, `keyframe 16 shows ${f([r.green[0]])} green`);
  assert(r.diff.slice(1, 8).every((v) => v > 0.02), `damage should persist through frames 17–23: ${f(r.diff)}`);
  assert(r.green.slice(1, 8).every((v) => v > 0.01), `green should linger in predicted frames: ${f(r.green)}`);
  assert(r.green[8] > 0.02, `keyframe 24 has its own losses: ${f([r.green[8]])}`);
  return `green ${f(r.green)} · differs from a clean decode ${f(r.diff)} (frames 16–24)`;
});

await check("Digital: datamosh keeps moving old pixels past a cut where a keyframe would have cleaned up", async () => {
  const r = await page.evaluate(async ([DG, SEQ, PSNR]) => {
    const T = window.__t, g = window.__gl, dg = eval(DG), seq = eval(SEQ), psnr = eval(PSNR);
    const run = async (mosh) => {
      await g.setPattern("card");
      const look = dg({ gop: 8, datamosh: mosh, quality: 40 });
      await seq(look, 0, 7);
      g.swapPattern("bars");                       // a cut, in the same stream
      const bars = await g.engine.readPixels("source");
      const out = []; await seq(look, 8, 12, async (f, img) => out.push(psnr(img, bars)));
      return out;
    };
    const clean = await run("off"), mosh = await run("on");
    return { clean, mosh, steps: g.engine.digital.lastSteps };
  }, [DG, SEQ, PSNR]);
  const f = (a) => a.map((v) => v.toFixed(1)).join(" ");
  assert(r.clean[0] > r.mosh[0] + 6, `at the cut: clean ${r.clean[0].toFixed(1)} dB vs mosh ${r.mosh[0].toFixed(1)} dB`);
  assert(r.mosh.every((v, i) => v < r.clean[i] - 3), `mosh should stay far from the bars: clean ${f(r.clean)}, mosh ${f(r.mosh)}`);
  return `PSNR against the new scene, frames 8–12: with the keyframe ${f(r.clean)} dB, datamoshed ${f(r.mosh)} dB`;
});

await check("Digital: a bitrate cap holds the budget, and moving pictures pay in quality", async () => {
  const r = await page.evaluate(async ([DG, SEQ]) => {
    const T = window.__t, g = window.__gl, dg = eval(DG), seq = eval(SEQ); await g.setPattern("card");
    const kbps = 200, target = kbps * 1000 / 30, bits = [], scales = {};
    await seq(dg({ width: "320", bitrate: kbps, gop: 300, move: "pan", moveAmount: 0.6, quality: 60 }), 0, 40, async (f) => { if (f > 20) bits.push((await g.engine.digital.readRate()).lastbits); });
    scales.moving = (await g.engine.digital.readRate()).scale;
    await seq(dg({ width: "320", bitrate: kbps, gop: 300, quality: 60 }), 0, 40);
    scales.still = (await g.engine.digital.readRate()).scale;
    const mean = bits.reduce((a, b) => a + b, 0) / bits.length;
    return { ratio: mean / target, scales };
  }, [DG, SEQ]);
  assert(Math.abs(r.ratio - 1) < 0.35, `spent ${(r.ratio * 100).toFixed(0)}% of the budget over frames 21–40`);
  assert(r.scales.moving > r.scales.still * 1.5, `quantizer scale moving ${r.scales.moving.toFixed(2)} vs still ${r.scales.still.toFixed(2)}`);
  return `${(r.ratio * 100).toFixed(0)}% of 200 kbit/s spent at 320 × 240; quantizer ×${r.scales.moving.toFixed(2)} panning vs ×${r.scales.still.toFixed(2)} still`;
});

await check("Digital: Bayer makes false colour, the camcorder smears colour down, smear streaks the column", async () => {
  const r = await page.evaluate(async ([DG, YIQ]) => {
    const T = window.__t, g = window.__gl, dg = eval(DG), yiq = eval(YIQ);
    g.engine.frame = 0;
    const raw = (p) => dg(Object.assign({ codec: "none" }, p));
    await g.setPattern("zoneplate");
    const chroma = (img) => { let s = 0, n = 0; for (let y = 0; y < img.height; y += 3) for (let x = 0; x < img.width; x += 3) { const [, I, Q] = yiq(img, x, y); s += Math.hypot(I, Q); n++; } return s / n; };
    const ideal = chroma(await T.run(raw({ sensor: "ideal" }), "signal"));
    const bayer = chroma(await T.run(raw({ sensor: "bayer" }), "signal"));
    // camcorder: the colour of row y comes partly from row y-1: rows below a horizontal colour edge
    await g.setPattern("card");
    const src = await g.engine.readPixels("source"), cam = await T.run(raw({ sensor: "camcorder" }), "signal");
    let worst = 0, wy = 0;
    for (let y = 1; y < src.height; y++) { let a = 0; for (let x = 0; x < src.width; x++) { const p = yiq(src, x, y), q = yiq(cam, x, y); a += Math.hypot(p[1] - q[1], p[2] - q[2]); } a /= src.width; if (a > worst) { worst = a; wy = y; } }
    let srcEdge = 0; for (let x = 0; x < src.width; x++) { const p = yiq(src, x, wy), q = yiq(src, x, wy - 1); srcEdge += Math.hypot(p[1] - q[1], p[2] - q[2]); } srcEdge /= src.width;
    // smear: the column with the most clipped pixels lifts where it was not clipped;
    // a column with none stays put
    for (const name of ["sprite", "card", "bars", "ramp"]) {
      await g.setPattern(name);
      var sp = await g.engine.readPixels("source"), sm = await T.run(raw({ smear: 1 }), "signal");
      const L = (img, x, y) => { const i = (y * img.width + x) * 4; return (0.299 * img.data[i] + 0.587 * img.data[i + 1] + 0.114 * img.data[i + 2]) / 255; };
      var clipped = []; for (let x = 0; x < sp.width; x++) { let n = 0; for (let y = 0; y < sp.height; y++) if (L(sp, x, y) > 0.97) n++; clipped.push(n); }
      var col = clipped.indexOf(Math.max(...clipped)), farCol = clipped.indexOf(0);
      if (farCol >= 0 && clipped[col] > 0) break;
    }
    const lift = (x) => { let s = 0, n = 0; for (let y = 0; y < sp.height; y++) { const i = (y * sp.width + x) * 4; if (sp.data[i] > 230 || sp.data[i + 1] > 230 || sp.data[i + 2] > 230) continue; s += sm.data[i + 2] - sp.data[i + 2]; n++; } return n ? s / n : 0; };
    return { ideal, bayer, worst, srcEdge, smear: lift(col), far: lift(farCol) };
  }, [DG, YIQ]);
  assert(r.bayer > r.ideal * 3 + 2, `false colour: Bayer ${r.bayer.toFixed(1)} vs ideal ${r.ideal.toFixed(1)}`);
  assert(r.worst > 8 && r.srcEdge > 8, `camcorder colour error ${r.worst.toFixed(1)} at a colour edge (${r.srcEdge.toFixed(1)})`);
  assert(r.smear > 3 && r.smear > 5 * Math.max(0.5, r.far), `smear column lifted ${r.smear.toFixed(1)}, a column far away ${r.far.toFixed(1)}`);
  return `zone plate colour: ideal ${r.ideal.toFixed(1)}, Bayer ${r.bayer.toFixed(1)}; camcorder colour off by ${r.worst.toFixed(1)} on an edge row; smear lifts its column ${r.smear.toFixed(1)} vs ${r.far.toFixed(1)}`;
});

await check("Digital: Video 1 paints 4 × 4 blocks in at most two 15-bit colours and skips what did not change", async () => {
  const r = await page.evaluate(async ([DG, SEQ]) => {
    const T = window.__t, g = window.__gl, dg = eval(DG), seq = eval(SEQ); await g.setPattern("card");
    const look = dg({ codec: "video1", quality: 40, gop: 300 });
    const frames = []; await seq(look, 0, 2, async (f, img) => frames.push(img));
    const img = frames[0];
    let worst = 0, off15 = 0;
    for (let by = 0; by < img.height / 4; by++) for (let bx = 0; bx < img.width / 4; bx++) {
      const set = new Set();
      for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) {
        const k = ((by * 4 + j) * img.width + bx * 4 + i) * 4; set.add(img.data[k] + "," + img.data[k + 1] + "," + img.data[k + 2]);
        for (let c = 0; c < 3; c++) { const v = img.data[k + c], q = v >> 3; if (v !== ((q << 3) | (q >> 2))) off15++; }
      }
      worst = Math.max(worst, set.size);
    }
    let same = true; for (let i = 0; i < img.data.length; i++) if (frames[1].data[i] !== frames[2].data[i]) { same = false; break; }
    return { worst, off15, same };
  }, [DG, SEQ]);
  assert(r.worst <= 2, `a block with ${r.worst} colours`);
  assert(r.off15 === 0, `${r.off15} values are not 15-bit colours`);
  assert(r.same, "a still picture should be skipped whole on predicted frames");
  return `≤ ${r.worst} colours per block, all 15-bit; predicted frames of a still are skipped`;
});

await check("Digital: recompressions lose more each time; a chain replays exactly", async () => {
  const r = await page.evaluate(async ([DG, SEQ, PSNR]) => {
    const T = window.__t, g = window.__gl, dg = eval(DG), seq = eval(SEQ), psnr = eval(PSNR); await g.setPattern("card");
    const src = await g.engine.readPixels("source"), gens = [];
    g.engine.frame = 0;
    for (const n of [1, 2, 4, 8]) gens.push(psnr(await T.run(dg({ generations: n, quality: 40 }), "signal"), src));
    const look = dg({ move: "swirl", loss: 0.3, gop: 6, noise: 0.3, sensor: "bayer" });
    const a = await seq(look, 100, 109), b = await seq(look, 100, 109);
    let same = true; for (let i = 0; i < a.data.length; i++) if (a.data[i] !== b.data[i]) { same = false; break; }
    // the same frame again is the cached picture
    const c = await T.run(look, "signal"); let cached = true; for (let i = 0; i < a.data.length; i++) if (a.data[i] !== c.data[i]) { cached = false; break; }
    return { gens, same, cached };
  }, [DG, SEQ, PSNR]);
  for (let i = 1; i < r.gens.length; i++) assert(r.gens[i] < r.gens[i - 1], `PSNR by recompressions ${r.gens.map((v) => v.toFixed(2))}`);
  assert(r.same, "replaying frames 100–109 gave different pixels");
  assert(r.cached, "rendering frame 109 again changed it");
  return `PSNR ${r.gens.map((v) => v.toFixed(1)).join(" → ")} dB after 1, 2, 4, 8 encodes; chains replay exactly`;
});

await check("a still runs like a tape when the look moves, and stays put when it does not", async () => {
  const r = await page.evaluate(async ([VC]) => {
    const T = window.__t, g = window.__gl, vc = eval(VC); await g.setPattern("card");
    const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
    g.setLook(T.healthy()); g.engine.frame = 0; g.freeze(false);
    await wait(400); const still = g.engine.frame;
    g.setLook(vc({ noise: 0.3 })); await wait(400); const f0 = g.engine.frame; await wait(400); const f1 = g.engine.frame;
    g.freeze(true); g.engine.frame = 0;
    return { still, step: f1 - f0 };
  }, [VC]);
  assert(r.still === 0, `healthy look advanced to frame ${r.still}`);
  assert(r.step >= 8 && r.step <= 16, `${r.step} frames in 0.4 s, want about 12`);
  return `${r.step} frames in 0.4 s`;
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

// ---- Timeline and export (Phase 6) ----
// Everything on, everything moving between two keys, trails included.
const BUSY = `(async () => {
  const L = await import("/app/look.js"), set = (l, o) => { for (const [k, v] of Object.entries(o)) Object.assign(l[k], v); return l; };
  const a = set(L.defaultLook(), { digital: { on: true, bitrate: 200, gop: 5, move: "pan", loss: 0.2 }, vcr: { on: true, creases: 0.5 }, tv: { signal: 0.9 }, crt: { scale: 2, persistence: 0.7 } });
  const b = set(structuredClone(a), { digital: { quality: 10 }, ntsc: { noise: 0.6 }, vcr: { tracking: 0.6 }, tv: { signal: 0.4, vhold: 0.5 }, crt: { curvature: 0.5 } });
  return { on: true, length: 0.5, keys: [{ t: 0, ease: "in-out", look: a }, { t: 0.4, ease: "linear", look: b }] };
})()`;
const SAME = `(a, b) => { if (a.data.length !== b.data.length) return -1; let n = 0; for (let i = 0; i < a.data.length; i++) if (a.data[i] !== b.data[i]) n++; return n; }`;
// Waits for the page's own loop to draw the current frame.
const DRAWN = `async (g, want) => { const r = g.stats.rendered; for (let i = 0; i < 200; i++) { await new Promise(requestAnimationFrame); if (g.stats.rendered > r && (want == null || g.engine.frame === want)) return; } throw new Error("the page never drew frame " + want); }`;

await check("persistence: redrawing a frame does not fade its trail, and a jump leaves none", async () => {
  const r = await page.evaluate(async ([SAME]) => {
    const g = window.__gl, T = window.__t, same = eval(SAME); await g.setPattern("card");
    const bright = T.healthy({ crt: { persistence: 0.9 } }), dark = T.healthy({ crt: { persistence: 0.9 }, tv: { brightness: -0.4 } });
    const at = (f, l) => { g.engine.frame = f; return T.run(l, "final", 2); };
    g.engine.restart(); const clean = await at(50, dark);
    g.engine.restart(); await at(49, bright); const trail = await at(50, dark), again = await at(50, dark);
    g.engine.restart(); await at(3, bright); const jump = await at(50, dark);
    g.engine.restart(); await at(60, bright); const back = await at(50, dark);
    return { trail: same(trail, clean), again: same(again, trail), jump: same(jump, clean), back: same(back, clean) };
  }, [SAME]);
  assert(r.trail > 10000 && r.again === 0 && r.jump === 0 && r.back === 0, JSON.stringify(r));
  return "same frame identical, jumps clean";
});

await check("Export: every frame of a still's clip is the preview's frame, byte for byte", async () => {
  const r = await page.evaluate(async ([BUSY, SAME, DRAWN]) => {
    const g = window.__gl, same = eval(SAME), drawn = eval(DRAWN), X = await import("/app/export.js");
    await g.setPattern("card"); g.setCompare(false); g.setTimeline(await eval(BUSY)); g.setPlaying(false);
    // the preview, stepped through its own loop, with the tube at the export scale
    g.engine.setView({ crtScale: 2 }); g.engine.restart();
    const seen = [];
    for (let f = 0; f < 15; f++) { g.seek(f / 30); await drawn(g, f); seen.push(await g.engine.readPixels("final")); }
    const diffs = [];
    await g.withExport((signal) => X.runClip({ engine: g.engine, source: g.source, look: g.look, timeline: g.timeline, start: 0, end: 0.5, signal,
      each: async (img, f) => { diffs.push(same(img, seen[f.n])); } }));
    let moved = 0; for (let i = 1; i < 15; i++) if (same(seen[i], seen[i - 1]) > 1000) moved++;
    return { diffs, moved, size: [seen[0].width, seen[0].height], back: g.engine.view.crtScale };
  }, [BUSY, SAME, DRAWN]);
  assert(r.diffs.length === 15, `${r.diffs.length} frames`);
  assert(r.diffs.every((d) => d === 0), `bytes that differ per frame: ${r.diffs}`);
  assert(r.moved === 14, `only ${r.moved} of 14 frames changed`);
  assert(r.back === 2, "the export left its own view behind");
  return `15 frames at ${r.size.join(" × ")}, codec + NTSC + VCR + TV + CRT with trails, 0 bytes differ`;
});

await check("Export: a video's frames match what the preview showed", async () => {
  const measure = (file) => page.evaluate(async ([BUSY, SAME, file]) => {
    const g = window.__gl, X = await import("/app/export.js");
    // as a blob, like a dropped file (the test server cannot seek)
    await g.loadUrl(URL.createObjectURL(await (await fetch("/fixtures/" + file)).blob()), "clip.mp4");
    g.setTimeline(await eval(BUSY)); g.setPlaying(false); g.engine.setView({ crtScale: 2 });
    const v = g.source.element;
    const seekTo = (f) => new Promise((ok, no) => { setTimeout(() => no(new Error(`seek to frame ${f} showed nothing`)), 4000); v.requestVideoFrameCallback((_, m) => ok(m.mediaTime)); v.currentTime = f / 30 + 0.001; });
    await seekTo(20); await new Promise((ok) => setTimeout(ok, 200)); g.engine.restart();
    const seen = [], times = [];
    for (let f = 0; f < 12; f++) { times.push(await seekTo(f)); for (let i = 0; i < 100 && g.engine.frame !== f; i++) await new Promise(requestAnimationFrame); await new Promise(requestAnimationFrame); await new Promise(requestAnimationFrame);
      seen.push({ src: await g.engine.readPixels("source"), out: await g.engine.readPixels("final"), f: g.engine.frame }); }
    const clip = await X.openClip(g.source), rows = [];
    await X.runClip({ engine: g.engine, source: g.source, clip, look: g.look, timeline: g.timeline, start: 0, end: 0.4,
      each: async (img, f) => { const src = await g.engine.readPixels("source"), s = seen[f.n]; let m = 0, mo = 0, sum = 0, ssum = 0;
        for (let i = 0; i < src.data.length; i++) { const d = Math.abs(src.data[i] - s.src.data[i]); m = Math.max(m, d); ssum += d; }
        for (let i = 0; i < img.data.length; i++) { const d = Math.abs(img.data[i] - s.out.data[i]); mo = Math.max(mo, d); sum += d; }
        rows.push({ f: f.frame, p: s.f, m, mo, mean: sum / img.data.length, smean: ssum / src.data.length }); } });
    rows[0].distinct = seen.filter((x, i) => i && eval(SAME)(x.src, seen[i - 1].src) > 0).length;
    return rows;
  }, [BUSY, SAME, file]);
  const r = await measure("clip-640x480-30fps.mp4");
  assert(r[0].distinct === 11, `the clip itself should move: ${r[0].distinct} of 11 frames changed`);
  assert(r.length === 12, `${r.length} frames`);
  assert(r.every((x) => x.f === x.p), `frame numbers ${JSON.stringify(r.map((x) => [x.f, x.p]))}`);
  const src = Math.max(...r.map((x) => x.m)), out = Math.max(...r.map((x) => x.mo)), mean = Math.max(...r.map((x) => x.mean));
  assert(src === 0, `decoded pictures differ by up to ${src}; output by up to ${out}, mean ${mean.toFixed(3)}`);
  assert(out === 0, `output differs by up to ${out}, mean ${mean.toFixed(3)}`);
  // Too small for the hardware decoder: the browser upsamples a software
  // frame's colour differently, so only colour edges move.
  const small = await measure("clip-320x240-30fps.mp4"), sm = Math.max(...small.map((x) => x.smean));
  assert(small.every((x) => x.f === x.p) && sm < 2.5, `software-decoded clip: mean ${sm.toFixed(2)}`);
  return `640 × 480: 12 frames: decoded picture Δ${src}, final picture Δ${out}; 320 × 240 (software decoder): decoded picture off by ${sm.toFixed(1)}/255 on average`;
});

await check("Export: the MP4 plays: H.264, every frame, the right length, the source's sound untouched", async () => {
  const r = await page.evaluate(async () => {
    const g = window.__gl, X = await import("/app/export.js"), mb = await X.loadMediabunny(), L = await import("/app/look.js");
    g.setTimeline(null); g.setLook(L.defaultLook());
    const s = { ...g.exportSettings(), start: 0.5, end: 1.5, timeline: g.timeline, look: g.look, mp4: { quality: "high", loops: 2, audio: true } };
    s.look = L.setParam(s.look, "crt", "scale", 2);
    const pics = [], open = async (b) => { const i = new mb.Input({ source: new mb.BlobSource(b), formats: mb.ALL_FORMATS }); return { v: await i.getPrimaryVideoTrack(), a: await i.getPrimaryAudioTrack(), d: await i.computeDuration() }; };
    const t0 = performance.now(), out = await X.exportMp4(s), ms = performance.now() - t0;
    await X.runClip({ ...s, clip: await X.openClip(g.source), each: async (img) => { pics.push(img); } });
    const o = await open(out.blob), src = await open(await g.source.blob());
    // sound: the packets' bytes, against the source's
    const packs = async (t) => { const k = new mb.EncodedPacketSink(t), l = []; for await (const p of k.packets()) l.push(p); return l; };
    const A = await packs(o.a), S = (await packs(src.a)).filter((p) => p.timestamp >= 0.5 - 1e-6 && p.timestamp < 1.5);
    const eq = A.slice(0, S.length).every((p, i) => p.data.length === S[i].data.length && p.data.every((x, j) => x === S[i].data[j]) && Math.abs(p.timestamp - (S[i].timestamp - 0.5)) < 0.002);
    // picture: PSNR of decoded frames against what was rendered
    const c = new OffscreenCanvas(out.w, out.h), x = c.getContext("2d", { willReadFrequently: true }); let n = 0, worst = 99; const ts = [];
    for await (const f of new mb.VideoSampleSink(o.v).samples()) {
      ts.push(f.timestamp); f.draw(x, 0, 0); f.close();
      const d = x.getImageData(0, 0, out.w, out.h).data, p = pics[n % 30]; let e = 0;
      for (let y = 0; y < out.h; y++) for (let i = 0; i < out.w; i++) { const a = (y * out.w + i) * 4, b = (y * p.width + i) * 4, la = .299 * d[a] + .587 * d[a + 1] + .114 * d[a + 2], lb = .299 * p.data[b] + .587 * p.data[b + 1] + .114 * p.data[b + 2]; e += (la - lb) ** 2; }
      worst = Math.min(worst, 10 * Math.log10(65025 / (e / (out.w * out.h)))); n++;
    }
    const step = ts.slice(1).map((t, i) => t - ts[i]);
    window.__mp4 = out.blob;
    const el = document.createElement("video"); el.src = URL.createObjectURL(out.blob); await new Promise((ok, no) => { el.onloadeddata = ok; el.onerror = () => no(new Error("the browser cannot play it")); });
    return { codec: out.codec, n, d: o.d, w: out.w, h: out.h, audio: [A.length, S.length, eq], worst, step: [Math.min(...step), Math.max(...step)], kb: out.blob.size / 1000, ms, play: el.duration };
  });
  assert(r.codec === "avc", `codec ${r.codec}`);
  assert(r.n === 60, `${r.n} frames`);
  assert(Math.abs(r.d - 2) < 0.06 && Math.abs(r.play - 2) < 0.06, `length ${r.d}, plays ${r.play}`);
  assert(r.step[0] > 0.032 && r.step[1] < 0.035, `frame steps ${r.step}`);
  assert(r.audio[0] === 2 * r.audio[1] && r.audio[1] > 30 && r.audio[2], `sound packets out/source/equal ${r.audio}`);
  assert(r.worst > 28, `worst frame ${r.worst.toFixed(1)} dB`);
  return `${r.w} × ${r.h}, 60 frames in ${r.play.toFixed(2)} s, brightness ≥ ${r.worst.toFixed(1)} dB, ${r.audio[0]} sound packets copied bit for bit, ${r.kb.toFixed(0)} KB in ${(r.ms / 1000).toFixed(1)} s`;
});

await check("Export: the MP4 keeps its colours in the player", async () => {
  const r = await page.evaluate(async () => {
    const g = window.__gl, T = window.__t, X = await import("/app/export.js");
    await g.setPattern("bars");
    const look = T.healthy({ crt: { on: false }, downscale: { on: false } }), pics = [];
    const o = { engine: g.engine, source: g.source, look, timeline: { on: false, length: 1, keys: [] }, start: 0, end: 0.5, mp4: { quality: "high", loops: 1, audio: false } };
    await X.runClip({ ...o, end: 0.04, each: async (i) => { pics.push(i); } });
    const b = await X.exportMp4(o);
    await g.loadUrl(URL.createObjectURL(b.blob), "back.mp4"); g.setPlaying(false); g.setLook(look); g.renderNow();
    const back = await g.engine.readPixels("source"), out = [];
    for (let k = 0; k < 7; k++) { const x = Math.round((k + 0.5) * b.w / 7), i = (Math.round(b.h * 0.3) * b.w + x) * 4; out.push(Math.max(...[0, 1, 2].map((c) => Math.abs(back.data[i + c] - pics[0].data[i + c])))); }
    return out;
  });
  assert(Math.max(...r) <= 6, `each bar is off by ${r}`);
  return `bars off by at most ${Math.max(...r)}/255`;
});

await check("Export: the GIF decodes to the rendered pictures, on time", async () => {
  const r = await page.evaluate(async () => {
    const g = window.__gl, T = window.__t, X = await import("/app/export.js"), G = await import("/app/gif.js"), L = await import("/app/look.js");
    const decode = async (blob) => { const d = new ImageDecoder({ data: await blob.arrayBuffer(), type: "image/gif" }); await d.tracks.ready; await d.completed; const tr = d.tracks.selectedTrack, out = [];
      for (let i = 0; i < tr.frameCount; i++) { const { image } = await d.decode({ frameIndex: i }); const c = new OffscreenCanvas(image.displayWidth, image.displayHeight), x = c.getContext("2d"); x.drawImage(image, 0, 0); out.push({ us: image.duration, w: c.width, h: c.height, data: x.getImageData(0, 0, c.width, c.height).data }); image.close(); }
      return { frames: out, loops: tr.repetitionCount }; };
    // few colours: exact. Two pictures by keyframe: brightness steps on frame 5 of 10.
    await g.setPattern("bars");
    const h = T.healthy({ crt: { on: false }, downscale: { on: false } }), h2 = L.setParam(h, "tv", "brightness", 0.2);
    const tl = { on: true, length: 1, keys: [{ t: 0, ease: "hold", look: h }, { t: 0.5, ease: "hold", look: h2 }] };
    const o = { engine: g.engine, source: g.source, look: h, timeline: tl, start: 0, end: 1 }, pics = [];
    await X.runClip({ ...o, each: async (i) => { pics.push(i); } });
    const a = await X.exportGif({ ...o, gif: { width: 1280, fps: 10, dither: "ordered", loops: 3 } }), da = await decode(a.blob);
    let exact = 0; da.frames.forEach((f, k) => { const p = pics[k * 3]; if (f.w === p.width && f.data.every((v, i) => v === p.data[i])) exact++; });
    // many colours: scaled, dithered, noisy
    await g.setPattern("card");
    const look = L.setParam(L.defaultLook(), "crt", "scale", 2), q = { ...o, source: g.source, look, timeline: { on: false, length: 1, keys: [] } }, ref = [];
    await X.runClip({ ...q, each: async (i) => { ref.push(i); } });
    const res = {};
    for (const dither of ["none", "ordered", "diffusion"]) {
      const b = await X.exportGif({ ...q, gif: { width: 240, fps: 30, dither, loops: 0 } }), db = await decode(b.blob); let e = 0, n = 0;
      db.frames.forEach((f, k) => { const p = G.boxScale(ref[k].data, ref[k].width, ref[k].height, f.w, f.h); for (let i = 0; i < p.length; i++) { e += (p[i] - f.data[i]) ** 2; n++; } });
      res[dither] = { psnr: 10 * Math.log10(65025 / (e / n)), n: db.frames.length, us: db.frames.reduce((s, f) => s + f.us, 0), kb: b.blob.size / 1000, loops: String(db.loops) };
    }
    const est = await X.estimateGif({ ...q, gif: { width: 240, fps: 30, dither: "ordered", loops: 0 } });
    return { exact, n: da.frames.length, us: da.frames.map((f) => f.us), loops: da.loops, res, est: est / 1000 };
  });
  assert(r.n === 10 && r.exact === 10, `${r.exact} of ${r.n} flat-colour frames exact`);
  assert(r.us.every((u) => u === 100000), `delays ${r.us}`);
  assert(r.loops === 2, `repeats ${r.loops}, want 2 (plays 3 times)`);
  for (const [k, v] of Object.entries(r.res)) { assert(v.n === 30 && v.us === 1e6, `${k}: ${v.n} frames, ${v.us} µs`); assert(v.psnr > 28, `${k}: ${v.psnr.toFixed(1)} dB`); assert(v.loops === "Infinity", `loops ${v.loops}`); }
  assert(Math.abs(r.est / r.res.ordered.kb - 1) < 0.2, `estimate ${r.est.toFixed(0)} KB, real ${r.res.ordered.kb.toFixed(0)} KB`);
  return `10 flat frames exact; card at 240 px: ${Object.entries(r.res).map(([k, v]) => `${k} ${v.psnr.toFixed(1)} dB ${v.kb.toFixed(0)} KB`).join(", ")}; estimate ${r.est.toFixed(0)} KB`;
});

await check("Export: the PNG is the frame on screen; cancelling stops and gives the preview back", async () => {
  const r = await page.evaluate(async ([SAME]) => {
    const g = window.__gl, X = await import("/app/export.js"), same = eval(SAME);
    await g.setPattern("sprite"); g.engine.frame = 7; g.engine.setView({ crtScale: 3 }); g.setLook({ ...g.look, crt: { ...g.look.crt, scale: 3, on: true, persistence: 0 } }); g.renderNow();
    const seen = await g.engine.readPixels("final"), img = await X.exportPng(g.engine, g.look), bmp = await createImageBitmap(await X.pngBlob(img));
    const c = new OffscreenCanvas(bmp.width, bmp.height), x = c.getContext("2d"); x.drawImage(bmp, 0, 0);
    const d = { data: x.getImageData(0, 0, c.width, c.height).data };
    const ac = new AbortController(); let n = 0, msg = "";
    const src = g.source;
    try { await X.exportMp4({ ...g.exportSettings(), end: 3, signal: ac.signal, onProgress: () => { if (++n === 5) ac.abort(); } }); } catch (e) { msg = e.message; }
    return { diff: same(seen, d), n, msg, restored: g.engine.source === src && g.engine.frame === 7 };
  }, [SAME]);
  assert(r.diff === 0, `${r.diff} bytes differ`);
  assert(/cancelled/i.test(r.msg) && r.n <= 6, `${r.msg} after ${r.n} frames`);
  assert(r.restored, "the engine was not restored");
  return `PNG exact; cancelled after ${r.n} frames`;
});

await check("Timeline: the page pins, moves, eases and removes keys, and links carry them", async () => {
  await page.evaluate(async () => { const g = window.__gl; g.engine.setView({ crtScale: null }); await g.setPattern("card"); g.setTimeline(null); g.setLook((await import("/app/look.js")).defaultLook()); g.freeze(false); });
  await page.click("#btn-animate");
  assert(await page.isVisible("#tl-track"), "the track did not open");
  await page.click("#tl-play");
  await page.evaluate(() => window.__gl.seek(0)); await page.waitForTimeout(80);
  await page.click("#tl-key");
  await page.evaluate(() => window.__gl.seek(2)); await page.waitForTimeout(80);
  // a control changed away from a key makes one there
  await page.evaluate(() => { const i = document.getElementById("p-ntsc-noise"); for (const v of [0.5, 0.8, 1]) { i.value = v; i.dispatchEvent(new Event("input", { bubbles: true })); } });
  let tl = await page.evaluate(() => window.__gl.timeline);
  assert(tl.keys.length === 2 && tl.keys[1].t === 2 && tl.keys[1].look.ntsc.noise === 1, `keys ${JSON.stringify(tl.keys.map((k) => [k.t, k.look.ntsc.noise]))}`);
  await page.evaluate(() => window.__gl.seek(1)); await page.waitForTimeout(80);
  const mid = await page.evaluate(() => [window.__gl.look.ntsc.noise, Number(document.getElementById("p-ntsc-noise").value)]);
  const want = (tl.keys[0].look.ntsc.noise + 1) / 2;
  assert(Math.abs(mid[0] - want) < 1e-6 && Math.abs(mid[1] - want) < 0.02, `noise at 1 s ${mid}, want ${want}`);
  await page.selectOption("#tl-ease", "hold"); await page.waitForTimeout(80);
  assert(await page.evaluate(() => window.__gl.look.ntsc.noise) === tl.keys[0].look.ntsc.noise, "hold did not hold");
  await page.focus("#tl-keys button:nth-child(2)"); await page.keyboard.press("Shift+ArrowRight");
  assert(Math.abs((await page.evaluate(() => window.__gl.timeline.keys[1].t)) - 70 / 30) < 1e-6, "arrow keys did not move the key by 10 frames");
  const url = page.url(), before = await page.evaluate(() => JSON.stringify(window.__gl.timeline));
  // playing loops at the clip's length
  await page.fill("#tl-length", "0.5"); await page.keyboard.press("Enter"); await page.click("#tl-play");
  const frames = await page.evaluate(async () => { const s = new Set(); const t0 = performance.now(); while (performance.now() - t0 < 1200) { await new Promise(requestAnimationFrame); s.add(window.__gl.engine.frame); } return [...s].sort((a, b) => a - b); });
  assert(frames.length === 15 && frames.at(-1) === 14, `frames seen ${frames}`);
  const p2 = await browser.newPage(); await p2.goto(url); await p2.waitForFunction(() => window.__gl?.engine);
  const after = await p2.evaluate(() => JSON.stringify(window.__gl.timeline)); await p2.close();
  assert(after === before, "the link changed the timeline");
  await page.focus("#tl-keys button:nth-child(1)"); await page.keyboard.press("Delete");
  assert(await page.evaluate(() => window.__gl.timeline.keys.length) === 1, "Delete did not remove the key");
  return "two keys, ease, move, loop of 15 frames, link round-trip";
});

await check("Export: the dialog saves a file in each format", async () => {
  await page.evaluate(() => { window.__gl.setTimeline(null); });
  const got = [];
  for (const kind of ["mp4", "gif", "png", "view"]) {
    await page.click("#btn-export"); await page.click(`#ex-kinds label:has(input[value=${kind}])`);
    if (kind === "mp4" || kind === "gif") await page.fill("#ex-end", "0.5");
    if (kind === "gif") await page.fill("#ex-width", "160");
    const [d] = await Promise.all([page.waitForEvent("download", { timeout: 30000 }), page.click("#ex-go")]);
    const b = await readFile(await d.path()); got.push(`${d.suggestedFilename()} ${(b.length / 1000).toFixed(0)} KB`);
    const ok = { mp4: b.toString("latin1", 4, 8) === "ftyp", gif: b.toString("latin1", 0, 6) === "GIF89a", png: b[1] === 0x50, view: b[1] === 0x50 }[kind];
    assert(ok, `${kind}: wrong file header`);
    await page.waitForFunction(() => document.getElementById("ex-cancel").textContent === "Close");
    if (kind === "gif") await page.screenshot({ path: join(ROOT, "test-results", "export.png") });
    await page.click("#ex-cancel");
  }
  return got.join(", ");
});

// ---- Site and looks (Phase 7) ----
await check("Site: every bundled look draws, and none looks like the untouched picture", async () => {
  const r = await page.evaluate(async () => {
    const g = window.__gl, { LOOKS } = await import("/app/looks.js"); g.freeze(true); g.engine.setView({ crtScale: 2 });
    const out = []; await g.setPattern("party");
    for (const l of LOOKS) {
      g.pickLook(l.id); g.setPlaying(false); g.seek((l.frame ?? 24) / 30); g.engine.frame = l.frame ?? 24;
      for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
      const a = await g.engine.readPixels("final", 160), b = await g.engine.readPixels("orig", 160);
      let e = 0; for (let i = 0; i < a.data.length; i++) e += Math.abs(a.data[i] - b.data[i]);
      out.push([l.id, a.width === b.width && a.height === b.height ? e / a.data.length : -1]);
    }
    return { out, gpu: g.engine.errors };
  });
  const dull = r.out.filter(([, d]) => d >= 0 && d < 2);
  assert(!dull.length, `barely change the picture: ${dull}`); assert(!r.gpu.length, r.gpu.join());
  return `${r.out.length} looks; the mildest moves pixels by ${Math.min(...r.out.map((x) => x[1]).filter((d) => d >= 0)).toFixed(1)}/255 on average`;
});

await check("Site: the looks panel applies a look and its keys, and keeps the crop", async () => {
  await page.evaluate(async () => { const g = window.__gl, L = await import("/app/look.js"); g.setTimeline(null); g.setLook(L.setParam(L.defaultLook(), "crop", "zoom", 1.5)); g.freeze(false); g.engine.setView({ crtScale: null }); });
  await page.click("#btn-looks");
  const shape = await page.evaluate(() => { const b = document.querySelector("#looks img").getBoundingClientRect(); return b.width / b.height; });
  assert(Math.abs(shape - 4 / 3) < 0.02, `thumbnails are ${shape.toFixed(2)}:1`);
  await page.click('#looks [data-look="losing-the-station"]');
  const r = await page.evaluate(() => ({ keys: window.__gl.timeline.keys.length, on: window.__gl.timeline.on, zoom: window.__gl.look.crop.zoom, pressed: document.querySelectorAll('#looks [aria-pressed="true"]').length }));
  assert(r.keys === 3 && r.on && r.zoom === 1.5 && r.pressed === 1, JSON.stringify(r));
  await page.click('#looks [data-look="arcade"]');
  assert(await page.evaluate(() => !window.__gl.timeline.on && window.__gl.look.crt.bloom === 0.55 && document.getElementById("tl-track").hidden), "the next look left the timeline behind");
  await page.keyboard.press("Escape");
  assert(await page.evaluate(() => !document.getElementById("looks").matches(":popover-open")), "Escape did not close the panel");
});

await check("Site: modules, styles and the GIF worker load by version only", async () => {
  const p = await browser.newPage(), seen = [];
  p.on("request", (q) => { const u = new URL(q.url()); if (/^\/(app|vendor)\//.test(u.pathname)) seen.push(u.pathname + u.search); });
  await p.goto(base); await p.waitForFunction(() => window.__gl?.engine);
  await p.evaluate(async () => { const g = window.__gl, X = await import("/app/export.js"); await X.loadMediabunny(); await X.exportGif({ ...g.exportSettings(), end: 0.1 }); });
  await p.close();
  const bare = seen.filter((u) => !/\?v=\w{8}$/.test(u)), twice = seen.filter((u, i) => seen.some((v, j) => j < i && v !== u && v.split("?")[0] === u.split("?")[0] && !/gif\.js/.test(u)));
  assert(!bare.length, `without a version: ${bare}`); assert(!twice.length, `two versions of ${twice}`);
  assert(seen.some((u) => u.includes("gif-worker")) && seen.some((u) => u.includes("mediabunny")), "the test did not reach the worker and the muxer");
  return `${seen.length} files`;
});

await check("Site: the home page plays looks, opens them in the app, and forwards old links", async () => {
  const p = await browser.newPage({ viewport: { width: 1280, height: 860 } }), errs = [];
  p.on("console", (m) => { if (m.type() === "error") errs.push(m.text()); }); p.on("pageerror", (e) => errs.push(e.message));
  await p.goto(site); await p.waitForFunction(() => window.__site?.engine);
  const n = await p.locator(".cards li").count(), first = await p.evaluate(() => window.__site.look);
  const r0 = await p.evaluate(() => window.__site.engine.rendered); await p.waitForTimeout(400);
  assert(await p.evaluate(() => window.__site.engine.rendered) > r0 + 5, "the set is not playing");
  await p.click("#hold"); const r1 = await p.evaluate(() => window.__site.engine.rendered); await p.waitForTimeout(200);
  assert(await p.evaluate(() => window.__site.engine.rendered) <= r1 + 1, "Stop did not stop it");
  await p.click("#next"); assert(await p.evaluate(() => window.__site.look) !== first, "Next did nothing");
  for (const t of ["a", "b", "c"]) for (const [w, h] of [[1280, 860], [390, 844]]) {
    await p.setViewportSize({ width: w, height: h }); await p.click(`.themes [data-pick=${t}]`);
    const over = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth); assert(over <= 0, `theme ${t} at ${w} px overflows by ${over}`);
    await p.evaluate(async () => { for (const i of document.images) { i.loading = "eager"; await i.decode().catch(() => {}); } });
    await p.screenshot({ path: join(ROOT, "test-results", `home-${t}-${w}.png`), fullPage: true });
  }
  await p.setViewportSize({ width: 1280, height: 860 });
  await p.click('.cards a[href*="look=arcade"]'); await p.waitForFunction(() => window.__gl?.engine && window.__gl.source);
  await p.waitForTimeout(100);
  const o = await p.evaluate(() => [window.__gl.look.crt.bloom, window.__gl.source.pattern]); assert(o[0] === 0.55 && o[1] === "sprite", `opened ${o}`);
  const old = p.url().replace("/studio/", "/"); await p.goto("about:blank"); await p.goto(old); await p.waitForFunction(() => window.__gl?.engine && window.__gl.source);
  assert(p.url().includes("/studio/") && await p.evaluate(() => window.__gl.look.crt.bloom) === 0.55, `an old link led to ${p.url()}`);
  await p.close(); assert(!errs.length, errs.join(" | "));
  return `${n} cards; three themes at 1280 and 390 px without overflow`;
});

await check("no console errors during the run", async () => assert(errors.length === 0, errors.join(" | ")));

await browser.close();
srv.close();
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
