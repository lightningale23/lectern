/* For small screens: cuts a page into pieces that each fill the width of the phone, in reading order.
   Where the page has two columns they come one after the other; anything that runs across both keeps its full width.
   The cuts follow the blank paper in the picture of the page, so figures are not sliced. */
export async function cutPage(page, { two, top, bottom, across = [] }) {
  const v = page.getViewport({ scale: 1 }), W = 420, scale = W / v.width, H = Math.round(v.height * scale), c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d', { willReadFrequently: true }); await page.render({ canvasContext: x, viewport: page.getViewport({ scale }), background: '#fff' }).promise;
  const D = x.getImageData(0, 0, W, H).data, ink = new Uint8Array(W * H); c.width = 0;
  for (let i = 0, p = 0; i < ink.length; i++, p += 4) ink[i] = .3 * D[p] + .59 * D[p + 1] + .11 * D[p + 2] < 165 ? 1 : 0;
  const y0 = Math.max(0, Math.floor(top * H)), y1 = Math.min(H, Math.ceil(bottom * H)), any = (r, a, b) => { for (let i = r * W + a, e = r * W + b; i < e; i++) if (ink[i]) return true; return false; };
  /* the inked part of a region, with a little paper around it */
  const box = (a, b, s, e, hug = true) => {
    const cols = new Uint16Array(b - a); let u = -1, d = -1;
    for (let r = s; r < e; r++) { let n = 0; for (let i = a; i < b; i++) if (ink[r * W + i]) { cols[i - a]++; n++; } if (n) { if (u < 0) u = r; d = r; } }
    if (u < 0) return null; const l = cols.findIndex(n => n > 1), q = cols.findLastIndex(n => n > 1); if (l < 0) return null;
    return { x0: Math.max(a, a + l - 6) / W, x1: Math.min(b, a + q + 7) / W, y0: Math.max(s, u - (hug ? 4 : 0)) / H, y1: Math.min(e, d + 5) / H };
  };
  const whole = () => { const b = box(0, W, y0, y1); return b ? [b] : [{ x0: 0, x1: 1, y0: 0, y1: 1 }]; };
  if (!two) return whole();
  // the gutter: the upright strip that is blank on the most rows
  let gut = 0, best = -1, run = 0; for (let g = Math.round(W * .43); g < W * .57; g++) { let n = 0; for (let r = y0; r < y1; r++) if (!any(r, g - 2, g + 3)) n++; if (n > best) { best = n; gut = g; run = 1; } else if (n === best) { gut += .5; run++; } }
  gut = Math.round(gut); if (best < (y1 - y0) * .35) return whole();
  const crossed = [], blank = r => !any(r, 0, W);
  for (let r = y0; r < y1; r++) if (any(r, gut - 1, gut + 2)) { const l = crossed[crossed.length - 1]; if (l && r - l[1] < H * .014) l[1] = r; else crossed.push([r, r]); }
  for (const [a, b] of across) crossed.push([Math.max(y0, Math.floor(a * H)), Math.min(y1 - 1, Math.ceil(b * H))]); // lines of text that run over the gutter, even where a space between words falls on it
  crossed.sort((a, b) => a[0] - b[0]); const bands = [];
  for (let [s, e] of crossed) {
    if (e - s < H * .004) continue; const far = Math.round(H * .3); let a = s, b = e; // grow to the nearest blank rows, so a cut never goes through something
    while (a > y0 && s - a < far && !blank(a)) a--; while (b < y1 - 1 && b - e < far && !blank(b)) b++;
    if (!blank(a) && a > y0) a = s; if (!blank(b) && b < y1 - 1) b = e;
    const l = bands[bands.length - 1]; if (l && a <= l[1] + H * .05) l[1] = Math.max(l[1], b); // a sliver between two of them is not columns
    else if (!l && a - y0 < H * .05) bands.push([y0, b]); else bands.push([a, b]);
  }
  const out = []; let at = y0; const cols = (s, e) => { if (e - s < 3) return; for (const [a, b] of [[0, gut], [gut, W]]) { const t = box(a, b, s, e); if (t) out.push({ ...t, col: a ? 2 : 1 }); } };
  for (const [a, b] of bands) { cols(at, a); const t = box(0, W, a, b + 1); if (t) out.push(t); at = b + 1; } cols(at, y1);
  for (let i = out.length - 1; i > 0; i--) { const a = out[i - 1], b = out[i]; if (!a.col && !b.col) { Object.assign(a, { x0: Math.min(a.x0, b.x0), x1: Math.max(a.x1, b.x1), y1: b.y1 }); out.splice(i, 1); } }
  // both columns keep one print size
  const wide = Math.max(0, ...out.filter(t => t.col).map(t => t.x1 - t.x0)), g = gut / W;
  for (const t of out) if (t.col === 1) t.x1 = Math.min(g, t.x0 + wide); else if (t.col === 2) { t.x0 = Math.max(g, t.x1 - wide); t.x1 = Math.min(1, t.x0 + wide); }
  return out.length ? out : whole();
}
