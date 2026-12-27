// Exact reviewed source-location shop bay exterior landings. Modelled construction, not surveyed shop details or private entry.
import { bbox, signedArea, contains, segIntersect } from '../../shared/poly.js';
import { prism, MAX_RISE, WALKER_RADIUS, flight } from '../../shared/colliders.js';
import { place } from './site.js';
const specs={
 'overture/18524b4b-b3db-47fb-94c8-7af4a9b814c0':{ring:[[418.261,11.199],[423.088,-2.142],[419.598,-3.404],[420.382,-5.585],[413.768,-7.976],[408.157,7.545]],threshold:17.094948596742586,bays:[[0,1.5526755961483492,2299144782,2]]},
 'overture/4be26205-fe5a-4800-a4c5-bf957ff31298':{ring:[[529.21,-174.605],[531.446,-187.934],[518.824,-190.059],[516.578,-176.73]],threshold:20.755351136823982,bays:[[2,7.321140211734473,1744282364,3],[2,11.806917226307817,3599211351,3]]},
 'overture/6bb04dbc-7393-4695-9087-d634729514cb':{ring:[[-204.234,364.414],[-190.39,364.813],[-190.024,352.181],[-203.869,351.782]],threshold:24.7740169022305,bays:[[1,2.725988115412433,2047042648,3],[1,6.508880437433295,4155283286,3],[1,10.10154288998235,620821423,3]]}
};
const overlap=(a,b)=>a.some(v=>contains(b,...v))||b.some(v=>contains(a,...v))||a.some((v,i)=>b.some((q,j)=>segIntersect(v,a[(i+1)%a.length],q,b[(j+1)%b.length])));
export function localShopLandings(p){
 const spec=specs[p.b.id];if(!spec||JSON.stringify(p.b.ring)!==JSON.stringify(spec.ring)||Math.abs(p.floors[0]-spec.threshold)>.000001||p.notches.length)return [];
 const w=p.world,existing=p.flights.flatMap(f=>flight({...f,tag:'existing'})),result=[];
 for(const [i,s,seed,N] of spec.bays){
  const e=p.edges[i],item=p.items.find(q=>q.part==='shopFront'&&q.e.i===i&&q.seed===seed&&q.w===0&&Math.abs(q.y0-spec.threshold)<.000001&&Math.abs((q.s0+q.s1)/2-s)<.000001);
  if(!e||!item||s-.6<.28||s+.6>e.len-.28)return [];
  const depth=.52+.28*(N-1),outs=Array.from({length:N},(_,j)=>depth-j*.28),reach=depth+.48,at=(ds,r)=>place(e,s+ds,r),rect=(half,r0,r1)=>[at(-half,r0),at(half,r0),at(half,r1),at(-half,r1)];
  const sweep=rect(.6+WALKER_RADIUS,0,reach+WALKER_RADIUS),bb=bbox(sweep),near=(layer,pad=0)=>w.query(layer,bb.minX-pad,bb.minZ-pad,bb.maxX+pad,bb.maxZ+pad);
  if(p.tulsi&&p.tulsi[0]+.33>=bb.minX&&p.tulsi[0]-.33<=bb.maxX&&p.tulsi[1]+.33>=bb.minZ&&p.tulsi[1]-.33<=bb.maxZ)return [];
  if(near('buildings').some(q=>q.id!==p.b.id)||near('barriers',.6).length||near('trees',2).length||near('pois',2).length||near('water').length||near('zones').length||existing.some(q=>overlap(sweep,q.ring))||result.some(q=>overlap(sweep,q.sweep)))return [];
  for(const q of near('segments',12)){const a=bbox([q.a,q.b]),h=q.edge.width/2;if(a.minX-h<=bb.maxX&&a.maxX+h>=bb.minX&&a.minZ-h<=bb.maxZ&&a.maxZ+h>=bb.minZ)return [];}
  let low=Infinity,high=-Infinity;
  for(let a=0;a<=36;a++)for(let j=0;j<=40;j++){const q=at((a/36-.5)*1.76,j/40*(reach+WALKER_RADIUS)),g=w.groundAt(...q);if(g.kind!=='yard'||g.item?.parking||w.waterAt(...q)||!w.inCoverage(...q))return [];low=Math.min(low,g.y);high=Math.max(high,g.y);}
  const y0=Math.min(...[-.6,0,.6].flatMap(ds=>[0,...outs].map(r=>w.groundAt(...at(ds,r)).y))),rise=(spec.threshold-y0)/N;
  if(!(rise>0&&rise<=MAX_RISE)||y0+rise-low>MAX_RISE||high>=spec.threshold)return [];
  const ring=(r0,r1)=>{const q=rect(.6,r0,r1);return signedArea(q)>0?q:q.reverse();};
  result.push({edge:i,s,seed,N,y0,rise,sweep,parts:outs.map((dep,j)=>({ring:ring(0,dep),tread:ring(outs[j+1]??0,dep),top:y0+rise*(j+1)}))});
 }
 return result;
}
export function localShopLandingsOf(p,mesh){
 const mat=p.shopLandings?.length?mesh?.use(p.look.plinth.mat,p.look.plinth.rgb):null;
 return (p.shopLandings??[]).flatMap(q=>q.parts.map((v,i)=>{const base=q.y0-.3;if(mat)mat.prism(v.tread,i===0?base:q.y0,v.top);return prism(v.ring,base,v.top,`building:${p.b.id}:steps:local-shop-landing:${q.edge}:${q.seed}`,true);}));
}
