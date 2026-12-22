// What goes into the chain: a still, a video file, the webcam or a test
// pattern. Every source is { kind, name, width, height, element } where
// element is something copyExternalImageToTexture accepts.
// Nothing is uploaded anywhere: files are read with object URLs.

import { drawPattern, PATTERNS } from "./patterns.js";

const VIDEO_EXT = /\.(mp4|m4v|mov|webm|mkv|ogv)$/i;

export function isVideoFile(file) {
  return file.type.startsWith("video/") || VIDEO_EXT.test(file.name);
}

export async function fromFile(file) {
  if (isVideoFile(file)) return fromVideoUrl(URL.createObjectURL(file), file.name, file);
  if (!file.type.startsWith("image/") && !/\.(png|jpe?g|gif|webp|avif|bmp)$/i.test(file.name)) {
    throw new Error(`${file.name}: not an image or video this browser can open.`);
  }
  const bmp = await createImageBitmap(file);
  return { kind: "image", name: file.name, width: bmp.width, height: bmp.height, element: bmp };
}

// `file`: the Blob behind an object URL (kept for the export, which reads the
// video frame by frame; without one it fetches the URL again).
export function fromVideoUrl(url, name, file = null) {
  return new Promise((resolve, reject) => {
    const v = document.createElement("video");
    v.playsInline = true; v.loop = true; v.preload = "auto"; v.crossOrigin = "anonymous";
    v.onloadeddata = () => resolve({
      kind: "video", name, width: v.videoWidth, height: v.videoHeight, element: v, duration: v.duration,
      blob: async () => file ?? (await fetch(url)).blob(),
      dispose() { v.pause(); v.removeAttribute("src"); v.load(); if (file) URL.revokeObjectURL(url); },
    });
    v.onerror = () => reject(new Error(`${name}: this browser cannot decode the video.`));
    v.src = url;
  });
}

export async function fromCamera() {
  const stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
  const v = document.createElement("video");
  v.playsInline = true; v.muted = true; v.srcObject = stream;
  await v.play();
  return {
    kind: "camera", name: "Webcam", width: v.videoWidth, height: v.videoHeight, element: v,
    dispose() { stream.getTracks().forEach((t) => t.stop()); v.srcObject = null; },
  };
}

export function fromPattern(name) {
  const c = drawPattern(name);
  return { kind: "image", name: PATTERNS[name].label, pattern: name, width: c.width, height: c.height, element: c };
}
