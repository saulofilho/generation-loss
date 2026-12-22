// The app: wires the engine, the sources, the sidebar and the themes.

import { Engine, GpuUnavailable } from "./engine.js";
import { stageById } from "./schema.js";
import { defaultLook, isIdle, normalizeLook, setParam, toPreset, fromPreset, parseHash, buildHash } from "./look.js";
import { fromFile, fromCamera, fromPattern, fromVideoUrl } from "./sources.js";
import { buildStages, syncStages, buildChain, buildShelf, buildLooks, fillPatternSelect } from "./ui.js";
import { LOOKS, openLook } from "./looks.js";
import { PATTERNS } from "./patterns.js";
import { FPS, animates, cleanLength, emptyTimeline, keyIndexAt, lookAt, moveKey, normalizeTimeline, packTimeline, removeKey, setEase, setKey } from "./timeline.js";
import { describe, estimateGif, exportGif, exportMp4, exportPng, pngBlob } from "./export.js";
import { drawWaveform, drawVectorscope } from "./scopes.js";

const $ = (id) => document.getElementById(id);
const THEMES = ["a", "b", "c"];
const VIDEO_FPS = FPS; // the frame index stages see for video: round(time × 30)

const state = { look: defaultLook(), theme: "c", source: null, compare: false, integer: false, split: 0.5, dirty: true, newFrame: false,
  tl: emptyTimeline(), t: 0, playing: true, editT: null, exporting: false };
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
    editLook(look);
    return;
  }
  editLook(setParam(state.look, stageId, paramId, value));
}

// The user changed the look. With a timeline that has keys, the change lands
// on the key under the playhead (a new one if there is none), and the clip
// pauses there so one drag makes one key.
function editLook(look) {
  if (animated()) {
    const t = (state.editT ??= state.t);
    if (isPlaying()) { setPlaying(false); seek(t); state.editT = t; }
    state.tl = setKey(state.tl, t, normalizeLook(look));
    syncTimeline();
  }
  applyLook(look);
}

// A whole document: a preset, a share link, a reset.
function applyDoc(look, timeline, opts) {
  state.tl = normalizeTimeline(timeline); state.editT = null;
  syncTimeline();
  applyLook(animated() ? lookAt(state.tl, state.t) : look, opts);
}

// A bundled look replaces everything but the crop.
function pickLook(id) {
  const l = openLook(id, state.look);
  if (!l) return false;
  applyDoc(l.look, l.timeline);
  if (state.tl.on && engine && state.source) { seek(0); setPlaying(true); }
  for (const b of document.querySelectorAll("#looks button")) b.setAttribute("aria-pressed", String(b.dataset.look === id));
  return true;
}

const packed = () => (state.tl.keys.length ? packTimeline(state.tl) : null);
const baseLook = () => (animates(state.tl) ? state.tl.keys[0].look : state.look);

function updateHash() {
  try { history.replaceState(null, "", buildHash(state.theme, baseLook(), packed())); } catch {} // some browsers limit how often
}

// ---------- timeline ----------

const isStill = () => state.source?.kind === "image";
const video = () => (state.source?.kind === "video" ? state.source.element : null);
const animated = () => animates(state.tl) && state.source?.kind !== "camera";
const clipLength = () => (video() ? video().duration || 1 : state.tl.length);
const isPlaying = () => (video() ? !video().paused : state.playing);

function setPlaying(on) {
  const v = video();
  if (on) state.editT = null;
  if (v) { if (on) v.play().catch(() => {}); else v.pause(); }
  else {
    state.playing = on;
    if (on) stillClock.t0 = performance.now() - engine.frame * 1000 / FPS;
  }
  state.dirty = true; updatePlay();
}

function seek(t) {
  t = Math.max(0, Math.min(t, clipLength() - 1 / FPS));
  state.editT = null;
  const v = video();
  if (v) { v.currentTime = t + 0.001; return; }
  engine.frame = Math.round(t * FPS); state.t = engine.frame / FPS;
  stillClock.t0 = performance.now() - engine.frame * 1000 / FPS;
  state.dirty = true;
}

function setAnimate(on) {
  state.tl = { ...state.tl, on };
  if (on && isStill()) { seek(0); setPlaying(true); }
  if (on && state.source?.kind === "camera") toast("The timeline needs a picture or a video; the webcam has no beginning or end.");
  if (!on) state.playing = true;
  syncTimeline(); updateHash(); state.dirty = true;
}

function commitTimeline(tl) { state.tl = tl; syncTimeline(); updateHash(); state.dirty = true; }

const keyPos = (t) => `${100 * Math.min(1, t / Math.max(1 / FPS, clipLength() - 1 / FPS))}%`;

function syncTimeline() {
  const on = state.tl.on && state.source?.kind !== "camera";
  $("btn-animate").setAttribute("aria-pressed", String(state.tl.on));
  $("tl-track").hidden = $("tl-tools").hidden = !on;
  $("transport").hidden = !video() || on;
  $("tl-note").hidden = on;
  if (!on) return;
  $("tl-scrub").max = Math.max(1 / FPS, clipLength() - 1 / FPS);
  const len = $("tl-length");
  len.disabled = !isStill();
  if (document.activeElement !== len) len.value = clipLength().toFixed(2);
  const box = $("tl-keys");
  while (box.children.length > state.tl.keys.length) box.lastChild.remove();
  while (box.children.length < state.tl.keys.length) box.append(Object.assign(document.createElement("button"), { type: "button" }));
  state.tl.keys.forEach((k, i) => {
    const b = box.children[i];
    b.style.left = keyPos(k.t); b.dataset.ease = k.ease; b.hidden = k.t >= clipLength() - 1e-6;
    b.setAttribute("aria-label", `Key at ${k.t.toFixed(2)} s. Arrow keys move it, Delete removes it.`);
    b.title = `${k.t.toFixed(2)} s · drag to move`;
  });
  syncPlayhead();
}

function syncPlayhead() {
  if (!state.tl.on) return;
  const t = state.editT ?? state.t, sc = $("tl-scrub");
  if (!sc.matches(":active")) sc.value = t;
  $("tl-time").textContent = fmtTime(t);
  const here = keyIndexAt(state.tl, t);
  [...$("tl-keys").children].forEach((b, i) => b.setAttribute("aria-current", String(i === here)));
  const label = here >= 0 ? "Remove key" : "Add key";
  if ($("tl-key").textContent !== label) $("tl-key").textContent = label;
  const seg = segmentAt(t);
  $("tl-ease").disabled = seg < 0;
  if (seg >= 0 && document.activeElement !== $("tl-ease")) $("tl-ease").value = state.tl.keys[seg].ease;
}

// The key whose way to the next one the playhead is on.
const segmentAt = (t) => state.tl.keys.findLastIndex((k) => k.t <= t + 0.5 / FPS);

function wireTimeline() {
  $("btn-animate").addEventListener("click", () => setAnimate(!state.tl.on));
  $("tl-play").addEventListener("click", togglePlay);
  $("tl-scrub").addEventListener("input", (e) => { if (isPlaying()) setPlaying(false); seek(Number(e.target.value)); });
  $("tl-key").addEventListener("click", () => {
    const t = state.editT ?? state.t, i = keyIndexAt(state.tl, t);
    commitTimeline(i >= 0 ? removeKey(state.tl, i) : setKey(state.tl, t, state.look));
  });
  $("tl-ease").addEventListener("change", (e) => { const i = segmentAt(state.editT ?? state.t); if (i >= 0) commitTimeline(setEase(state.tl, i, e.target.value)); });
  $("tl-length").addEventListener("change", (e) => {
    const length = cleanLength(e.target.value);
    e.target.blur(); commitTimeline({ ...state.tl, length });
    if (state.t >= length) seek(0);
  });
  $("tl-clear").addEventListener("click", () => commitTimeline({ ...state.tl, keys: [] }));

  const box = $("tl-keys"), indexOf = (b) => [...box.children].indexOf(b);
  const moveTo = (i, t) => {
    const next = moveKey(state.tl, i, Math.min(t, clipLength() - 1 / FPS)), k = next.keys.find((x) => !state.tl.keys.includes(x));
    if (next === state.tl || !k) return i;
    state.tl = next; syncTimeline(); state.dirty = true;
    return next.keys.indexOf(k);
  };
  let drag = null;
  box.addEventListener("pointerdown", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    const i = indexOf(b); box.setPointerCapture(e.pointerId);
    drag = { i, x: e.clientX, moved: false };
    if (isPlaying()) setPlaying(false);
    seek(state.tl.keys[i].t); b.focus();
  });
  box.addEventListener("pointermove", (e) => {
    if (!drag || (!drag.moved && Math.abs(e.clientX - drag.x) < 4)) return;
    drag.moved = true;
    const r = box.getBoundingClientRect();
    drag.i = moveTo(drag.i, Math.max(0, (e.clientX - r.left) / r.width) * (clipLength() - 1 / FPS));
    $("tl-time").textContent = fmtTime(state.tl.keys[drag.i].t);
  });
  for (const type of ["pointerup", "pointercancel"]) box.addEventListener(type, () => {
    if (drag?.moved) { seek(state.tl.keys[drag.i].t); updateHash(); }
    drag = null;
  });
  box.addEventListener("keydown", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    const i = indexOf(b), step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (step) { e.preventDefault(); const j = moveTo(i, state.tl.keys[i].t + step * (e.shiftKey ? 10 : 1) / FPS); box.children[j].focus(); seek(state.tl.keys[j].t); updateHash(); }
    else if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); commitTimeline(removeKey(state.tl, i)); box.children[Math.min(i, box.children.length - 1)]?.focus(); }
    else if (e.key === "Enter") { e.preventDefault(); setPlaying(false); seek(state.tl.keys[i].t); }
  });
}

// ---------- export ----------

let exportJob = null; // AbortController while one runs
const exKind = () => document.querySelector('#ex-kinds input:checked')?.value ?? "png";

function exportSettings() {
  const num = (id, lo, hi, def) => { const n = Number($(id).value); return Number.isFinite(n) && $(id).value.trim() !== "" ? Math.min(hi, Math.max(lo, n)) : def; };
  const L = video() || state.tl.on ? clipLength() : 60;
  const start = Math.round(num("ex-start", 0, L - 1 / FPS, 0) * 1000) / 1000;
  const end = Math.max(start + 1 / FPS, num("ex-end", 0, L, Math.min(L, 4)));
  const look = setParam(baseLook(), "crt", "scale", num("ex-scale", 2, 8, 4));
  // the scale chosen here holds for the whole clip
  const timeline = { ...state.tl, keys: state.tl.keys.map((k) => ({ ...k, look: setParam(k.look, "crt", "scale", look.crt.scale) })) };
  return { engine, source: state.source, look, timeline, start, end,
    gif: { width: num("ex-width", 16, 1280, 480), fps: Number($("ex-fps").value), dither: $("ex-dither").value, loops: Math.round(num("ex-gifloops", 0, 100, 0)) },
    mp4: { quality: $("ex-quality").value, loops: Math.round(num("ex-loops", 1, 20, 1)), audio: $("ex-audio").checked } };
}

const fmtBytes = (b) => (b < 1e6 ? `${Math.max(1, Math.round(b / 1e3))} KB` : `${(b / 1e6).toFixed(1)} MB`);

function syncExport() {
  const kind = exKind();
  for (const l of document.querySelectorAll("#ex-opts label")) l.hidden = !(l.dataset.for || "").split(" ").includes(kind);
  $("ex-audio-row").hidden = kind !== "mp4" || !video();
  $("ex-opts").hidden = kind === "view";
  $("ex-estimate").hidden = kind !== "gif";
  const s = exportSettings();
  if (kind === "view") { $("ex-info").textContent = `${$("view").width} × ${$("view").height}: the preview as it is, with its background and the compare line.`; return; }
  const d = describe(kind, { signalSize: engine.signalSize, look: s.look, seconds: s.end - s.start, gif: s.gif, mp4: s.mp4 });
  $("ex-info").textContent = `${d.w} × ${d.h}` + (kind === "png" ? "" : ` · ${(s.end - s.start).toFixed(2)} s · about ${d.frames} frames`) + (d.bytes ? ` · about ${fmtBytes(d.bytes)}` : "");
}

function openExport() {
  if (!state.source) return;
  const cam = state.source.kind === "camera", kinds = [...document.querySelectorAll("#ex-kinds input")];
  for (const k of kinds) k.disabled = cam && (k.value === "mp4" || k.value === "gif");
  if (!kinds.some((k) => k.checked && !k.disabled)) kinds.find((k) => k.value === (cam ? "png" : "mp4")).checked = true;
  $("ex-start").value = "0"; $("ex-end").value = cam ? "" : String(Number(clipLength().toFixed(3)));
  $("ex-scale").value = state.look.crt.scale;
  $("ex-progress").hidden = true;
  syncExport();
  $("export").showModal();
}

// Runs fn with the preview loop stopped and the controls locked.
async function withExport(fn) {
  const was = isPlaying(), v = video();
  exportJob = new AbortController(); state.exporting = true;
  v?.pause();
  const at = { frame: engine.frame, t: v ? v.currentTime : 0 };
  for (const id of ["ex-kinds", "ex-opts", "ex-go", "ex-estimate"]) $(id).disabled = true;
  $("ex-cancel").textContent = "Cancel";
  const bar = $("ex-progress"); bar.hidden = false; bar.value = 0;
  try { return await fn(exportJob.signal, (p) => { bar.value = p; }); }
  catch (e) { $("ex-info").textContent = e.message; return null; }
  finally {
    state.exporting = false; exportJob = null; bar.hidden = true;
    for (const id of ["ex-kinds", "ex-opts", "ex-go", "ex-estimate"]) $(id).disabled = false;
    $("ex-cancel").textContent = "Close";
    if (!v) { engine.frame = at.frame; stillClock.t0 = performance.now() - at.frame * 1000 / FPS; }
    if (was) setPlaying(true);
    state.dirty = true;
  }
}

async function runExport() {
  const kind = exKind(), s = exportSettings();
  const name = (state.source.name.replace(/\.[a-z0-9]+$/i, "").replace(/[^\w-]+/g, "-").toLowerCase() || "clip") + "-generation-loss";
  if (kind === "view") {
    engine.render(); // toBlob must see this very frame
    const blob = await new Promise((ok) => $("view").toBlob(ok, "image/png"));
    saveBlob(`${name}-view.png`, blob); return blob;
  }
  const t0 = performance.now();
  const r = await withExport(async (signal, onProgress) => {
    if (kind === "png") {
      const img = await exportPng(engine, setParam(state.look, "crt", "scale", s.look.crt.scale));
      return { blob: await pngBlob(img), w: img.width, h: img.height, frames: 1 };
    }
    return (kind === "gif" ? exportGif : exportMp4)({ ...s, signal, onProgress });
  });
  if (!r) return null;
  saveBlob(`${name}.${kind}`, r.blob);
  $("ex-info").textContent = `Saved ${name}.${kind}: ${r.w} × ${r.h}, ${r.frames === 1 ? "1 frame" : r.frames + " frames"}, ${fmtBytes(r.blob.size)}, in ${((performance.now() - t0) / 1000).toFixed(1)} s.` + (r.codec && r.codec !== "avc" ? ` Encoded as ${r.codec.toUpperCase()}: this browser has no H.264 encoder for it.` : "") + (r.note ? ` ${r.note}` : "");
  return r.blob;
}

function wireExport() {
  $("btn-export").addEventListener("click", openExport);
  $("export-form").addEventListener("change", syncExport);
  $("export-form").addEventListener("submit", (e) => { e.preventDefault(); if (!exportJob) runExport().catch((err) => { $("ex-info").textContent = err.message; }); });
  $("ex-cancel").addEventListener("click", () => { if (exportJob) exportJob.abort(); else $("export").close(); });
  $("export").addEventListener("cancel", (e) => { if (exportJob) { e.preventDefault(); exportJob.abort(); } });
  $("ex-estimate").addEventListener("click", async () => {
    const bytes = await withExport((signal) => estimateGif({ ...exportSettings(), signal }));
    if (bytes) { syncExport(); $("ex-info").textContent += ` · about ${fmtBytes(bytes)}, judging by the first frames`; }
  });
}

// ---------- sources ----------

async function useSource(promise) {
  let src;
  try { src = await promise; } catch (e) { toast(e.message); return; }
  state.source?.dispose?.();
  state.source = src; state.t = 0; state.editT = null; state.playing = true;
  stillClock.t0 = performance.now();
  engine.setSource(src);
  const v = src.kind === "image" ? null : src.element;
  if (v) {
    const onFrame = (_, meta) => {
      if (state.source !== src) return;
      if (state.exporting) { v.requestVideoFrameCallback(onFrame); return; }
      stats.videoFrames++;
      state.t = meta.mediaTime;
      engine.frame = Math.round(meta.mediaTime * VIDEO_FPS);
      state.newFrame = true;
      v.requestVideoFrameCallback(onFrame);
    };
    v.requestVideoFrameCallback(onFrame);
    if (src.kind === "video") { v.play().catch(() => {}); updatePlay(); }
  } else engine.frame = 0;
  for (const s of document.querySelectorAll(".spine")) s.classList.toggle("on", s.dataset.pattern === src.pattern);
  $("pattern").value = src.pattern || "";
  syncTimeline(); updatePlay();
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
  const on = isPlaying(), label = on ? "Pause" : "Play";
  for (const id of ["play", "tl-play"]) {
    if ($(id).textContent !== label) $(id).textContent = label;
    $(id).setAttribute("aria-pressed", String(on));
  }
}

function togglePlay() {
  if (!state.exporting && (video() || (isStill() && state.tl.on))) setPlaying(!isPlaying());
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

function saveBlob(name, blob) {
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: name });
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

async function presetAction(act) {
  $("preset-menu").open = false;
  if (act === "save") saveBlob("generation-loss-look.json", new Blob([JSON.stringify(toPreset(baseLook(), "", packed()), null, 2) + "\n"], { type: "application/json" }));
  else if (act === "load") $("preset-file").click();
  else if (act === "reset") applyDoc(defaultLook(), null);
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
  if (state.exporting) return; // the exporter drives the engine
  resize();
  const looped = isStill() && state.tl.on;
  const running = isStill() && !stillClock.frozen && (looped ? state.playing : lookMoves());
  if (running) {
    let f = Math.floor((performance.now() - stillClock.t0) * VIDEO_FPS / 1000);
    if (looped) f %= Math.max(1, Math.round(state.tl.length * FPS));
    if (f !== engine.frame) { engine.frame = f; state.newFrame = true; }
    state.t = f / FPS;
  }
  const live = (state.source && state.source.kind !== "image") || running;
  if (!state.dirty && !(live && state.newFrame)) return;
  if (animated()) {
    const paused = !isPlaying();
    state.look = lookAt(state.tl, state.editT ?? state.t, state.look);
    engine.setLook(state.look);
    if (paused || stats.rendered % 6 === 0) { syncStages($("stages"), state.look); if (paused) buildChain($("chain"), state.look); }
  }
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
  updateTransport(); syncPlayhead();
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
  buildLooks($("looks"), (id) => { pickLook(id); toast(LOOKS.find((l) => l.id === id).note); });
  $("looks").addEventListener("beforetoggle", () => $("looks").style.setProperty("--looks-top", `${document.querySelector(".tb").getBoundingClientRect().bottom}px`));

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
    try { const p = JSON.parse(await f.text()); applyDoc(fromPreset(p), p.timeline); toast(`Loaded ${f.name}.`); } catch (err) { toast(err.message); }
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
    if (h.bundled && pickLook(h.bundled)) return;
    if (h.look || h.timeline) applyDoc(h.look || defaultLook(), h.timeline, { hash: false });
  });
}

async function start() {
  const fromHash = parseHash(location.hash);
  let stored = null; try { stored = localStorage.getItem("gl.theme"); } catch {}
  state.theme = fromHash.theme || (THEMES.includes(stored) ? stored : "c");
  document.body.dataset.theme = state.theme;
  if (location.hash && !fromHash.look && /[#&]l=/.test(location.hash)) queueMicrotask(() => toast("That link's look could not be read; starting from the defaults."));

  wire(); wireTimeline(); wireExport();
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
  state.tl = normalizeTimeline(fromHash.timeline);
  applyLook(animates(state.tl) ? state.tl.keys[0].look : fromHash.look || defaultLook());
  await document.fonts.ready;
  await useSource(Promise.resolve(fromPattern(Object.hasOwn(PATTERNS, fromHash.scene ?? "") ? fromHash.scene : "party")));
  if (fromHash.bundled && !pickLook(fromHash.bundled)) toast("That link names a look this app does not have; starting from the defaults.");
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
    get timeline() { return state.tl; },
    get time() { return state.t; },
    setTimeline: (tl) => { state.tl = normalizeTimeline(tl); syncTimeline(); updateHash(); state.dirty = true; },
    pickLook, seek, setPlaying, exportSettings, withExport,
    renderNow: () => { engine.render(); },
    // Stops the still clock: tests set engine.frame themselves.
    freeze: (on = true) => { stillClock.frozen = on; },
  };
}

start();
