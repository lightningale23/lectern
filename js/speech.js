/* Reading aloud. Two kinds of voice share one interface: Claude voices (only on the page inside Claude) and the browser's own. */
const SHORT = /^(?:[A-Z]|dr|mr|mrs|ms|st|vs|etc|e\.g|i\.e|cf|al|figs?|eqs?|no|vol|ch|sec|approx|ref|pp?|jr|sr|u\.s|a\.m|p\.m)\.$/i;
const ends = (w, next) => /[.!?]["'”’)\]]*$/.test(w) && !SHORT.test(w.replace(/^["'“‘(\[]+|["'”’)\]]+$/g, '')) && !(next && /^\p{Ll}/u.test(next));

/* sentences as [first word, last word]; headings and paragraphs end one too */
export function sentences(W) {
  const out = []; let a = 0;
  W.forEach((w, i) => {
    const long = i - a > 45 && /[,;:]$/.test(w.t) || i - a > 75;
    if (w.stop || long || ends(w.t, W[i + 1]?.t) && !(i === a && /^\d{1,3}\.$/.test(w.t)) || i === W.length - 1) { out.push([a, i]); a = i + 1; }
  });
  return out;
}

const WORDS = { '=': 'equals', '+': 'plus', '−': 'minus', '×': 'times', '÷': 'divided by', '≈': 'is about', '≃': 'is about', '∼': 'about', '~': 'about', '≠': 'is not equal to', '<': 'is less than', '>': 'is greater than', '≤': 'is at most', '≥': 'is at least', '±': 'plus or minus', '→': 'to', '∞': 'infinity', '∝': 'is proportional to', '√': 'the square root of', '∑': 'the sum of', '∫': 'the integral of', '°': ' degrees', '′': 'prime', '″': 'double prime', '∂': 'partial', '·': ' ', 'ˆ': 'hat', '|': ' ', '°C': ' degrees Celsius', '°F': ' degrees Fahrenheit', '&': 'and',
  α: 'alpha', β: 'beta', γ: 'gamma', δ: 'delta', Δ: 'delta', ε: 'epsilon', ζ: 'zeta', η: 'eta', θ: 'theta', κ: 'kappa', λ: 'lambda', μ: 'mu', µ: 'mu', ν: 'nu', π: 'pi', ρ: 'rho', σ: 'sigma', Σ: 'sigma', τ: 'tau', φ: 'phi', Φ: 'phi', χ: 'chi', ψ: 'psi', ω: 'omega', Ω: 'omega', ϕ: 'phi', ϵ: 'epsilon', Ψ: 'psi', ψ: 'psi', Λ: 'lambda', Γ: 'gamma', Θ: 'theta', '≪': 'is much less than', '≫': 'is much greater than' };
const FULL = { 'fig.': 'Figure', 'figs.': 'Figures', 'eq.': 'Equation', 'eqs.': 'Equations', 'e.g.': 'for example', 'e.g.,': 'for example,', 'i.e.': 'that is', 'i.e.,': 'that is,', 'vs.': 'versus', 'approx.': 'approximately' };
const UNIT = { m: 'meters', km: 'kilometers', cm: 'centimeters', s: 'second', h: 'hour', hr: 'hour', kg: 'kilograms', g: 'grams', J: 'joules', N: 'newtons', W: 'watts', C: 'coulombs', V: 'volts', mol: 'mole', K: 'kelvin' };
function say(w) {
  let s = (w.say ?? w.t).replace(/^(k?m|cm|k?g|J|N|W|C|V)\/(s|h|hr|mol|kg|g|m|K)(?= (?:squared|cubed)|\W*$)/, (_, a, b) => `${UNIT[a]} per ${UNIT[b].replace(/s$/, '')}`);
  if (FULL[s.toLowerCase()]) return FULL[s.toLowerCase()];
  s = s.replace(/^[•▪■●◆►*]+$/, '').replace(/°[CF]\b|[=+−×÷≈≃∼~≠<>≤≥±→∞∝√∑∫°&′″∂·ˆ|]|[α-ωΑ-Ωµϕϵ≪≫]/g, c => WORDS[c] ? ` ${WORDS[c]} ` : c);
  return s.replace(/(\p{L})[—–](?=\p{L})/gu, '$1, ').replace(/^[—–]+$/, ',').replace(/\.{3,}|(?:\. ){2,}/g, ' ').replace(/\s+/g, ' ').trim();
}

/* the text to speak for words a to b, where each word starts in it, and roughly how long each takes */
export function script(W, a, b) {
  let text = ''; const at = [], cost = []; let sum = 0;
  for (let i = a; i <= b; i++) {
    let s = say(W[i]).replace(/ +([,.;:?!)])/g, '$1'); if (/^[,.;:?!)]/.test(s)) text = text.trimEnd();
    at.push(text.length); cost.push(sum);
    const split = i < b && W[i].eol && /\p{L}-$/u.test(s) && /^\p{Ll}/u.test(W[i + 1].t);
    if (split) s = s.slice(0, -1);
    text += s + (split || !s ? '' : ' ');
    const syll = (s.toLowerCase().match(/[aeiouy]+/g) || []).length + (s.match(/\d/g) || []).length;
    sum += Math.max(s ? 1 : 0, syll) + .3 + (/[.!?]\W*$/.test(s) ? 2 : /[,;:]\W*$/.test(s) ? 1.2 : 0);
  }
  text = text.trim(); if (/[\p{L}\p{N}]$/u.test(text)) text += '.';
  return { a, text: text.slice(0, 1990), at, cost, sum };
}
const upTo = (list, v) => { let k = 0; while (k + 1 < list.length && list[k + 1] <= v) k++; return k; };

const pace = {
  get: v => { try { return +localStorage.getItem('lectern.pace.' + v) || 190; } catch { return 190; } },
  learn(v, ms, sum) { const p = ms / sum; if (sum < 8 || p < 90 || p > 450) return; try { localStorage.setItem('lectern.pace.' + v, Math.round(this.get(v) * .6 + p * .4)); } catch { } },
};

/* Every start() gets: next(k), which gives the k-th script or null; word(i); done(); fail(message) */
export class BrowserVoice {
  constructor() { this.run = 0; this.keep = []; }
  start({ next, word, done, fail, voice, rate }) {
    const S = window.speechSynthesis, run = ++this.run; if (!S) return fail('This browser cannot read aloud.');
    S.cancel(); this.keep = [];
    const live = () => run === this.run, v = S.getVoices().find(x => x.voiceURI === voice);
    const queue = k => {
      const c = next(k); if (!c) return false;
      if (!/[\p{L}\p{N}]/u.test(c.text)) { c.text = ','; }
      const u = new SpeechSynthesisUtterance(c.text); u.rate = rate; if (v) { u.voice = v; u.lang = v.lang; } else u.lang = 'en-US';
      let t0 = 0, exact = false, more = true;
      u.onstart = () => {
        if (!live()) return; t0 = performance.now(); word(c.a); more = queue(k + 1);
        clearInterval(this.timer);
        // some voices do not report words, so their place is worked out from the time
        this.timer = setInterval(() => { if (live() && !exact) { const e = performance.now() - t0; if (e > 350) word(c.a + upTo(c.cost, e * rate / pace.get(voice))); } }, 70);
      };
      u.onboundary = e => { if (!live() || e.name && e.name !== 'word') return; exact = true; word(c.a + upTo(c.at, e.charIndex)); };
      u.onend = () => { if (!live()) return; if (!exact && t0) pace.learn(voice, (performance.now() - t0) * rate, c.sum); if (!more) { clearInterval(this.timer); done(); } };
      u.onerror = e => { if (live() && !/interrupted|canceled/.test(e.error)) { this.stop(); fail(e.error === 'not-allowed' ? 'Press play once more to allow sound.' : 'The voice stopped (' + e.error + '). Try another voice.'); } };
      this.keep.push(u); if (this.keep.length > 4) this.keep.shift();
      S.speak(u); return true;
    };
    setTimeout(() => { if (live() && !queue(0)) done(); }, 60); // Chrome drops speech that follows a cancel at once
  }
  stop() { this.run++; clearInterval(this.timer); window.speechSynthesis?.cancel(); }
}

const WHY = { not_granted: 'Claude voices are turned off for this page. Turn them on in the page’s menu in Claude.', rate_limited: 'Claude voices need a short break. Wait a minute, or pick another voice.', busy: 'Claude is listening to you right now. Try again in a moment.' };
export class ClaudeVoice {
  constructor(tts) {
    this.tts = tts; this.run = 0; this.now = null;
    tts.onLine?.(e => this.line(e)); tts.onPosition?.(e => this.place(e));
  }
  start({ next, word, done, fail, voice, rate }) {
    const run = ++this.run; rate = Math.min(1.5, Math.max(.7, rate));
    const me = this.now = { run, word, rate, voice, lines: [], k: -1, ms: 0, seen: 0 };
    const live = () => run === this.run;
    const send = n => {
      const batch = []; while (n-- > 0 && !me.end) { const c = next(me.lines.length); if (!c) { me.end = true; break; } me.lines.push(c); if (/[\p{L}\p{N}]/u.test(c.text)) batch.push({ text: c.text, id: run + '-' + (me.lines.length - 1), voice: voice.slice(7), rate }); }
      if (!batch.length) return me.end ? false : send(5);
      const first = !me.sent; me.sent = true;
      const p = first ? this.tts.speak(batch, { voice: voice.slice(7), rate }) : this.tts.add(batch);
      const last = me.lines.length;
      Promise.resolve(p).then(() => { if (live() && me.lines.length === last && (me.end || !send(5))) { this.halt(); done(); } })
        .catch(e => { if (!live()) return; this.halt(); fail(WHY[e?.code] || (e?.code === 'stopped' || e?.code === 'viewer_stopped' ? '' : 'The Claude voice stopped. Press play to go on.')); });
      return true;
    };
    me.send = send; clearInterval(this.timer);
    if (!send(6)) { this.halt(); return done(); }
    word(me.lines[0].a);
    this.timer = setInterval(() => this.show(), 60);
  }
  line({ id }) {
    const me = this.now, [run, k] = String(id ?? '').split('-').map(Number); if (!me || run !== me.run || !me.lines[k]) return;
    if (me.k >= 0 && k === me.k + 1 && me.t0) pace.learn(me.voice, (performance.now() - me.t0) * me.rate, me.lines[me.k].sum);
    me.k = k; me.t0 = me.seen = performance.now(); me.ms = 0; me.word(me.lines[k].a);
    if (me.lines.length - k < 4) me.send(5); // keep a few sentences ahead so the voice never pauses for them
  }
  place({ ms }) { const me = this.now; if (me && me.k >= 0) { me.ms = ms; me.seen = performance.now(); this.show(); } }
  show() {
    const me = this.now, c = me?.lines[me.k]; if (!c) return;
    const ms = me.ms + Math.min(500, performance.now() - me.seen);
    me.word(c.a + upTo(c.cost, ms * me.rate / pace.get(me.voice)));
  }
  halt() { this.run++; this.now = null; clearInterval(this.timer); }
  stop() { const was = this.now; this.halt(); if (was) try { this.tts.stop(); } catch { } }
}
