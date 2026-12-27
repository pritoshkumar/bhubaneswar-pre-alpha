// Modelled exterior landing for one independently verified source-exact roof. Not a surveyed stair or a private interior.
import { bbox, signedArea } from '../../shared/poly.js';
import { prism, MAX_RISE, WALKER_RADIUS } from '../../shared/colliders.js';
import { place } from './site.js';
const ID='overture/0340997c-866c-42e1-a8a2-151266f18195';
const RING=[[634.647,-184.373],[641.062,-183.919],[641.563,-190.849],[635.148,-191.303]];
const WIDTH=1.2, OUT=[1.08,.80,.52], APPROACH=1.56;
export function localLanding(p){
 if(p.b.id!==ID||JSON.stringify(p.b.ring)!==JSON.stringify(RING)||p.flights.length||p.notches.length||!p.recess)return null;
 const e=p.edges[1],d=p.items.find(q=>q.part==='door'&&q.e.i===1&&Math.abs(q.y0-p.floors[0])<.02&&q.w<0);
 if(!e||!d||!p.items.some(q=>q.part==='screen'&&q.e.i===1))return null;
 const s=(d.s0+d.s1)/2;if(Math.abs(s-1.3657053756565103)>.001)return null;
 const at=(ds,r)=>place(e,s+ds,r), w=p.world, rect=(half,r0,r1)=>[at(-half,r0),at(half,r0),at(half,r1),at(-half,r1)];
 const bb=bbox(rect(WIDTH/2+WALKER_RADIUS,-WALKER_RADIUS,APPROACH+WALKER_RADIUS));
 const nearby=(layer,pad=0)=>w.query(layer,bb.minX-pad,bb.minZ-pad,bb.maxX+pad,bb.maxZ+pad);
 // Conservative whole approach AABB exclusions and fine native ground samples; no cut into roads, other property, water or precinct.
 if(nearby('buildings').some(q=>q.id!==ID)||nearby('barriers',.6).length||nearby('trees',2).length||nearby('pois',2).length||nearby('water').length||nearby('zones').length)return null;
 // Segment AABBs expanded by their modeled half-width; conservative false negatives are permitted, not road encroachment.
 for(const q of nearby('segments',12)){const a=bbox([q.a,q.b]),h=q.edge.width/2; if(a.minX-h<=bb.maxX&&a.maxX+h>=bb.minX&&a.minZ-h<=bb.maxZ&&a.maxZ+h>=bb.minZ)return null;}
 let low=Infinity, high=-Infinity;
 for(let i=0;i<=36;i++)for(let j=0;j<=40;j++){const q=at((i/36-.5)*(WIDTH+2*WALKER_RADIUS),(j/40)*(APPROACH+WALKER_RADIUS));const g=w.groundAt(...q);if(g.kind!=='yard'||g.item?.parking||w.waterAt(...q)||!w.inCoverage(...q))return null;low=Math.min(low,g.y);high=Math.max(high,g.y);}
 const y0=Math.min(...[-.6,0,.6].flatMap(ds=>[0,.52,.80,1.08].map(r=>w.groundAt(...at(ds,r)).y))), rise=(p.floors[0]-y0)/3;
 if(!(rise>0&&rise<=MAX_RISE)||y0+rise-low>MAX_RISE||high>=p.floors[0])return null;
 const ring=(r0,r1)=>{const q=rect(WIDTH/2,r0,r1);return signedArea(q)>0?q:q.reverse();};
 return {y0,rise,parts:OUT.map((dep,i)=>({ring:ring(0,dep),tread:ring(OUT[i+1]??0,dep),top:y0+rise*(i+1)}))};
}
export function localLandingOf(p,mesh){
 const q=p.localLanding;if(!q)return [];
 const mat=mesh?.use(p.look.plinth.mat,p.look.plinth.rgb),base=q.y0-.3;
 return q.parts.map((v,i)=>{if(mat)mat.prism(v.tread,i===0?base:q.y0,v.top);return prism(v.ring,base,v.top,`building:${p.b.id}:steps:local-landing`,true);});
}
