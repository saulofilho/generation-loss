// Collects frames (scaled as they arrive), then encodes the GIF.
// A worker does not see the page's import map, so it passes its own version on.
const lib = import("./gif.js" + self.location.search);
let frames = [], size = null;
onmessage = async ({ data: m }) => {
  try {
    const { boxScale, encodeGif, gifSize } = await lib;
    if (m.type === "frame") {
      size ??= gifSize(m.w, m.h, m.width);
      frames.push(boxScale(new Uint8Array(m.buf), m.w, m.h, size.w, size.h));
      postMessage({ type: "got" });
    } else {
      const r = encodeGif(frames, size.w, size.h, { ...m.options, onProgress: (p) => postMessage({ type: "progress", p }) });
      frames = [];
      postMessage({ type: "done", bytes: r.bytes, ...size, colors: r.colors }, [r.bytes.buffer]);
    }
  } catch (e) { postMessage({ type: "error", message: e.message }); }
};
