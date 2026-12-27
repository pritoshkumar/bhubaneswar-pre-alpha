// Odia (OpenType script tag ory2) and Latin shaping: Unicode text -> positioned glyphs.
//
// Odia rules followed here:
//  - https://learn.microsoft.com/en-us/typography/script-development/oriya (feature order, reph after the main consonant,
//    e-matra before it, ZWJ/ZWNJ effects)
//  - the published behaviour of open Indic shaping engines where that page is silent (base = last consonant without a
//    below-base or post-base form; reph also passes above-base matras so that the pair can ligate).
// Written for this project from those descriptions; no engine source was copied.
import { position, substitute, wouldSubstitute } from './otl.js';

const RA = 0x0b30;
const HALANT = 0x0b4d;
const ZWNJ = 0x200c;
const ZWJ = 0x200d;

// Order of parts inside a syllable after the first reordering.
const POS = { REPH: 0, PRE_MATRA: 1, PRE_BASE: 2, BASE: 3, AFTER_MAIN: 4, BEFORE_SUB: 5, BELOW: 6, AFTER_SUB: 7, POST: 8, AFTER_POST: 9, SIGN: 10 };

// Two-part vowel signs and nukta letters, canonical decompositions from UnicodeData.txt.
const DECOMPOSE = { 0x0b48: [0x0b47, 0x0b56], 0x0b4b: [0x0b47, 0x0b3e], 0x0b4c: [0x0b47, 0x0b57], 0x0b5c: [0x0b21, 0x0b3c], 0x0b5d: [0x0b22, 0x0b3c] };

const MATRA_POS = {
  0x0b3e: POS.AFTER_POST, 0x0b3f: POS.AFTER_MAIN, 0x0b40: POS.AFTER_POST, 0x0b41: POS.AFTER_SUB, 0x0b42: POS.AFTER_SUB, 0x0b43: POS.AFTER_SUB,
  0x0b44: POS.AFTER_SUB, 0x0b47: POS.PRE_MATRA, 0x0b55: POS.AFTER_MAIN, 0x0b56: POS.AFTER_MAIN, 0x0b57: POS.AFTER_POST, 0x0b62: POS.AFTER_SUB, 0x0b63: POS.AFTER_SUB,
};

/** c consonant, v independent vowel, n nukta, h halant, m vowel sign, s other sign, z/j joiners, x anything else. */
function category(cp) {
  if ((cp >= 0x0b15 && cp <= 0x0b39) || (cp >= 0x0b5c && cp <= 0x0b5f && cp !== 0x0b5e) || cp === 0x0b71) return 'c';
  if ((cp >= 0x0b05 && cp <= 0x0b14) || cp === 0x0b60 || cp === 0x0b61) return 'v';
  if (cp === 0x0b3c) return 'n';
  if (cp === HALANT) return 'h';
  if (cp in MATRA_POS || cp === 0x0b48 || cp === 0x0b4b || cp === 0x0b4c) return 'm';
  if (cp >= 0x0b01 && cp <= 0x0b03) return 's';
  if (cp === ZWNJ) return 'z';
  if (cp === ZWJ) return 'j';
  return 'x';
}

const SYLLABLE = /[cv]n?(?:(?:h[zj]?|jh)cn?)*(?:h[zj]?|(?:[zj]?m)*)s*/y;

export const isOdia = (cp) => cp >= 0x0b00 && cp <= 0x0b7f;
const isLatin = (cp) => (cp >= 0x41 && cp <= 0x5a) || (cp >= 0x61 && cp <= 0x7a) || (cp >= 0xc0 && cp <= 0x24f && cp !== 0xd7 && cp !== 0xf7);

export const codepoints = (text) => [...text].map((c) => c.codePointAt(0));
export const formatCodepoints = (text) => codepoints(text).map((c) => `U+${c.toString(16).toUpperCase().padStart(4, '0')}`).join(' ');

/** Syllables as [start, end) over code points after decomposition. A sign or matra without a letter gives ok: false. */
export function syllables(cps) {
  const cats = cps.map(category).join('');
  const out = [];
  for (let i = 0; i < cats.length; ) {
    SYLLABLE.lastIndex = i;
    const m = SYLLABLE.exec(cats);
    const end = m ? m.index + m[0].length : i + 1;
    out.push({ start: i, end, odia: Boolean(m), ok: Boolean(m) || cats[i] === 'x' });
    i = end;
  }
  return out;
}

const decompose = (cps) => cps.flatMap((c) => DECOMPOSE[c] ?? [c]);

/** Reasons this text must not go on a sign. Empty = well formed, NFC and fully covered by the font. */
export function textProblems(font, text) {
  const out = [];
  if (text !== text.normalize('NFC')) out.push('not in Unicode normal form C');
  if (text !== text.trim() || /\s\s/.test(text)) out.push('stray white space');
  const cps = codepoints(text);
  for (const c of new Set(cps)) if (c !== ZWNJ && c !== ZWJ && !font.glyphFor(c)) out.push(`no glyph for U+${c.toString(16).toUpperCase()}`);
  for (const s of syllables(decompose(cps))) if (!s.ok) out.push(`sign without a letter at ${s.start}`);
  return out;
}

/** Split into runs of one script. Spaces, digits and punctuation join the run before them. */
function runs(cps) {
  const out = [];
  for (const cp of cps) {
    const script = isOdia(cp) || cp === 0x0964 || cp === 0x0965 ? 'ory2' : isLatin(cp) ? 'latn' : null;
    const last = out.at(-1);
    if (last && (script === null || last.script === script || last.script === null)) {
      last.cps.push(cp);
      last.script ??= script;
    } else out.push({ script, cps: [cp] });
  }
  for (const r of out) r.script ??= 'latn';
  return out;
}

/** -> { glyphs: [{ g, x, y, text: [code points], hidden }], advance } in font units, first origin at 0. */
export function shape(font, text) {
  const glyphs = [];
  let pen = 0;
  for (const run of runs(codepoints(text))) {
    const buf = run.script === 'ory2' ? shapeOdia(font, run.cps) : shapeLatin(font, run.cps);
    const features = run.script === 'ory2' ? ['abvm', 'blwm', 'mark', 'mkmk'] : ['kern', 'mark', 'mkmk'];
    const advance = position(font, buf, features.flatMap((f) => font.gpos.lookupsOf(run.script, f)));
    for (const b of buf) glyphs.push({ g: b.g, x: b.x + pen, y: b.y, text: b.text, hidden: b.hidden });
    pen += advance;
  }
  return { glyphs, advance: pen };
}

const item = (font, cp, syl) => ({ g: font.glyphFor(cp), text: [cp], cat: category(cp), cp, syl, pos: POS.BASE, use: '', ligated: false, hidden: cp === ZWNJ || cp === ZWJ, x: 0, y: 0 });

function shapeLatin(font, cps) {
  const buf = cps.map((cp, i) => item(font, cp, i));
  const lookups = ['ccmp', 'calt'].flatMap((f) => font.gsub.lookupsOf('latn', f));
  for (const l of [...new Set(lookups)].sort((a, b) => a - b)) substitute(font, buf, l);
  return buf;
}

function shapeOdia(font, input) {
  const cps = decompose(input);
  const lookups = (tag) => font.gsub.lookupsOf('ory2', tag);
  const h = font.glyphFor(HALANT);
  const formOf = new Map();
  /** Does this consonant have a below-base or post-base form in the font? */
  const consonantPos = (cp) => {
    if (!formOf.has(cp)) {
      const g = font.glyphFor(cp);
      const has = (tag) => wouldSubstitute(font, lookups(tag), [h, g]) || wouldSubstitute(font, lookups(tag), [g, h]);
      formOf.set(cp, has('blwf') ? POS.BELOW : has('pstf') ? POS.POST : POS.BASE);
    }
    return formOf.get(cp);
  };
  const rephForms = wouldSubstitute(font, lookups('rphf'), [font.glyphFor(RA), h]);

  const list = syllables(cps);
  let buf = list.flatMap((s, i) => cps.slice(s.start, s.end).map((cp) => item(font, cp, i)));
  const run = (tag, options) => {
    for (const l of lookups(tag)) substitute(font, buf, l, { sameSyllable: true, ...options });
  };
  const eachSyllable = (fn) => {
    const out = [];
    for (let i = 0; i < buf.length; ) {
      let j = i;
      while (j < buf.length && buf[j].syl === buf[i].syl) j++;
      const part = buf.slice(i, j);
      out.push(...(list[buf[i].syl].odia ? fn(part) : part));
      i = j;
    }
    buf = out;
  };

  run('ccmp');
  eachSyllable((s) => arrange(s, consonantPos, rephForms));
  run('nukt');
  run('akhn');
  run('rphf', { allowed: (b) => b.use === 'reph' });
  run('blwf', { allowed: (b) => b.use === 'pre' || b.use === 'post' });
  run('pstf', { allowed: (b) => b.use === 'post' });
  run('cjct');
  eachSyllable(finish);
  // The presentation features share one pass, in lookup order; only calt may look across syllables.
  const late = new Map();
  for (const tag of ['calt', 'pres', 'abvs', 'blws', 'psts', 'haln']) for (const l of lookups(tag)) late.set(l, tag !== 'calt');
  for (const [l, sameSyllable] of [...late].sort((a, b) => a[0] - b[0])) substitute(font, buf, l, { sameSyllable });
  return buf;
}

const letter = (b) => b.cat === 'c' || b.cat === 'v';
const joiner = (b) => b !== undefined && (b.cat === 'z' || b.cat === 'j');

/** First reordering: find the base, give every part its place, sort. */
function arrange(s, consonantPos, rephForms) {
  for (const b of s) {
    if (letter(b)) b.pos = b.cat === 'c' ? consonantPos(b.cp) : POS.BASE;
    else if (b.cat === 'm') b.pos = MATRA_POS[b.cp];
    else if (b.cat === 's') b.pos = b.cp === 0x0b01 ? POS.BEFORE_SUB : POS.SIGN;
  }
  const reph = rephForms && s.length >= 3 && s[0].cp === RA && s[1].cat === 'h' && !joiner(s[2]) && s.slice(2).some(letter);
  const limit = reph ? 2 : 0;
  let base = limit;
  let seenBelow = false;
  for (let i = s.length - 1; i >= limit; i--) {
    if (letter(s[i])) {
      base = i;
      if (s[i].pos !== POS.BELOW && (s[i].pos !== POS.POST || seenBelow)) break;
      if (s[i].pos === POS.BELOW) seenBelow = true;
    } else if (i > 0 && s[i].cat === 'j' && s[i - 1].cat === 'h') break;
  }
  for (let i = 0; i < base; i++) s[i].pos = Math.min(POS.PRE_BASE, s[i].pos);
  s[base].pos = POS.BASE;
  if (reph) s[0].pos = POS.REPH;

  // Halant, nukta and joiners travel with the part before them...
  let last = POS.REPH;
  s.forEach((b, i) => {
    if ('nhzj'.includes(b.cat)) {
      b.pos = last;
      if (b.cat === 'h' && b.pos === POS.PRE_MATRA) b.pos = s.slice(0, i).findLast((q) => q.pos !== POS.PRE_MATRA)?.pos ?? b.pos;
    } else if (b.pos !== POS.SIGN) last = b.pos;
  });
  // ...except that a consonant after the base owns the halant that subjoins it.
  let owner = base;
  for (let i = base + 1; i < s.length; i++) {
    if (letter(s[i])) {
      for (let k = owner + 1; k < i; k++) if (s[k].pos < POS.SIGN) s[k].pos = s[i].pos;
      owner = i;
    } else if (s[i].cat === 'm') owner = i;
  }
  const sorted = s.map((b, i) => [b, i]).sort((a, b) => a[0].pos - b[0].pos || a[1] - b[1]).map(([b]) => b);
  for (const b of sorted) b.use = b.pos === POS.REPH ? 'reph' : b.pos < POS.BASE ? 'pre' : b.pos > POS.BASE ? 'post' : '';
  return sorted;
}

const halant = (b) => b.cat === 'h' && !b.ligated;

/** Second reordering, after conjuncts have formed: e-matra next to the main consonant, reph behind it. */
function finish(s) {
  let base = s.findIndex((b) => b.pos >= POS.BASE);
  if (base < 0) base = s.length;
  else if (base > 0 && s[base].pos > POS.BASE) base--;
  if (base < s.length) while (base > 0 && (halant(s[base]) || (s[base].cat === 'n' && !s[base].ligated))) base--;

  const matra = s.findLastIndex((b, i) => i < base && b.pos === POS.PRE_MATRA);
  if (matra >= 0) {
    const stop = s.findLastIndex((b, i) => i > matra && i < base && halant(b) && s[i + 1]?.cat !== 'j');
    if (stop > matra) {
      const first = s.findIndex((b) => b.pos === POS.PRE_MATRA);
      const moved = s.splice(first, matra - first + 1);
      s.splice(stop - moved.length + 1, 0, ...moved);
    }
  }
  if (s.length > 1 && s[0].pos === POS.REPH && s[0].ligated) {
    let to = s.findIndex((b, i) => i > 0 && i < base && halant(b));
    if (to > 0) {
      if (joiner(s[to + 1])) to++;
    } else {
      to = Math.min(base, s.length - 1);
      while (to + 1 < s.length && s[to + 1].pos <= POS.AFTER_MAIN) to++;
    }
    s.splice(to, 0, s.shift());
  }
  return s;
}
