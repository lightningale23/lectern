/* Splits a book into sections: from its bookmarks, or from numbered headings, or from large type, or every ten pages. */
import { pageText } from './text.js';
import { addQuestionSections } from './questions.js';

const tidy = s => String(s || '').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 160);

async function fromBookmarks(doc) {
  const tree = await doc.getOutline().catch(() => null);
  if (!tree?.length) return null;
  const all = [];
  const walk = async (items, l) => {
    for (const it of items) {
      try {
        let d = it.dest; if (typeof d === 'string') d = await doc.getDestination(d);
        if (Array.isArray(d)) {
          const p = (typeof d[0] === 'number' ? d[0] : await doc.getPageIndex(d[0])) + 1;
          const top = d[1]?.name === 'XYZ' ? d[3] : /^FitB?H$/.test(d[1]?.name) ? d[2] : null;
          let y = null;
          if (typeof top === 'number') { const v = (await doc.getPage(p)).view; y = Math.min(1, Math.max(0, (v[3] - top) / (v[3] - v[1]))); }
          if (tidy(it.title)) all.push({ t: tidy(it.title), l, p, y });
        }
      } catch { /* a bookmark that points nowhere */ }
      if (it.items?.length && l < 3) await walk(it.items, l + 1);
    }
  };
  await walk(tree, 0);
  // as deep as is still useful: not several entries on every page
  let depth = 0;
  for (let d = 1; d <= 3; d++) if (all.some(s => s.l === d) && all.filter(s => s.l <= d).length <= doc.numPages * .9) depth = d;
  const out = all.filter(s => s.l <= depth).map((s, i) => ({ ...s, i })).sort((a, b) => a.p - b.p || (a.y ?? 0) - (b.y ?? 0) || a.i - b.i);
  const kept = out.filter((s, i) => !i || s.t !== out[i - 1].t || s.p !== out[i - 1].p).map(({ i, ...s }) => s);
  return kept.length >= 3 ? kept : null;
}

const NUM = /^(?:(?:section|lesson|concept|module|topic)\s+)?(\d{1,2})\s?[.\-–—]\s?(\d{1,2})(?![\d.])[\s:.|–—-]*(.*)$/i;
const CHAP = /^(?:chapter|unit)\s+(\d{1,2})\b[\s:.|–—-]*(.*)$/i;

/* the longest run of headings whose numbers only go up */
function rising(c) {
  const best = c.map(() => 1), prev = c.map(() => -1); let end = -1;
  c.forEach((x, i) => {
    for (let j = Math.max(0, i - 400); j < i; j++) {
      if (c[j].v >= x.v) continue;
      const step = x.ch === c[j].ch ? x.s === c[j].s + 1 : x.ch === c[j].ch + 1 && x.s <= 1;
      const s = best[j] + (step ? 1 : .1); if (s > best[i]) { best[i] = s; prev[i] = j; }
    }
    if (end < 0 || best[i] > best[end]) end = i;
  });
  const out = []; for (let i = end; i >= 0; i = prev[i]) out.unshift(c[i]);
  return out;
}

async function fromType(doc, Util, tell) {
  const rows = [], sizes = {}; let chars = 0;
  for (let p = 1; p <= doc.numPages; p++) {
    if (p % 5 === 1) tell(`Looking for sections, page ${p} of ${doc.numPages}`);
    const page = await doc.getPage(p), { lines } = await pageText(page, Util); page.cleanup();
    lines.forEach((l, i) => {
      const k = Math.round(l.size * 2) / 2; sizes[k] = (sizes[k] || 0) + l.text.length; chars += l.text.length;
      if (l.text.length < 140) rows.push({ p, y: l.y, size: l.size, text: l.text, next: lines[i + 1] });
    });
  }
  if (chars < doc.numPages * 25) return { sections: null, noText: true };
  const body = +Object.keys(sizes).sort((a, b) => sizes[b] - sizes[a])[0];
  const big = rows.filter(r => r.size >= body * 1.12);

  const nums = [];
  for (const r of big) {
    const c = r.text.match(CHAP), n = !c && r.text.match(NUM); if (!c && !n) continue;
    let name = tidy((c ? c[2] : n[3]) || (r.next && r.next.size >= body * 1.12 ? r.next.text : ''));
    if (!name && n || /\s\d{1,4}$/.test(name) && /\.{3}|…/.test(name)) continue;
    const ch = +(c || n)[1], s = c ? 0 : +n[2];
    nums.push({ ch, s, v: ch * 100 + s, p: r.p, y: r.y, l: c ? 0 : 1, t: c ? `Chapter ${ch}${name ? ': ' + name : ''}` : `${ch}.${s} ${name}` });
  }
  const perPage = {}; nums.forEach(n => perPage[n.p] = (perPage[n.p] || 0) + 1);
  const run = rising(nums.filter(n => perPage[n.p] < 5)); // five on one page is a table of contents
  if (run.length >= 3) return { sections: run.map(({ t, l, p, y }) => ({ t, l, p, y })) };

  const heads = [];
  for (const r of rows) {
    if (r.size < body * 1.25 || !/\p{L}{3}/u.test(r.text) || r.text.length > 100) continue;
    const h = heads[heads.length - 1];
    if (h && h.p === r.p && Math.abs(h.size - r.size) < .6 && r.y - h.yEnd < .05 && r.y > h.yEnd) { h.t = tidy(h.t + ' ' + r.text); h.yEnd = r.y; continue; }
    heads.push({ t: tidy(r.text), p: r.p, y: r.y, yEnd: r.y, size: r.size });
  }
  let pick = null;
  for (const s of [...new Set(heads.map(h => Math.round(h.size)))].sort((a, b) => b - a)) {
    const hs = heads.filter(h => Math.round(h.size) >= s);
    if (hs.length > doc.numPages * .6 + 3) break;
    if (hs.length >= 3) pick = hs;
  }
  return { sections: pick?.map(({ t, p, y }) => ({ t, l: 0, p, y })) || null };
}

export async function findSections(doc, Util, tell) {
  tell('Reading the bookmarks');
  let sections = await fromBookmarks(doc), noText = false;
  if (!sections) ({ sections, noText = false } = await fromType(doc, Util, tell));
  if (!sections) {
    sections = [];
    for (let p = 1; p <= doc.numPages; p += 10) sections.push({ t: `Pages ${p} to ${Math.min(doc.numPages, p + 9)}`, l: 0, p, y: 0 });
  } else if (sections[0].p > 1) sections.unshift({ t: 'Opening pages', l: 0, p: 1, y: 0 });
  if (!noText) sections = await addQuestionSections(doc, sections, Util, tell);
  return { sections, noText };
}
export { addQuestionSections };
