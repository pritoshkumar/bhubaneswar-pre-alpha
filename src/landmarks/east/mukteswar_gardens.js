// Documented lawn/hedge character F-MUKT-005, not measured individual plants.
// Only four mapped Mukteswar gardens; no towers, walls, paths, trees, or access changes.
import { bbox, contains, closestOnRing } from '../../shared/poly.js';
import { makeRng } from '../../shared/rng.js';
import { chunkBounds } from '../../world/world.js';
import { SPECIES } from '../../ecology/species.js';
import { plantMesh } from '../../ecology/shapes.js';
import { trs } from '../../shared/mesh.js';
export const MUKTESWAR_GARDENS = Object.freeze(['way/232447073','way/232447082','way/232447090','way/232447099']);
const RINGS = new Set(MUKTESWAR_GARDENS);
const STEP = 0.72, INSET = 1.35, OUTSET = 2.06, CLEAR = 1.25;
const DIRS = Array.from({length:16}, (_,k)=>[Math.cos(k*Math.PI/8),Math.sin(k*Math.PI/8)]);
const cached = new WeakMap();
export function mukteswarGardenRecords(world,cx,cz,lod=0){
  if(lod>1) return [];
  const b=chunkBounds(cx,cz);
  if(b.maxX<200 || b.minX>304 || b.maxZ< -222 || b.minZ> -145) return [];
  let all=cached.get(world);
  if(!all){
    all=[];
    const precinct=world.landmarks.mukteswar?.precinct;
    if(!precinct) return [];
    for(const g of world.green.areas.filter(a=>RINGS.has(a.id)&&a.kind==='garden'&&a.src==='mapped')){
      const r=g.outer, q=bbox(r);
      for(let i=Math.ceil(q.minX/STEP);i*STEP<q.maxX;i++) for(let j=Math.ceil(q.minZ/STEP);j*STEP<q.maxZ;j++){
        const rng=makeRng('mukteswar-garden-detail-v1',g.id,i,j);
        const x=i*STEP+rng.range(-.10,.10),z=j*STEP+rng.range(-.10,.10);
        if(!contains(r,x,z)||!contains(precinct.ring,x,z)) continue;
        const edge=closestOnRing(r,x,z).d;
        if(edge<INSET||edge>OUTSET) continue;
        if(precinct.gates.some(k=>Math.hypot(x-k.at[0],z-k.at[1])<4)) continue;
        if(closestOnRing(precinct.ring,x,z).d<1.5) continue;
        if(world.waterAt(x,z)||world.groundAt(x,z).kind!=='garden') continue;
        if(DIRS.some(([dx,dz])=>{const a=x+dx*CLEAR,b=z+dz*CLEAR;return !contains(r,a,b)||world.groundAt(a,b).kind!=='garden'||world.waterAt(a,b)})) continue;
        if(world.query('buildings',x-3,z-3,x+3,z+3).some(f=>contains(f.ring,x,z)||closestOnRing(f.ring,x,z).d<2.5)) continue;
        // Low yielding herbs, not solid shrubs or woody hedges; modeled border rows inside grounds already walkable.
        const species='herb',sp=SPECIES[species],scale=rng.range(.63,.92);
        all.push({x,z,y:world.groundAt(x,z).y,species,variant:rng.int(0,sp.variants-1),scale,yaw:rng.range(0,Math.PI*2),tint:rng.range(.79,.99),src:'modelled',setting:'park',gardenId:g.id,mid:rng.chance(.34)});
      }
    }
    cached.set(world,all);
  }
  return all.filter(p=>p.x>=b.minX&&p.x<b.maxX&&p.z>=b.minZ&&p.z<b.maxZ&&(lod===0||p.mid));
}
// Landmark-native instance batch. Separate from ecology's global precinct-exclusion contract.
// Existing herb archetype is non-solid by definition; no physics, path or world-layer mutation.
export function gardenMeshes(world,cx,cz,lod){
  const groups=new Map();
  for(const p of mukteswarGardenRecords(world,cx,cz,lod)){
    const key=`mukteswar_garden_${p.species}_${p.variant}`;
    if(!groups.has(key)) groups.set(key,[]);
    groups.get(key).push(p);
  }
  return {meshes:[],instances:[...groups].map(([archetype,ps])=>({
    archetype,count:ps.length,
    matrices:Float32Array.from(ps.flatMap(p=>trs(p.x,p.y,p.z,p.yaw,p.scale))),
    tints:Uint8Array.from(ps.flatMap(p=>{const t=Math.round(255*p.tint);return [t,Math.min(255,t+6),Math.round(t*.95)]})),
  }))};
}
// Unique module-local aliases keep landmark-only native inspection valid without changing ecology's archetypes.
export const gardenArchetypes=Object.fromEntries(Array.from({length:SPECIES.herb.variants},(_,v)=>[
  `mukteswar_garden_herb_${v}`,{castShadow:false,sway:.025,lods:[22,70,Infinity].map((maxDist,lod)=>{let mesh;return {maxDist,build:()=>mesh??=plantMesh('herb',v,lod)}})}
]));