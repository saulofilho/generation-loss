// The home page: the theme switch, and a set on which the real engine plays
// the looks. Without WebGPU, or when motion is unwelcome, it shows stills.

import { LOOKS, openLook } from "./looks.js";
import { FPS, animates, lookAt } from "./timeline.js";

const $ = (id) => document.getElementById(id);
const REEL = ["friday-rental", "camcorder-94", "losing-the-station", "arcade", "dropped-keyframes", "vertical-hold", "third-copy", "tape-eaten"].map((id) => LOOKS.find((l) => l.id === id));
const SECONDS = 6;

function setTheme(t) {
  document.body.dataset.theme = t;
  try { localStorage.setItem("gl.theme", t); } catch {}
  for (const b of document.querySelectorAll(".themes button")) b.setAttribute("aria-checked", String(b.dataset.pick === t));
}
for (const b of document.querySelectorAll(".themes button")) b.addEventListener("click", () => setTheme(b.dataset.pick));
let stored = null; try { stored = localStorage.getItem("gl.theme"); } catch {}
const asked = new URLSearchParams(location.hash.slice(1)).get("t");
setTheme(["a", "b", "c"].find((t) => t === asked) ?? ["a", "b", "c"].find((t) => t === stored) ?? "c");

let at = 0, engine = null, doc = null, t0 = 0, frame = -1, running = true, visible = true;
let sources = null;

function show(i, byHand = false) {
  at = (i + REEL.length) % REEL.length;
  const l = REEL[at];
  $("look-name").textContent = l.name; $("look-note").textContent = l.note;
  $("look-open").href = `studio/#look=${l.id}&scene=${l.scene}`;
  $("still").src = `looks/${l.id}.webp`; $("still").alt = `${l.name}. ${l.note}`;
  if (!engine) return;
  doc = openLook(l.id);
  engine.setSource(sources(l.scene)); frame = -1; t0 = performance.now();
  if (byHand && !running) draw(l.frame ?? 24);
}

function draw(f) {
  engine.setLook(animates(doc.timeline) ? lookAt(doc.timeline, Math.min(f / FPS, doc.timeline.length - 1 / FPS)) : doc.look);
  engine.frame = frame = f; engine.render();
}

function tick() {
  requestAnimationFrame(tick);
  if (!running || !visible) return;
  const f = Math.floor((performance.now() - t0) * FPS / 1000);
  if (f >= SECONDS * FPS) show(at + 1);
  else if (f !== frame) draw(f);
}

function setRunning(on) {
  running = on;
  if (on) t0 = performance.now() - Math.max(0, frame) * 1000 / FPS;
  $("hold").textContent = on ? "Stop" : "Play"; $("hold").setAttribute("aria-pressed", String(!on));
}

$("prev").addEventListener("click", () => show(at - 1, true));
$("next").addEventListener("click", () => show(at + 1, true));
$("hold").addEventListener("click", () => setRunning(!running));

async function live() {
  if (!navigator.gpu || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const [{ Engine }, { fromPattern }] = await Promise.all([import("./engine.js"), import("./sources.js")]);
  await document.fonts.ready;
  const made = {}; sources = (name) => (made[name] ??= fromPattern(name));
  engine = await Engine.create($("live"));
  engine.lost.then(() => { engine = null; running = false; $("live").hidden = true; $("hold").hidden = true; });
  show(at); draw(0);
  $("live").hidden = false; $("hold").hidden = false;
  new IntersectionObserver(([e]) => { if (e.isIntersecting && !visible) t0 = performance.now() - Math.max(0, frame) * 1000 / FPS; visible = e.isIntersecting; }).observe($("live"));
  requestAnimationFrame(tick);
}
live().then(() => { window.__site = { get engine() { return engine; }, show, get look() { return REEL[at].id; } }; }, (e) => { engine = null; console.warn("Live preview off:", e.message); });
