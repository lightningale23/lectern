/* Cuts a big PDF into smaller PDFs, because one stored file can be 32 MB at most. In: {file, from}. Out: {part:{from,to,bytes}} and it waits for a reply after each; {done}. */
importScripts('../lib/pdf-lib.js');
const MAX = 30 * 1048576; let next;
onmessage = async ({ data }) => {
  if (!data.file) return next?.();
  try {
    const { PDFDocument, PDFName } = PDFLib, src = await PDFDocument.load(await data.file.arrayBuffer(), { ignoreEncryption: true, updateMetadata: false, parseSpeed: 1500 });
    for (const p of src.getPages()) for (const k of ['Annots', 'B', 'StructParents']) p.node.delete(PDFName.of(k)); // links would pull other pages in with them
    const total = src.getPageCount(); let at = data.from, step = Math.max(1, Math.floor(total * MAX * .75 / data.file.size));
    while (at <= total) {
      const n = Math.min(step, total - at + 1), out = await PDFDocument.create();
      (await out.copyPages(src, Array.from({ length: n }, (_, i) => at - 1 + i))).forEach(p => out.addPage(p));
      const bytes = await out.save();
      if (bytes.length > MAX) { if (n === 1) throw new Error('Page ' + at + ' is too big to store.'); step = Math.max(1, Math.floor(n * MAX * .8 / bytes.length)); continue; }
      const go = new Promise(ok => next = ok); postMessage({ part: { from: at, to: at + n - 1, bytes } }, [bytes.buffer]); await go; at += n;
    }
    postMessage({ done: true });
  } catch (e) { postMessage({ error: String(e?.message || e) }); }
};
