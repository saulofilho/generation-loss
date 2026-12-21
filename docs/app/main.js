// The app: wires the engine, the sources, the sidebar and the themes.

import { Engine, GpuUnavailable } from "./engine.js";
import { stageById } from "./schema.js";
import { defaultLook, isIdle, normalizeLook, setParam, toPreset, fromPreset, parseHash, buildHash } from "./look.js";
import { fromFile, fromCamera, fromPattern, fromVideoUrl } from "./sources.js";
import { buildStages, syncStages, buildChain, buildShelf, fillPatternSelect } from "./ui.js";
import { drawWaveform, drawVectorscope } from "./scopes.js";

const $ = (id) => document.getElementById(id);
const THEMES = ["a", "b", "c"];
const VIDEO_FPS = 30; // the frame index stages see for video: round(time × 30)

const state = { look: defaultLook(), theme: "c", source: null, compare: false, integer: false, split: 0.5, dirty: true, newFrame: false };
const stats = { rendered: 0, videoFrames: 0, fps: 0, _count: 0, _t0: performance.now() };
let engine = null;

// ---------- theme ----------

function cssRgb(name) {
  const v = getComputedStyle(document.body).getPropertyValue(name).trim();
  const m = v.match(/^#([0-9a-f]{6})$/i);
  if (m) { const n = parseInt(m[1], 16); return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]; }
  return [0, 0, 0];
}

function setTheme(t) {
  state.theme = THEMES.includes(t) ? t : "c";
  document.body.dataset.theme = state.theme;
  try { localStorage.setItem("gl.theme", state.theme); } catch {}
  for (const b of document.querySelectorAll(".themes button")) b.setAttribute("aria-checked", String(b.dataset.pick === state.theme));
  engine?.setView({ background: cssRgb("--well") });
  updateHash(); updateCaption(); state.dirty = true;
}

// ---------- look ----------

function applyLook(look, { hash = true } = {}) {
  state.look = normalizeLook(look);
  engine?.setLook(state.look);
  syncStages($("stages"), state.look);
  buildChain($("chain"), state.look);
  if (hash) updateHash();
  state.dirty = true;
}

function onParam(stageId, paramId, value) {
  if (paramId === "__format") {
    // a format preset: every value it names, and the stage on
    const f = stageById[stageId].formats?.find((x) => x.name === value);
    if (!f) return;
    let look = setParam(state.look, stageId, "on", true);
    for (const [k, v] of Object.entries(f.values)) look = setParam(look, stageId, k, v);
    applyLook(look);
    return;
  }
  applyLook(setParam(state.look, stageId, paramId, value));
}

function updateHash() {
  history.replaceState(null, "", buildHash(state.theme, state.look));
}

// ---------- sources ----------

async function useSource(promise) {
  let src;
  try { src = await promise; } catch (e) { toast(e.message); return; }
  state.source?.dispose?.();
  state.source = src;
  engine.setSource(src);
  const v = src.kind === "image" ? null : src.element;
  $("transport").hidden = src.kind !== "video";
  if (v) {
    const onFrame = (_, meta) => {
      if (state.source !== src) return;
      stats.videoFrames++;
      engine.frame = Math.round(meta.mediaTime * VIDEO_FPS);
      state.newFrame = true;
      v.requestVideoFrameCallback(onFrame);
    };
    v.requestVideoFrameCallback(onFrame);
    if (src.kind === "video") { v.play().catch(() => {}); updatePlay(); }
  } else engine.frame = 0;
  for (const s of document.querySelectorAll(".spine")) s.classList.toggle("on", s.dataset.pattern === src.pattern);
  $("pattern").value = src.pattern || "";
  updateCaption(); state.dirty = true;
}

function updateCaption() {
  const s = state.source, cap = $("caption");
  if (!s || !engine) { cap.textContent = ""; return; }
  const { w, h } = engine.signalSize.w ? engine.signalSize : { w: s.width, h: s.height };
  const size = `${w} × ${h}`;
  if (state.theme === "a") cap.textContent = `CH A · ${s.kind === "camera" ? "CAMERA" : s.kind === "video" ? "VIDEO" : "STILL"} IN · ${size} · ${s.name.toUpperCase()}`;
  else if (state.theme === "b") { cap.innerHTML = ""; cap.append("Now playing: ", Object.assign(document.createElement("span"), { className: "mk", textContent: s.name })); }
  else cap.innerHTML = `<b>FIG. 3-1</b> PICTURE ON SCREEN — ${escapeHtml(s.name)}, ${size}`;
}

const escapeHtml = (t) => t.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

// ---------- transport ----------

function fmtTime(t) {
  const m = Math.floor(t / 60), s = t - m * 60;
  return `${m}:${s.toFixed(2).padStart(5, "0")}`;
}

function updatePlay() {
  const v = state.source?.kind === "video" ? state.source.element : null;
  if (!v) return;
  $("play").textContent = v.paused ? "Play" : "Pause";
  $("play").setAttribute("aria-pressed", String(!v.paused));
}

function togglePlay() {
  const v = state.source?.kind === "video" ? state.source.element : null;
  if (!v) return;
  if (v.paused) v.play().catch(() => {}); else v.pause();
}

function updateTransport() {
  const v = state.source?.kind === "video" ? state.source.element : null;
  if (!v) return;
  const sc = $("scrub");
  if (!sc.matches(":active")) { sc.max = v.duration || 1; sc.value = v.currentTime; }
  $("time").textContent = fmtTime(v.currentTime);
  updatePlay();
}

// ---------- presets ----------

function download(name, text) {
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob([text], { type: "application/json" })), download: name });
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

async function presetAction(act) {
  $("preset-menu").open = false;
  if (act === "save") download("generation-loss-look.json", JSON.stringify(toPreset(state.look), null, 2) + "\n");
  else if (act === "load") $("preset-file").click();
  else if (act === "reset") applyLook(defaultLook());
  else if (act === "share") {
    updateHash();
    try { await navigator.clipboard.writeText(location.href); toast("Link copied: it carries the look and the theme, never your picture."); }
    catch { toast("Copy the address bar: it carries the look and the theme."); }
  }
}

let toastTimer = 0;
function toast(msg) {
  const t = $("toast"); t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 3500);
}

// ---------- canvas size, compare split ----------

function resize() {
  const well = $("well"), cv = $("view"), dpr = devicePixelRatio || 1;
  const w = Math.max(1, Math.round(well.clientWidth * dpr)), h = Math.max(1, Math.round(well.clientHeight * dpr));
  if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; state.dirty = true; }
}

function splitFromEvent(e) {
  const r = engine.rect; if (!r) return;
  const box = $("view").getBoundingClientRect(), dpr = $("view").width / box.width;
  const x = (e.clientX - box.left) * dpr;
  state.split = Math.min(1, Math.max(0, (x - r.x) / r.w));
  engine.setView({ split: state.split }); state.dirty = true;
}

function setInteger(on) {
  state.integer = on;
  $("btn-integer").setAttribute("aria-pressed", String(on));
  try { localStorage.setItem("gl.integer", on ? "1" : "0"); } catch {}
  engine.setView({ integer: on }); state.dirty = true;
}

function setCompare(on) {
  state.compare = on;
  $("btn-compare").setAttribute("aria-pressed", String(on));
  $("well").classList.toggle("comparing", on);
  engine.setView({ compare: on }); state.dirty = true;
}

// ---------- loop ----------

// A still runs like a tape when the look moves on its own (NTSC crawl and
// noise, the VCR, the TV): the frame counter advances at 30 per second.
const MOVING = ["digital", "ntsc", "vcr", "tv"];
const stillClock = { t0: performance.now(), frozen: false };
function lookMoves() { return MOVING.some((id) => state.look[id].on && !isIdle(state.look, id)); }

let scopeBusy = false;
function tick() {
  requestAnimationFrame(tick);
  resize();
  const running = state.source?.kind === "image" && !stillClock.frozen && lookMoves();
  if (running) {
    const f = Math.floor((performance.now() - stillClock.t0) * VIDEO_FPS / 1000);
    if (f !== engine.frame) { engine.frame = f; state.newFrame = true; }
  }
  const live = (state.source && state.source.kind !== "image") || running;
  if (!state.dirty && !(live && state.newFrame)) return;
  const sizeBefore = `${engine.signalSize.w}x${engine.signalSize.h}`;
  engine.render();
  state.dirty = false; state.newFrame = false;
  stats.rendered++; stats._count++;
  if (`${engine.signalSize.w}x${engine.signalSize.h}` !== sizeBefore) updateCaption();
  if (state.theme === "a" && !scopeBusy && engine.final && (stats.rendered % 3 === 0 || !live)) {
    scopeBusy = true;
    engine.readPixels("signal", 160).then((img) => { drawWaveform($("wfm"), img); drawVectorscope($("vec"), img); })
      .catch(() => {}).finally(() => { scopeBusy = false; });
  }
  updateTransport();
  const now = performance.now();
  if (now - stats._t0 > 1000) { stats.fps = Math.round(stats._count * 1000 / (now - stats._t0)); stats._count = 0; stats._t0 = now; }
  const sig = engine.signalSize, scr = engine.screenSize;
  $("status").textContent = `${sig.w} × ${sig.h} lines → ${scr.w} × ${scr.h} screen · ${live ? stats.fps + " fps · " : ""}${engine.gpuName}`;
}

// ---------- start ----------

function wire() {
  buildStages($("stages"), onParam);
  buildShelf($("shelf"), (id) => useSource(Promise.resolve(fromPattern(id))));
  fillPatternSelect($("pattern"));

  for (const b of document.querySelectorAll(".themes button")) b.addEventListener("click", () => setTheme(b.dataset.pick));
  $("btn-open").addEventListener("click", () => $("file").click());
  $("file").addEventListener("change", (e) => { const f = e.target.files[0]; if (f) useSource(fromFile(f)); e.target.value = ""; });
  $("btn-camera").addEventListener("click", () => useSource(fromCamera().catch((e) => { throw new Error(`Camera: ${e.message}`); })));
  $("pattern").addEventListener("change", (e) => { if (e.target.value) useSource(Promise.resolve(fromPattern(e.target.value))); });
  $("btn-compare").addEventListener("click", () => setCompare(!state.compare));
  $("btn-integer").addEventListener("click", () => setInteger(!state.integer));
  for (const b of document.querySelectorAll("#preset-menu [data-act]")) b.addEventListener("click", () => presetAction(b.dataset.act));
  $("preset-file").addEventListener("change", async (e) => {
    const f = e.target.files[0]; e.target.value = "";
    if (!f) return;
    try { applyLook(fromPreset(JSON.parse(await f.text()))); toast(`Loaded ${f.name}.`); } catch (err) { toast(err.message); }
  });
  $("play").addEventListener("click", togglePlay);
  $("scrub").addEventListener("input", (e) => { const v = state.source?.element; if (v) v.currentTime = Number(e.target.value); });
  addEventListener("keydown", (e) => {
    if (e.code === "Space" && !e.target.closest("input, select, textarea, button, summary")) { e.preventDefault(); togglePlay(); }
  });

  const well = $("well"), cv = $("view");
  for (const t of ["dragenter", "dragover"]) well.addEventListener(t, (e) => { e.preventDefault(); well.classList.add("dragging"); });
  for (const t of ["dragleave", "drop"]) well.addEventListener(t, () => well.classList.remove("dragging"));
  well.addEventListener("drop", (e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) useSource(fromFile(f)); });
  cv.addEventListener("pointerdown", (e) => { if (!state.compare) return; cv.setPointerCapture(e.pointerId); splitFromEvent(e); });
  cv.addEventListener("pointermove", (e) => { if (state.compare && cv.hasPointerCapture(e.pointerId)) splitFromEvent(e); });
  addEventListener("hashchange", () => {
    const h = parseHash(location.hash);
    if (h.theme && h.theme !== state.theme) setTheme(h.theme);
    if (h.look) applyLook(h.look, { hash: false });
  });
}

async function start() {
  const fromHash = parseHash(location.hash);
  let stored = null; try { stored = localStorage.getItem("gl.theme"); } catch {}
  state.theme = fromHash.theme || (THEMES.includes(stored) ? stored : "c");
  document.body.dataset.theme = state.theme;
  if (location.hash && !fromHash.look && /[#&]l=/.test(location.hash)) queueMicrotask(() => toast("That link's look could not be read; starting from the defaults."));

  wire();
  try {
    engine = await Engine.create($("view"));
  } catch (e) {
    $("nogpu-msg").textContent = e instanceof GpuUnavailable ? e.message : `WebGPU failed to start: ${e.message}`;
    $("nogpu").hidden = false; $("app").inert = true;
    window.__gl = { error: e.message };
    return;
  }
  engine.lost.then((info) => { if (info.reason !== "destroyed") { $("nogpu-msg").textContent = `The graphics device was lost (${info.message}). Reload the page.`; $("nogpu").hidden = false; } });
  setTheme(state.theme);
  let int = null; try { int = localStorage.getItem("gl.integer"); } catch {}
  setInteger(int === "1");
  applyLook(fromHash.look || defaultLook());
  await document.fonts.ready;
  await useSource(Promise.resolve(fromPattern("card")));
  requestAnimationFrame(tick);

  // Test hook (used by test/gpu): a small surface over the app state.
  window.__gl = {
    engine, stats,
    get look() { return state.look; },
    setLook: (l) => applyLook(l),
    setTheme, setCompare, setInteger,
    setPattern: (name) => useSource(Promise.resolve(fromPattern(name))),
    // Swaps the picture but keeps the tube's last frame (persistence tests).
    swapPattern: (name) => { const s = fromPattern(name); state.source = s; engine.setSource(s, { keepHistory: true }); },
    loadUrl: (url, name = url) => useSource(fromVideoUrl(url, name)),
    get source() { return state.source; },
    renderNow: () => { engine.render(); },
    // Stops the still clock: tests set engine.frame themselves.
    freeze: (on = true) => { stillClock.frozen = on; },
  };
}

start();
