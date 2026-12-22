// Export: PNG, GIF, MP4. The rule is that a file holds the very pictures the
// preview draws. The clip is run from its first frame, in order, through the
// same engine, with the same frame numbers and the same looks; each picture is
// read back from the GPU and handed to the encoder.
//
// A video is read with WebCodecs, every frame once, at its own timestamps (the
// preview does the same through the <video> element). A still runs at 30 fps.

import { FPS, animates, lookAt } from "./timeline.js";
import { gifSize } from "./gif.js";

let mbPromise = null;
export const loadMediabunny = () => (mbPromise ??= import("../vendor/mediabunny/mediabunny.min.js"));

export const QUALITY = { small: 0.08, good: 0.16, high: 0.32 }; // bits per pixel per frame
export function videoBitrate(w, h, fps, quality) { return Math.round(Math.min(80e6, Math.max(3e5, w * h * fps * QUALITY[quality]))); }

export class Cancelled extends Error { constructor() { super("Export cancelled."); } }

const abortCheck = (signal) => { if (signal?.aborted) throw new Cancelled(); };

function canvasOf(w, h) { const c = new OffscreenCanvas(w, h); return [c, c.getContext("2d", { colorSpace: "srgb" })]; }

export async function pngBlob(img) {
  const [c, x] = canvasOf(img.width, img.height);
  x.putImageData(new ImageData(new Uint8ClampedArray(img.data.buffer, img.data.byteOffset, img.data.length), img.width, img.height), 0, 0);
  return c.convertToBlob({ type: "image/png" });
}

// The frame on screen now, at the export scale.
export async function exportPng(engine, look) {
  const before = engine.view.crtScale;
  engine.setView({ crtScale: look.crt.scale });
  try { engine.render(); return await engine.readPixels("final"); }
  finally { engine.setView({ crtScale: before }); engine.render(); }
}

// Fits a picture into the clip's fixed size: untouched when it already fits,
// else scaled inside it (a keyframed crop or width changes the size midway).
function conform(img, W, H) {
  if (img.width === W && img.height === H) return img.data;
  if (img.width - W >= 0 && img.width - W < 2 && img.height - H >= 0 && img.height - H < 2) {
    const out = new Uint8Array(W * H * 4); // an odd size: drop the last column or row
    for (let y = 0; y < H; y++) out.set(img.data.subarray(y * img.width * 4, y * img.width * 4 + W * 4), y * W * 4);
    return out;
  }
  const [a, ax] = canvasOf(img.width, img.height), [, bx] = canvasOf(W, H);
  ax.putImageData(new ImageData(new Uint8ClampedArray(img.data), img.width, img.height), 0, 0);
  const k = Math.min(W / img.width, H / img.height), w = img.width * k, h = img.height * k;
  bx.fillStyle = "#000"; bx.fillRect(0, 0, W, H); bx.drawImage(a, (W - w) / 2, (H - h) / 2, w, h);
  return new Uint8Array(bx.getImageData(0, 0, W, H).data.buffer);
}

// Files that do not say their colour space get a guess, and the browser's
// player and its decoder guess differently (by size: BT.601; always: BT.709).
// The preview shows the player's guess, so the decoded frame takes it too.
function playerColors(el) {
  try { const f = new VideoFrame(el), c = f.colorSpace.toJSON(); f.close(); return c; } catch { return null; }
}
async function inColors(frame, want) {
  const have = frame.colorSpace.toJSON();
  if (!want || !frame.format || ["matrix", "primaries", "transfer", "fullRange"].every((k) => have[k] === want[k])) return frame;
  const buf = new Uint8Array(frame.allocationSize()), layout = await frame.copyTo(buf);
  const out = new VideoFrame(buf, { format: frame.format, codedWidth: frame.visibleRect.width, codedHeight: frame.visibleRect.height,
    timestamp: frame.timestamp, layout, colorSpace: want });
  frame.close();
  return out;
}

// The input frames of [start, end): { frame, t, dur, element?, w, h, close }
async function* inputFrames(source, clip, start, end) {
  if (source.kind === "image") {
    for (let f = Math.round(start * FPS); f < Math.round(end * FPS); f++) yield { frame: f, t: f / FPS, dur: 1 / FPS };
    return;
  }
  const { VideoSampleSink } = await loadMediabunny();
  const colors = playerColors(source.element);
  if (colors && !clip.tuned) {
    // Decode the way the player does: its colour space, and on the hardware
    // when there is one (a software frame is upsampled differently on upload).
    clip.tuned = true;
    const config = await clip.video.getDecoderConfig();
    const tuned = { ...config, colorSpace: colors, hardwareAcceleration: "prefer-hardware" };
    if (await VideoDecoder.isConfigSupported(tuned).then((r) => r.supported, () => false)) clip.video.getDecoderConfig = async () => tuned;
  }
  const sink = new VideoSampleSink(clip.video);
  for await (const s of sink.samples(start, end)) {
    // the frame already on screen at `start` belongs to the clip from its start
    const from = Math.max(start, s.timestamp), dur = s.timestamp + s.duration - from;
    if (s.timestamp >= end - 1e-6 || dur <= 1e-6) { s.close(); continue; }
    const upright = s.rotation === 0 && !s.flip && s.displayWidth === s.codedWidth && s.displayHeight === s.codedHeight;
    let element, w = s.displayWidth, h = s.displayHeight, vf = null;
    if (upright) element = vf = await inColors(s.toVideoFrame(), colors);
    else { const [c, x] = canvasOf(w, h); s.draw(x, 0, 0); element = c; }
    try { yield { frame: Math.round(s.timestamp * FPS), t: from, look: s.timestamp, dur: Math.min(dur, end - from), element, w, h }; }
    finally { vf?.close(); s.close(); }
  }
}

export async function openClip(source) {
  if (source.kind !== "video") return null;
  const mb = await loadMediabunny();
  const input = new mb.Input({ source: new mb.BlobSource(await source.blob()), formats: mb.ALL_FORMATS });
  let video;
  try { video = await input.getPrimaryVideoTrack(); } catch { throw new Error("The export cannot read this video's container. MP4, MOV, WebM and MKV work."); }
  if (!video || !(await video.canDecode())) throw new Error("This browser cannot decode this video for export.");
  return { input, video, audio: await input.getPrimaryAudioTrack() };
}

// Runs the clip and calls each(picture, info) in order. Leaves the engine as it was.
export async function runClip({ engine, source, clip, look, timeline, start, end, maxFrames = Infinity, signal, each }) {
  const saved = { source: engine.source, look: engine.look, frame: engine.frame, view: { ...engine.view } };
  const first = animates(timeline) ? lookAt(timeline, start) : look;
  engine.restart();
  engine.setView({ crtScale: first.crt.scale, compare: false });
  let n = 0;
  try {
    for await (const f of inputFrames(source, clip, start, end)) {
      abortCheck(signal);
      if (n >= maxFrames) break;
      if (f.element) engine.source = { kind: "frame", element: f.element, width: f.w, height: f.h };
      engine.setLook(animates(timeline) ? lookAt(timeline, f.look ?? f.t) : look);
      engine.frame = f.frame;
      if (!engine.render()) throw new Error(`Frame ${f.frame} could not be drawn.`);
      await each(await engine.readPixels("final"), { ...f, n });
      n++;
    }
  } finally {
    engine.setLook(saved.look); engine.frame = saved.frame; engine.view = saved.view;
    engine.setSource(saved.source);
  }
  if (!n) throw new Error("There are no frames between Start and End.");
  return n;
}

// ---- GIF ----
export async function exportGif(o) {
  const { start, end, gif, onProgress = () => {}, signal } = o;
  const worker = new Worker(new URL("./gif-worker.js" + new URL(import.meta.url).search, import.meta.url), { type: "module" });
  let wake = null, fail = null, pending = 0, result = null;
  const settle = () => { const w = wake; wake = null; w?.(); };
  worker.onmessage = ({ data: m }) => {
    if (m.type === "got") pending--;
    else if (m.type === "progress") onProgress(0.7 + 0.3 * m.p, "Encoding");
    else if (m.type === "done") result = m;
    else fail = new Error(m.message);
    settle();
  };
  worker.onerror = (e) => { fail = new Error(e.message || "The GIF worker failed."); settle(); };
  const onAbort = () => settle();
  signal?.addEventListener("abort", onAbort);
  const wait = async (done) => { while (!done()) { if (fail) throw fail; abortCheck(signal); await new Promise((ok) => { wake = ok; }); } if (fail) throw fail; };
  try {
    const clip = await openClip(o.source);
    let sent = 0, W = 0, H = 0;
    await runClip({ ...o, clip, each: async (img, f) => {
      if (!W) {
        W = img.width; H = img.height;
        const s = gifSize(W, H, gif.width), bytes = s.w * s.h * 4 * (end - start) * gif.fps;
        if (bytes > 1.5e9) throw new Error("That GIF is too big to build in memory. Use a shorter clip, a smaller width or fewer frames per second.");
      }
      // GIF frame k shows the picture on screen at k / fps: one picture may
      // fill several of its slots, or none
      const stop = f.t + f.dur - start;
      while (sent / gif.fps < stop - 1e-4) {
        if (o.maxGifFrames && sent >= o.maxGifFrames) return;
        const data = conform(img, W, H), buf = data.slice().buffer;
        pending++; sent++;
        worker.postMessage({ type: "frame", buf, w: W, h: H, width: gif.width }, [buf]);
        await wait(() => pending < 4);
      }
      onProgress(0.7 * Math.min(1, stop / (end - start)), "Rendering");
    } });
    worker.postMessage({ type: "encode", options: { fps: gif.fps, loops: gif.loops, dither: gif.dither } });
    await wait(() => result);
    return { blob: new Blob([result.bytes], { type: "image/gif" }), w: result.w, h: result.h, frames: sent };
  } finally { signal?.removeEventListener("abort", onAbort); worker.terminate(); }
}

// Size of a GIF, from its first few frames.
export async function estimateGif(o) {
  const fps = o.gif.fps, total = Math.max(1, Math.round((o.end - o.start) * fps)), n = Math.min(total, 5);
  const part = (k) => exportGif({ ...o, end: Math.min(o.end, o.start + k / fps), maxGifFrames: k, onProgress: () => {} });
  const all = await part(n);
  if (total <= n) return all.blob.size;
  const one = await part(1);
  return Math.round(one.blob.size + (all.blob.size - one.blob.size) / (n - 1) * (total - 1));
}

// ---- MP4 ----
export async function exportMp4(o) {
  const { engine, source, start, end, mp4, onProgress = () => {}, signal } = o;
  const mb = await loadMediabunny(), clip = await openClip(source);
  const output = new mb.Output({ format: new mb.Mp4OutputFormat({ fastStart: "in-memory" }), target: new mb.BufferTarget() });
  let vsrc = null, W = 0, H = 0, audio = null, codec = null, note = "", frames = 0;
  const span = end - start;

  const begin = async (img) => {
    W = img.width & ~1; H = img.height & ~1;
    if (W < 16 || H < 16) throw new Error("The picture is too small for a video. Raise the export scale.");
    const rate = source.kind === "video" ? Math.min(60, (await clip.video.computePacketStats(60)).averagePacketRate || FPS) : FPS;
    const bitrate = videoBitrate(W, H, rate, mp4.quality);
    codec = await mb.getFirstEncodableVideoCodec(["avc", "hevc", "av1", "vp9"], { width: W, height: H, bitrate });
    if (!codec) throw new Error(`This browser cannot encode a ${W} × ${H} video. Lower the export scale.`);
    vsrc = new mb.VideoSampleSource({ codec, bitrate, keyFrameInterval: 2 });
    output.addVideoTrack(vsrc);
    audio = await openAudio(mb, output, clip, mp4.audio);
    note = audio?.note ?? "";
    await output.start();
  };

  try {
    for (let loop = 0; loop < mp4.loops; loop++) {
      await runClip({ ...o, clip, each: async (img, f) => {
        if (!vsrc) await begin(img);
        const s = new mb.VideoSample(conform(img, W, H), { format: "RGBX", codedWidth: W, codedHeight: H,
          timestamp: loop * span + f.t - start, duration: f.dur });
        await vsrc.add(s); s.close(); frames++;
        onProgress((loop + Math.min(1, (f.t + f.dur - start) / span)) / mp4.loops, "Rendering");
      } });
      await audio?.copy(start, end, loop * span);
    }
    vsrc.close(); audio?.close();
    onProgress(1, "Finishing");
    await output.finalize();
  } catch (e) { if (output.state !== "finalized") await output.cancel().catch(() => {}); throw e; }
  return { blob: new Blob([output.target.buffer], { type: "video/mp4" }), w: W, h: H, frames, codec, note };
}

// The source's sound. Copied as it is when MP4 can hold it (no second encode);
// otherwise decoded and encoded again as AAC or Opus.
async function openAudio(mb, output, clip, wanted) {
  const track = clip?.audio;
  if (!wanted || !track) return null;
  const from = await track.getCodec();
  if (["aac", "mp3", "opus"].includes(from)) {
    const src = new mb.EncodedAudioPacketSource(from), sink = new mb.EncodedPacketSink(track);
    output.addAudioTrack(src);
    const decoderConfig = await track.getDecoderConfig();
    return { close: () => src.close(), copy: async (a, b, at) => {
      for (let p = await sink.getPacket(a) ?? await sink.getFirstPacket(); p && p.timestamp < b; p = await sink.getNextPacket(p)) {
        if (p.timestamp < a - 1e-6) continue; // began before the clip
        await src.add(p.clone({ timestamp: p.timestamp - a + at }), { decoderConfig });
      }
    } };
  }
  const codec = await mb.getFirstEncodableAudioCodec(["aac", "opus"], { numberOfChannels: await track.getNumberOfChannels(), sampleRate: await track.getSampleRate(), bitrate: 160e3 });
  if (!codec || !(await track.canDecode())) return { copy: async () => {}, close() {}, note: "The sound could not be converted, so the file is silent." };
  const src = new mb.AudioSampleSource({ codec, bitrate: 160e3 }), sink = new mb.AudioSampleSink(track);
  output.addAudioTrack(src);
  return { close: () => src.close(), copy: async (a, b, at) => {
    for await (const s of sink.samples(a, b)) {
      if (s.timestamp >= a - 1e-6) { s.setTimestamp(s.timestamp - a + at); await src.add(s); }
      s.close();
    }
  } };
}

// What the settings will make: for the dialog. Returns { w, h, frames, bytes? }.
export function describe(kind, { signalSize, look, seconds, gif, mp4 }) {
  const k = look.crt.on ? Math.max(1, Math.floor(Math.min(look.crt.scale, 4096 / Math.max(signalSize.w, signalSize.h)))) : 1;
  const w = signalSize.w * k, h = signalSize.h * k;
  if (kind === "gif") { const s = gifSize(w, h, gif.width); return { ...s, frames: Math.round(seconds * gif.fps) }; }
  if (kind === "mp4") return { w: w & ~1, h: h & ~1, frames: Math.round(seconds * FPS) * mp4.loops, bytes: videoBitrate(w, h, FPS, mp4.quality) / 8 * seconds * mp4.loops };
  return { w, h, frames: 1 };
}
