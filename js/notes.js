/* Highlights and notes. Each keeps its place on the page itself, so finding the sections again never moves it. */
const TINTS = { yellow: '#ffe066', green: '#a6e9a0', blue: '#a8d8ff', pink: '#ffb8d6' };
export function notesTool({ $, make, words, sheets, book, save, wordAt, jumpTo, toast, pref }) {
  let on = false, drag = null, open = null, tint = pref.get('tint', 'yellow');
  const live = () => (book()?.notes || []).filter(x => !x.gone);
  const boxes = (a, b) => {
    const W = words(), out = []; let r = null;
    for (let i = Math.min(a, b); i <= Math.max(a, b); i++) {
      const w = W[i], right = w.x + w.w;
      if (r && r.n === w.n && Math.abs(r.y - w.y) < w.h * .5 && w.x > r.x) { r.w = Math.max(r.w, right - r.x); r.h = Math.max(r.h, w.y + w.h - r.y); } else out.push(r = { n: w.n, x: w.x, y: w.y, w: w.w, h: w.h });
    }
    return out;
  };
  const f4 = v => +v.toFixed(4);
  function draw(extra) {
    document.querySelectorAll('.pg .ink').forEach(e => e.remove());
    for (const it of [...live(), ...extra ? [extra] : []]) it.r.forEach((r, k) => {
      for (const el of sheets(r.n)) {
      const d = make('i', { className: 'ink' }); Object.assign(d.style, { left: r.x * 100 - .2 + '%', top: r.y * 100 + '%', width: r.w * 100 + .4 + '%', height: r.h * 100 + '%', background: TINTS[it.c] || TINTS.yellow }); el.append(d);
      if (it.note && k === it.r.length - 1) { const b = make('button', { className: 'ink pin', type: 'button', textContent: '✎', title: it.note, onclick: e => { e.stopPropagation(); edit(it, e.clientX, e.clientY); } }); b.style.left = (r.x + r.w) * 100 + '%'; b.style.top = r.y * 100 + '%'; el.append(b); }
      }
    });
  }
  const keep = it => { it.at = Date.now(); save(); draw(); if (!$('notes').hidden) list(); };
  function edit(it, x, y) {
    close(); open = it; const box = $('note'), txt = make('textarea', { value: it.note || '', placeholder: 'Add a note', id: 'noteText' }); txt.setAttribute('aria-label', 'Note');
    box.replaceChildren(make('q', { textContent: it.t }), make('div', { className: 'tints' }, ...Object.entries(TINTS).map(([c, v]) => { const b = make('button', { type: 'button', title: c, onclick: () => { it.c = tint = c; pref.set('tint', c); keep(it); box.querySelectorAll('.tints button').forEach(e => e.classList.toggle('on', e === b)); } }); b.style.background = v; b.className = it.c === c ? 'on' : ''; b.setAttribute('aria-label', c); return b; })),
      txt, make('div', { className: 'row' }, make('button', { className: 'btn bare', type: 'button', textContent: 'Delete', onclick: () => { it.gone = 1; it.t = it.note = ''; it.r = []; open = null; box.hidden = true; keep(it); } }), make('button', { className: 'btn solid', type: 'button', textContent: 'Done', onclick: close })));
    box.hidden = false; box.style.left = Math.max(8, Math.min(innerWidth - box.offsetWidth - 8, x - box.offsetWidth / 2)) + 'px'; box.style.top = (y + 18 + box.offsetHeight < innerHeight ? y + 18 : Math.max(8, y - box.offsetHeight - 18)) + 'px';
  }
  function close() { if (!open) return; const it = open, v = $('noteText')?.value.trim() ?? ''; open = null; $('note').hidden = true; if (v !== (it.note || '')) { it.note = v; keep(it); } }
  function list() {
    const all = live().sort((a, b) => a.r[0].n - b.r[0].n || a.r[0].y - b.r[0].y);
    $('notesList').replaceChildren(...all.length ? all.map(it => { const b = make('button', { type: 'button', onclick: () => jumpTo(it.r[0].n, it.r[0].x, it.r[0].y) }, make('small', { textContent: 'Page ' + it.r[0].n }), make('q', { textContent: it.t }), ...it.note ? [make('span', { textContent: it.note })] : []); b.style.borderColor = TINTS[it.c]; return b; }) : [make('p', { textContent: 'Nothing highlighted yet. Turn on Highlight and drag across some words.' })]);
  }
  const set = v => { on = v; document.body.classList.toggle('marking', on); $('mark').setAttribute('aria-pressed', on); $('markDone').hidden = !on; if (on) { show(true); toast(matchMedia('(pointer:coarse)').matches ? 'Slide a finger sideways across words to highlight them.' : 'Drag across words to highlight them. Click the pencil or press H to stop.', 4000); } };
  const show = v => { document.body.classList.toggle('noink', !v); $('eye').setAttribute('aria-pressed', !v); $('eye').title = $('eye').ariaLabel = v ? 'Hide highlights (S)' : 'Show highlights (S)'; pref.set('ink', v); };
  show(pref.get('ink', true));
  const box = $('pages');
  box.addEventListener('pointerdown', e => { if (!on || e.button || e.target.closest('.pin')) return; const i = wordAt(e.clientX, e.clientY); if (i < 0) return; e.preventDefault(); box.setPointerCapture(e.pointerId); drag = { a: i, b: i }; draw({ r: boxes(i, i), c: tint }); });
  box.addEventListener('pointermove', e => { if (!drag) return; const i = wordAt(e.clientX, e.clientY); if (i >= 0 && i !== drag.b) { drag.b = i; draw({ r: boxes(drag.a, i), c: tint }); } });
  box.addEventListener('pointerup', e => {
    if (!drag) return; const { a, b } = drag, w = words()[a]; drag = null;
    const hit = a === b && live().find(it => it.r.some(r => r.n === w.n && w.x + w.w / 2 > r.x && w.x < r.x + r.w && w.y + w.h / 2 > r.y && w.y + w.h / 2 < r.y + r.h));
    if (hit) { draw(); return edit(hit, e.clientX, e.clientY); }
    const it = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 5), c: tint, note: '', t: words().slice(Math.min(a, b), Math.max(a, b) + 1).map(x => x.t).join(' ').slice(0, 300), r: boxes(a, b).map(r => ({ n: r.n, x: f4(r.x), y: f4(r.y), w: f4(r.w), h: f4(r.h) })) };
    (book().notes ||= []).push(it); keep(it); edit(it, e.clientX, e.clientY);
  });
  box.addEventListener('pointercancel', () => { drag = null; draw(); });
  addEventListener('pointerdown', e => { if (open && !e.target.closest('#note')) close(); }, true);
  $('mark').onclick = () => set(!on); $('eye').onclick = () => show(document.body.classList.contains('noink'));
  $('notesBtn').onclick = () => { $('notes').hidden = !$('notes').hidden; if (!$('notes').hidden) list(); }; $('notesX').onclick = () => $('notes').hidden = true;
  return { draw, get on() { return on; }, toggle: () => set(!on), eye: () => $('eye').click(), leave() { close(); if (on) set(false); $('notes').hidden = true; }, escape() { if (open) close(); else if (!$('notes').hidden) $('notes').hidden = true; else if (on) set(false); } };
}
export const mergeNotes = (a = [], b = []) => { const m = new Map(); for (const x of [...a, ...b]) if (!m.has(x.id) || (x.at || 0) > (m.get(x.id).at || 0)) m.set(x.id, x); return [...m.values()]; };
