/* Turns a PDF page into lines and words, each with its place on the page as a fraction of the page's size. */
const ruler = document.createElement('canvas').getContext('2d');
ruler.font = '20px Arial, sans-serif';
const width = s => ruler.measureText(s).width || 1;
export const squash = s => String(s).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

/* how a raised number is said: 10⁸, x², s⁻¹ */
function power(frag, before) {
  const m = frag.match(/^([−–-]?)(\d{1,3})([.,;:)]*)$/);
  if (!m || !/[\p{L}\d)\]]$/u.test(before) || /\p{L}{4,}$/u.test(before)) return null; // after a long word it is a footnote
  if (!m[1] && m[2] === '2') return ' squared' + m[3];
  if (!m[1] && m[2] === '3') return ' cubed' + m[3];
  return ' to the ' + (m[1] ? 'minus ' : '') + m[2] + m[3];
}

/* "Exercises", "MULTIPLE CHOICE", "Review Questions" on a line of their own. Scans often garble the big first letter, so it may be missing or wrong. */
const EXTRA = '(?:additional|general|challenge|comprehensive|supplementary|review|practice|chapter|conceptual|discussion|study|quick|numerical|more)?';
const KINDS = [['computer', 'Computer problems', /^.{0,2}omputerproblems?$/], ['mc', 'Multiple choice', /^.{0,2}ultiplechoice(?:questions|problems)?$/],
  ['questions', 'Questions', new RegExp(`^${EXTRA}.{0,2}uestions(?:for(?:review|thought|discussion))?$`)], ['exercises', 'Exercises', new RegExp(`^${EXTRA}.{0,2}xercises$`)],
  ['problems', 'Problems', new RegExp(`^${EXTRA}.{0,2}roblems$`)], ['other', 'Learning to look', /^learningtolook$/], ['other', 'Give it some thought', /^giveitsomethought$/]];
export function exerciseKind(text) {
  if (text.length > 48 || /[\d.,;]/.test(text)) return null;
  const start = text.replace(/^\W+/, ''); if (/^\p{Ll}/u.test(start) && (start.match(/\p{Lu}/gu) || []).length < squash(start).length * .5) return null; // the end of a sentence, not a heading
  const s = squash(text); if (s.length < 7) return null;
  for (const [k, t, re] of KINDS) if (re.test(s)) return { k, t: /^(?:additional|general|challenge|comprehensive|review|practice|conceptual|discussion|study)/.test(s) ? text.trim()[0].toUpperCase() + text.trim().slice(1).toLowerCase().replace(/\s+/g, ' ') : t };
  return null;
}

/* Some textbooks set their maths in fonts whose symbols have no letters behind them, only these catalogue names. */
const PI = { H11005: '=', H11002: '−', H11001: '+', H11003: '×', H11006: '±', H11080: '·', H11015: '≈', H11014: '≠', H11021: '<', H11022: '>', H11034: '°', H11032: '′', H11033: '″', H11128: '∂', H20885: '∫', H20858: 'Σ', H20841: '|', H20898: '(', H20899: ')', H9004: 'Δ', H9018: 'Σ', H9251: 'α', H9252: 'β', H9253: 'γ', H9254: 'δ', H9280: 'ε', H9257: 'η', H9258: 'θ', H9261: 'λ', H9262: 'μ', H9266: 'π', H9267: 'ρ', H9268: 'σ', H9270: 'τ', H9278: 'φ', H9275: 'ω', H9024: 'Ω' };
const CODES = /[\u0000-\u001f]/g;
async function nameSymbols(page, items) {
  if (!items.some(it => /[\u0000-\u001f]/.test(it.str || ''))) return;
  await page.getOperatorList(); // fonts are ready once this has run
  for (const it of items) if (it.str) it.str = it.str.replace(CODES, c => { try { return PI[page.commonObjs.get(it.fontName).differences?.[c.charCodeAt(0)]] || ''; } catch { return ''; } });
}

export async function pageText(page, Util, symbols) {
  const vp = page.getViewport({ scale: 1 }), W = vp.width, H = vp.height;
  const { items } = await page.getTextContent();
  if (symbols) await nameSymbols(page, items).catch(() => { }); else for (const it of items) if (it.str) it.str = it.str.replace(CODES, '');
  const lines = [];
  let cur = null, gap = true;
  for (const it of items) {
    if (typeof it.str !== 'string') continue;
    if (!it.str.trim()) { if (it.str || it.hasEOL) gap = true; continue; }
    const t = Util.transform(vp.transform, it.transform);
    if (Math.abs(t[1]) > Math.abs(t[0])) continue; // sideways text in margins and charts
    const size = Math.hypot(t[2], t[3]) || 10, x = t[4], base = t[5];
    const joins = cur && Math.abs(base - cur.base) < (size < cur.size * .86 ? .75 : .5) * Math.max(size, cur.size) && x > cur.x1 - size * .6 && x - cur.x1 < size * 2.2;
    if (!joins) { cur = { base, size, x0: x, x1: x, words: [], chars: 0 }; lines.push(cur); gap = true; }
    if (size > cur.size && cur.chars < 4) { cur.size = size; cur.base = base; }
    const raised = size < cur.size * .86 && base < cur.base - cur.size * .18;
    const full = width(it.str);
    let first = true;
    for (const m of it.str.matchAll(/\S+/g)) {
      const wx = x + it.width * width(it.str.slice(0, m.index)) / full * (m.index ? 1 : 0), ww = it.width * width(m[0]) / full;
      const prev = cur.words[cur.words.length - 1];
      const near = prev && wx - (prev.x + prev.w) * W < cur.size * (raised ? .4 : .13);
      if (first && m.index === 0 && prev && near && !gap) {
        const p = raised && power(m[0], prev.t);
        prev.say = p ? (prev.say ?? prev.t) + p : prev.say != null ? prev.say + m[0] : undefined;
        prev.t += m[0];
        const top = Math.min(prev.y, (base - size * .9) / H), end = Math.max(prev.y + prev.h, (base + size * .22) / H);
        prev.w = (wx + ww) / W - prev.x; prev.y = top; prev.h = end - top;
      } else cur.words.push({ t: m[0], x: wx / W, y: (base - size * .9) / H, w: ww / W, h: size * 1.12 / H });
      first = false; gap = false;
    }
    if (/\s$/.test(it.str)) gap = true;
    cur.x1 = Math.max(cur.x1, x + it.width); cur.chars += it.str.length;
  }
  const out = lines.map(l => ({
    words: l.words, text: l.words.map(w => w.t).join(' '), size: l.size,
    x0: l.x0 / W, x1: l.x1 / W, y: (l.base - l.size * .9) / H, end: (l.base + l.size * .22) / H, lh: l.size / H,
  }));
  return { w: W, h: H, lines: aroundHeadings(inOrder(out)).map((l, i) => (l.i = i, l)) };
}

/* A heading with nothing beside it splits the page: all that is printed above it comes first, whichever column it is in. */
function aroundHeadings(L) {
  for (const h of L.filter(l => !inMargin(l) && exerciseKind(l.text))) {
    if (L.some(l => l !== h && l.y < h.end && l.end > h.y)) continue;
    L = [...L.filter(l => l !== h && l.y < h.y), h, ...L.filter(l => l !== h && l.y >= h.y)];
  }
  return L;
}

/* Most PDFs store text in reading order. When one does not, sort it by column. */
function inOrder(L) {
  if (L.length < 6) return L;
  const side = l => l.x1 < .53 ? 1 : l.x0 > .47 ? 2 : 0;
  let swaps = 0, back = 0, last = 0;
  L.forEach((l, i) => {
    const s = side(l); if (s && last && s !== last) swaps++; if (s) last = s;
    if (i && l.y < L[i - 1].y - .01) back++;
  });
  const left = L.filter(l => side(l) === 1).length, right = L.filter(l => side(l) === 2).length;
  const two = left > 4 && right > 4 && left + right > L.length * .7;
  if (two ? swaps <= 6 : back <= L.length * .2) return L;
  const byY = [...L].sort((a, b) => a.y - b.y || a.x0 - b.x0);
  if (!two) return byY;
  const out = []; let band = [];
  const flush = () => { out.push(...band.filter(l => side(l) === 1), ...band.filter(l => side(l) === 2)); band = []; };
  for (const l of byY) if (side(l)) band.push(l); else { flush(); out.push(l); }
  flush();
  return out;
}

/* page numbers and running heads, which are not read aloud */
export const inMargin = l => l.y < .085 || l.end > .925;
const shape = s => s.toLowerCase().replace(/\d+|\b[ivxlc]+\b/g, '#').trim();
export function dropFurniture(lines, neighbours) {
  const near = new Set(neighbours.flatMap(n => n.lines.filter(inMargin).map(l => shape(l.text))));
  return lines.filter(l => !(inMargin(l) && (/^\W*(?:\d{1,4}|[ivxlc]{1,7})\W*$/i.test(l.text) || near.has(shape(l.text)))));
}

/* the line where a section's heading is printed */
export function findHeading(lines, sec) {
  if (sec.n != null) { const k = lines.findIndex(l => l.i >= sec.n); return k < 0 ? lines.length : k; }
  const full = squash(sec.t), bare = squash(sec.t.replace(/^\W*(?:chapter|section|unit|lesson)?\s*[\d.\-–]+\s*[:.]?\s*/i, ''));
  const want = [full, bare].filter(s => s.length > 3).map(s => s.slice(0, 24));
  const at = lines.findIndex((l, i) => {
    const s = squash(l.text + (lines[i + 1]?.text || '') + (lines[i + 2]?.text || ''));
    return want.some(w => { const k = s.indexOf(w); return k >= 0 && k < Math.min(9, squash(l.text).length); });
  });
  if (at >= 0) return at;
  if (sec.y == null) return 0;
  const byY = lines.findIndex(l => l.end > sec.y + .004);
  return byY < 0 ? lines.length : byY;
}
