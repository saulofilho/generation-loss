// GPU tests: the real page in headless Chrome with WebGPU.
//   npm run test:gpu            (needs Google Chrome installed)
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
      // Video needs range requests to seek; the fixture is small, so send it whole with Accept-Ranges.
      res.writeHead(200, { "content-type": MIME[extname(file)] || "application/octet-stream", "accept-ranges": "none" });
      res.end(body);
    } catch { res.writeHead(404).end("not found"); }
  });
  return new Promise((ok) => srv.listen(0, "127.0.0.1", () => ok(srv)));
}

const results = [];
async function check(name, fn) {
  const t0 = Date.now();
  try { const note = await fn(); results.push({ name, ok: true, note }); console.log(`✔ ${name}${note ? ` — ${note}` : ""} (${Date.now() - t0} ms)`); }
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

// Compares two read-backs in the page; returns the largest channel difference.
const MAXDIFF = `async (a, b) => {
  const e = window.__gl.engine;
  const A = await e.readPixels(a), B = await e.readPixels(b);
  if (A.width !== B.width || A.height !== B.height) return { size: [A.width, A.height, B.width, B.height] };
  let m = 0; for (let i = 0; i < A.data.length; i++) { const d = Math.abs(A.data[i] - B.data[i]); if (d > m) m = d; }
  return { max: m, w: A.width, h: A.height };
}`;

for (const t of ["a", "b", "c"]) {
  await check(`theme ${t.toUpperCase()} loads with WebGPU and no errors`, async () => {
    errors.length = 0;
    await page.goto(`${base}#t=${t}`);
    await ready();
    const info = await page.evaluate(() => ({ err: window.__gl.error, gpu: window.__gl.engine?.gpuName, theme: document.body.dataset.theme,
      stages: document.querySelectorAll(".stage").length }));
    assert(!info.err, info.err);
    assert(info.theme === t, `theme is ${info.theme}`);
    assert(info.stages === 7, `${info.stages} stages in the sidebar`);
    await page.waitForTimeout(400);
    await page.screenshot({ path: join(ROOT, `test-results/theme-${t}.png`) });
    assert(errors.length === 0, errors.join(" | "));
    return info.gpu;
  });
}

await check("every test pattern survives an identity chain (3 ping-pong passes)", async () => {
  const out = await page.evaluate(async (MAXDIFF) => {
    const f = eval(MAXDIFF), names = ["card", "bars", "multiburst", "zoneplate", "ramp", "grid"], r = {};
    window.__gl.engine.debugIdentityPasses = 3;
    for (const n of names) { await window.__gl.setPattern(n); window.__gl.renderNow(); r[n] = await f("source", "final"); }
    window.__gl.engine.debugIdentityPasses = 0;
    return r;
  }, MAXDIFF);
  for (const [n, r] of Object.entries(out)) assert(r.max !== undefined && r.max <= 1, `${n}: ${JSON.stringify(r)}`);
  return Object.entries(out).map(([n, r]) => `${n} Δ${r.max}`).join(", ");
});

await check("the same frame renders to the same pixels", async () => {
  const same = await page.evaluate(async () => {
    const g = window.__gl; await g.setPattern("card"); g.engine.debugIdentityPasses = 2;
    g.renderNow(); const a = await g.engine.readPixels("final");
    g.renderNow(); const b = await g.engine.readPixels("final");
    g.engine.debugIdentityPasses = 0;
    return a.data.length === b.data.length && a.data.every((v, i) => v === b.data[i]);
  });
  assert(same, "two renders differ");
});

await check("square crop takes the centre of a 4:3 source", async () => {
  const r = await page.evaluate(async () => {
    const g = window.__gl; await g.setPattern("grid");
    g.setLook({ crop: { aspect: "1:1" } }); g.renderNow();
    const src = await g.engine.readPixels("source"), fin = await g.engine.readPixels("final");
    let m = 0;
    for (let y = 0; y < fin.height; y++) for (let x = 0; x < fin.width; x++) for (let c = 0; c < 3; c++) {
      const d = Math.abs(fin.data[(y * fin.width + x) * 4 + c] - src.data[(y * src.width + x + 80) * 4 + c]); if (d > m) m = d;
    }
    const size = [fin.width, fin.height];
    g.setLook({}); g.renderNow();
    return { size, m, after: [g.engine.outputSize.w, g.engine.outputSize.h] };
  });
  assert(r.size[0] === 480 && r.size[1] === 480, `size ${r.size}`);
  assert(r.m <= 1, `crop differs by ${r.m}`);
  assert(r.after[0] === 640 && r.after[1] === 480, `reset size ${r.after}`);
});

await check("compare split renders", async () => {
  await page.evaluate(() => { window.__gl.setCompare(true); window.__gl.renderNow(); window.__gl.setCompare(false); });
  assert(errors.length === 0, errors.join(" | "));
});

await check("a share link restores the look and theme", async () => {
  await page.evaluate(() => { window.__gl.setTheme("b"); window.__gl.setLook({ crop: { aspect: "9:16", y: 0.3 } }); });
  const url = page.url();
  await page.goto("about:blank"); await page.goto(url); await ready();
  const r = await page.evaluate(() => ({ t: document.body.dataset.theme, crop: window.__gl.look.crop }));
  assert(r.t === "b", `theme ${r.t}`);
  assert(r.crop.aspect === "9:16" && r.crop.y === 0.3, JSON.stringify(r.crop));
  await page.evaluate(() => window.__gl.setLook({}));
});

await check("a video plays through the chain at full speed", async () => {
  const r = await page.evaluate(async () => {
    const g = window.__gl; await g.loadUrl("/fixtures/clip-320x240-30fps.mp4", "clip");
    const v = g.source.element;
    await new Promise((ok) => setTimeout(ok, 300));
    const f0 = g.stats.videoFrames, r0 = g.stats.rendered, t0 = performance.now();
    await new Promise((ok) => setTimeout(ok, 2000));
    const secs = (performance.now() - t0) / 1000;
    return { frames: g.stats.videoFrames - f0, renders: g.stats.rendered - r0, secs, paused: v.paused,
      size: [g.engine.outputSize.w, g.engine.outputSize.h] };
  });
  assert(!r.paused, "video is paused");
  assert(r.size[0] === 320 && r.size[1] === 240, `size ${r.size}`);
  const fps = r.frames / r.secs;
  assert(fps >= 25, `only ${fps.toFixed(1)} video frames per second reached the page`);
  assert(r.renders >= r.frames * 0.9, `${r.renders} renders for ${r.frames} video frames`);
  return `${fps.toFixed(1)} fps, ${r.renders} renders / ${r.frames} frames`;
});

await check("no console errors during the run", async () => assert(errors.length === 0, errors.join(" | ")));

await browser.close();
srv.close();
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
