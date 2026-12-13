// Pure geometry, shared by the engine and the tests.

export const MAX_WORK_EDGE = 2048;

function aspectValue(aspect, srcW, srcH) {
  if (aspect === "source") return srcW / srcH;
  const [a, b] = aspect.split(":").map(Number);
  return a / b;
}

// The crop as a rectangle in source UV (0..1) and the size of the picture it
// produces. The rectangle is the largest of that aspect that fits the source,
// shrunk by zoom, centred on (x, y) and kept inside the source.
export function cropRect(srcW, srcH, crop) {
  const target = aspectValue(crop.aspect, srcW, srcH);
  let wPx = srcW, hPx = srcW / target;
  if (hPx > srcH) { hPx = srcH; wPx = srcH * target; }
  wPx /= crop.zoom; hPx /= crop.zoom;
  const ew = wPx / srcW, eh = hPx / srcH;
  const ox = Math.min(1 - ew, Math.max(0, crop.x - ew / 2));
  const oy = Math.min(1 - eh, Math.max(0, crop.y - eh / 2));
  let outW = Math.max(1, Math.round(wPx)), outH = Math.max(1, Math.round(hPx));
  const long = Math.max(outW, outH);
  if (long > MAX_WORK_EDGE) {
    const k = MAX_WORK_EDGE / long;
    outW = Math.max(1, Math.round(outW * k)); outH = Math.max(1, Math.round(outH * k));
  }
  return { ox, oy, ew, eh, outW, outH };
}

// Where a picture of (w, h) sits inside a view of (vw, vh): centred, fitted,
// with a margin in device pixels. With `integer`, the scale snaps down to a
// whole multiple when the picture is smaller than the view.
export function fitRect(w, h, vw, vh, margin = 0, integer = false) {
  const aw = Math.max(1, vw - 2 * margin), ah = Math.max(1, vh - 2 * margin);
  let s = Math.min(aw / w, ah / h);
  if (integer && s >= 1) s = Math.floor(s);
  const dw = Math.round(w * s), dh = Math.round(h * s);
  const x = Math.round((vw - dw) / 2), y = Math.round((vh - dh) / 2);
  return { x, y, w: dw, h: dh, scale: s };
}
