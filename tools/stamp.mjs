// Writes what the pages derive from the sources, between BUILD markers:
//   - an import map giving every module its own version (a hash of its
//     content), so a browser never mixes modules of two deploys;
//   - the same version on the stylesheets and the entry modules;
//   - the gallery of looks on the home page.
//   node tools/stamp.mjs           write
//   node tools/stamp.mjs --check   exit 1 if something is stale (npm test runs it)
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { GROUPS, LOOKS } from "../docs/app/looks.js";

const DOCS = fileURLToPath(new URL("../docs/", import.meta.url));
// The worker and the GIF encoder share the exporter's version (see gif-worker.js).
const files = [...readdirSync(DOCS + "app").filter((f) => /\.(js|css)$/.test(f)).map((f) => `app/${f}`), "vendor/mediabunny/mediabunny.min.js"];
const read = (f) => readFileSync(DOCS + f, "utf8");
const hash = (...t) => createHash("sha256").update(t.join("\0")).digest("hex").slice(0, 8);
const version = Object.fromEntries(files.map((f) => [f, hash(read(f))]));
version["app/export.js"] = hash(read("app/export.js"), read("app/gif.js"), read("app/gif-worker.js"));

const esc = (t) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
const gallery = () => GROUPS.map((g) => `<h3>${esc(g.name)}</h3>\n<ul class="cards">\n` + LOOKS.filter((l) => l.group === g.id).map((l) =>
  `<li><a href="studio/#look=${l.id}&amp;scene=${l.scene}"><img src="looks/${l.id}.webp?v=${hash(readFileSync(`${DOCS}looks/${l.id}.webp`, "latin1"))}" alt="" width="640" height="480" loading="lazy"><b>${esc(l.name)}</b><span>${esc(l.note)}</span></a></li>`).join("\n") + "\n</ul>").join("\n");

export function build(html, up) {
  const imports = Object.fromEntries(files.filter((f) => f.endsWith(".js")).map((f) => [`${up}${f}`, `${up}${f}?v=${version[f]}`]));
  const block = (name, body) => { html = html.replace(new RegExp(`(<!-- BUILD:${name} -->)[\\s\\S]*?(<!-- /BUILD:${name} -->)`), (_, a, b) => `${a}\n${body()}\n${b}`); };
  block("importmap", () => `<script type="importmap">${JSON.stringify({ imports })}</script>`);
  block("looks", gallery);
  return html.replace(/((?:href|src)=")((?:\.\.?\/)*)(app\/[\w-]+\.(?:css|js))(?:\?v=\w+)?"/g, (m, a, dots, f) => (version[f] ? `${a}${dots}${f}?v=${version[f]}"` : m));
}

export const PAGES = [["index.html", "./"], ["studio/index.html", "../"]];
export const stale = () => PAGES.filter(([p, up]) => build(read(p), up) !== read(p)).map(([p]) => p);

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.includes("--check")) {
    const s = stale(); if (s.length) { console.error(`Stale: ${s.join(", ")}. Run: npm run build`); process.exit(1); }
  } else for (const [p, up] of PAGES) writeFileSync(DOCS + p, build(read(p), up));
}
