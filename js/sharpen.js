/* Clearer print on scanned pages. A page that is one big picture gets crisper, darker letters on cleaner paper.
   It only filters the picture that is there: it cannot invent a letter or a digit. */
import { OPS } from '../lib/pdf.js';
const job = () => {
  const blur = (a, w, h, r) => {
    const t = new Float32Array(a.length), o = new Float32Array(a.length), d = 2 * r + 1, cl = (v, m) => v < 0 ? 0 : v > m ? m : v;
    for (let y = 0; y < h; y++) { const k = y * w; let s = 0; for (let x = -r; x <= r; x++) s += a[k + cl(x, w - 1)]; for (let x = 0; x < w; x++) { t[k + x] = s / d; s += a[k + cl(x + r + 1, w - 1)] - a[k + cl(x - r, w - 1)]; } }
    const s = new Float32Array(w); for (let y = -r; y <= r; y++) { const k = cl(y, h - 1) * w; for (let x = 0; x < w; x++) s[x] += t[k + x]; }
    for (let y = 0; y < h; y++) { const k = y * w, p = cl(y + r + 1, h - 1) * w, q = cl(y - r, h - 1) * w; for (let x = 0; x < w; x++) { o[k + x] = s[x] / d; s[x] += t[p + x] - t[q + x]; } }
    return o;
  };
  onmessage = ({ data: { id, w, h, buf, r } }) => {
    const D = new Uint8ClampedArray(buf), n = w * h, Y = new Float32Array(n);
    for (let i = 0, p = 0; i < n; i++, p += 4) Y[i] = .299 * D[p] + .587 * D[p + 1] + .114 * D[p + 2];
    const soft = blur(blur(Y, w, h, r), w, h, r), wide = blur(Y, w, h, r * 12);
    for (let i = 0, p = 0; i < n; i++, p += 4) {
      const paper = Math.min(1, Math.max(0, (wide[i] - 150) / 60)); // 1 around print, 0 inside photographs
      let v = Y[i] + (.35 + 1.15 * paper) * (Y[i] - soft[i]); v += paper * ((v - 26) * 1.2 - v);
      const c = Math.max(Math.abs(D[p] - Y[i]), Math.abs(D[p + 2] - Y[i])), keep = 1 - paper * Math.min(1, Math.max(0, (46 - c) / 26)); // faint colour on print is a scanning fringe
      for (let j = 0; j < 3; j++) D[p + j] = v + (D[p + j] - Y[i]) * keep;
    }
    postMessage({ id, buf: D.buffer }, [D.buffer]);
  };
};
let worker, count = 0; const waiting = new Map();
const isScan = async page => page.scan ??= await (async () => {
  try { const { fnArray, argsArray } = await page.getOperatorList(); let pics = 0, hidden = false, text = false;
    fnArray.forEach((f, i) => { if (f === OPS.paintImageXObject || f === OPS.paintInlineImageXObject) pics++; if (f === OPS.setTextRenderingMode && argsArray[i][0] === 3) hidden = true; if (f === OPS.showText) text = true; });
    return pics === 1 && (hidden || !text); } catch { return false; }
})();
export async function sharpen(page, canvas, still, across = canvas.width) {
  if (!await isScan(page) || !still()) return;
  if (!worker) { worker = new Worker(URL.createObjectURL(new Blob([`(${job})()`], { type: 'text/javascript' }))); worker.onmessage = e => { waiting.get(e.data.id)?.(e.data.buf); waiting.delete(e.data.id); }; }
  const x = canvas.getContext('2d'), { width: w, height: h } = canvas, data = x.getImageData(0, 0, w, h), id = ++count;
  const buf = await new Promise(ok => { waiting.set(id, ok); worker.postMessage({ id, w, h, buf: data.data.buffer, r: Math.max(1, Math.round(across / 1100)) }, [data.data.buffer]); });
  if (still()) x.putImageData(new ImageData(new Uint8ClampedArray(buf), w, h), 0, 0);
}
