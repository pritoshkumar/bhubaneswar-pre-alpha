// The great tower of Lingaraj: five-part wall from the kit, then its own spire and crown. Side and total height are given by PLAN in temple.js.
// CURVE, the crown and the place of the arch and lion on each raha follow rough pixel ratios of a dated photograph taken obliquely from below
// (WORKER_RESULT.md): shapes, not survey. Courses, storeys and all ornament are modelled.
import { makeRng, trs } from '../deps.js';
import { ribbed } from '../kit/crown.js';
import { onFace, relief } from '../kit/ornament.js';
import { pagas, rathaRing } from '../kit/plan.js';
import { gandiScale, stoneShade } from '../kit/rekha.js';
import { badaRows, badaSections, lid, skin } from '../kit/skin.js';
import { archGable, CARVED, colonette, guardian, lionBracket, roundSkin, spirePlan, STONE, wallShrine } from './stonework.js';

const CURVE = [0.07, 0.27, 8]; // nearly upright for four fifths of its height, then a sharp turn to a shoulder of 0.66
const CUSHION = 1.02; // radius of the cushion in half widths of the shoulder: 0.67 of the tower at its foot
const CROWN = 1.5; // height of the crown in radii of the cushion
const STOREYS = 10;
const COURSES = 6;

/** Storeys grow lower towards the top: height share reached after the share q of all courses. */
const rise = (q) => 1.22 * q - 0.22 * q * q;

/** Broad flat cushion with separate rounded lobes and sharp furrows. */
function cushion(b, r, y0, h, lobes) {
  const seg = 4;
  const profile = [[0.64, 0], [0.86, 0.08], [0.97, 0.28], [1, 0.52], [0.96, 0.76], [0.85, 0.93], [0.66, 1]];
  b.loft(profile.map(([x, y]) => {
    const ring = [];
    for (let i = 0; i < lobes * seg; i++) {
      const a = (i / (lobes * seg)) * Math.PI * 2;
      const k = x * r * (0.915 + 0.085 * Math.sqrt(Math.abs(Math.sin((a * lobes) / 2))));
      ring.push([Math.cos(a) * k, -Math.sin(a) * k]);
    }
    return { ring, y: y0 + y * h };
  }), { crease: 0.9 });
}

/** Neck with crouching lions and small figures under the ribbed cushion, rimmed dome, pot and pennant. Base at y = 0, stone ends at CROWN * r. */
function crown(b, r, detail, stone, flag) {
  return closeCrown(b,r,detail,stone,flag);
}

/** Slim miniature of the tower: ribbed shaft of thin courses on a moulded foot, cushion and point. Base width w, height h. */
function mini(b, w, h, detail, shade) {
  const s = gandiScale([0.04, 0.26, 5]);
  const [r, body, n] = [0.48 * w, 0.82 * h, detail ? 2 : 7];
  const rows = [];
  const push = (t, off, ao) => rows.push({ ring: rathaRing({ hx: (w / 2) * s(t), hz: (w / 2) * s(t), ratha: 3, step: 0.1 * w, off: off * w }), y: body * t, ao, mat: STONE, rgb: shade() });
  push(0, 0.05, 0.8);
  if (!detail) push(0.05, 0.05, 1);
  for (let i = 0; i < n; i++) {
    const f = i ? 0 : 0.5;
    push((i + f + 0.05) / n, -0.012, 0.65);
    if (!detail) push((i + f + 0.2) / n, 0.014, 1);
  }
  push(1, -0.02, 0.7);
  skin(b, rows);
  b.use(STONE);
  b.cap(rows[0].ring.pts, [], 0, { up: false }); // seen from the ground
  lid(b, rows.at(-1).ring, body);
  if (detail) b.lathe(0, 0, [[0.6, 0], [1, 0.35], [0.6, 0.72], [0, (0.18 * h) / r]].map(([x, y]) => [x * r, body + y * r]), 7);
  else {
    ribbed(b, [[0.62, 0.1], [0.96, 0.2], [1.04, 0.36], [0.94, 0.52], [0.6, 0.6]].map(([x, y]) => [x * r, body + y * r]), { ribs: 12, perRib: 2, depth: 0.1 });
    b.lathe(0, 0, [[0.62, 0], [0.62, 0.12]].map(([x, y]) => [x * r, body + y * r]), 8);
    b.lathe(0, 0, [[0.62, 0.58 * r], [0.2, 0.74 * r], [0.28, 0.74 * r + 0.03 * h], [0, 0.18 * h]].map(([x, y]) => [x * r, body + y]), 8);
  }
}

/** Base centre at the origin of the current frame. blind: sides hidden by the porch, left without wall ornament. */
export function drawTower(b, { side, height, wall, blind = [], flag, detail, seed }) {
  const shade = stoneShade(makeRng(seed));
  const stone = () => b.use(STONE);
  const half = side / 2;
  const unit = 0.02 * side;
  const s = gandiScale(CURVE);
  const step = 0.0425 * side;
  const plan = { hx: half, hz: half, ratha: 5, step, groove: detail ? 0 : unit };

  const r = s(1) * half * CUSHION;
  const top = height - CROWN * r;
  const rises = top - wall;
  const ring = spirePlan({ half, step, groove: 0.026 * side, chase: 0.05 * side, detail });
  const rows = [];
  const push = (q, off, ao, mat = STONE) => {
    const t = rise(q);
    rows.push({ ring: ring(s(t), off * unit), y: wall + rises * t, ao, mat, rgb: shade() });
  };
  if (detail === 2) {
    // From afar wall and spire are one skin on one plan, so that the ribs run from the ground to the crown.
    rows.push({ ring: ring(1, 0.8 * unit), y: 0, ao: 1, mat: STONE, rgb: shade() });
  } else {
    const wallRows = badaRows({ plan, h: wall, kind: 'pancha', unit, detail, cornice: 7, material: STONE, shade });
    skin(b, wallRows);
    stone();
    lid(b, wallRows.at(-1).ring, wall);
  }
  const n = STOREYS * COURSES;
  if (detail === 0) {
    for (let i = 0; i < n; i++) {
      // Thin slabs with a shadow line under each; the one that closes a storey is a strong carved band over a deeper recess.
      const course = i % COURSES === COURSES - 1
        ? [[0, -0.6, 0.42], [0.26, -0.6, 0.42], [0.36, 0.5, 1, CARVED], [0.92, 0.5, 1]]
        : [[0, -0.42, 0.55], [0.26, 0.18, 1], [0.84, 0.18, 1]];
      for (const [f, off, ao, mat] of course) push((i + f) / n, off, ao, mat);
    }
  } else {
    for (let i = 0; i < STOREYS; i++) {
      if (detail === 2) {
        // The shadow under each storey band, as light on a smooth face: the storeys stay countable across the tank.
        push(i / STOREYS, 0.1, 1);
        if (i < STOREYS - 1) push((i + 0.86) / STOREYS, 0, 0.45);
      } else for (const [f, off, ao, mat] of [[0, 0.1, 1], [0.36, 0.1, 0.95], [0.38, -0.2, 0.62], [0.42, 0.1, 1], [0.78, -0.55, 0.45], [0.85, 0.45, 1, CARVED]]) push((i + f) / STOREYS, off, ao, mat);
    }
  }
  push(1, -0.3, 0.8);
  roundSkin(b, rows);
  stone();
  lid(b, rows.at(-1).ring, top);
  b.at(trs(0, top, 0), () => crown(b, r, detail, stone, flag));

  // On each raha the great arch, and over its point a bracket with a lion that stands clear of the tower. On the side of the halls both sit high enough
  // to look out over the roof of the porch, as in the historical plate.
  const c = half - 2 * step;
  for (let k = 0; k < 4; k++) {
    const front = blind.includes(k);
    const arch = { y: (front ? 0.47 : 0.15) * rises, w: 0.54 * c, h: (front ? 0.2 : 0.23) * rises };
    const lionY = arch.y + arch.h + 1.15;
    if (detail < 2) onFace(b, k, 0, wall + arch.y, half * s(arch.y / rises), () => archGable(b, arch.w, arch.h, 1.9 * unit, -0.6, detail));
    onFace(b, k, 0, wall + lionY, half * s(lionY / rises), () => lionBracket(b, 3.1, front ? 2.7 : 2, -0.5, detail));
  }
  if (detail === 2) return;

  const all = pagas({ hx: half, hz: half, ratha: 5, step, groove: 0.026 * side });
  // Four miniature towers climb each intermediate pier; the courses of the pier itself show between them.
  for (const p of all) {
    if (p.kind !== 'anuratha') continue;
    for (let i = 0; i < 4; i++) {
      const [t0, t1] = [rise((2 * i + 0.4) / STOREYS), rise((2 * i + 1.95) / STOREYS)];
      const w = 0.245 * c * s(t0) * (1 - 0.03 * i);
      const d = p.d * s((t0 + t1) / 2) + 0.02 * w;
      const h = rises * (t1 - t0);
      onFace(b, p.side, p.t * s(t0), wall + rises * t0, d, () => mini(b, w, h, detail, shade));
    }
  }
  // Ribbed corner cushions that mark every storey.
  for (let i = 1; i <= STOREYS && !detail; i++) {
    const [a, z] = [rise((i - 0.72 / COURSES) / STOREYS), rise((i - 0.04 / COURSES) / STOREYS)];
    const k = s((a + z) / 2);
    const w = 0.17 * c * k;
    const h = rises * (z - a);
    for (const [sx, sz] of [[-1, 1], [1, 1], [1, -1], [-1, -1]]) {
      b.at(trs(sx * (c * k - 0.8 * w), wall + rises * a, sz * (c * k - 0.8 * w)), () => ribbed(b, [[w * 0.8, 0], [w * 1.16, h * 0.25], [w * 1.16, h * 0.75], [w * 0.8, h]], { ribs: 14, perRib: 2, depth: 0.12 }));
    }
  }
  // Two storeys of shrine fronts on the wall, barrel roofs below and stepped roofs above, with columns standing in the recesses between the piers.
  const sec = badaSections('pancha');
  for (const p of pagas(plan)) {
    if (blind.includes(p.side) || p.kind === 'raha') continue;
    [sec.tala, sec.upara].forEach(([f0, f1], i) => {
      const [y0, y1] = [wall * (f0 + (f1 - f0) * 0.03), wall * (f0 + (f1 - f0) * 0.97)];
      const inner = Math.sign(p.t) * (Math.abs(p.t) - p.w - 0.3 * unit);
      onFace(b, p.side, p.t, y0, p.d, () => wallShrine(b, Math.min(1.6 * p.w, 0.85 * (y1 - y0)), y1 - y0, 1.65 * unit, { detail, roof: i ? 'pidha' : 'khakhara', core: p.kind === 'kanika' ? (i ? 0 : 1) : (i ? 2 : 0) }));
      if (!detail) onFace(b, p.side, inner, 0, p.d, () => colonette(stone(), 0, 0.35 * unit, 0.45 * unit, y0 - 0.15, y1 + 0.15));
    });
  }
}

function closeCrown(b,r,detail,stone,flag) {
  const report=()=>{};
  function part(name,fn) {
    const start=b.triangleCount;
    fn();
    report(name,start,b.triangleCount);
  }
  let n=[240,48,12][detail]; const lobes=[60,24,0][detail];
  const layer=([radius,y,depth=0])=>({y:y*r,ring:Array.from({length:n},(_,i)=>{
    const a=i*2*Math.PI/n, k=r*radius*(1-depth*(1-Math.abs(Math.sin(lobes*a/2))));
    return [Math.cos(a)*k,-Math.sin(a)*k];
  })});
  let last=[.675,0];
  function span(name,rows) {
    part(name,()=>b.loft([last,...rows].map(layer),{crease:.72}));
    last=rows.at(-1);
  }
  stone();
  const far=detail===2;
  span('neck',far?[[.64,.26]]:[[.675,.04],[.62,.06],[.62,.245],[.67,.305]]);
  span('amalaka',far?[[.96,.35],[.99,.53],[.87,.64],[.76,.68]]:
    [[.86,.338,.038],[.965,.386,.053],[1,.46,.058],[.991,.545,.056],[.95,.604,.052],[.865,.657,.035],[.76,.68]]);
  span('cap',far?[[.76,.77],[.45,.91],[.145,.965]]:
    [[.765,.694],[.765,.755],[.72,.768],[.613,.835],[.46,.902],[.29,.944],[.145,.965]]);
  span('urn',far?[[.085,1.012],[.175,1.22],[.16,1.30],[.1,1.389],[.113,1.426],[.045,CROWN]]:
    [[.112,.99],[.087,1.014],[.092,1.039],[.139,1.117],[.165,1.199],[.18,1.21],[.18,1.243],[.163,1.255],[.148,1.31],[.102,1.359],[.084,1.37],[.113,1.391],[.113,1.419],[.089,1.445],[.045,CROWN]]);
  const m=(x,y)=>[x/r,CROWN+y/r];
  b.use('brass',[134,99,74]);
  if(!far)part('shoulder',()=>{
    const bottom=layer(last), step=detail?4:10;
    n/=step;
    last=m(.264,.065);
    const upper=layer(last);
    const at=(row,i)=>{const [x,z]=row.ring[i%row.ring.length];return [x,row.y,z]};
    for(let j=0;j<n;j++){
      for(let k=0;k<step;k++)b.face(at(bottom,j*step+k),at(bottom,j*step+k+1),at(upper,j+(k>=step/2?1:0)));
      b.face(at(bottom,j*step+step/2),at(upper,j+1),at(upper,j));
    }
  });
  span('metal',far?[m(.12,.29),m(.2,.47),m(.059,.56)]:
    [m(.147,.232),m(.137,.356),m(.207,.433),m(.212,.48),m(.087,.518),m(.059,.56)]);
  const top=CROWN*r+flag-.201;
  span('staff',[m(.059,flag-.201)]);
  part('tip',()=>b.lathe(0,0,[[.059,top],[0,top]],n));
  if(!far)part('loop',()=>b.tube([[0,.62,0],[0,.69,-.19],[0,.85,-.31],[0,1.055,-.30],[0,1.18,-.20],[0,1.24,0]].map(([x,y,z])=>[x,CROWN*r+y,z]),.033,detail?5:8,{caps:false}));
  b.use('cloth',[196,60,34]);
  function pennant(name,drop,length,width) {
    part(name,()=>{
      const y=top-drop;
      const a=[0,y,0],d=[0,y-width,0],tip=[.22*length,y-.69*width,length];
      b.face(a,d,tip); b.face(tip,d,a);
    });
  }
  pennant('upperFlag',.055,1.68,.56);
  pennant('lowerFlag',.78,2.65,.78);
  stone();
  if (!far) part('retained',()=>{
    const size = 0.27 * r;
    for (let k = 0; k < 4; k++) {
      b.at(trs(0, 0, 0, Math.PI / 4 + (k * Math.PI) / 2), () => b.at(trs(0, 0, 0.8 * r), () => {
        b.box(-0.3 * size, -0.1 * size, -0.35 * size, 0.3 * size, 0.02 * size, 0.34 * size);
        guardian(b, size, detail);
      }));
      if (detail === 0) onFace(b, k, 0, 0, 0.8 * r, () => {
        b.box(-0.09 * r, -0.02 * r, -0.07 * r, 0.09 * r, 0.05 * r, 0.07 * r);
        relief(b, 0.15 * r, 0.24 * r, 0.05 * r, 0.05 * r, { round: true });
      });
    }
  });
  stone();
}

