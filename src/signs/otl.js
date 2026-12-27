// OpenType layout: the lookup types the pinned font uses for Odia and Latin (GSUB 1, 4, 6; GPOS 2, 4, 6).
// Any other type throws when a feature asks for it, so an unsupported font fails loudly instead of drawing wrong letters.
// Reference: https://learn.microsoft.com/en-us/typography/opentype/spec/gsub and .../gpos

const u16s = (t, at, n) => Array.from({ length: n }, (_, i) => t.getUint16(at + i * 2));

function coverage(t, at) {
  const map = new Map();
  const n = t.getUint16(at + 2);
  if (t.getUint16(at) === 1) u16s(t, at + 4, n).forEach((g, i) => map.set(g, i));
  else {
    for (let r = 0; r < n; r++) {
      const [lo, hi, first] = u16s(t, at + 4 + r * 6, 3);
      for (let g = lo; g <= hi; g++) map.set(g, first + g - lo);
    }
  }
  return map;
}

function classes(t, at) {
  const map = new Map();
  if (t.getUint16(at) === 1) {
    const first = t.getUint16(at + 2);
    u16s(t, at + 6, t.getUint16(at + 4)).forEach((c, i) => c && map.set(first + i, c));
  } else {
    for (let r = 0; r < t.getUint16(at + 2); r++) {
      const [lo, hi, c] = u16s(t, at + 4 + r * 6, 3);
      if (c) for (let g = lo; g <= hi; g++) map.set(g, c);
    }
  }
  return map;
}

export function parseGdef(t) {
  const optional = (at, read) => (t.getUint16(at) ? read(t, t.getUint16(at)) : new Map());
  const sets = [];
  if (t.getUint16(2) >= 2 && t.getUint16(12)) {
    const at = t.getUint16(12);
    for (let i = 0; i < t.getUint16(at + 2); i++) sets.push(coverage(t, at + t.getUint32(at + 4 + i * 4)));
  }
  return { glyphClass: optional(4, classes), attachClass: optional(10, classes), markSets: sets };
}

export function parseLayout(t, kind) {
  const scriptsAt = t.getUint16(4);
  const featuresAt = t.getUint16(6);
  const lookupsAt = t.getUint16(8);
  const tagAt = (at) => String.fromCharCode(...[0, 1, 2, 3].map((k) => t.getUint8(at + k)));
  const features = Array.from({ length: t.getUint16(featuresAt) }, (_, i) => {
    const rec = featuresAt + 2 + i * 6;
    const at = featuresAt + t.getUint16(rec + 4);
    return { tag: tagAt(rec), lookups: u16s(t, at + 4, t.getUint16(at + 2)) };
  });
  const scripts = new Map();
  for (let i = 0; i < t.getUint16(scriptsAt); i++) {
    const rec = scriptsAt + 2 + i * 6;
    const script = scriptsAt + t.getUint16(rec + 4);
    const byTag = new Map();
    if (t.getUint16(script)) {
      const sys = script + t.getUint16(script);
      for (const f of u16s(t, sys + 6, t.getUint16(sys + 4))) byTag.set(features[f].tag, features[f].lookups);
    }
    scripts.set(tagAt(rec), byTag);
  }
  const cache = new Map();
  const lookup = (i) => {
    if (!cache.has(i)) cache.set(i, readLookup(t, lookupsAt + t.getUint16(lookupsAt + 2 + i * 2), kind));
    return cache.get(i);
  };
  return { lookup, lookupsOf: (script, tag) => scripts.get(script)?.get(tag) ?? [], hasScript: (s) => scripts.has(s) };
}

function readLookup(t, at, kind) {
  const type = t.getUint16(at);
  const flag = t.getUint16(at + 2);
  const n = t.getUint16(at + 4);
  const read = READERS[kind][type];
  if (!read) throw new Error(`${kind} lookup type ${type} is not supported`);
  return { type, flag, markSet: flag & 0x10 ? t.getUint16(at + 6 + n * 2) : -1, subs: u16s(t, at + 6, n).map((o) => read(t, at + o)) };
}

const unsupported = (name, f) => {
  throw new Error(`${name} format ${f} is not supported`);
};

const anchor = (t, at) => [t.getInt16(at + 2), t.getInt16(at + 4)];

function markAttachment(t, at) {
  const marks = coverage(t, at + t.getUint16(at + 2));
  const bases = coverage(t, at + t.getUint16(at + 4));
  const n = t.getUint16(at + 6);
  const markArray = at + t.getUint16(at + 8);
  const baseArray = at + t.getUint16(at + 10);
  return {
    marks,
    bases,
    mark: (i) => ({ cls: t.getUint16(markArray + 2 + i * 4), at: anchor(t, markArray + t.getUint16(markArray + 4 + i * 4)) }),
    base: (i, cls) => {
      const o = t.getUint16(baseArray + 2 + (i * n + cls) * 2);
      return o ? anchor(t, baseArray + o) : null;
    },
  };
}

const READERS = {
  GSUB: {
    1(t, at) {
      const cov = coverage(t, at + t.getUint16(at + 2));
      const f = t.getUint16(at);
      const map = new Map();
      for (const [g, i] of cov) map.set(g, f === 1 ? (g + t.getInt16(at + 4)) & 0xffff : t.getUint16(at + 6 + i * 2));
      return { map };
    },
    4(t, at) {
      const map = new Map();
      for (const [g, i] of coverage(t, at + t.getUint16(at + 2))) {
        const set = at + t.getUint16(at + 6 + i * 2);
        map.set(g, u16s(t, set + 2, t.getUint16(set)).map((o) => ({ glyph: t.getUint16(set + o), rest: u16s(t, set + o + 4, t.getUint16(set + o + 2) - 1) })));
      }
      return { map };
    },
    6(t, at) {
      const f = t.getUint16(at);
      if (f === 3) {
        let p = at + 2;
        const list = (wrap) => {
          const n = t.getUint16(p);
          const out = u16s(t, p + 2, n).map(wrap);
          p += 2 + n * 2;
          return out;
        };
        const cov = (o) => coverage(t, at + o);
        const [back, input, ahead] = [list(cov), list(cov), list(cov)];
        const actions = Array.from({ length: t.getUint16(p) }, (_, i) => u16s(t, p + 2 + i * 4, 2));
        const test = (m) => (g) => m.has(g);
        return { rules: (g) => (input[0].has(g) ? [{ back: back.map(test), input: input.map(test), ahead: ahead.map(test), actions }] : []) };
      }
      if (f !== 2) return unsupported('chaining substitution', f);
      const cov = coverage(t, at + t.getUint16(at + 2));
      const [cb, ci, ca] = [4, 6, 8].map((o) => (t.getUint16(at + o) ? classes(t, at + t.getUint16(at + o)) : new Map()));
      const is = (m) => (c) => (g) => (m.get(g) ?? 0) === c;
      const sets = u16s(t, at + 12, t.getUint16(at + 10)).map((o) => {
        if (!o) return [];
        const set = at + o;
        return u16s(t, set + 2, t.getUint16(set)).map((r) => {
          let p = set + r;
          const list = (skip) => {
            const n = t.getUint16(p) - skip;
            const out = u16s(t, p + 2, n);
            p += 2 + n * 2;
            return out;
          };
          const back = list(0).map(is(cb));
          const input = [() => true, ...list(1).map(is(ci))];
          const ahead = list(0).map(is(ca));
          return { back, input, ahead, actions: Array.from({ length: t.getUint16(p) }, (_, i) => u16s(t, p + 2 + i * 4, 2)) };
        });
      });
      return { rules: (g) => (cov.has(g) ? sets[ci.get(g) ?? 0] ?? [] : []) };
    },
  },
  GPOS: {
    2(t, at) {
      const f = t.getUint16(at);
      const [f1, f2] = u16s(t, at + 4, 2);
      if (f1 !== 4 || f2 !== 0) return unsupported('pair positioning value', `${f1}/${f2}`);
      const cov = coverage(t, at + t.getUint16(at + 2));
      if (f === 1) {
        const pairs = new Map();
        for (const [g, i] of cov) {
          const set = at + t.getUint16(at + 10 + i * 2);
          pairs.set(g, new Map(Array.from({ length: t.getUint16(set) }, (_, k) => [t.getUint16(set + 2 + k * 4), t.getInt16(set + 4 + k * 4)])));
        }
        return { kern: (a, b) => pairs.get(a)?.get(b) };
      }
      const c1 = classes(t, at + t.getUint16(at + 8));
      const c2 = classes(t, at + t.getUint16(at + 10));
      const n2 = t.getUint16(at + 14);
      return { kern: (a, b) => (cov.has(a) ? t.getInt16(at + 16 + ((c1.get(a) ?? 0) * n2 + (c2.get(b) ?? 0)) * 2) : undefined) };
    },
    4: markAttachment,
    6: markAttachment,
  },
};

const CLASS_FLAG = { 1: 2, 2: 4, 3: 8 }; // base, ligature, mark

/** Does this lookup pass over the glyph as if it were not there? */
export function skips(gdef, lookup, g) {
  const cls = gdef.glyphClass.get(g) ?? 0;
  if (lookup.flag & (CLASS_FLAG[cls] ?? 0)) return true;
  if (cls !== 3) return false;
  if (lookup.flag & 0x10) return !gdef.markSets[lookup.markSet].has(g);
  const attach = lookup.flag >> 8;
  return attach !== 0 && gdef.attachClass.get(g) !== attach;
}

/**
 * Run one substitution lookup over the buffer, in place.
 * allowed(item): may this glyph be changed by the feature?  sameSyllable: matches must not leave the syllable.
 */
export function substitute(font, buf, index, { allowed = () => true, sameSyllable = false } = {}) {
  const lookup = font.gsub.lookup(index);
  for (let i = 0; i < buf.length; ) i = Math.max(i + 1, allowed(buf[i]) && !skips(font.gdef, lookup, buf[i].g) ? substituteAt(font, buf, i, lookup, allowed, sameSyllable) : 0);
}

// Returns the index after the last glyph used, or 0 when nothing matched.
function substituteAt(font, buf, i, lookup, allowed, sameSyllable, depth = 0) {
  if (depth > 6) throw new Error('nested substitution too deep');
  const syl = buf[i].syl;
  const step = (from, dir) => {
    let k = from + dir;
    while (k >= 0 && k < buf.length && skips(font.gdef, lookup, buf[k].g)) k += dir;
    return k >= 0 && k < buf.length && (!sameSyllable || buf[k].syl === syl) ? k : -1;
  };
  const collect = (from, dir, tests, free) => {
    const hits = [];
    let k = from;
    for (const test of tests) {
      k = step(k, dir);
      if (k < 0 || !test(buf[k].g) || !(free || allowed(buf[k]))) return null;
      hits.push(k);
    }
    return hits;
  };
  for (const sub of lookup.subs) {
    if (lookup.type === 1) {
      const g = sub.map.get(buf[i].g);
      if (g === undefined) continue;
      buf[i].g = g;
      return i + 1;
    }
    if (lookup.type === 4) {
      for (const lig of sub.map.get(buf[i].g) ?? []) {
        const hits = collect(i, 1, lig.rest.map((r) => (g) => g === r), false);
        if (!hits) continue;
        buf[i].g = lig.glyph;
        if (hits.length) {
          buf[i].ligated = true;
          buf[i].text = [...buf[i].text, ...hits.flatMap((k) => buf[k].text)];
        }
        for (const k of [...hits].reverse()) buf.splice(k, 1);
        return (hits.at(-1) ?? i) + 1 - hits.length;
      }
      continue;
    }
    for (const rule of sub.rules(buf[i].g)) {
      const rest = collect(i, 1, rule.input.slice(1), false);
      if (!rest) continue;
      const input = [i, ...rest];
      if (!collect(i, -1, rule.back, true) || !collect(input.at(-1), 1, rule.ahead, true)) continue;
      let end = input.at(-1) + 1;
      for (const [seq, nested] of rule.actions) {
        if (seq >= input.length) continue;
        const before = buf.length;
        const inner = font.gsub.lookup(nested);
        if (!skips(font.gdef, inner, buf[input[seq]].g)) substituteAt(font, buf, input[seq], inner, allowed, sameSyllable, depth + 1);
        const lost = before - buf.length;
        end -= lost;
        if (lost) input.splice(seq + 1, lost);
        for (let k = seq + 1; k < input.length; k++) input[k] -= lost;
      }
      return Math.max(end, i + 1);
    }
  }
  return 0;
}

/** Would these lookups, without any surrounding context, change exactly this glyph sequence? */
export function wouldSubstitute(font, lookups, glyphs) {
  return lookups.some((i) => {
    const { type, subs } = font.gsub.lookup(i);
    return subs.some((s) => {
      if (type === 1) return glyphs.length === 1 && s.map.has(glyphs[0]);
      if (type === 4) return (s.map.get(glyphs[0]) ?? []).some((l) => l.rest.length === glyphs.length - 1 && l.rest.every((g, k) => g === glyphs[k + 1]));
      return s.rules(glyphs[0]).some((r) => !r.back.length && !r.ahead.length && r.input.length === glyphs.length && r.input.every((test, k) => test(glyphs[k])));
    });
  });
}

/** Positions in font units: every item gets x, y (glyph origin). Returns the total advance. */
export function position(font, buf, lookups) {
  const advance = buf.map((b) => (b.hidden ? 0 : font.advance(b.g)));
  const parent = new Map();
  const isMark = (g) => font.gdef.glyphClass.get(g) === 3;
  for (const index of [...new Set(lookups)].sort((a, b) => a - b)) {
    const lookup = font.gpos.lookup(index);
    for (let i = 0; i < buf.length; i++) {
      if (skips(font.gdef, lookup, buf[i].g)) continue;
      if (lookup.type === 2) {
        let j = i + 1;
        while (j < buf.length && skips(font.gdef, lookup, buf[j].g)) j++;
        if (j >= buf.length) continue;
        const k = lookup.subs.map((s) => s.kern(buf[i].g, buf[j].g)).find((v) => v !== undefined);
        if (k) advance[i] += k;
        continue;
      }
      if (!isMark(buf[i].g)) continue;
      let j = i - 1;
      if (lookup.type === 4) while (j >= 0 && isMark(buf[j].g)) j--;
      else while (j >= 0 && skips(font.gdef, lookup, buf[j].g)) j--;
      if (j < 0 || (lookup.type === 6 && !isMark(buf[j].g))) continue;
      for (const s of lookup.subs) {
        if (!s.marks.has(buf[i].g) || !s.bases.has(buf[j].g)) continue;
        const m = s.mark(s.marks.get(buf[i].g));
        const b = s.base(s.bases.get(buf[j].g), m.cls);
        if (!b) continue;
        parent.set(i, { j, dx: b[0] - m.at[0], dy: b[1] - m.at[1] });
        break;
      }
    }
  }
  let pen = 0;
  buf.forEach((item, i) => {
    const p = parent.get(i);
    item.x = p ? buf[p.j].x + p.dx : pen;
    item.y = p ? buf[p.j].y + p.dy : 0;
    item.attached = Boolean(p);
    pen += advance[i];
  });
  return pen;
}
