/* Keeps books the same on every device. Works only in the copy of Lectern inside Claude, which has somewhere to store them. */
import { mergeNotes } from './notes.js';
import { shelf } from './shelf.js';
const use = async n => { try { return await window.claude.use(n); } catch { return null; } };
const plain = o => JSON.parse(JSON.stringify(o)), MB = 1048576;
export const keyOf = b => `b${b.size}x${b.pages}`;
export const cloud = {
  db: null, col: '', files: null, ready: false, busy: null, room: null, timers: {}, chain: Promise.resolve(),
  async start(books, changed) {
    if (!window.claude?.use) return; this.changed = changed; this.books = books;
    const [db, user, files] = await Promise.all([use('db'), use('user'), use('assets')]), id = db && await user?.id().catch(() => null);
    if (!id) return; this.db = db; this.col = 'data/users/' + id; this.files = files;
    await this.pull(); this.db.collection(this.col).onSnapshot(s => { if (this.ready && !s.metadata?.hasPendingWrites && !s.metadata?.fromCache) this.take(s); }, () => { });
    this.upload();
  },
  async pull() {
    const s = await Promise.race([this.db.collection(this.col).get(), new Promise((_, no) => setTimeout(() => no(new Error('slow')), 15000))]).catch(() => null);
    if (!s || s.metadata?.fromCache) return; // never write over what could not be read
    this.take(s); this.ready = true; const have = new Set(s.docs.map(d => d.id)); this.changed();
    for (const b of this.books()) if (!have.has(keyOf(b))) this.push(b, 0);
  },
  take(s) {
    let news = false;
    for (const d of s.docs) {
      const r = plain(d.data()); if (!r.title || !Array.isArray(r.sections)) continue;
      const b = this.books().find(x => keyOf(x) === d.id);
      if (r.removed) { if (b && b.away) { this.books().splice(this.books().indexOf(b), 1); news = true; } continue; }
      if (!b) { this.books().push({ ...r, id: 'c' + d.id, away: true }); news = true; continue; }
      if (JSON.stringify([r.parts, r.title]) !== JSON.stringify([b.parts, b.title]) && !(b.parts && !r.parts)) { b.parts = r.parts; if ((r.named || 0) >= (b.named || 0)) b.title = r.title; news = true; }
      if ((r.v || 1) > (b.v || 1) && !location.hash.startsWith('#' + b.id + '-')) { // another device has found the exercises since
        const t = b.sections[b.s]; b.sections = r.sections; b.v = r.v; b.s = Math.max(0, r.sections.findIndex(x => x.t === t?.t && x.p === t?.p)); news = true;
      }
      if ((r.opened || 0) > (b.opened || 0)) { const t = r.sections[r.s], i = b.sections.findIndex(x => x.t === t?.t && x.p === t?.p); if (i >= 0) { b.s = i; b.w = r.w; b.opened = r.opened; news = true; } }
      const notes = mergeNotes(b.notes, r.notes); if (JSON.stringify(notes) !== JSON.stringify(b.notes || [])) { b.notes = notes; news = true; }
      if (news && !b.away) shelf.save(b);
    }
    if (news) this.changed();
  },
  push(b, wait = 2500) {
    if (!this.db || !this.ready) return; const k = keyOf(b); clearTimeout(this.timers[k]);
    this.timers[k] = setTimeout(() => this.chain = this.chain.then(() => { const { id, away, marks, ...r } = b; return this.db.doc(this.col + '/' + k).set(plain(r)); }).catch(() => { }), wait);
  },
  async drop(b) {
    if (!this.db) return; clearTimeout(this.timers[keyOf(b)]);
    for (const p of b.parts || []) this.files?.delete(p.id).catch(() => { });
    await this.db.doc(this.col + '/' + keyOf(b)).delete().catch(() => { });
  },
  state(b) {
    if (!this.db) return ''; if (this.busy?.b === b) return this.busy.say; if (b.away) return b.parts ? 'From another device' : `Add its ${b.kind === 'epub' ? 'EPUB' : 'PDF'} on this device`; if (b.kind === 'epub') return 'Place and notes sync';
    return b.parts ? 'Synced' : b.stay ? 'PDF on this device only' : b.tooBig ? 'No room to sync the PDF' : this.files ? 'PDF waiting to sync' : 'Place and notes sync';
  },
  /* sends PDFs one at a time; pieces already sent are remembered, so it carries on after a reload */
  async upload() {
    if (!this.files || !this.ready || this.busy) return;
    const b = this.books().find(x => !x.away && x.kind !== 'epub' && !x.parts && !x.stay && !x.tooBig && !x.failed); if (!b) return;
    this.busy = { b, say: 'Syncing the PDF' }; this.changed(); let worker;
    try {
      const file = await shelf.file(b.id), sent = b.sent || []; if (!file) throw new Error('missing');
      const { usage } = await this.files.list(); this.room = usage.maxBytes - usage.bytes;
      if (this.room < file.size - sent.reduce((a, p) => a + p.size, 0)) { b.tooBig = true; return; }
      const send = async (data, from, to) => {
        for (let t = 0; ; t++) try { const a = await this.files.upload(new Blob([data], { type: 'application/pdf' })); if (b.stay) { this.files.delete(a.id).catch(() => { }); throw new Error('stopped'); } sent.push({ id: a.id, from, to, size: data.size ?? data.length }); b.sent = sent; await shelf.save(b); return; }
          catch (e) { if (!/rate_limited|store_unavailable/.test(e?.code) || t > 2) throw e; await new Promise(r => setTimeout(r, 60000)); }
      };
      if (file.size < 30 * MB) await send(file, 1, b.pages);
      else await new Promise((ok, no) => {
        worker = new Worker(new URL('split.js', import.meta.url)); worker.onerror = () => no(new Error('split'));
        worker.onmessage = async ({ data }) => { if (data.error) return no(new Error(data.error)); if (data.done) return ok(); try { await send(data.part.bytes, data.part.from, data.part.to); this.busy.say = `Syncing the PDF, ${Math.round(data.part.to / b.pages * 100)}%`; this.changed(); worker.postMessage({}); } catch (e) { no(e); } };
        worker.postMessage({ file, from: sent.length ? sent[sent.length - 1].to + 1 : 1 });
      });
      b.parts = sent; delete b.sent; await shelf.save(b); this.push(b, 0);
    } catch (e) { b.failed = true; } // tried again the next time Lectern opens
    finally { worker?.terminate(); this.busy = null; this.changed(); setTimeout(() => this.upload(), 500); }
  },
  /* the stored pieces read as one document, each fetched when its pages are first needed */
  open(b, openPdf) {
    const parts = b.parts.map(p => ({ ...p, doc: null }));
    const get = p => p.doc ||= (async () => {
      let f = await shelf.piece(p.id); if (!f) { const r = await fetch('/_blob/' + p.id); if (!r.ok) throw new Error('Those pages could not be downloaded.'); f = await r.blob(); shelf.keepPiece(p.id, f); }
      return openPdf(f);
    })().catch(e => { p.doc = null; throw e; });
    return { numPages: b.pages, getPage: async n => { const p = parts.find(x => n >= x.from && n <= x.to); return (await get(p)).getPage(n - p.from + 1); }, destroy() { parts.forEach(p => p.doc?.then(d => d.destroy()).catch(() => { })); } };
  },
};
