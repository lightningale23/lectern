/* Opens EPUB books. An EPUB is a zip of web pages; its pages are rebuilt here from a short list of safe elements, never shown as they are. */
import { exerciseKind } from './text.js';

/* ---- zip: only the parts that are asked for are read */
async function unzip(file) {
  const tail = await file.slice(Math.max(0, file.size - 66000)).arrayBuffer(), v = new DataView(tail); let e = tail.byteLength - 22;
  while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--; if (e < 0) throw new Error('This file could not be opened as an EPUB.');
  const n = v.getUint16(e + 10, true), size = v.getUint32(e + 12, true), at = v.getUint32(e + 16, true), d = new DataView(await file.slice(at, at + size).arrayBuffer()), names = new Map(), text = new TextDecoder();
  for (let i = 0, p = 0; i < n && d.getUint32(p, true) === 0x02014b50; i++) {
    const l = d.getUint16(p + 28, true), x = d.getUint16(p + 30, true), c = d.getUint16(p + 32, true);
    names.set(text.decode(new Uint8Array(d.buffer, p + 46, l)), { how: d.getUint16(p + 10, true), size: d.getUint32(p + 20, true), at: d.getUint32(p + 42, true) }); p += 46 + l + x + c;
  }
  const blob = async (name, type = '') => {
    const it = names.get(name); if (!it) return null;
    const h = new DataView(await file.slice(it.at, it.at + 30).arrayBuffer()), s = it.at + 30 + h.getUint16(26, true) + h.getUint16(28, true), raw = file.slice(s, s + it.size);
    if (!it.how) return raw.slice(0, raw.size, type); if (it.how !== 8) throw new Error('This EPUB is packed in a way Lectern cannot read.');
    return new Blob([await new Response(raw.stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()], { type });
  };
  return { has: k => names.has(k), blob, text: async k => (await blob(k))?.text() ?? '' };
}
const join = (from, to) => { const out = from.split('/').slice(0, -1); for (const s of decodeURIComponent(to).split('/')) if (s === '..') out.pop(); else if (s && s !== '.') out.push(s); return out.join('/'); };

/* ---- safe pages */
const KEEP = new Set('p div span h1 h2 h3 h4 h5 h6 ul ol li dl dt dd table caption thead tbody tfoot tr td th colgroup col i b em strong u s small big sub sup q cite code pre kbd samp var abbr dfn mark time br hr blockquote figure figcaption section article aside header footer main nav address a img ruby rt rp math mrow mi mn mo ms mtext mspace mfrac msqrt mroot mstyle mpadded mphantom menclose msub msup msubsup munder mover munderover mtable mtr mtd semantics'.split(' '));
const DROP = new Set('script style head title iframe object embed form input button select textarea audio video canvas link meta base template noscript annotation annotation-xml'.split(' '));
const SIZE = /^(?:width|height|vertical-align|max-width)$/, LENGTH = /^-?[\d.]+(?:em|ex|rem|px|%|pt)$|^(?:middle|baseline|top|bottom|sub|super|auto)$/;
function rebuild(src, path) {
  const E = new Map(), MATH = 'http://www.w3.org/1998/Math/MathML';
  const go = (from, to) => {
    for (const n of from.childNodes) {
      if (n.nodeType === 3) { to.append(n.data.replace(/[ \t\r\n]+/g, ' ')); continue; } if (n.nodeType !== 1) continue;
      const tag = n.localName.toLowerCase(); if (DROP.has(tag)) continue;
      if (tag === 'svg') { const p = n.querySelector('image'), h = p?.getAttribute('href') || p?.getAttributeNS('http://www.w3.org/1999/xlink', 'href'); if (h) { const i = document.createElement('img'); i.dataset.src = join(path, h); i.alt = ''; to.append(i); } continue; }
      if (!KEEP.has(tag)) { go(n, to); continue; }
      const m = /^m(?:ath|row|[ions]|text|space|frac|sqrt|root|style|padded|phantom|enclose|su[bp]|subsup|under|over|underover|table|tr|td)$|^semantics$/.test(tag), e = m ? document.createElementNS(MATH, tag) : document.createElement(tag);
      for (const c of (n.getAttribute('class') || '').split(/\s+/)) if (/^[\w-]+$/.test(c)) e.classList.add('e-' + c);
      const id = n.getAttribute('id') || n.getAttribute('name'); if (id) e.dataset.id = id;
      for (const k of ['colspan', 'rowspan', 'start', 'value', 'alttext', 'display', 'mathvariant']) if (n.hasAttribute(k)) e.setAttribute(k, n.getAttribute(k).slice(0, 300));
      if (tag === 'img') { e.alt = n.getAttribute('alt') || ''; const s = n.getAttribute('src'); if (s && !/^[a-z]+:/i.test(s)) e.dataset.src = join(path, s); }
      if (tag === 'a') { const h = n.getAttribute('href'); if (h && !/^[a-z]+:/i.test(h)) { const [f, i] = h.split('#'); e.dataset.to = (f ? join(path, f) : path) + '#' + (i || ''); } else if (/^https?:/i.test(h || '')) { e.href = h; e.target = '_blank'; e.rel = 'noopener noreferrer'; } }
      for (const r of (n.getAttribute('style') || '').split(';')) { const [k, v] = r.split(':').map(x => x?.trim()); if (SIZE.test(k) && LENGTH.test(v || '')) e.style.setProperty(k, v); }
      const kind = n.getAttribute('epub:type') || n.getAttributeNS('http://www.idpf.org/2007/ops', 'type') || n.getAttribute('role') || ''; if (/pagebreak/.test(kind)) { e.dataset.page = n.getAttribute('title') || n.getAttribute('aria-label') || n.textContent.trim(); to.append(e); continue; }
      if (n.getAttribute('aria-hidden') === 'true') e.setAttribute('aria-hidden', 'true');
      go(n, e); to.append(e);
    }
  };
  const out = document.createElement('div'); go(src, out); return out;
}
function parse(text) {
  text = text.replace(/&nbsp;/g, '\u00a0').replace(/&(mdash|ndash|hellip|rsquo|lsquo|rdquo|ldquo|copy|times|deg);/g, (_, n) => ({ mdash: '—', ndash: '–', hellip: '…', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', copy: '©', times: '×', deg: '°' })[n]);
  let d = new DOMParser().parseFromString(text, 'application/xhtml+xml');
  if (d.querySelector('parsererror')) d = new DOMParser().parseFromString(text.replace(/<(a|span|div|p|i|b|td|em|strong)(\s[^>]*)?\/>/g, '<$1$2></$1>'), 'text/html');
  return d;
}
/* the book's own styles, kept to those that carry meaning. Its colours and page fonts would fight the reading light. */
const STYLE = /^(?:text-align|text-indent|font-style|font-weight|font-variant(?:-caps)?|text-transform|text-decoration(?:-line)?|vertical-align|float|clear|display|list-style-type|white-space|margin-left|padding-left)$/;
function restyle(css, fonts) {
  const s = new CSSStyleSheet(); try { s.replaceSync(css.replace(/@import[^;]+;/g, '')); } catch { return ''; } let out = '';
  for (const r of s.cssRules) {
    if (!r.selectorText || !r.style) continue; let body = '';
    for (const k of r.style) { const v = r.style.getPropertyValue(k); if (/url|expression/i.test(v)) continue; if (STYLE.test(k) && !(k === 'display' && !/^(?:none|block|inline|inline-block)$/.test(v))) body += `${k}:${v};`; if (k === 'font-size' && /^(?:0?\.[5-9]\d*|1(?:\.\d+)?)r?em$|^[5-9]\d%$|^1[0-4]\d%$/.test(v)) body += `${k}:${v};`; }
    const f = r.style.fontFamily; if ([...fonts].some(n => f.includes(n))) body += `font-family:${f};`;
    const c = r.style.color.match(/\d+/g)?.map(Number); if (c && Math.max(...c.slice(0, 3)) - Math.min(...c.slice(0, 3)) > 60 && !/\ba\b/.test(r.selectorText)) body += 'color:var(--accent);';
    const sel = r.selectorText.split(',').filter(x => !/[:[>+~*]|^\s*(?:html|body|img|a)\s*$/.test(x)).map(x => '.prose ' + x.trim().replace(/\.([\w-]+)/g, '.e-$1')).join(',');
    if (body && sel) out += `${sel}{${body}}\n`;
  }
  return out;
}

export async function openEpub(file) {
  if (!('DecompressionStream' in window)) throw new Error('This browser is too old for EPUB books. Update it, or use the PDF.');
  const zip = await unzip(file), at = parse(await zip.text('META-INF/container.xml')).querySelector('rootfile')?.getAttribute('full-path'); if (!at) throw new Error('This file could not be opened as an EPUB.');
  if (/<EncryptedData/.test(await zip.text('META-INF/encryption.xml')) && await zip.has('META-INF/rights.xml')) throw new Error('This EPUB is copy-protected, so it can only be read in the app it came from.');
  const opf = parse(await zip.text(at)), all = [...opf.getElementsByTagName('*')], by = n => all.filter(e => e.localName === n), items = new Map(by('item').map(i => [i.getAttribute('id'), { href: join(at, i.getAttribute('href') || ''), type: i.getAttribute('media-type') || '', props: i.getAttribute('properties') || '' }]));
  const spine = by('itemref').map(i => items.get(i.getAttribute('idref'))?.href).filter(p => p && zip.has(p)); if (!spine.length) throw new Error('This EPUB has no pages in it.');
  const type = new Map([...items.values()].map(i => [i.href, i.type])), kept = new Map();
  const page = async f => { const d = parse(await zip.text(spine[f])); return rebuild(d.querySelector('body') || d.documentElement, spine[f]); };
  const book = {
    kind: 'epub', spine, title: by('title')[0]?.textContent.trim() || '', page, numPages: 0,
    image: async p => { if (!kept.has(p)) kept.set(p, zip.blob(p, type.get(p) || '').then(b => b && /^image\//.test(b.type) ? URL.createObjectURL(b) : '').catch(() => '')); return kept.get(p); },
    async styles() {
      let css = ''; for (const i of items.values()) if (i.type === 'text/css') css += await zip.text(i.href) + '\n';
      const fonts = new Set(), base = [...items.values()].find(i => i.type === 'text/css')?.href || at;
      for (const m of css.matchAll(/@font-face\s*{([^}]*)}/g)) {
        const name = m[1].match(/font-family\s*:\s*["']?([^"';]+)/)?.[1].trim(), src = m[1].match(/url\(["']?([^"')]+)/)?.[1]; if (!name || !src || /^[a-z]+:/i.test(src)) continue;
        try { const b = await zip.blob(join(base, src)); if (!b) continue; const f = new FontFace(name, await b.arrayBuffer(), { style: /font-style\s*:\s*italic/.test(m[1]) ? 'italic' : 'normal', weight: m[1].match(/font-weight\s*:\s*(\w+)/)?.[1] || 'normal' }); document.fonts.add(await f.load()); fonts.add(name); } catch { /* the page's own font will do */ }
      }
      return restyle(css, fonts);
    },
    async cover() {
      const id = by('meta').find(m => m.getAttribute('name') === 'cover')?.getAttribute('content'), i = [...items.values()].find(x => /cover-image/.test(x.props)) || items.get(id); if (!i || !/^image\//.test(i.type)) return '';
      try { const b = await createImageBitmap(await zip.blob(i.href, i.type)), c = document.createElement('canvas'); c.width = 320; c.height = Math.round(320 * b.height / b.width); c.getContext('2d').drawImage(b, 0, 0, c.width, c.height); return c.toDataURL('image/jpeg', .8); } catch { return ''; }
    },
    async contents() {
      const nav = [...items.values()].find(i => /\bnav\b/.test(i.props)), ncx = [...items.values()].find(i => /ncx/.test(i.type)), out = [], add = (t, href, l, from) => { if (!href) return; const [p, id] = href.split('#'), f = spine.indexOf(join(from, p)); t = t.replace(/\s+/g, ' ').trim().slice(0, 160); if (f >= 0 && t) out.push({ t, l, f, id: id || '' }); };
      if (nav) { const d = parse(await zip.text(nav.href)), root = [...d.querySelectorAll('nav')].find(n => /toc/.test(n.getAttribute('epub:type') || n.getAttributeNS('http://www.idpf.org/2007/ops', 'type') || n.getAttribute('role') || '')) || d.querySelector('nav'), walk = (ol, l) => { for (const li of ol?.children || []) { const a = [...li.children].find(x => /^(?:a|span)$/.test(x.localName)); if (a) add(a.textContent, a.getAttribute('href'), l, nav.href); walk([...li.children].find(x => x.localName === 'ol'), Math.min(3, l + 1)); } }; walk(root?.querySelector('ol'), 0); }
      if (!out.length && ncx) { const d = parse(await zip.text(ncx.href)), walk = (n, l) => { for (const p of n.children) if (p.localName === 'navPoint') { const c = [...p.children]; add(c.find(x => x.localName === 'navLabel')?.textContent || '', c.find(x => x.localName === 'content')?.getAttribute('src'), l, ncx.href); walk(p, Math.min(3, l + 1)); } }; const m = d.getElementsByTagName('navMap')[0]; if (m) walk(m, 0); }
      return out;
    },
    /* the sections, each with where it starts: the file, the element, and how much text comes before it there */
    async sections(tell) {
      let list = await this.contents(); const pages = [], heads = [], places = new Map(); let words = 0;
      for (let f = 0; f < spine.length; f++) {
        if (f % 6 === 0) tell(`Reading part ${f + 1} of ${spine.length}`); const root = await page(f); let c = 0, h = 0; const walk = n => { for (const k of n.childNodes) { if (k.nodeType === 3) { c += k.length; continue; } if (k.dataset?.id) places.set(f + '#' + k.dataset.id, c); if (k.dataset?.page) pages.push([k.dataset.page, f, c]); if (/^h[1-4]$/.test(k.localName)) heads.push({ f, c, h: h++, l: +k.localName[1], t: k.textContent.replace(/\s+/g, ' ').trim() }); walk(k); } }; walk(root); words += c;
      }
      if (!words) throw new Error('There is no text in this EPUB.');
      if (list.length < 2) list = heads.filter(x => x.t && x.l < 4).map(x => ({ t: x.t.slice(0, 160), l: x.l - 1, f: x.f, h: x.h, c: x.c, id: '' })); if (!list.length) list = spine.map((_, f) => ({ t: 'Part ' + (f + 1), l: 0, f, id: '' }));
      for (const s of list) s.c ??= places.get(s.f + '#' + s.id) ?? 0;
      const past = (a, b) => a.f - b.f || a.c - b.c; list = list.map((s, i) => ({ ...s, i })).sort((a, b) => past(a, b) || a.i - b.i).map(({ i, ...s }) => s);
      if (past(list[0], { f: 0, c: 1 }) > 0) list.unshift({ t: 'Opening pages', l: 0, f: 0, c: 0, id: '' });
      for (const x of heads) { // each set of questions can be jumped to
        const k = exerciseKind(x.t); if (!k) continue; const o = list.findLastIndex(s => past(s, x) <= 0), own = list[o]; if (!own || /^\W*(?:answers|solutions|appendi|index|contents)/i.test(own.t)) continue;
        const s = { t: k.t, l: Math.max(1, own.l || 1), f: x.f, h: x.h, c: x.c, id: '', q: k.k }, lump = /\b(?:questions?|problems?|exercises|review)\b/i.test(own.t) && !own.q; list.splice(o + (lump && x.c - own.c < 80 && x.f === own.f ? 0 : 1), lump && x.c - own.c < 80 && x.f === own.f ? 1 : 0, s);
      }
      for (const s of list) { const p = pages.findLast(p => p[1] < s.f || p[1] === s.f && p[2] <= s.c + 2); s.p = p ? +p[0] || p[0] : ''; }
      return { sections: list, marks: pages };
    },
    destroy() { for (const u of kept.values()) u.then(x => x && URL.revokeObjectURL(x)); kept.clear(); },
  };
  return book;
}
