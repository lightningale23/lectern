/* Says the maths in running text. A word comes as pieces, each marked if it is raised, lowered, or italic (a variable). */
const PRE = { y: 'yocto', z: 'zepto', a: 'atto', f: 'femto', p: 'pico', n: 'nano', 'μ': 'micro', 'µ': 'micro', m: 'milli', c: 'centi', d: 'deci', k: 'kilo', M: 'mega', G: 'giga', T: 'tera' };
const BASE = { m: 'meter', s: 'second', g: 'gram', A: 'ampere', C: 'coulomb', N: 'newton', J: 'joule', V: 'volt', W: 'watt', F: 'farad', H: 'henry', T: 'tesla', K: 'kelvin', Hz: 'hertz', 'Ω': 'ohm', 'Ω': 'ohm', eV: 'electron volt', Pa: 'pascal', Wb: 'weber', mol: 'mole', rad: 'radian', h: 'hour', min: 'minute', y: 'year', L: 'liter', dB: 'decibel', cal: 'calorie', u: 'atomic mass unit' };
const ALONE = /^(?:hertz|kelvin)$/;
function one(s, many) { const m = s.match(/^(.+?)(?:\^([−-]?\d+))?$/); if (!m) return null; let u = BASE[m[1]], p = ''; if (!u && PRE[m[1][0]] && BASE[m[1].slice(1)] && !/^(?:h|min|y|u|cal)$/.test(m[1].slice(1))) { p = PRE[m[1][0]]; u = BASE[m[1].slice(1)]; } if (!u) return null; const plural = !many || /(?:hertz|kelvin)$/.test(u) ? u : u === 'henry' ? 'henries' : u + 's', w = p + plural; return m[2] ? m[2] === '2' ? w + ' squared' : m[2] === '3' ? w + ' cubed' : `${w} to the ${m[2].replace(/[−-]/, 'minus ')}` : w; }
export function unit(s, many = true) {
  const [top, ...low] = s.replace(/[()]/g, '').split('/'), side = (x, m) => { const a = x.split(/[·⋅]/).map((u, i, l) => one(u, m && i === l.length - 1)); return a.every(Boolean) ? a.join(' ') : null; };
  const t = side(top, many), b = low.map(x => side(x, false)); return t && b.every(Boolean) ? [t, ...b].join(' per ') : null;
}
const PLAIN = new Set('a an and are as at be but by can do for from has if in is it its may me my no not of off on one or our out so than that the then this to two up us use was we what when who you all any each few how let now per see set sum via way yet'.split(' '));
/* parts: [{s, k: ''|'sup'|'sub', i, bar}]; before, after: the words beside it, as plain text */
export function speakMaths(parts, before, after) {
  const flat = parts.map(p => p.s).join(''), marked = parts.some(p => p.k || p.bar), odd = /[\u20d7\u0302ℰâêîôûâĵŷẑ√·⋅]|\u0305/.test(flat.normalize('NFC')) || /[\u20d7\u0302]/.test(flat.normalize('NFD')), italic = parts.some(p => p.i && /\p{L}/u.test(p.s));
  const [, open, core, shut] = flat.match(/^([("“‘[]*)(.*?)([.,;:!?)\]”’"]*)$/su) || [, '', flat, ''];
  // units after a number: "1.60 × 10⁻¹⁹ C", "3-μC", "9 × 10⁹ N·m²/C²"
  if (!parts.some(p => p.i || p.k === 'sub')) {
    const coded = parts.map(p => p.k === 'sup' ? '^' + p.s.trim() : p.s).join('').replace(/^[("“‘[]*/, '').replace(/[.,;:!?\]”’")]+$/, '');
    if (/(?:\d|\d\)|°)$/.test(before) && !/^\W*[A-Z]?\d+[-–]\d/.test(before) && !PLAIN.has(coded)) { const u = unit(coded, !/^(?:1|1\.0*)$/.test(before)); if (u) return open + u + shut; }
    const j = coded.match(/^([\d.,]+)-(\D+)$/), u = j && unit(j[2], false); if (u) return open + j[1] + ' ' + u + shut;
  }
  if (/^\d{1,2}[-–]\d{1,3}[a-z]?$/.test(core) && /(?:^|\W)\d+[-–]\d+[a-z]?,$|^\W*(?:figs?\.?|figures?|eqs?\.?|equations?|sections?|tables?|problems?|chapters?|and|or|to)$/i.test(before)) return open + core.replace(/[-–]/, ' dash ') + shut;
  if (/^(?:xy|xz|yz|zx|yx)$/.test(core)) return open + [...core].join(' ') + shut;
  const over = core.match(/^(\p{L})\/(\p{L})$/u); if (over && !marked) return `${open}${over[1]} over ${over[2]}${shut}`;
  if (!marked && !odd && !italic) return core === '×' && /\u20d7/.test(before) && /\u20d7/.test(after) ? 'cross' : undefined;
  let out = '';
  parts.forEach((p, n) => {
    const prev = parts.slice(0, n).map(x => x.s).join('').replace(/[\u20d7\u0302]/g, ''); let s = p.s;
    if (p.k === 'sup') {
      const [, v, end] = s.trim().match(/^(.*?)([.,;:)]*)$/su); if (!v || /^[*†‡§]+$/.test(v) || !p.i && /\p{L}{4,}$/u.test(prev) && !parts[n - 1]?.k) { out += end; return; }
      out += (v === '2' ? ' squared' : v === '3' ? ' cubed' : /^[′″°]+$/.test(v) ? v : /^[+−-]$/.test(v) ? (v === '+' ? ' plus' : ' minus') : ' to the ' + v.replace(/[−-]/g, 'minus ')) + end + ' '; return;
    }
    if (p.k === 'sub') { out += (s.trim() === '0' && /\p{L}$/u.test(prev) ? ' naught' : ' ' + s.trim()) + ' '; return; }
    s = s.normalize('NFD').replace(/(\p{L})\u20d7/gu, ' vector $1 ').replace(/(\p{L})\u0302/gu, ' $1 hat ').normalize('NFC').replace(/ℰ/g, ' E M F ').replace(/[·⋅]/g, /\u20d7/.test(flat) ? ' dot ' : ' ').replace(/\//g, marked || p.i ? ' over ' : '/');
    if (p.i) s = s.replace(/\p{L}+/gu, w => w === 'a' && !/\p{L}/u.test(flat.replace(/a/, '')) ? 'A' : w.length > 1 && w.length < 5 && !PLAIN.has(w.toLowerCase()) && (/\p{Lu}/u.test(w.slice(1)) || /^\p{Lu}\p{Ll}$/u.test(w) || /^d\p{L}$/u.test(w) || /\p{Script=Greek}/u.test(w)) ? [...w].join(' ') : w);
    out += s; if (p.bar && !/√$/.test(prev)) out += ' bar ';
  });
  return out.replace(/√\s*/g, ' the square root of ').replace(/\s+([.,;:!?)])/g, '$1').replace(/\s+/g, ' ').trim() || undefined;
}
/* Small symbols set as pictures come with a label a computer read off them. Only the ones that look trustworthy are said. */
export function speakLabel(alt) {
  const s = alt.replace(/[\s.,;:]+$/, '').replace(/€/g, 'ε').replace(/∆/g, 'Δ').replace(/µ/g, 'μ'); const end = alt.match(/[.,;:]$/)?.[0] || '';
  const SIGN = { '∝': 'is proportional to', '∮': 'the closed integral of', '∫': 'the integral of', '↔': 'is equivalent to', '<<': 'is much less than', '>>': 'is much greater than', '≪': 'is much less than', '≫': 'is much greater than', '||': '', '': '' };
  if (s in SIGN) return SIGN[s] + end; let m;
  const L = '[A-Za-zΑ-Ωα-ωϕℰūī]', name = x => (x === 'a' ? 'A' : x === 'ℰ' ? 'E M F' : x), is = r => (m = s.match(new RegExp(`^${r.replace(/L/g, L)}$`, 'u')));
  if (/^\d+(?:\.\d+)?$/.test(s) || !s) return s + end; if (is('(\\(?)(L)(\\)?)')) return m[1] + name(m[2]) + m[3] + end;
  if (is('(L)[′\']')) return name(m[1]) + ' prime' + end; if (is('π([+−-])')) return 'pi ' + (m[1] === '+' ? 'plus' : 'minus') + end;
  if (is('(\\d{1,2})-(\\d{1,3}[a-z]?)')) return `${m[1]} dash ${m[2]}${end}`;
  if (is('√(\\d+|L{1,2})')) return 'the square root of ' + (/\d/.test(m[1]) ? m[1] : [...m[1]].join(' ')) + end;
  if (is('(\\d+|L)/(√?)(\\d+|L{1,2})')) return `${name(m[1])} over ${m[2] ? 'the square root of ' : ''}${/\d/.test(m[3]) ? m[3] : [...m[3]].join(' ')}${end}`;
  if (is('\\((Δ?)(L)(L)\\)(max|min)')) return `${m[1] ? 'delta ' : ''}${m[2]} ${m[3]} ${m[4]}${end}`;
  if (is('(Δ?)(L)(max|min|rms|eq|avg|av|L|\\d)')) return `${m[1] ? 'delta ' : ''}${name(m[2])} ${m[3] === '0' ? 'naught' : m[3]}${end}`;
  return 'this expression' + end;
}
