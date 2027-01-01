// The torana of Mukteswar: a free-standing carved arch in front of the opening of the octagonal wall.
// Documented or seen (F-MUKT-003, 004): two thick polygonal pillars on square carved bases, rounded arch, makara ends,
// small finial, reddish stone. No source gives its size: every dimension below is modelled.
import { cyl, multiply, prism, rotation, trs } from '../deps.js';
import { relief, mundi } from '../kit/ornament.js';
import { ribbed } from '../kit/crown.js';
import { rect } from '../kit/site.js';
import { PLAN } from './mukteswar.js';

export const TORANA = {
  z: PLAN.octagon.z0 - 0.72, // just outside the wall opening
  pillar: 1.42, base: 0.8, baseH: 0.78, shaft: 0.33, spring: 2.42, depth: 0.58,
  inner: [1.06, 0.82], outer: [1.8, 1.42], // half axes of the arch
};
const T = TORANA;
const STONE = 'sandstone_red';
const TINT = [255, 226, 196];

export function draw(b, detail) {
  b.at(trs(0, 0, T.z), () => {
    b.use(STONE, TINT);
    for (const s of [-1, 1]) b.at(trs(s * T.pillar, 0, 0), () => pillar(b, detail));
    arch(b, detail);
  });
}

function pillar(b, detail) {
  const h = T.base / 2;
  if (detail === 2) {
    b.box(-h, -0.4, -h, h, T.baseH, h, ['bottom']);
    b.cylinder(0, 0, T.shaft * 1.06, T.baseH, T.spring, 6);
    return;
  }
  const steps = [[1, -0.4, 0.14], [0.86, 0.14, 0.2], [0.94, 0.2, 0.3], [0.82, 0.3, 0.62], [0.96, 0.62, 0.7], [0.86, 0.7, T.baseH]];
  for (const [k, y0, y1] of steps) b.box(-h * k, y0, -h * k, h * k, y1, h * k, y0 < 0 ? ['bottom'] : []);
  // Source-specific architectural reading, Cornish 1892 (PD) and 2017 dated reference:
  // panel-shaped miniature architectural relief on all four square-base faces. Original nonfigural
  // approximation; fitted inside existing base envelope, not an exact iconographic reconstruction.
  for (let i = 0; i < 4; i++) b.at(trs(0, 0, 0, i * Math.PI / 2), () => {
    b.at(trs(0, 0.16, h * 0.85), () => mundi(b, 0.34, 0.54, 0.058, { figure:false }));
    if (detail === 0) for (const k of [-1,1]) b.at(trs(k*0.225, 0.25, h*0.84), () => mundi(b, 0.11, 0.38, 0.050, { figure:false }));
  });
  // Sixteen flat sides; bands of beads and hanging loops break the shaft.
  const r = T.shaft;
  const sides = detail ? 8 : 16;
  const poly = (k) => Array.from({ length: sides }, (_, i) => [Math.cos((i / sides) * Math.PI * 2) * r * k, -Math.sin((i / sides) * Math.PI * 2) * r * k]);
  const y = (f) => T.baseH + (2.04 - T.baseH) * f;
  const prof = [[1.1, 0], [1.1, 0.06], [0.98, 0.08], [0.98, 0.4], [1.07, 0.42], [1.07, 0.48], [0.97, 0.5], [0.95, 0.82], [1.06, 0.84], [1.06, 0.92], [0.94, 0.94], [0.94, 1]];
  b.loft(prof.map(([k, f]) => ({ ring: poly(k), y: y(f) })), { crease: 0.2 });
  if (detail === 0) {
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      b.ellipsoid(Math.cos(a) * r, y(0.45), Math.sin(a) * r, 0.045, 0.045, 0.045, 6, 4);
      if (i % 2) continue;
      const loop = [0, 0.5, 1, 1.5, 2].map((k) => [Math.cos(a + (k * Math.PI) / 16) * r * 1.02, y(0.82) - 0.2 * (1 - (k - 1) ** 2), Math.sin(a + (k * Math.PI) / 16) * r * 1.02]);
      b.tube(loop, 0.016, 4, { caps: false });
    }
  }
  // Pendant garland immediately below the capital, not a full-shaft fictitious ornament.
  // Original recessed beads and linked U profiles; the face radius stays inside existing shaft solid.
  if (detail === 0) for (let i = 0; i < 12; i++) {
    const a = i * Math.PI / 6;
    const curve = Array.from({length:9}, (_,j) => {
      const t=j/8, theta=a+(t-.5)*.43, rr=r*1.025;
      return [Math.cos(theta)*rr,1.99-.205*Math.sin(Math.PI*t)**.74,Math.sin(theta)*rr];
    });
    b.tube(curve,.011,5,{caps:false});
    b.tube(curve.map(([x,y,z])=>[x*.985,y+.026,z*.985]),.010,5,{caps:false});
  }
  // Both dated photographs show separate ribbed neck cushion, a narrow neck, and a
  // much wider shallow upper stone dish. Exact radius is modelled. Added spread starts
  // above 2.27m, well above ordinary body height, with original spring unchanged.
  const lower = [[r*.94,2.04],[r*1.07,2.055],[r*1.21,2.083],[r*1.26,2.111],[r*1.21,2.144],[r*1.06,2.16]];
  if(detail) b.lathe(0,0,lower,12); else ribbed(b,lower,{ribs:28,perRib:3,depth:.075});
  b.lathe(0,0,[[r*1.06,2.16],[r*1.0,2.18],[r*1.08,2.195],[r*1.04,2.21],[r*1.16,2.25],[r*1.31,2.27]],detail?12:24);
  const dish=[[r*1.31,2.27],[r*1.53,2.286],[r*1.66,2.318],[r*1.69,2.35],[r*1.68,2.375],[r*1.56,2.398],[r*1.48,T.spring]];
  if(detail)b.lathe(0,0,dish,12);else ribbed(b,dish,{ribs:32,perRib:3,depth:.047});
  b.lathe(0,0,[[r*1.48,T.spring],[0,T.spring]],detail?12:24);
}

function arch(b, detail) {
  const n = [40, 14, 8][detail];
  const at = (a, [rx, ry], lift = 0) => [Math.cos(a) * (rx + lift), T.spring + Math.sin(a) * (ry + lift)];
  // Outer edge rises slightly in the middle, where the finial stands.
  const crest = (a) => 0.16 * Math.exp(-(((a - Math.PI / 2) / 0.3) ** 2));
  const band = (lo, hi, z, raise, recess = false) => {
    for (let i = 0; i < n; i++) {
      const [a0, a1] = [(i / n) * Math.PI, ((i + 1) / n) * Math.PI];
      const P = [at(a0, lo), at(a0, hi, raise ? crest(a0) : 0), at(a1, hi, raise ? crest(a1) : 0), at(a1, lo)];
      const f = (k, s) => [P[k][0], P[k][1], s * z];
      b.quad(f(0, 1), f(1, 1), f(2, 1), f(3, 1));
      b.quad(f(3, -1), f(2, -1), f(1, -1), f(0, -1));
      b.quad(f(1, 1), f(1, -1), f(2, -1), f(2, 1));
      if (!recess) {
        b.quad(f(0, -1), f(0, 1), f(3, 1), f(3, -1), { ao: [0.7, 0.7, 0.7, 0.7] });
      } else {
        // Cross-depth rebates in the solid soffit, not openings through the arch.
        // The original inner opening is preserved at both faces; all recesses lift
        // the underside into the existing stone envelope. Actual depths are modelled.
        const prof = soffit(z);
        const inner = (a, [zz, lift]) => [...at(a, lo, lift), zz];
        for (let j = 1; j < prof.length; j++) {
          const k = prof[j - 1], m = prof[j];
          b.quad(inner(a0, k), inner(a0, m), inner(a1, m), inner(a1, k), { ao: [0.66, 0.66, 0.66, 0.66] });
        }
      }
    }
    // Undersides at both springings.
    const y = T.spring;
    if (!recess) {
      b.quad([lo[0], y, -z], [hi[0], y, -z], [hi[0], y, z], [lo[0], y, z]);
      b.quad([-hi[0], y, -z], [-lo[0], y, -z], [-lo[0], y, z], [-hi[0], y, z]);
    } else {
      const prof = soffit(z);
      for (let j = 1; j < prof.length; j++) {
        const [a, p] = prof[j - 1], [c, q] = prof[j];
        b.quad([lo[0]+p,y,a],[hi[0],y,a],[hi[0],y,c],[lo[0]+q,y,c]);
        b.quad([-hi[0],y,a],[-lo[0]-p,y,a],[-lo[0]-q,y,c],[-hi[0],y,c]);
      }
    }
  };
  const mix = (f) => [0, 1].map((k) => T.inner[k] + (T.outer[k] - T.inner[k]) * f);
  // Three internal courses, visible in the 2007 and 2013 photographs.
  const soffit = z => [[-z,0],[-z*.81,0],[-z*.72,.045],[-z*.52,.045],[-z*.42,.015],
    [-z*.20,.015],[-z*.12,.068],[z*.12,.068],[z*.20,.015],[z*.42,.015],
    [z*.52,.045],[z*.72,.045],[z*.81,0],[z,0]];
  band(T.inner, T.outer, T.depth / 2, true, detail === 0);
  const peak = T.spring + T.outer[1] + crest(Math.PI / 2);
  const seg = [14, 8, 5][detail];
  b.lathe(0, 0, [[0.2, peak - 0.06], [0.24, peak + 0.04], [0.1, peak + 0.1], [0.15, peak + 0.2], [0.05, peak + 0.3], [0, peak + 0.4]], seg);
  for (const s of [-1, 1]) b.at(trs(s * T.outer[0], T.spring, 0, s > 0 ? 0 : Math.PI), () => makara(b, detail));
  if (detail) return;
  band(mix(0.06), mix(0.18), T.depth / 2 + 0.035, false);
  band(mix(0.82), mix(0.95), T.depth / 2 + 0.05, false);
  // Real front reads as three framed medallions: high central and two low
  // springing-side ones. Use original nonfigural recessed-looking relief
  // instead of five equal round knobs; no deity identities invented.
  // Ring positions and depths are modelled from the published facing photos.
  for (const sign of [1,-1]) {
    for (const [f, rx, ry] of [[.075,.131,.146],[.5,.152,.170],[.925,.131,.146]]) {
      const [x,y] = at(f * Math.PI,mix(.52));
      const z=sign*(T.depth/2+.016), ar=14;
      b.use(STONE,TINT.map(v=>v*.72),.72);
      b.ellipsoid(x,y,z,rx*.70,ry*.70,.014,10,4);
      b.use(STONE,TINT);
      for(const [sc,r] of [[1,.018],[.79,.011]]) {
        const points=Array.from({length:ar+1},(_,i)=>{
          const a=2*Math.PI*i/ar;
          return [x+rx*sc*Math.cos(a),y+ry*sc*Math.sin(a),z+sign*.017];
        });
        b.tube(points,r,5,{caps:false});
      }
      b.ellipsoid(x,y,z+sign*.016,.042,.051,.014,8,4);
    }
  }
  // Carved concentric vegetal/bead bands on the two visible arch faces. The historic
  // stone itself carries scrolls, not a photo texture. Preserve the existing figural
  // shoulder silhouettes and bosses (identities not reconstructed), and opening.
  for (const sign of [1,-1]) for (let i=1;i<21;i++) {
    const a=i*Math.PI/22, z=sign*(T.depth/2+.041);
    const [x,y]=at(a,mix(.29));
    const tng=[-Math.sin(a),Math.cos(a)], rad=[Math.cos(a),Math.sin(a)];
    const curve=Array.from({length:13},(_,j)=>{
      const t=j/12, ang=(sign*i%2===0?1:-1)*t*Math.PI*1.6;
      const rr=.071*(.96-.62*t);
      return [x+rr*(Math.cos(ang)*rad[0]+Math.sin(ang)*tng[0]),y+rr*(Math.cos(ang)*rad[1]+Math.sin(ang)*tng[1]),z];
    });
    b.tube(curve,.0105,5,{caps:false});
    const [u,v]=at(a,mix(.73));
    b.ellipsoid(u,v,sign*(T.depth/2+.022),.023,.023,.023,6,4);
  }
  // Reclining figures on the shoulders, without attributes.
  for (const s of [-1, 1]) {
    const a = Math.PI / 2 - s * 0.62;
    const [x, y] = at(a, T.outer, 0.07);
    b.at(multiply(trs(x, y, 0), rotation(0, 0, 1, a + (s > 0 ? 0 : Math.PI))), () => b.at(trs(0, -0.32, 0), () => relief(b, 0.26, 0.64, 0.13, 0, { round: true })));
  }
}

/**
 * Makara head looking along +x from the foot of the arch: open jaw with teeth, trunk curling up and back, bulging eye, ear and a
 * collar of leaves. Its presence is documented (F-MUKT-004); this shape is an original, modelled design.
 */
function makara(b, detail) {
  if (detail === 2) {
    b.ellipsoid(0.05, 0.3, 0, 0.26, 0.2, 0.22, 6, 4);
    b.box(0.15, 0.3, -0.07, 0.46, 0.5, 0.07);
    b.box(0.1, 0.03, -0.07, 0.42, 0.15, 0.07);
    return;
  }
  const near = detail === 0;
  const seg = near ? 14 : 6;
  const e = (x, y, z, rx, ry, rz, g = seg, r = near ? 8 : 4) => b.ellipsoid(x, y, z, rx, ry, rz, g, r);
  const both = (fn) => [-1, 1].forEach(fn);
  e(0.02, 0.33, 0, 0.23, 0.2, 0.22);
  // Upper jaw running out into the trunk.
  const trunk = near
    ? [[0.08, 0.36], [0.2, 0.365], [0.3, 0.375], [0.39, 0.405], [0.455, 0.465], [0.475, 0.545], [0.44, 0.62], [0.37, 0.65], [0.305, 0.615], [0.3, 0.55], [0.345, 0.525]]
    : [[0.08, 0.36], [0.3, 0.375], [0.46, 0.47], [0.44, 0.62], [0.31, 0.61]];
  b.tube(trunk.map(([x, y]) => [x, y, 0]), (t) => 0.135 - 0.1 * t ** 0.8, near ? 12 : 6);
  // Lower jaw dropped wide open, chin turned up.
  b.tube((near ? [[-0.02, 0.16], [0.1, 0.115], [0.22, 0.09], [0.33, 0.095], [0.41, 0.14], [0.435, 0.19]] : [[-0.02, 0.16], [0.2, 0.09], [0.42, 0.15]]).map(([x, y]) => [x, y, 0]), (t) => 0.095 - 0.055 * t, near ? 10 : 5);
  if (!near) return;
  b.use(STONE, TINT.map((v) => v * 0.42), 0.35);
  e(0.1, 0.225, 0, 0.17, 0.075, 0.13); // throat in shadow
  b.use(STONE, TINT);
  b.tube([[0.1, 0.18, 0], [0.24, 0.185, 0], [0.35, 0.21, 0]], (t) => 0.035 - 0.018 * t, 7);
  both((k) => {
    for (let i = 0; i < 5; i++) {
      const x = 0.15 + 0.055 * i;
      const z = k * (0.098 - 0.011 * i);
      const y = 0.285 + 0.012 * i;
      b.tube([[x, y, z], [x + 0.008, y - 0.065, z]], (t) => 0.02 - 0.017 * t, 5); // upper teeth
      if (i < 4) b.tube([[x + 0.03, 0.135, z * 0.72], [x + 0.034, 0.195, z * 0.72]], (t) => 0.016 - 0.013 * t, 5);
    }
    b.tube([[0.33, 0.34, k * 0.06], [0.355, 0.255, k * 0.075], [0.335, 0.2, k * 0.075]], (t) => 0.026 - 0.02 * t, 6); // tusk
    // Eye under a heavy brow that sweeps back into the ear.
    e(0.13, 0.4, k * 0.155, 0.052, 0.048, 0.04, 10, 6);
    e(0.148, 0.4, k * 0.187, 0.022, 0.022, 0.014, 8, 5);
    b.tube([[0.24, 0.41, k * 0.13], [0.16, 0.475, k * 0.165], [0.05, 0.485, k * 0.185], [-0.05, 0.45, k * 0.21]], (t) => 0.026 + 0.012 * Math.sin(t * Math.PI), 7);
    b.tube([[-0.03, 0.42, k * 0.2], [-0.07, 0.53, k * 0.24], [-0.01, 0.62, k * 0.235], [0.05, 0.6, k * 0.22]], (t) => 0.05 - 0.034 * t, 7);
    e(0.345, 0.452, k * 0.055, 0.03, 0.026, 0.022, 8, 5); // nostril
  });
  // Collar of leaves where the neck grows out of the arch.
  for (let i = 0; i < 11; i++) {
    const a = -1.9 + (i / 10) * 3.8;
    const [y, z] = [0.29 + Math.cos(a) * 0.215, Math.sin(a) * 0.265];
    b.at(multiply(trs(-0.05, y, z), rotation(1, 0, 0, a)), () => e(-0.02, 0.05, 0, 0.045, 0.085, 0.05, 7, 5));
  }
}

export function solids() {
  const tag = 'mukteswar:torana';
  const h = T.base / 2;
  const out = [];
  for (const s of [-1, 1]) {
    const x = s * T.pillar;
    out.push(prism(rect(x - h, T.z - h, x + h, T.z + h), -0.4, T.baseH, tag), cyl(x, T.z, T.shaft * 1.1, T.baseH - 0.1, T.spring, tag));
  }
  // Head room under the arch: 2.42 m at the pillars, 3.24 m in the middle; the solid starts at the lower figure.
  out.push(prism(rect(-2.3, T.z - T.depth / 2, 2.3, T.z + T.depth / 2), T.spring, T.spring + T.outer[1] + 0.3, tag));
  return out;
}
