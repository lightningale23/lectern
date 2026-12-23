/* Shows a section of an EPUB as text that fits the screen, and lists its words with where each one is and how it is said. */
import { speakMaths, speakLabel } from './maths.js';
const BLOCK = new Set('P DIV H1 H2 H3 H4 H5 H6 LI DT DD TD TH TR FIGURE FIGCAPTION BLOCKQUOTE PRE SECTION ARTICLE ASIDE HEADER FOOTER MAIN NAV TABLE CAPTION UL OL DL ADDRESS HR'.split(' '));
const REF = /^\W*(?:[A-Z]?\d+[-–.]\d+[a-z]?|\d+)?\W*$/;

const find = (root, s) => {
  const el = s.id ? root.querySelector(`[data-id="${CSS.escape(s.id)}"]`) : s.h != null ? root.querySelectorAll('h1,h2,h3,h4')[s.h] : null;
  return el && (el.closest('h1,h2,h3,h4,h5,h6,p,figure,blockquote,li,table') || el);
};
/* where each piece of text sits in its whole file: notes are kept by this, so they stay put however the book is divided */
const measure = root => { const at = new Map(); let c = 0; const t = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); while (t.nextNode()) { at.set(t.currentNode, c); c += t.currentNode.length; } return at; };

/* a line that is only a picture of an equation, perhaps with its number */
function equations(root) {
  for (const img of root.querySelectorAll('img')) {
    const box = img.closest('p,div,td,li,center'); if (!box || !root.contains(box) || box === root || img.closest('figure') || box.querySelectorAll('img').length !== 1 || !REF.test(box.textContent)) continue;
    if (!/^(?:equation|eq\b|formula|math)/i.test(img.alt) && !box.classList.contains('e-eq') && !/[=<>≈∝∫∑√+]/.test(img.alt)) continue;
    const no = box.textContent.match(/[A-Z]?\d+[-–.]\d+[a-z]?|\d+/)?.[0] || '', tag = [...box.children].find(x => x !== img && !x.contains(img) && x.textContent.trim());
    box.classList.add('eqrow'); tag?.classList.add('eqno'); const pic = document.createElement('span'); pic.className = 'eqpic'; img.replaceWith(pic); pic.append(img); img.classList.add('math'); img.eq = no; if (/em$/.test(img.style.width)) img.style.setProperty('--w', img.style.width);
  }
  root.querySelectorAll('img:not(.math)').forEach(i => i.classList.add(i.closest('figure') || !i.closest('p,h1,h2,h3,h4,li,td,span,figcaption') || !i.previousSibling && !i.nextSibling && !i.closest('span') ? 'pic' : 'math'));
}

function words(root, f, at, page) {
  const W = []; let tok = null, heading = false;
  const end = () => { if (tok) W.push(tok); tok = null; }, stop = () => { end(); const w = W[W.length - 1]; if (w) { w.brk = true; if (heading) w.head = true; } };
  const picture = (img, w) => { end(); W.push({ el: img, f, c: 0, len: 0, n: page, parts: null, ...w }); };
  const walk = (n, k, i, bar) => {
    for (const x of n.childNodes) {
      if (x.nodeType === 3) {
        for (const m of x.data.matchAll(/(\s+)|\S+/g)) {
          if (m[1]) { end(); continue; } const a = m.index, b = a + m[0].length;
          tok ||= { f, c: at.get(x) + a, n: page, t: '', parts: [], from: [x, a] }; tok.t += m[0]; tok.to = [x, b]; tok.len = at.get(x) + b - tok.c; tok.parts.push({ s: m[0], k, i, bar });
        }
        continue;
      }
      if (x.nodeType !== 1 || x.getAttribute('aria-hidden') === 'true') continue; const tag = x.tagName.toUpperCase();
      if (x.dataset?.page) { page = +x.dataset.page || x.dataset.page; continue; } if (tag === 'RT' || tag === 'RP' || x.classList.contains('eqno')) continue;
      if (tag === 'BR') { end(); continue; }
      if (tag === 'MATH') { picture(x, { t: x.textContent.trim(), say: speakMaths([{ s: x.textContent.replace(/\s+/g, ' '), k: '', i: true }], '', '') || x.textContent }); continue; }
      if (tag === 'IMG') {
        if (x.eq != null) { const own = x.alt && !/^(?:equation|eq|formula|image|math)\b[\s\d.()–-]*$/i.test(x.alt) && !/[\\{}^_]/.test(x.alt) ? x.alt : ''; picture(x, { t: 'equation', eq: true, say: own ? own + ',' : x.eq ? `Equation ${x.eq.replace(/[-–]/, ' dash ')},` : 'this equation,' }); }
        else if (x.classList.contains('math')) { const say = speakLabel(x.alt); picture(x, { t: x.alt, say }); }
        continue;
      }
      if (BLOCK.has(tag)) { stop(); const was = heading; heading = /^H\d$/.test(tag); walk(x, '', false, false); stop(); heading = was; }
      else walk(x, tag === 'SUP' ? 'sup' : tag === 'SUB' ? 'sub' : k, i || tag === 'I' || tag === 'EM' || tag === 'VAR' || tag === 'CITE', bar || x.classList.contains('e-ov') || x.style.textDecoration === 'overline');
    }
  };
  walk(root, '', false, false); end();
  W.forEach((w, i) => {
    const p = W[i - 1], q = W[i + 1];
    if (w.parts) { w.say = speakMaths(w.parts, p && !p.brk ? p.t : '', q?.t || ''); if ((!p || p.brk) && /^\d{1,2}[-–.]\d{1,3}$/.test(w.t) && !w.brk) w.say = w.t.replace(/[-–.]/, /\./.test(w.t) ? ' point ' : ' dash ') + ','; delete w.parts; }
    // a sentence runs on through an equation and into "where r is the distance"
    if (w.brk) w.stop = !q || w.head || !(q.eq && !/[.!?]$/.test(w.t) || /^\p{Ll}/u.test(q.t) && !/[.!?]["”’)]*$/.test(w.t));
  });
  return { W, page };
}

export async function fillImages(doc, root) {
  await Promise.all([...root.querySelectorAll('img[data-src]')].map(async i => { const u = await doc.image(i.dataset.src); if (!u) return void i.remove(); i.src = u; try { await i.decode(); } catch { /* shown when it is ready */ } }));
}
/* one element of the book, for showing a figure or an equation where it is mentioned */
export async function piece(doc, f, id) {
  const root = await doc.page(f), el = root.querySelector(`[data-id="${CSS.escape(id)}"]`); if (!el) return null; equations(root);
  const box = el.closest('figure,table,.eqrow,p,li,blockquote') || (el.nextElementSibling && !el.textContent.trim() ? el.nextElementSibling : el); if (/^H\d$/.test(box.tagName) || box.closest('h1,h2,h3') || box.textContent.length > 2500) return null;
  const out = document.createElement('article'); out.className = 'prose'; out.append(box); await fillImages(doc, out); return out;
}

export async function openSection(doc, a, b, live) {
  const art = document.createElement('article'); art.className = 'prose'; let W = [], page = a.p || '';
  for (let f = a.f; f <= (b ? b.f : doc.spine.length - 1); f++) {
    if (f !== a.f && b && f === b.f && !b.c) break; const root = await doc.page(f); if (!live()) return null; const at = measure(root), r = document.createRange();
    const from = f === a.f && find(root, a), to = b && f === b.f && find(root, b);
    if (to && to !== from) { r.setStartBefore(to); r.setEnd(root, root.childNodes.length); r.deleteContents(); } if (from) { r.setStart(root, 0); r.setEndBefore(from); r.deleteContents(); }
    equations(root); const got = words(root, f, at, page); W = W.concat(got.W); page = got.page; const part = document.createElement('div'); part.append(...root.childNodes); art.append(part);
  }
  const nodes = new Map(), pics = new Map(); W.forEach((w, i) => { if (w.el) pics.set(w.el, i); else for (const [n] of [w.from, w.to]) { if (!nodes.has(n)) nodes.set(n, []); const l = nodes.get(n); if (l[l.length - 1] !== i) l.push(i); } });
  const base = () => art.getBoundingClientRect(), range = (x, y) => { const r = document.createRange(); r.setStart(...x.from); r.setEnd(...y.to); return r; };
  const near = rects => { const o = base(); return [...rects].filter(r => r.width > .5).map(r => ({ x: r.left - o.left, y: r.top - o.top, w: r.width, h: r.height })); };
  const spot = w => near(w.el ? [w.el.getBoundingClientRect()] : range(w, w).getClientRects());
  return {
    art, W, spot,
    /* the word under a point on the screen */
    at(x, y) {
      const hit = document.elementFromPoint(x, y); if (!hit || !art.contains(hit)) return -1; if (pics.has(hit)) return pics.get(hit);
      const p = document.caretPositionFromPoint?.(x, y), g = !p && document.caretRangeFromPoint?.(x, y), n = p?.offsetNode || g?.startContainer, o = p?.offset ?? g?.startOffset; const l = nodes.get(n); if (!l) return -1;
      const i = l.find(i => { const w = W[i]; return (w.from[0] !== n || w.from[1] <= o) && (w.to[0] !== n || w.to[1] >= o); }) ?? l[0], d = base();
      return spot(W[i]).some(r => x > d.left + r.x - 26 && x < d.left + r.x + r.w + 26 && y > d.top + r.y - 14 && y < d.top + r.y + r.h + 14) ? i : -1;
    },
    /* the lines covered by a saved highlight */
    rects({ f, a, z }) {
      const inn = W.filter(w => !w.el && w.f === f && w.c < z && w.c + w.len > a); if (!inn.length) return []; const out = [];
      for (const r of inn.flatMap(spot)) { const l = out[out.length - 1]; if (l && Math.abs(l.y + l.h / 2 - r.y - r.h / 2) < Math.max(l.h, r.h) * .6 && r.x > l.x - 2) { const y = Math.min(l.y, r.y); l.h = Math.max(l.y + l.h, r.y + r.h) - y; l.y = y; l.w = Math.max(l.w, r.x + r.w - l.x); } else out.push({ ...r }); } return out;
    },
    place(id) { const e = id && art.querySelector(`[data-id="${CSS.escape(id)}"]`); return e || null; },
  };
}
