import * as pdfjs from '../lib/pdf.js';
import { pageText, dropFurniture, findHeading } from './text.js';
import { findSections, addQuestionSections } from './sections.js';
import { sentences, script, BrowserVoice, ClaudeVoice } from './speech.js';
import { shelf } from './shelf.js';
import { cutPage } from './tiles.js';
import { sharpen } from './sharpen.js';
import { notesTool } from './notes.js';
import { cloud, keyOf } from './cloud.js';
import { openEpub } from './epub.js';
import { openSection, fillImages, piece } from './prose.js';

pdfjs.GlobalWorkerOptions.workerSrc = new URL('../lib/pdf.worker.js', import.meta.url).href;
const $ = id => document.getElementById(id);
const make = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const pref = { get(k, d) { try { return JSON.parse(localStorage.getItem('lectern.' + k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem('lectern.' + k, JSON.stringify(v)); } catch { } } };
let toastT; const toast = (m, ms = 6000) => { if (!m) return; $('toast').textContent = m; $('toast').hidden = false; clearTimeout(toastT); toastT = setTimeout(() => $('toast').hidden = true, ms); };

let books = [], book = null, doc = null, sec = 0;
let W = [], cur = -1, views = new Map(), texts = new Map(), ready = Promise.resolve(), visit = 0;
const save = b => { cloud.push(b); return b.away ? Promise.resolve() : shelf.save(b); };
let zoom = pref.get('zoom', 1), text = null; // text: the section on screen, when the book is an EPUB
const isEpub = f => /\.epub$/i.test(f.name) || f.type === 'application/epub+zip';

/* ---------- opening PDFs ---------- */
// the file is read in small pieces as pages need them, so a 500 MB book opens without filling memory
class Pieces extends pdfjs.PDFDataRangeTransport {
  constructor(file) { super(file.size, null); this.file = file; }
  requestDataRange(a, b) { this.file.slice(a, b).arrayBuffer().then(x => this.onDataRange(a, new Uint8Array(x))); }
}
async function openPdf(file) {
  try { return await pdfjs.getDocument({ range: new Pieces(file), length: file.size, rangeChunkSize: 1 << 18, disableAutoFetch: true, disableStream: true, isEvalSupported: false, fontExtraProperties: true }).promise; }
  catch (e) { throw new Error(e?.name === 'PasswordException' ? 'This PDF is locked with a password.' : 'This file could not be opened as a PDF.'); }
}
async function cover(d) {
  try {
    const p = await d.getPage(1), v = p.getViewport({ scale: 1 }), vp = p.getViewport({ scale: 320 / v.width });
    const c = make('canvas', { width: 320, height: Math.round(vp.height) }), x = c.getContext('2d');
    await p.render({ canvasContext: x, viewport: vp, background: '#fff' }).promise; return c.toDataURL('image/jpeg', .8);
  } catch { return ''; }
}

/* ---------- library ---------- */
let line = Promise.resolve();
function addFiles(files) {
  for (const f of files) {
    const msg = make('span', { textContent: 'Waiting' }), li = make('li', {}, make('b', { textContent: f.name }), msg);
    $('jobs').append(li);
    line = line.then(async () => {
      let d;
      try {
        const epub = isEpub(f); if (!epub && !/\.pdf$/i.test(f.name) && f.type !== 'application/pdf') throw new Error('Lectern reads PDF and EPUB books.');
        const away = books.find(b => b.away && b.size === f.size);
        if (books.some(b => !b.away && b.size === f.size && b.file === f.name)) throw new Error('This book is already on your shelf.');
        msg.textContent = 'Opening'; d = await (epub ? openEpub(f) : openPdf(f)); const found = epub ? await d.sections(m => msg.textContent = m) : null, pages = epub ? found.marks.length || d.spine.length : d.numPages;
        if (away && away.pages === pages) { // this book is already known from another device
          const { away: _, ...b } = away; if (found) b.marks = found.marks; b.id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6); await shelf.add(b, f); books.splice(books.indexOf(away), 1, b); li.remove(); drawLibrary(); toast('Your place and notes are back.'); cloud.upload(); return; }
        const { sections, noText, marks } = found || await findSections(d, pdfjs.Util, m => msg.textContent = m);
        msg.textContent = 'Saving';
        const b = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), title: epub && d.title || f.name.replace(/\.(?:pdf|epub)$/i, '').replace(/_+/g, ' ').trim(), file: f.name, size: f.size, pages, sections, noText, ...(epub ? { kind: 'epub', marks } : {}), cover: await (epub ? d.cover() : cover(d)), added: Date.now(), s: 0, w: 0, opened: 0, v: 2 };
        await shelf.add(b, f); books.push(b); li.remove(); drawLibrary(); cloud.push(b, 0); cloud.upload();
        if (noText) toast(`“${b.title}” is made of scanned pictures with no text, so it can be read on screen but not aloud.`, 9000);
        if (shelf.temporary) toast('This browser is not letting Lectern save books, so they will be gone when you close the page.', 9000);
      } catch (e) { li.className = 'bad'; msg.textContent = e.message; setTimeout(() => li.remove(), 15000); }
      finally { d?.destroy(); }
    });
  }
}
function drawLibrary() {
  const byUse = [...books].sort((a, b) => (b.opened || b.added) - (a.opened || a.added)), last = byUse.find(b => b.opened);
  $('count').textContent = books.length ? `${books.length} book${books.length > 1 ? 's' : ''}, ${cloud.ready ? 'synced to your Claude account' : 'saved in this browser'}` : 'Add a textbook to start reading.';
  const mini = make('div', { className: 'mini' }), meter = make('i'); if (last?.cover) mini.append(make('img', { src: last.cover, alt: '' })); if (last) meter.style.width = part(last) + '%';
  $('resume').replaceChildren(...last ? [mini, make('div', { className: 'mid' }, make('small', { textContent: 'Continue reading' }), make('h2', { textContent: last.sections[last.s]?.t || last.title }), make('p', { textContent: `${last.title}, section ${last.s + 1} of ${last.sections.length}` }), make('span', { className: 'meter' }, meter)), make('button', { className: 'solid', type: 'button', textContent: 'Resume', onclick: () => go(last, last.s) })] : []);
  $('books').replaceChildren(...books.length ? [make('h2', { className: 'head', textContent: 'Bookshelf' }), make('div', { className: 'shelf' }, ...byUse.map(card))] : []);
}
const part = b => b.opened ? Math.round((b.s + 1) / b.sections.length * 100) : 0;
function card(b) {
  const pic = make('button', { className: 'cover', type: 'button', onclick: () => go(b, b.s) }); pic.setAttribute('aria-label', 'Open ' + b.title);
  pic.append(b.cover ? make('img', { src: b.cover, alt: '' }) : make('span', { textContent: b.title }));
  const fill = make('i'); fill.style.width = part(b) + '%'; pic.append(fill);
  const name = make('h3', { textContent: b.title }), acts = make('div', { className: 'acts' });
  const normal = () => acts.replaceChildren(
    make('button', { type: 'button', textContent: 'Rename', onclick: () => {
      const i = make('input', { value: b.title, id: 'rename' }); i.setAttribute('aria-label', 'Book title'); name.replaceWith(i); i.focus(); i.select(); let shut = false;
      const end = keep => { if (shut) return; shut = true; if (keep && i.value.trim()) { b.title = i.value.trim(); b.named = Date.now(); save(b); } drawLibrary(); };
      i.onblur = () => end(true); i.onkeydown = e => { if (e.key === 'Enter') end(true); if (e.key === 'Escape') end(false); };
    } }),
    make('button', { type: 'button', textContent: 'Remove', onclick: () => acts.replaceChildren(
      make('button', { type: 'button', className: 'bad', textContent: 'Remove book', onclick: async () => { if (!b.away) await shelf.remove(b.id); books.splice(books.indexOf(b), 1); drawLibrary(); cloud.drop(b); } }),
      make('button', { type: 'button', textContent: 'Keep', onclick: normal })) }));
  const state = cloud.state(b);
  const more = cloud.files && b.kind !== 'epub' && !b.away && !b.parts ? [make('button', { type: 'button', textContent: b.stay || b.tooBig || b.failed ? 'Sync PDF' : 'Keep PDF here', onclick: () => { b.stay = !(b.stay || b.tooBig || b.failed); b.tooBig = b.failed = false; save(b); drawLibrary(); cloud.upload(); } })] : [];
  normal(); acts.append(...more);
  return make('article', { className: 'book' }, pic, name, make('p', { textContent: `${b.sections.length} sections, ${b.pages} ${b.marks && !b.marks.length ? 'parts' : 'pages'}${b.kind === 'epub' ? ', EPUB' : ''}${b.noText ? ', not readable aloud' : ''}` }), ...state ? [make('p', { textContent: state })] : [], acts);
}

/* ---------- moving around ---------- */
const go = (b, s) => { const h = `#${b.id}-${s}`; if (location.hash === h) route(); else location.hash = h; };
async function route() {
  const m = location.hash.match(/^#([a-z0-9]+)-(\d+)$/), b = m && books.find(x => x.id === m[1]);
  halt(); inkless();
  if (!b) { visit++; doc?.destroy(); doc = book = text = null; $('peek').hidden = $('lens').hidden = true; views.clear(); $('pages').replaceChildren(); $('reader').hidden = true; $('library').hidden = false; document.title = 'Lectern'; drawLibrary(); return; }
  $('library').hidden = true; $('reader').hidden = false;
  if (book !== b) {
    doc?.destroy(); doc = text = null; book = b; $('reader').classList.toggle('epub', b.kind === 'epub'); $('bookcss').textContent = ''; texts = new Map(); const v = ++visit;
    $('play').disabled = true; W = [];
    $('pages').replaceChildren(make('p', { className: 'wait', textContent: 'Opening the book…' })); $('bookName').textContent = b.title; $('pageOf').textContent = b.kind === 'epub' ? '' : 'of ' + b.pages; $('pageIn').parentNode.hidden = b.kind === 'epub' && !b.marks?.length; $('secName').textContent = $('chapName').textContent = $('mins').textContent = $('nth').textContent = ''; $('filter').value = ''; drawToc();
    try { const f = b.away ? null : await shelf.file(b.id); if (!f && !b.parts) throw new Error(b.away ? `This book came from another device. Add its ${b.kind === 'epub' ? 'EPUB' : 'PDF'} here once and your place comes back.` : 'The file for this book is missing. Remove the book and add it again.'); const d = !f ? cloud.open(b, openPdf) : b.kind === 'epub' ? await openEpub(f) : await openPdf(f); if (v !== visit) return d.destroy(); if (d.kind) { const css = await d.styles(); if (v !== visit) return d.destroy(); $('bookcss').textContent = css; } doc = d; }
    catch (e) { if (v === visit) { book = null; toast(e.message, 9000); location.hash = '#library'; } return; }
  }
  if (!doc) return; // still opening: the newest address is used once it has
  const s = Math.min(+(location.hash.match(/-(\d+)$/)?.[1] ?? m[2]), b.sections.length - 1);
  show(s, s === b.s ? b.w : 0);
}
const inkless = () => { if (book) notes.leave(); };
// "12.1 Title" is shown with its number in a column of its own
const split = t => { const m = t.match(/^(\d{1,2}\s?[.\-–]\s?\d{1,2})[\s:.]+(.+)$/); return m ? [m[1], m[2]] : ['', t]; };
const chapter = i => { const s = book.sections; if (!s[i].l) return ''; while (i > 0 && s[i].l) i--; return s[i].l ? '' : s[i].t; };
function drawToc() {
  const q = $('filter').value.trim().toLowerCase(), all = book.sections; $('tocCount').textContent = all.length + ' sections';
  $('tocList').replaceChildren(...all.flatMap((s, i) => {
    if (q && !s.t.toLowerCase().includes(q)) return [];
    const [n, t] = s.q ? ['?', s.t] : split(s.t), kind = s.q ? 'ask' : !s.l && all[i + 1]?.l ? 'chap' : s.l > 1 ? 'deep' : '';
    return [make('li', {}, make('a', { href: `#${book.id}-${i}`, className: kind + (i === sec ? ' on' : '') }, ...n ? [make('span', { textContent: n })] : [], t))];
  }));
}
const textOf = async p => { if (p < 1 || p > doc.numPages) return { lines: [] }; if (!texts.has(p)) { const d = doc; texts.set(p, d.getPage(p).then(x => pageText(x, pdfjs.Util, true)).catch(() => ({ lines: [] }))); } return texts.get(p); };

function show(i, word = 0, page = 0) {
  const v = ++visit, a = book.sections[i], b = book.sections[i + 1]; sec = i;
  W = []; cur = -1; text = null; $('peek').hidden = true; views.clear(); watcher.disconnect(); if (innerWidth <= 900) zoom = 1;
  Object.assign(book, { s: i, w: word, opened: Date.now() }); save(book);
  document.title = a.t + ' · Lectern'; $('secName').textContent = $('nowName').textContent = a.t; $('chapName').textContent = chapter(i); $('mins').textContent = ''; $('nth').textContent = `${i + 1} of ${book.sections.length}`; $('bar').style.width = '0'; $('pageIn').value = page?.n || (typeof page === 'number' && page) || a.p;
  for (const id of ['secPrev', 'prev2']) $(id).disabled = i === 0; for (const id of ['secNext', 'next2']) $(id).disabled = !b;
  document.querySelector('#toc a.on')?.classList.remove('on'); const li = document.querySelector(`#toc a[href="#${book.id}-${i}"]`); li?.classList.add('on'); li?.scrollIntoView({ block: 'nearest' });
  $('reader').classList.remove('show'); tocState(); $('status').textContent = book.noText ? 'This book is scanned pictures, so it cannot be read aloud.' : 'Getting the words…'; $('play').disabled = true;
  ready = load(v, a, b, word, page).catch(e => { if (v === visit) { console.error(e); toast('These pages could not be shown.'); } });
}
/* a section of an EPUB: text that fits the screen */
async function loadText(v, a, b, word, goal) {
  const t = await openSection(doc, a, b, () => v === visit); if (!t || v !== visit) return;
  text = t; $('pages').replaceChildren(t.art); $('desk').scrollTop = 0; setType(); await Promise.race([fillImages(doc, t.art), new Promise(r => setTimeout(r, 2500))]); if (v !== visit) return;
  W = t.W; notes.draw(); $('play').disabled = !W.length; new ResizeObserver(() => { if (text === t) { notes.draw(); if (cur >= 0) lay(cur); } }).observe(t.art);
  if (goal) { const e = t.place(goal.id), i = e ? -1 : W.findIndex(w => w.f === goal.f && w.c + w.len > (goal.c ?? 0)); if (e) toView(e.getBoundingClientRect()); else if (W[i]) { const q = t.spot(W[i])[0], o = t.art.getBoundingClientRect(); if (q) toView({ top: o.top + q.y }); } }
  if (!W.length) { $('status').textContent = 'There is no text to read in this section.'; return; }
  idle(); if (word && W[word]) mark(word, true);
}
const toView = r => { handled = Date.now(); $('desk').scrollTop += r.top - $('desk').getBoundingClientRect().top - 90; };
const setType = (z = pref.get('type', 1)) => { $('pages').style.setProperty('--type', z); };
const lay = i => { const [q] = text.spot(W[i]); if (!q) return false; if (hl.parentNode !== text.art) text.art.append(hl); Object.assign(hl.style, { left: q.x - 1.5 + 'px', top: q.y + 'px', width: q.w + 3 + 'px', height: q.h + 'px' }); return true; };
/* goes to a place in an EPUB: {f: file, id or c: where in it} */
async function goPlace(g) {
  let i = 0; if (g.c == null && g.id) { const r = await doc.page(g.f), e = r.querySelector(`[data-id="${CSS.escape(g.id)}"]`); g.c = 0; if (e) { const x = document.createRange(); x.setStart(r, 0); x.setEndBefore(e); g.c = x.toString().length; } }
  book.sections.forEach((s, k) => { if (s.f < g.f || s.f === g.f && s.c <= (g.c || 0) + 1) i = k; }); halt(); history.replaceState(null, '', `#${book.id}-${i}`); show(i, 0, g);
}
/* figures, equations and tables open where they are mentioned, so the place is not lost */
async function follow(a) {
  const [p, id] = a.dataset.to.split('#'), f = doc.spine.indexOf(p); if (f < 0) return; const v = visit, part = id && await piece(doc, f, id); if (v !== visit) return;
  if (!part) return goPlace({ f, id }); $('peekName').textContent = a.textContent.trim().replace(/^\(|\)$/g, ''); $('peekBody').replaceChildren(part); $('peek').hidden = false; $('peekGo').onclick = () => goPlace({ f, id });
}
const enlarge = img => { $('lensPic').src = img.src; $('lensPic').className = ''; $('lens').hidden = false; $('lens').scrollTop = 0; };
async function load(v, a, b, word, page) {
  if (doc.kind) return loadText(v, a, b, word, page);
  let last = b ? Math.max(a.p, b.p) : doc.numPages;
  if (b && b.p > a.p) { const t = await textOf(b.p), body = dropFurniture(t.lines, [await textOf(b.p - 1), await textOf(b.p + 1)]); if (v !== visit) return; if (findHeading(body, b) === 0) last--; }
  const nums = Array.from({ length: last - a.p + 1 }, (_, k) => a.p + k), first = (await doc.getPage(a.p)).getViewport({ scale: 1 }); if (v !== visit) return;
  const flow = $('flow').value === 'columns', FULL = { x0: 0, x1: 1, y0: 0, y1: 1 }; $('pages').replaceChildren();
  if (!flow) { for (const n of nums) addPage(n, first.height / first.width, [FULL]); sizePages(); }
  else $('pages').append(make('p', { className: 'wait', textContent: 'Laying out the page…' }));
  $('desk').scrollTop = 0; if (page && !flow) reveal(page);
  const words = [];
  for (const n of nums) {
    const t = await textOf(n); if (v !== visit) return;
    const near = await Promise.all([n - 2, n - 1, n + 1, n + 2].map(textOf)); if (v !== visit) return;
    let L = dropFurniture(t.lines, near);
    const from = n === a.p ? findHeading(L, a) : 0, to = b && n === b.p ? Math.max(findHeading(L, b), n === a.p ? from : 0) : L.length;
    const all = L; L = L.slice(from, to);
    // captions are often stored after the text: leave out those that belong beside or above the heading this section starts with
    if (from && L[0]) { const h = L[0], half = l => l.x1 < .53 ? 1 : l.x0 > .47 ? 2 : 0; L = L.filter(l => l === h || !(half(h) === 2 && half(l) === 1 || half(l) === half(h) && l.end < h.y)); }
    const kept = new Set(L);
    if (flow) {
      const p = await doc.getPage(n), vp = p.getViewport({ scale: 1 }), out = t.lines.filter(l => !all.includes(l)), side = s => all.filter(l => s ? l.x0 > .47 : l.x1 < .53).length;
      let boxes = await cutPage(p, { two: side(0) > 5 && side(1) > 5, across: all.filter(l => l.x0 < .44 && l.x1 > .56).map(l => [l.y, l.end]), top: Math.max(0, ...out.filter(l => l.end < .2).map(l => l.end + .003)), bottom: Math.min(1, ...out.filter(l => l.y > .8).map(l => l.y - .003)) }).catch(() => [FULL]); if (v !== visit) return;
      // pieces with nothing from this section on them are left out
      const within = (l, x) => { const cx = (l.x0 + l.x1) / 2, cy = (l.y + l.end) / 2; return cx >= x.x0 && cx <= x.x1 && cy >= x.y0 && cy <= x.y1; };
      if ($('fade').checked) { const left = boxes.flatMap(x => { const inn = L.filter(l => within(l, x)), rest = all.filter(l => !L.includes(l) && within(l, x)); if (!inn.length && (rest.length || (from && n === a.p) || to < all.length)) return []; if (!rest.length) return [x]; const size = ls => ls.reduce((k, l) => k + l.text.length, 0); if (size(rest) > size(inn) * 3 && !inn.includes(L[0])) return []; const u = Math.min(...inn.map(l => l.y)), d = Math.max(...inn.map(l => l.end)); return [{ ...x, y0: rest.some(l => l.end < u + .004) ? Math.max(x.y0, u - .012) : x.y0, y1: rest.some(l => l.y > d - .004) ? Math.min(x.y1, d + .008) : x.y1 }]; }); if (left.length) { boxes = left; const seen = L.filter(l => boxes.some(x => within(l, x))); if (seen.length) L = seen; } }
      $('pages').querySelector('.wait')?.remove(); addPage(n, vp.height / vp.width, boxes); sizePages(); if (page === n) reveal(n);
    } else if (n === a.p && !page && !word && L[0] && from) $('desk').scrollTop = spot(n, 0, L[0].y) - 60;
    L.forEach((l, k) => l.words.forEach((w, j) => {
      const eol = j === l.words.length - 1, o = L[k + 1]; let stop = false;
      if (eol && o && /^\d{1,3}\.$/.test(o.words[0].t)) stop = true; // the next numbered question
      if (eol && o) {
        const step = (o.y - l.y) / l.lh, jump = step < 0 || step > 1.9 || Math.abs(o.size - l.size) > l.size * .13;
        // a sentence that carries on into the next column or page is not cut
        stop ||= jump && !(step < 0 || step > 4 ? /^\p{Ll}/u.test(o.words[0].t) : false);
      }
      words.push({ ...w, n, eol, stop });
    }));
    veil(n, all, kept, to);
  }
  W = words; notes.draw(); $('play').disabled = !W.length;
  if (!W.length) { $('status').textContent = 'There is no text to read on these pages.'; toast(book.noText ? 'This book is scanned pictures, so it can’t be read aloud.' : 'There is no text to read on these pages.', 4000); return; }
  idle(); if (word && W[word]) mark(word, true);
}
const idle = () => { const min = Math.max(1, Math.round(W.length / 165 / pref.get('rate', 1))); $('mins').textContent = min + ' min'; $('status').textContent = 'Press play, or click a word on the page.'; };

/* ---------- drawing pages ---------- */
/* A page is drawn as one or more pieces. Each holds a sheet the size of the whole page, shifted so its part shows, and everything on the page is placed on the sheet. */
function addPage(n, ratio, boxes) {
  views.set(n, { ratio, tiles: boxes.map((box, i) => {
    const sheet = make('div', { className: 'sheet' }), el = make('div', { className: 'pg' }, make('canvas'), sheet), t = { n, box, el, sheet, at: 0 }; if (!i) el.dataset.n = n; tiles.set(el, t); $('pages').append(el); watcher.observe(el); return t;
  }) });
}
const eachTile = f => views.forEach(x => x.tiles.forEach(f)), sheets = n => views.get(n)?.tiles.map(t => t.sheet) || [];
const tileAt = (n, x, y) => { const all = views.get(n)?.tiles || []; return all.find(({ box: b }) => x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1) || all.find(({ box: b }) => y >= b.y0 && y <= b.y1) || all[0]; };
const spot = (n, x, y) => { const t = tileAt(n, x, y); return t ? t.el.offsetTop + (y - t.box.y0) / (t.box.y1 - t.box.y0) * t.el.clientHeight : 0; };
const reveal = n => { const t = views.get(n)?.tiles[0]; if (t) $('desk').scrollTop = t.el.offsetTop - 54; };
function sizePages() {
  const box = getComputedStyle($('desk')), room = $('desk').clientWidth - parseFloat(box.paddingLeft) - parseFloat(box.paddingRight), w = Math.max(200, Math.min($('reader').classList.contains('wide') ? 1100 : 860, room) * zoom);
  views.forEach(({ ratio, tiles }) => tiles.forEach(({ el, sheet, box: b }) => {
    const full = w / (b.x1 - b.x0); el.style.width = w + 'px'; el.style.height = full * ratio * (b.y1 - b.y0) + 'px';
    Object.assign(sheet.style, { width: full + 'px', height: full * ratio + 'px', left: -b.x0 * full + 'px', top: -b.y0 * full * ratio + 'px' });
  }));
}
const tiles = new WeakMap(), watcher = new IntersectionObserver(es => { for (const e of es) { const t = tiles.get(e.target); if (!t) continue; t.near = e.isIntersecting; if (t.near) paint(t); else if (t.at) { t.task?.cancel(); t.el.querySelector('canvas').width = 0; t.at = 0; } } }, { root: $('desk'), rootMargin: '900px 0px' });
async function paint(t) {
  const d = doc, live = () => views.get(t.n)?.tiles.includes(t); if (!d || !live()) return;
  const p = await d.getPage(t.n).catch(() => null); if (!p || !live() || !t.near) return;
  const v = p.getViewport({ scale: 1 }), x = views.get(t.n), b = t.box; if (Math.abs(x.ratio - v.height / v.width) > .001) { x.ratio = v.height / v.width; sizePages(); }
  const part = b.x1 - b.x0, scale = Math.min(t.el.clientWidth * Math.min(3, devicePixelRatio || 1), 2600) / (v.width * part); if (Math.abs(t.at - scale) < .01) return;
  t.task?.cancel(); t.at = scale;
  const vp = p.getViewport({ scale, offsetX: -b.x0 * v.width * scale, offsetY: -b.y0 * v.height * scale }), c = make('canvas', { width: Math.floor(v.width * part * scale), height: Math.max(1, Math.floor(v.height * (b.y1 - b.y0) * scale)) });
  t.task = p.render({ canvasContext: c.getContext('2d'), viewport: vp });
  const mine = () => live() && t.at === scale;
  try { await t.task.promise; if (!mine()) return; t.el.querySelector('canvas').replaceWith(c); if ($('sharp').checked) await sharpen(p, c, mine, v.width * scale); } catch { if (t.at === scale) t.at = 0; }
}
/* the parts of a page that belong to the sections before and after are whitened, column by column */
function veil(n, L, kept, to) {
  if (kept.size >= L.length) return;
  const side = l => l.x1 < .53 ? 1 : l.x0 > .47 ? 2 : 0, two = [1, 2].every(s => L.filter(l => side(l) === s).length > 3);
  for (const c of two ? [1, 2] : [0]) {
    const mine = l => !two || !side(l) || side(l) === c, inn = L.filter(l => kept.has(l) && mine(l)), before = L.filter((l, i) => i < to && !kept.has(l) && mine(l)), after = L.slice(to).filter(mine);
    const add = (a, b) => { if (b - a > .006) for (const sh of sheets(n)) { const v = make('i', { className: 'veil' }); Object.assign(v.style, { left: c === 2 ? '50%' : 0, right: c === 1 ? '50%' : 0, top: a * 100 + '%', height: (b - a) * 100 + '%' }); sh.append(v); } };
    if (!inn.length) { if (before.length || after.length) add(0, 1); continue; }
    if (before.length) add(0, Math.min(...inn.map(l => l.y)) - .004); if (after.length) add(Math.max(...inn.map(l => l.end)) + .004, 1);
  }
}
const redraw = () => { const desk = $('desk'), f = desk.scrollTop / (desk.scrollHeight || 1); sizePages(); desk.scrollTop = f * desk.scrollHeight; eachTile(t => t.near && paint(t)); };
let sizeT, deskW = 0; new ResizeObserver(() => { clearTimeout(sizeT); sizeT = setTimeout(() => { const w = $('desk').clientWidth; if (views.size && w !== deskW) { deskW = w; redraw(); } }, 150); }).observe($('desk'));
const setZoom = z => { if (text) { const d = $('desk'), f = d.scrollTop / d.scrollHeight, t = Math.min(2, Math.max(.75, pref.get('type', 1) * (z / zoom))); pref.set('type', +t.toFixed(2)); setType(); d.scrollTop = f * d.scrollHeight; return; } zoom = Math.min(4, Math.max(.5, +z.toFixed(3))); pref.set('zoom', zoom); redraw(); };

/* ---------- the highlighted word ---------- */
const hl = make('div', { className: 'hl' }); let handled = 0, saveT;
for (const t of ['wheel', 'touchmove', 'pointerdown']) $('desk').addEventListener(t, () => handled = Date.now(), { passive: true });
function mark(i, jump) {
  const w = W[i]; if (!w || i === cur && !jump) return; cur = i;
  if (text) { if (!lay(i)) return; } else {
  const x = tileAt(w.n, w.x + w.w / 2, w.y + w.h / 2); if (!x) return; if (hl.parentNode !== x.sheet) x.sheet.append(hl);
  Object.assign(hl.style, { left: (w.x - .002) * 100 + '%', top: w.y * 100 + '%', width: (w.w + .004) * 100 + '%', height: w.h * 100 + '%' });
  }
  $('bar').style.width = (i + 1) / W.length * 100 + '%'; if (document.activeElement !== $('pageIn')) $('pageIn').value = w.n;
  const desk = $('desk'), r = hl.getBoundingClientRect(), d = desk.getBoundingClientRect();
  if ((jump || Date.now() - handled > 4000) && (r.top < d.top + d.height * .12 || r.bottom > d.top + d.height * .75)) desk.scrollBy({ top: r.top - d.top - d.height * .3, behavior: jump || matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' });
  if (desk.scrollWidth > desk.clientWidth + 4 && Date.now() - handled > 4000 && (r.left < d.left + 8 || r.right > d.right - 8)) desk.scrollLeft += r.left - d.left - d.width * .15;
  clearTimeout(saveT); const b = book, s = sec; saveT = setTimeout(() => { if (b.s === s) { b.w = i; save(b); } }, 1200);
}
function wordAt(cx, cy) {
  if (text) return text.at(cx, cy);
  const pg = document.elementsFromPoint(cx, cy).find(x => x.classList.contains('pg')); if (!pg) return -1;
  const { n, sheet, box: q0 } = tiles.get(pg), r = sheet.getBoundingClientRect(), fx = (cx - r.left) / r.width, fy = (cy - r.top) / r.height; let best = -1, d = .04;
  W.forEach((w, i) => { if (w.n !== n || w.x + w.w < q0.x0 || w.x > q0.x1 || w.y + w.h < q0.y0 || w.y > q0.y1) return; const q = Math.max(w.x - fx, fx - w.x - w.w, 0) + 2 * Math.max(w.y - fy, fy - w.y - w.h, 0); if (q < d) { d = q; best = i; } });
  return best;
}
$('pages').addEventListener('click', e => {
  if (notes.on || e.target.closest('.pin') || String(getSelection())) return;
  if (text) { const a = e.target.closest('a[data-to]'); if (a) return void follow(a); if (e.target.closest('a')) return; if (e.target.matches('img.pic')) return enlarge(e.target); }
  const best = wordAt(e.clientX, e.clientY);
  if (best < 0) return; clearTimeout(tapT); tapT = setTimeout(() => pick(best), matchMedia('(pointer:coarse)').matches ? 280 : 0);
});
let tapT; const pick = best => {
  if (playing) play(best); else { mark(best); $('status').textContent = 'Press play to start from here.'; }
};

/* ---------- playing ---------- */
const browser = new BrowserVoice(); let claude = null, asked = !window.claude?.use, nope = '', talking = '', playing = false;
const engine = () => $('voice').value.startsWith('claude:') ? claude : browser;
function halt() { if (playing) { playing = false; face(); } claude?.stop(); browser.stop(); }
function face() { $('playShape').setAttribute('d', playing ? 'M6 4h4.5v16H6zM13.5 4H18v16h-4.5z' : 'M7 4l14 8-14 8z'); $('play').setAttribute('aria-label', playing ? 'Pause' : 'Play'); }
function play(from) {
  if (!W.length || !engine()) return; halt();
  const all = sentences(W), k0 = all.findIndex(([, b]) => b >= from), v = visit; if (k0 < 0) return;
  playing = true; handled = 0; face(); $('status').textContent = 'Reading aloud';
  engine().start({
    voice: $('voice').value, rate: +$('rate').value,
    next: k => { const s = all[k0 + k]; return s ? script(W, k ? s[0] : from, s[1]) : null; },
    word: i => { if (playing && v === visit) mark(i); },
    fail: m => { playing = false; face(); $('status').textContent = 'Paused'; toast(m); },
    done: async () => {
      playing = false; face();
      if ($('auto').checked && book?.sections[sec + 1]) { jump(1); await new Promise(r => setTimeout(r, 0)); await ready; if (W.length && $('auto').checked && !playing) play(0); else if (!W.length && $('auto').checked) $('status').textContent = 'This section has no text. Go to the next one to keep reading.'; }
      else { book.w = 0; save(book); cur = -1; $('status').textContent = 'End of the section'; }
    },
  });
}
const toggle = () => { if (playing) { halt(); $('status').textContent = 'Paused'; } else play(Math.max(0, cur)); };
function hop(d) {
  if (!W.length) return; const all = sentences(W), i = Math.max(0, cur); let k = all.findIndex(([, b]) => b >= i);
  k = d < 0 && i - all[k][0] > 3 ? k : k + d; const t = all[Math.min(all.length - 1, Math.max(0, k))][0]; if (playing) play(t); else mark(t, true);
}
const showPage = async (p, x = 0, y = 0, r) => {
  if (doc?.kind) return goPlace({ f: r.f, c: r.a, n: r.n });
  if (!views.has(p)) { let i = 0; book.sections.forEach((s, k) => { if (s.p <= p) i = k; }); halt(); history.replaceState(null, '', `#${book.id}-${i}`); show(i, 0, p); await ready; }
  handled = Date.now(); setTimeout(() => { reveal(p); if (y) $('desk').scrollTop = spot(p, x, y) - 120; }, 60);
};
const notes = notesTool({ $, make, pref, toast, wordAt, prose: () => text, words: () => W, book: () => book, sheets, save: () => save(book), jumpTo: showPage });
const jump = d => { const i = sec + d; if (book?.sections[i]) go(book, i); };

/* ---------- voices ---------- */
const NICE = /natural|online|premium|enhanced|neural|siri/i;
function fillVoices() {
  const vs = window.speechSynthesis?.getVoices() || [], en = vs.filter(v => /^en/i.test(v.lang)), nice = en.filter(v => NICE.test(v.name)), plain = en.filter(v => !NICE.test(v.name)), other = vs.filter(v => !/^en/i.test(v.lang));
  const group = (label, list) => list.length ? [make('optgroup', { label }, ...list.map(([value, textContent]) => make('option', { value, textContent })))] : [];
  const row = v => [v.voiceURI, v.name.replace(/^(?:Microsoft|Google) /, '').replace(/ Online \(Natural\)| - English.*$/g, '') + ' (' + v.lang + ')'];
  $('voice').replaceChildren(...group('Claude voices', claude ? ['buttery', 'airy', 'glassy', 'rounded'].map(n => ['claude:' + n, 'Claude, ' + n]) : []), ...group('Natural voices', nice.map(row)), ...group(nice.length || claude ? 'Basic voices' : 'Voices', plain.map(row)), ...group('Other languages', other.map(row)));
  if (!$('voice').options.length) $('voice').append(make('option', { value: '', textContent: asked ? 'Browser voice' : 'Finding voices…' }));
  const has = v => v && [...$('voice').options].some(o => o.value === v), want = pref.get('voice', '');
  $('voice').value = has(want) ? want : claude ? 'claude:buttery' : (nice.find(v => /en-US/i.test(v.lang)) || nice[0] || plain.find(v => v.default) || plain[0])?.voiceURI ?? $('voice').options[0].value;
  $('voice2').replaceChildren(...[...$('voice').children].map(x => x.cloneNode(true))); $('voice2').value = $('voice').value;
  const inside = !!window.claude?.use; $('inClaude').hidden = inside;
  $('voiceNote').textContent = talking || (claude ? 'Claude voices are ready.' : inside ? asked ? 'Claude did not offer its voices to this page. Reload to ask again.' + (nope ? ` (${nope})` : '') : 'Asking Claude for its voices. This can take a minute.' : 'Claude voices only work in the copy of Lectern inside Claude.' + (nice.length ? '' : ' For natural voices here, use Microsoft Edge.'));
  $('where').textContent = cloud.files ? 'Your books, place and notes are saved to your Claude account and open on your other devices. Keep your own copies of the PDFs too.' : 'Your PDFs stay in this browser and are not uploaded. Clearing this site’s data removes them, so keep your own copies.';
}
fillVoices(); window.speechSynthesis?.addEventListener?.('voiceschanged', () => { if (!playing) fillVoices(); });
if (!asked) Promise.resolve(window.claude.use('tts')).catch(e => { nope = e?.code || e?.message || 'error'; return null; }).then(t => { asked = true; if (t) try { claude = new ClaudeVoice(t); } catch (e) { nope = e.message; } if (!playing) fillVoices(); });
$('voice').onchange = e => { const was = playing, at = Math.max(0, cur); halt(); $('voice2').value = e.target.value; pref.set('voice', e.target.value); if (was) play(at); };
$('voice2').onchange = e => { $('voice').value = e.target.value; $('voice').onchange(e); };
$('hear').onclick = $('hear2').onclick = () => {
  halt(); talking = 'Speaking now…'; fillVoices(); $('status').textContent = 'Trying the voice';
  const S = 'This is how your textbook will sound.'.split(' ').map(t => ({ t })); const end = (m = 'That was the voice you picked.') => { talking = m; fillVoices(); talking = ''; if (W.length) idle(); else $('status').textContent = ''; };
  engine()?.start({ voice: $('voice').value, rate: +$('rate').value, next: k => k ? null : script(S, 0, S.length - 1), word() { }, done: () => end(), fail: m => { end(m || 'It stopped.'); toast(m); } });
};
for (const r of [.75, .9, 1, 1.1, 1.25, 1.5, 1.75, 2]) $('rate').append(make('option', { value: r, textContent: r + '×' }));
$('rate').value = pref.get('rate', 1); $('rate').onchange = e => { pref.set('rate', +e.target.value); if (+e.target.value > 1.5 && engine() === claude) toast('Claude voices go up to 1.5×.'); if (playing) play(cur); else if (W.length) idle(); };
$('auto').checked = pref.get('auto', true); $('auto').onchange = e => pref.set('auto', e.target.checked);

/* ---------- buttons and keys ---------- */
$('play').onclick = toggle; $('back').onclick = () => hop(-1); $('fwd').onclick = () => hop(1);
for (const [id, d] of [['secPrev', -1], ['prev2', -1], ['secNext', 1], ['next2', 1]]) $(id).onclick = () => jump(d);
$('zIn').onclick = () => setZoom(zoom * 1.15); $('zOut').onclick = () => setZoom(zoom / 1.15);
const tone = t => { t = { warm: 'sepia', dark: 'night' }[t] || t; document.documentElement.dataset.tone = t; $('tone').value = t; }; tone(pref.get('tone', '')); $('tone').onchange = e => { tone(e.target.value); pref.set('tone', e.target.value); };
/* phone: a sheet for everything that is not needed while reading, and bars that step aside */
for (const [id, go] of [['mTools', 'mark'], ['mNotes', 'notesBtn'], ['mEye', 'eye'], ['mPrev', 'secPrev'], ['mNext', 'secNext']]) $(id).onclick = () => { options(false); $(go).click(); };
$('markDone').onclick = () => notes.toggle();
$('flow').value = pref.get('flow', innerWidth <= 600 ? 'columns' : 'page'); $('flow').onchange = e => { pref.set('flow', e.target.value); if (book && doc) { const at = Math.max(0, cur); halt(); show(sec, at); } };
{ let last = 0; $('desk').addEventListener('scroll', () => { const y = $('desk').scrollTop, d = y - last; if (Math.abs(d) < 10) return; $('reader').classList.toggle('calm', d > 0 && y > 80); last = y; }, { passive: true }); }
/* two fingers zoom, two taps zoom in and back out */
{
  const desk = $('desk'), pages = $('pages'); let g = null; const gap = t => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  const zoomAt = (z, cx, cy) => { const r = desk.getBoundingClientRect(), x = cx - r.left, y = cy - r.top, was = zoom, fx = desk.scrollLeft + x, fy = desk.scrollTop + y; setZoom(z); const k = zoom / was; desk.scrollLeft = fx * k - x; desk.scrollTop = fy * k - y; };
  desk.addEventListener('touchstart', e => { if (e.touches.length !== 2 || notes.on) return; const [a, b] = e.touches, r = pages.getBoundingClientRect(); g = { d: gap(e.touches), k: 1, cx: (a.clientX + b.clientX) / 2, cy: (a.clientY + b.clientY) / 2 }; pages.style.transformOrigin = `${g.cx - r.left}px ${g.cy - r.top}px`; }, { passive: true });
  desk.addEventListener('touchmove', e => { if (!g || e.touches.length !== 2) return; e.preventDefault(); if (text) { g.k = gap(e.touches) / g.d; return; } g.k = Math.min(4 / zoom, Math.max(1 / zoom, gap(e.touches) / g.d)); pages.style.transform = `scale(${g.k})`; }, { passive: false });
  const end = () => { if (!g) return; const { k, cx, cy } = g; g = null; pages.style.transform = ''; if (text) { if (Math.abs(k - 1) > .06) setZoom(zoom * k); return; } if (Math.abs(k - 1) > .04) zoomAt(zoom * k < 1.08 ? 1 : zoom * k, cx, cy); };
  desk.addEventListener('touchend', end); desk.addEventListener('touchcancel', end); addEventListener('gesturestart', e => { if (book) e.preventDefault(); });
  let tapped = 0, down = null; desk.addEventListener('pointerdown', e => { down = e.isPrimary ? [e.clientX, e.clientY] : null; }); // a second finger is a pinch, not a tap
  desk.addEventListener('pointerup', e => { if (e.pointerType !== 'touch' || !down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 12 || notes.on || !e.target.closest('.pg')) return; const now = Date.now(); if (now - tapped < 300) { tapped = 0; clearTimeout(tapT); zoomAt(zoom > 1.05 ? 1 : 2, e.clientX, e.clientY); } else tapped = now; });
}
const small = () => matchMedia('(max-width:900px)').matches; $('reader').classList.toggle('wide', pref.get('wide', false));
function tocState() { const open = small() ? $('reader').classList.contains('show') : !$('reader').classList.contains('wide'); $('tocBtn').setAttribute('aria-expanded', open); $('tocWord').textContent = open ? 'Hide sections' : 'Sections'; $('shade').hidden = !(small() && (open || !$('opts').hidden)); if (small() && open) document.querySelector('#toc a.on')?.scrollIntoView({ block: 'center' }); } tocState();
const options = open => { $('opts').hidden = !open; $('shade').hidden = !(small() && (open || $('reader').classList.contains('show'))); $('more').setAttribute('aria-expanded', open); };
$('more').onclick = () => options($('opts').hidden);
addEventListener('pointerdown', e => { if (e.target.id === 'shade' || !e.target.closest('.player,#shade')) options(false); if (!e.target.closest('#toc,#tocBtn,#toc2') && $('reader').classList.contains('show')) { $('reader').classList.remove('show'); tocState(); } });
$('tocBtn').onclick = () => { if (small()) $('reader').classList.toggle('show'); else pref.set('wide', $('reader').classList.toggle('wide')); tocState(); };
$('toc2').onclick = () => { options(false); $('tocBtn').click(); };
$('filter').oninput = drawToc;
$('peekX').onclick = () => $('peek').hidden = true; $('peekBody').onclick = e => { const a = e.target.closest('a[data-to]'); if (a) follow(a); else if (e.target.matches('img')) enlarge(e.target); };
$('lens').onclick = e => { if (e.target.id === 'lensPic') $('lensPic').classList.toggle('big'); else $('lens').hidden = true; };
/* pictures of equations are black on white, so they are turned over on a dark page */
const dark = () => document.documentElement.classList.toggle('dk', (getComputedStyle(document.body).backgroundColor.match(/\d+/g) || [255]).slice(0, 3).reduce((a, b) => a + +b, 0) < 380);
dark(); matchMedia('(prefers-color-scheme:dark)').addEventListener('change', dark); new MutationObserver(dark).observe(document.documentElement, { attributes: true, attributeFilter: ['data-tone', 'data-theme'] });
$('pageIn').onchange = e => {
  if (doc?.kind) { const m = book.marks.find(m => m[0].toLowerCase() === e.target.value.trim().toLowerCase()); if (m) { e.target.blur(); goPlace({ f: m[1], c: m[2], n: m[0] }); } else { toast('This book has no page with that number.', 3000); e.target.value = W[cur]?.n || book.sections[sec].p; } return; }
  const p = parseInt(e.target.value, 10); if (!book || !doc || !(p >= 1 && p <= doc.numPages)) { e.target.value = W[cur]?.n || book?.sections[sec].p; return; }
  e.target.blur(); if (views.has(p)) { handled = Date.now(); reveal(p); return; }
  let i = 0; book.sections.forEach((s, k) => { if (s.p <= p) i = k; }); halt(); history.replaceState(null, '', `#${book.id}-${i}`); show(i, 0, p);
};
const tick = (id, key, d, f) => { $(id).checked = pref.get(key, d); f($(id).checked); $(id).onchange = e => { pref.set(key, e.target.checked); f(e.target.checked); }; };
tick('fade', 'fade', true, v => document.body.classList.toggle('nofade', !v)); tick('sharp', 'sharp', true, () => eachTile(t => { t.at = 0; if (t.near) paint(t); }));
$('add').onclick = $('add2').onclick = () => $('file').click(); $('file').onchange = e => { addFiles([...e.target.files]); e.target.value = ''; };
addEventListener('dragover', e => { if (e.dataTransfer?.types.includes('Files')) { e.preventDefault(); document.body.classList.add('drag'); } });
addEventListener('dragleave', e => { if (!e.relatedTarget) document.body.classList.remove('drag'); });
addEventListener('drop', e => { e.preventDefault(); document.body.classList.remove('drag'); if (e.dataTransfer?.files.length) { if (book) location.hash = '#library'; addFiles([...e.dataTransfer.files]); } });
addEventListener('keydown', e => {
  if (book && e.key === 'Escape') { if (!$('lens').hidden) { $('lens').hidden = true; return; } if (!$('peek').hidden) { $('peek').hidden = true; return; } options(false); notes.escape(); return; }
  if (!book || e.ctrlKey || e.metaKey || e.altKey || /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
  const f = { ' ': e.target.tagName === 'BUTTON' ? null : toggle, ArrowLeft: () => hop(-1), ArrowRight: () => hop(1), '[': () => jump(-1), ']': () => jump(1), h: notes.toggle, H: notes.toggle, s: notes.eye, S: notes.eye }[e.key]; if (f) { e.preventDefault(); f(); }
});
addEventListener('pagehide', halt); addEventListener('hashchange', route);

books = await shelf.list(); route();
/* books added before Lectern looked for exercises are searched now, by themselves */
async function catchUp() {
  for (const b of [...books]) {
    if (b.v >= 2 || b.away || b.kind === 'epub') continue; let d;
    try {
      const f = await shelf.file(b.id); if (!f) continue; d = await openPdf(f); const was = b.sections[b.s];
      const found = b.noText ? b.sections : await addQuestionSections(d, b.sections, pdfjs.Util, () => { });
      if (book === b) return void addEventListener('hashchange', () => setTimeout(catchUp, 500), { once: true }); // not while it is being read
      b.sections = found; b.s = Math.max(0, found.findIndex(s => s.t === was?.t && s.p === was?.p)); b.v = 2; await save(b); if (!book) drawLibrary();
    } catch { } finally { d?.destroy(); }
  }
}
cloud.start(() => books, () => { if (!book && !document.querySelector('#rename')) drawLibrary(); if (!playing) fillVoices(); }).catch(() => { });
catchUp();
/* on GitHub Pages Lectern can live on the Home Screen and open without a connection */
if (window.claude?.use) document.body.classList.add('inclaude');
else {
  if (location.protocol === 'https:') navigator.serviceWorker?.register('sw.js').catch(() => { });
  const iphone = /iPhone|iPad|iPod/.test(navigator.userAgent) || navigator.maxTouchPoints > 1 && /Mac/.test(navigator.platform), app = navigator.standalone || matchMedia('(display-mode:standalone)').matches;
  $('install').hidden = !iphone || app || pref.get('noinstall', false); $('installX').onclick = () => { pref.set('noinstall', true); $('install').hidden = true; };
}
