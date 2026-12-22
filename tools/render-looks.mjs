// Draws a thumbnail of every bundled look with the app's own engine, from its
// first frame to the one it shows, into docs/looks/.
//   node tools/render-looks.mjs [id ...]
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { DOCS, open } from "./chrome.mjs";

const { page, base, close } = await open();
await page.goto(`${base}studio/`);
await page.waitForFunction(() => window.__gl?.engine);
await mkdir(join(DOCS, "looks"), { recursive: true });
const ids = process.argv.slice(2);
const all = await page.evaluate(async () => (await import("/app/looks.js")).LOOKS.map((l) => l.id));
let total = 0;
for (const id of ids.length ? ids : all) {
  const url = await page.evaluate(async (id) => {
    const g = window.__gl, { LOOKS, openLook } = await import("/app/looks.js"), X = await import("/app/export.js");
    const l = LOOKS.find((x) => x.id === id), { look, timeline } = openLook(id), end = ((l.frame ?? 24) + 1) / 30;
    await g.setPattern(l.scene);
    // 640 pixels across, whatever the number of lines
    const w = look.downscale.on && look.downscale.width !== "source" ? Number(look.downscale.width) : 640, k = Math.max(1, Math.round(640 / w));
    const at = (x) => ({ ...x, crt: { ...x.crt, scale: k } });
    let img;
    await g.withExport(() => X.runClip({ engine: g.engine, source: g.source, look: at(look), timeline: { ...timeline, keys: timeline.keys.map((q) => ({ ...q, look: at(q.look) })) }, start: 0, end, each: async (i) => { img = i; } }));
    const a = new OffscreenCanvas(img.width, img.height); a.getContext("2d").putImageData(new ImageData(new Uint8ClampedArray(img.data), img.width, img.height), 0, 0);
    let c = a;
    if (img.width !== 640) { c = new OffscreenCanvas(640, 480); const x = c.getContext("2d"); x.imageSmoothingEnabled = look.crt.on; x.imageSmoothingQuality = "high"; x.drawImage(a, 0, 0, 640, 480); }
    const b = await c.convertToBlob({ type: "image/webp", quality: 0.8 });
    return new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(b); });
  }, id);
  const bytes = Buffer.from(url.split(",")[1], "base64"); total += bytes.length;
  await writeFile(join(DOCS, "looks", `${id}.webp`), bytes);
}
await close();
console.log(`${ids.length || all.length} thumbnails, ${(total / 1024).toFixed(0)} KB`);
