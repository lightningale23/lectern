/* Finds the parts of a textbook that hold its questions, so each can be jumped to: multiple choice, questions, exercises, problems. */
import { pageText, exerciseKind, findHeading, inMargin } from './text.js';

const ORDER = ['mc', 'questions', 'exercises', 'problems', 'computer', 'other'];
const LUMP = /^(?:(?:end[- ]of[- ])?chapter\s+)?(?:review|questions?|exercises|problems?)\b.*\b(?:questions?|problems?|exercises|review)$/i;

/* returns the sections with one entry added for every set of questions */
export async function addQuestionSections(doc, secs, Util, tell) {
  secs = secs.filter(s => !s.q); // looking again starts from the plain sections
  const at = new Map(); secs.forEach((s, i) => at.set(s.p, [...at.get(s.p) || [], i]));
  const heads = [], ones = [], sizes = {}, starts = secs.map(() => 0);
  let sec = -1;
  for (let p = 1; p <= doc.numPages; p++) {
    if (p % 8 === 1) tell(`Looking for exercises, page ${p} of ${doc.numPages}`);
    const page = await doc.getPage(p), { lines } = await pageText(page, Util); page.cleanup();
    const begin = (at.get(p) || []).map(i => { const n = findHeading(lines, secs[i]); starts[i] = n; return { i, n }; });
    lines.forEach((l, n) => {
      for (const b of begin) if (b.n <= n && b.i > sec) sec = b.i;
      const k = Math.round(l.size * 2) / 2; sizes[k] = (sizes[k] || 0) + l.text.length;
      const kind = exerciseKind(l.text); if (kind) heads.push({ ...kind, p, n, y: l.y, size: l.size, caps: l.text === l.text.toUpperCase(), sec, edge: inMargin(l) });
      const m = l.text.match(/^\W{0,2}([12])[.)]\s/); if (m) ones.push({ v: +m[1], p, n, y: l.y, sec });
    });
    for (const b of begin) if (b.i > sec) sec = b.i;
  }
  const body = +Object.keys(sizes).sort((a, b) => sizes[b] - sizes[a])[0] || 10;

  // a chapter is what shares the first number in "4-2"; entries without one belong with the entry before, unless they are top-level
  const chap = []; let c = -1, tag = null;
  secs.forEach((s, i) => { const t = s.t.match(/^(\d{1,2})\s?[.\-–]\s?\d/)?.[1] ?? (s.l && tag ? tag : 'top' + i); if (t !== tag) { c++; tag = t; } chap[i] = c; });

  const sets = new Map(), running = heads.filter(h => h.edge && h.size < body * 1.25);
  for (const h of heads) {
    if (h.sec < 0 || /^\W*(?:answers|solutions|appendi|index|credits|glossary|contents|preface)/i.test(secs[h.sec].t) || h.edge && h.size < body * 1.25 || h.size < body * 1.08 && !h.caps) continue;
    const list = sets.get(chap[h.sec]) || [], twin = list.find(x => x.t === h.t);
    h.real = ones.some(o => o.v === 1 && (o.p === h.p && o.n > h.n && o.n < h.n + 40 || o.p === h.p + 1 && o.n < 25));
    if (twin) { if (!twin.real && h.real) list[list.indexOf(twin)] = h; continue; }
    sets.set(chap[h.sec], [...list, h]);
  }
  // Scans can lose a heading, but the small one at the top of the following pages still names it: it began at the last "1." before that.
  const past = (a, b) => a.p > b.p || a.p === b.p && a.n > b.n, rank = h => ORDER.indexOf(h.k);
  for (const r of running) {
    if (r.sec < 0) continue; const ch = chap[r.sec], list = sets.get(ch) || []; if (list.some(x => x.k === r.k)) continue;
    const before = list.filter(x => rank(x) < rank(r)).sort((a, b) => past(a, b) ? -1 : 1)[0], next = list.filter(x => rank(x) > rank(r)).sort((a, b) => past(a, b) ? 1 : -1)[0];
    const spot = ones.filter(o => o.v === 1 && chap[o.sec] === ch && o.p <= r.p && o.p >= r.p - 1 && (!before || past(o, before) && (o.p > before.p || o.n > before.n + 6)) && (!next || past(next, o))).pop();
    if (!spot && next && next.p <= r.p) continue;
    sets.set(ch, [...list, { ...(spot || { p: r.p, n: 0, y: 0, sec: r.sec }), k: r.k, t: r.t, real: true }].sort((a, b) => past(a, b) ? 1 : -1));
  }
  // When most chapters have a set and one does not, look for where the numbering starts again at 1.
  const tally = {}; for (const l of sets.values()) for (const h of l) (tally[h.k] ||= { k: h.k, t: h.t, n: 0 }).n++;
  const usual = Object.values(tally).filter(u => u.n >= Math.max(3, sets.size * .5) && u.k !== 'computer').sort((a, b) => ORDER.indexOf(a.k) - ORDER.indexOf(b.k));
  const resets = ones.filter((o, i) => o.v === 1 && ones[i + 1]?.v === 2 && ones[i + 1].p - o.p <= 1), after = (a, b) => a.p > b.p || a.p === b.p && a.n > b.n;
  for (const [ch, list] of sets) {
    const missing = usual.filter(u => !list.some(h => h.k === u.k)); if (!missing.length) continue;
    for (const gap of new Set(missing.map(u => list.findLastIndex(h => ORDER.indexOf(h.k) < ORDER.indexOf(u.k))))) {
      const from = list[gap], to = list[gap + 1], want = missing.filter(u => list.findLastIndex(h => ORDER.indexOf(h.k) < ORDER.indexOf(u.k)) === gap);
      if (!from) continue;
      const spots = resets.filter(r => chap[r.sec] === ch && after(r, from) && (!to || after(to, r))).slice(1); // the first 1 belongs to the heading before
      if (spots.length === want.length) want.forEach((u, i) => list.push({ ...spots[i], k: u.k, t: u.t }));
    }
    list.sort((a, b) => after(a, b) ? 1 : -1);
  }

  const out = [], put = new Map();
  for (const list of sets.values()) for (const h of list) put.set(h.sec, [...put.get(h.sec) || [], h]);
  secs.forEach((s, i) => {
    const mine = put.get(i) || [];
    // one bookmark for all the questions gives way to its parts
    if (!(LUMP.test(s.t) && mine.length)) out.push(s);
    for (const h of mine) out.push({ t: h.t, l: Math.max(1, s.l || 1), p: h.p, y: h.y, n: h.n, q: h.k });
  });
  return out;
}
