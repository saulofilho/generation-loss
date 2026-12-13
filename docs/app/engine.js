// The WebGPU engine: source -> crop -> chain of stages -> screen.
//
// Colour: every texture holds gamma-encoded values (what a camera and an
// NTSC signal carry), not linear light. The canvas is a non-sRGB format, so
// values reach the screen unchanged. Stages that need linear light convert
// inside their own shader.
//
// Textures:
//   srcTex   rgba8unorm   the source as decoded, at its own size
//   orig     rgba16float  the cropped source: input of the chain and the
//                         right half of the compare split
//   work[2]  rgba16float  ping-pong targets for the stages
//
// Determinism: the engine never draws a random number of its own. Stages
// get `frame` (an integer the app sets) and seed their noise from it, so the
// same look, source and frame give the same pixels.

import { cropRect, fitRect } from "./geometry.js";

const CROP_WGSL = /* wgsl */ `
struct CropU { src_size: vec2f, out_size: vec2f, origin: vec2f, extent: vec2f }
@group(0) @binding(0) var src: texture_2d<f32>;
@group(0) @binding(1) var samp: sampler;
@group(0) @binding(2) var dst: texture_storage_2d<rgba16float, write>;
@group(0) @binding(3) var<uniform> u: CropU;

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  if (f32(id.x) >= u.out_size.x || f32(id.y) >= u.out_size.y) { return; }
  let uv = u.origin + (vec2f(id.xy) + 0.5) / u.out_size * u.extent;
  let c = textureSampleLevel(src, samp, uv, 0.0);
  textureStore(dst, vec2i(id.xy), vec4f(c.rgb, 1.0));
}`;

// The identity stage: used by the tests to exercise the ping-pong chain.
const COPY_WGSL = /* wgsl */ `
@group(0) @binding(0) var src: texture_2d<f32>;
@group(0) @binding(1) var dst: texture_storage_2d<rgba16float, write>;

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let s = textureDimensions(dst);
  if (id.x >= s.x || id.y >= s.y) { return; }
  textureStore(dst, vec2i(id.xy), textureLoad(src, vec2i(id.xy), 0));
}`;

// Packs a texture into RGBA8 bytes for reading back (tests, scopes, export).
const PACK_WGSL = /* wgsl */ `
struct PackU { out_size: vec2u, in_size: vec2u }
@group(0) @binding(0) var src: texture_2d<f32>;
@group(0) @binding(1) var<storage, read_write> outp: array<u32>;
@group(0) @binding(2) var<uniform> u: PackU;

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= u.out_size.x || id.y >= u.out_size.y) { return; }
  let sp = vec2u((vec2f(id.xy) + 0.5) * vec2f(u.in_size) / vec2f(u.out_size));
  let c = clamp(textureLoad(src, vec2i(min(sp, u.in_size - 1u)), 0), vec4f(0.0), vec4f(1.0));
  outp[id.y * u.out_size.x + id.x] = pack4x8unorm(vec4f(c.rgb, 1.0));
}`;

const PRESENT_WGSL = /* wgsl */ `
struct PresentU { rect: vec4f, bg: vec4f, split: f32, compare: f32, line: f32, pad: f32 }
@group(0) @binding(0) var fin: texture_2d<f32>;
@group(0) @binding(1) var orig: texture_2d<f32>;
@group(0) @binding(2) var samp: sampler;
@group(0) @binding(3) var<uniform> u: PresentU;

@vertex
fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  var p = array<vec2f, 3>(vec2f(-1.0, -1.0), vec2f(3.0, -1.0), vec2f(-1.0, 3.0));
  return vec4f(p[i], 0.0, 1.0);
}

@fragment
fn fs(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let r = u.rect;
  if (pos.x < r.x || pos.y < r.y || pos.x >= r.z || pos.y >= r.w) { return u.bg; }
  let uv = (pos.xy - r.xy) / (r.zw - r.xy);
  let a = textureSampleLevel(fin, samp, uv, 0.0).rgb;
  let b = textureSampleLevel(orig, samp, uv, 0.0).rgb;
  if (u.compare > 0.5) {
    let sx = r.x + u.split * (r.z - r.x);
    if (abs(pos.x - sx) < u.line) { return vec4f(1.0, 1.0, 1.0, 1.0); }
    if (pos.x > sx) { return vec4f(b, 1.0); }
  }
  return vec4f(a, 1.0);
}`;

export class GpuUnavailable extends Error {}

export class Engine {
  static async create(canvas) {
    if (!navigator.gpu) throw new GpuUnavailable("This browser has no WebGPU.");
    const adapter = await navigator.gpu.requestAdapter({ powerPreference: "high-performance" });
    if (!adapter) throw new GpuUnavailable("WebGPU is present but no graphics adapter is available.");
    const device = await adapter.requestDevice();
    return new Engine(canvas, adapter, device);
  }

  constructor(canvas, adapter, device) {
    this.device = device;
    this.canvas = canvas;
    this.ctx = canvas.getContext("webgpu");
    this.format = navigator.gpu.getPreferredCanvasFormat();
    this.ctx.configure({ device, format: this.format, alphaMode: "opaque" });
    const info = adapter.info || {};
    this.gpuName = [info.vendor, info.architecture].filter(Boolean).join(" ") || "WebGPU";

    this.linear = device.createSampler({ magFilter: "linear", minFilter: "linear" });
    this.nearest = device.createSampler({ magFilter: "nearest", minFilter: "nearest" });

    const compute = (code) => device.createComputePipeline({
      layout: "auto", compute: { module: device.createShaderModule({ code }), entryPoint: "main" },
    });
    this.cropPipe = compute(CROP_WGSL);
    this.copyPipe = compute(COPY_WGSL);
    this.packPipe = compute(PACK_WGSL);
    const pm = device.createShaderModule({ code: PRESENT_WGSL });
    this.presentPipe = device.createRenderPipeline({
      layout: "auto",
      vertex: { module: pm, entryPoint: "vs" },
      fragment: { module: pm, entryPoint: "fs", targets: [{ format: this.format }] },
      primitive: { topology: "triangle-list" },
    });

    this.cropU = device.createBuffer({ size: 32, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.presentU = device.createBuffer({ size: 48, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });

    this.source = null;
    this.look = null;
    this.view = { compare: false, split: 0.5, background: [0, 0, 0], integer: false, margin: 0 };
    this.frame = 0;
    this.debugIdentityPasses = 0;
    this.srcTex = null;
    this.orig = null;
    this.work = [null, null];
    this.final = null;
    this.outputSize = { w: 0, h: 0 };
    this.rect = null; // where the picture sits on the canvas, in device pixels
    this.rendered = 0;
    this.errors = [];
    device.addEventListener("uncapturederror", (e) => {
      this.errors.push(e.error.message);
      console.error("WebGPU:", e.error.message);
    });
    this.lost = device.lost;
  }

  setLook(look) { this.look = look; }

  setView(v) { Object.assign(this.view, v); }

  setSource(src) {
    this.source = src;
    if (src) this._upload(true);
  }

  _ensureSrcTex(w, h) {
    if (this.srcTex && this.srcTex.width === w && this.srcTex.height === h) return;
    this.srcTex?.destroy();
    this.srcTex = this.device.createTexture({
      size: [w, h], format: "rgba8unorm",
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT,
    });
  }

  // Copies the current picture of the source to srcTex. Stills are copied
  // once; video and camera on every render. Returns false if no frame yet.
  _upload(force = false) {
    const s = this.source, el = s.element;
    if (s.kind === "image" && !force && this.srcTex) return true;
    let w = s.width, h = s.height;
    if (s.kind !== "image") {
      if (el.readyState < 2 || !el.videoWidth) return false;
      w = el.videoWidth; h = el.videoHeight; s.width = w; s.height = h;
    }
    this._ensureSrcTex(w, h);
    this.device.queue.copyExternalImageToTexture({ source: el }, { texture: this.srcTex }, [w, h]);
    return true;
  }

  _ensureWork(w, h) {
    if (this.orig && this.orig.width === w && this.orig.height === h) return;
    for (const t of [this.orig, ...this.work]) t?.destroy();
    const mk = () => this.device.createTexture({
      size: [w, h], format: "rgba16float",
      usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_SRC,
    });
    this.orig = mk();
    this.work = [mk(), mk()];
    this.outputSize = { w, h };
  }

  // The stages to run this frame, in order. Each is { pipeline, bind(in, out) }.
  // Phase 0 has no stage of its own yet: only the test hook's identity passes.
  _passes() {
    const passes = [];
    for (let i = 0; i < this.debugIdentityPasses; i++) {
      passes.push({ pipeline: this.copyPipe, entries: (inp, out) => [
        { binding: 0, resource: inp.createView() }, { binding: 1, resource: out.createView() }] });
    }
    return passes;
  }

  render() {
    const d = this.device, bg = this.view.background;
    const enc = d.createCommandEncoder();
    const ready = this.source && this.look && this._upload();
    if (ready) {
      const c = cropRect(this.srcTex.width, this.srcTex.height, this.look.crop.on ? this.look.crop : { aspect: "source", zoom: 1, x: 0.5, y: 0.5 });
      this._ensureWork(c.outW, c.outH);
      d.queue.writeBuffer(this.cropU, 0, new Float32Array([this.srcTex.width, this.srcTex.height, c.outW, c.outH, c.ox, c.oy, c.ew, c.eh]));
      const groups = [Math.ceil(c.outW / 8), Math.ceil(c.outH / 8)];
      let cp = enc.beginComputePass();
      cp.setPipeline(this.cropPipe);
      cp.setBindGroup(0, d.createBindGroup({ layout: this.cropPipe.getBindGroupLayout(0), entries: [
        { binding: 0, resource: this.srcTex.createView() }, { binding: 1, resource: this.linear },
        { binding: 2, resource: this.orig.createView() }, { binding: 3, resource: { buffer: this.cropU } }] }));
      cp.dispatchWorkgroups(...groups);
      let input = this.orig, k = 0;
      for (const p of this._passes()) {
        const out = this.work[k++ % 2];
        cp.setPipeline(p.pipeline);
        cp.setBindGroup(0, d.createBindGroup({ layout: p.pipeline.getBindGroupLayout(0), entries: p.entries(input, out) }));
        cp.dispatchWorkgroups(...groups);
        input = out;
      }
      cp.end();
      this.final = input;
    }

    const W = this.canvas.width, H = this.canvas.height;
    const tex = this.ctx.getCurrentTexture();
    const rp = enc.beginRenderPass({ colorAttachments: [{
      view: tex.createView(), loadOp: "clear", storeOp: "store", clearValue: { r: bg[0], g: bg[1], b: bg[2], a: 1 } }] });
    if (ready) {
      const { w, h } = this.outputSize;
      const r = fitRect(w, h, W, H, this.view.margin, this.view.integer);
      this.rect = r;
      d.queue.writeBuffer(this.presentU, 0, new Float32Array([
        r.x, r.y, r.x + r.w, r.y + r.h, bg[0], bg[1], bg[2], 1,
        this.view.split, this.view.compare ? 1 : 0, Math.max(0.5, devicePixelRatio * 0.5), 0]));
      rp.setPipeline(this.presentPipe);
      rp.setBindGroup(0, d.createBindGroup({ layout: this.presentPipe.getBindGroupLayout(0), entries: [
        { binding: 0, resource: this.final.createView() }, { binding: 1, resource: this.orig.createView() },
        { binding: 2, resource: this.view.integer && r.scale >= 1 ? this.nearest : this.linear },
        { binding: 3, resource: { buffer: this.presentU } }] }));
      rp.draw(3);
    }
    rp.end();
    d.queue.submit([enc.finish()]);
    this.rendered++;
    return ready;
  }

  // Reads a texture back as RGBA8: "final" (after the chain), "orig" (after
  // the crop) or "source" (as decoded). With maxW, scales down (nearest).
  async readPixels(which = "final", maxW = 0) {
    const tex = which === "source" ? this.srcTex : which === "orig" ? this.orig : this.final;
    if (!tex) throw new Error("nothing rendered yet");
    const inW = tex.width, inH = tex.height;
    let w = inW, h = inH;
    if (maxW && inW > maxW) { w = maxW; h = Math.max(1, Math.round(inH * maxW / inW)); }
    const d = this.device, bytes = w * h * 4;
    const store = d.createBuffer({ size: bytes, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
    const read = d.createBuffer({ size: bytes, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
    const ub = d.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    d.queue.writeBuffer(ub, 0, new Uint32Array([w, h, inW, inH]));
    const enc = d.createCommandEncoder();
    const cp = enc.beginComputePass();
    cp.setPipeline(this.packPipe);
    cp.setBindGroup(0, d.createBindGroup({ layout: this.packPipe.getBindGroupLayout(0), entries: [
      { binding: 0, resource: tex.createView() }, { binding: 1, resource: { buffer: store } }, { binding: 2, resource: { buffer: ub } }] }));
    cp.dispatchWorkgroups(Math.ceil(w / 8), Math.ceil(h / 8));
    cp.end();
    enc.copyBufferToBuffer(store, 0, read, 0, bytes);
    d.queue.submit([enc.finish()]);
    await read.mapAsync(GPUMapMode.READ);
    const data = new Uint8Array(read.getMappedRange().slice(0));
    read.unmap();
    for (const b of [store, read, ub]) b.destroy();
    return { width: w, height: h, data };
  }
}
