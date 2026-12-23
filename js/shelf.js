/* Books live in this browser only (IndexedDB): the PDF itself, its sections and the reading place. */
let db, memory = null;
const open = () => db ||= new Promise((ok, no) => {
  const r = indexedDB.open('lectern', 1);
  r.onupgradeneeded = () => { r.result.createObjectStore('books', { keyPath: 'id' }); r.result.createObjectStore('files'); };
  r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
});
const run = async (stores, mode, f) => {
  const d = await open();
  return new Promise((ok, no) => { const t = d.transaction(stores, mode), r = f(t); t.oncomplete = () => ok(r?.result); t.onerror = t.onabort = () => no(t.error || new Error('Storage failed')); });
};
export const shelf = {
  get temporary() { return !!memory; },
  async list() {
    if (memory) return [...memory.books.values()];
    try { return await run(['books'], 'readonly', t => t.objectStore('books').getAll()); }
    catch { memory = { books: new Map(), files: new Map() }; return []; }
  },
  async add(book, file) {
    if (memory) { memory.books.set(book.id, book); memory.files.set(book.id, file); return; }
    navigator.storage?.persist?.().catch(() => { });
    try { await run(['books', 'files'], 'readwrite', t => { t.objectStore('files').put(file, book.id); t.objectStore('books').put(book); }); }
    catch (e) { throw new Error(/quota/i.test(e?.name + e?.message) ? 'This browser has no room left for that PDF. Remove a book or free up disk space.' : 'This browser could not save that PDF.'); }
  },
  save(book) { return memory ? Promise.resolve() : run(['books'], 'readwrite', t => t.objectStore('books').put(book)).catch(() => { }); },
  file(id) { return memory ? Promise.resolve(memory.files.get(id)) : run(['files'], 'readonly', t => t.objectStore('files').get(id)); },
  piece(id) { return memory ? Promise.resolve(null) : run(['files'], 'readonly', t => t.objectStore('files').get('piece:' + id)).catch(() => null); },
  keepPiece(id, f) { if (!memory) run(['files'], 'readwrite', t => t.objectStore('files').put(f, 'piece:' + id)).catch(() => { }); },
  async remove(id) { if (memory) { memory.books.delete(id); memory.files.delete(id); return; } await run(['books', 'files'], 'readwrite', t => { t.objectStore('files').delete(id); t.objectStore('books').delete(id); }); },
};
