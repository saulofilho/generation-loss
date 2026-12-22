// Serves docs/ and opens it in headless Chrome with WebGPU: for the tools here.
import http from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

export const DOCS = fileURLToPath(new URL("../docs/", import.meta.url));
const MIME = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".webp": "image/webp", ".png": "image/png" };

export async function open(options = {}) {
  const srv = http.createServer(async (req, res) => {
    let p = decodeURIComponent(new URL(req.url, "http://x").pathname); if (p.endsWith("/")) p += "index.html";
    const f = normalize(join(DOCS, p));
    if (!f.startsWith(DOCS)) { res.writeHead(403).end(); return; }
    try { const b = await readFile(f); res.writeHead(200, { "content-type": MIME[extname(f)] || "application/octet-stream" }).end(b); } catch { res.writeHead(404).end(); }
  });
  await new Promise((ok) => srv.listen(0, "127.0.0.1", ok));
  const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--enable-unsafe-webgpu"] });
  const page = await browser.newPage(options);
  page.on("pageerror", (e) => console.error("page:", e.message));
  return { page, base: `http://127.0.0.1:${srv.address().port}/`, close: async () => { await browser.close(); srv.close(); } };
}
