// Site-specific architectural interpretation. Odisha Review Apr-May 2020 pp27–28:
// seven-ratha bada, five-ratha gandi, ten corner bhumis and five stronger barandis,
// raha anga-sikharas. No invented figures or survey dimensions. Existing PLAN retained.
import { makeRng, trs } from '../deps.js';
import { addCrown, crownHeight, ribbed } from '../kit/crown.js';
import { addMini, gandiScale, stoneShade } from '../kit/rekha.js';
import { mundi, onFace } from '../kit/ornament.js';
import { pagas, rathaRing, ringWithChases } from '../kit/plan.js';
import { badaRows, badaSections, lid, skin } from '../kit/skin.js';

export function addAnantaRekha(b, {side:size,height,badaRatio,curve,crownScale,seed,blind,flag,detail,material,tint,soot}) {
  const shade=stoneShade(makeRng(seed),tint);
  const stone=()=>b.use(material,tint);
  const h=size/2, unit=.02*size;
  const hb=height*badaRatio;
  const s=gandiScale(curve);
  const r=s(1)*h*crownScale*1.12, top=height-crownHeight(r), hg=top-hb;
  const basePlan={hx:h,hz:h,ratha:detail===2?3:7,step:detail===2?.04*size:.085*size/3,groove:detail===0?.012*size:0};
  const baseRows=badaRows({plan:basePlan,h:hb,kind:'pancha',unit,detail,foot:'carved',cornice:5,material,shade});
  skin(b,baseRows,{soot:soot&&{...soot,top:hb}});
  // Cap each closed mass at the transition; the upper profile starts on the cap
  // and the tiny cornice inset retains the same outer rectangle.
  stone(); lid(b,baseRows.at(-1).ring,hb);
  const plan={hx:h,hz:h,ratha:detail===2?3:5,step:detail===2?.04*size:.085*size/2};
  const ring=(t,off=0)=>{const k=s(t)*.99;return ringWithChases({...plan,hx:h*k,hz:h*k,step:plan.step*k,off,groove:detail===2?0:.016*size*k,chase:detail===2?undefined:.035*size*k,chaseAo:.32});};
  const rows=[];
  const push=(t,o,ao,mat=material)=>rows.push({ring:ring(t,o),y:hb+hg*t,ao,mat,rgb:shade()});
  push(0,0,.85);
  const n=detail===2?5:10;
  for(let i=0;i<n;i++){
    const a=i/n, strong=i%2===1;
    if(detail===0){
      push(a+.10/n,-.22*unit,.70);
      push(a+.24/n,0,1);
      push(a+.73/n,0,1);
      push(a+.88/n,strong?.34*unit:.12*unit,strong?.85:1,strong?'sandstone_carved':material);
      push(a+.97/n,strong?.34*unit:.12*unit,1);
    } else if(detail===1){
      push(a+.24/n,0,1);
      if(strong)push(a+.88/n,.24*unit,.9,'sandstone_carved');
    } else push(a+.85/n,0,1);
  }
  push(1,0,.8);skin(b,rows);stone();lid(b,rows.at(-1).ring,top);
  b.at(trs(0,top,0),()=>addCrown(b,{radius:r,detail,flag,stone}));
  if(detail===2)return;
  // One architectural miniature at each exposed central projection; no invented occupants.
  for(const p of pagas(plan).filter(p=>p.kind==='raha'&&!blind.includes(p.side))){
    const w=.18*size,t=.055,d=p.d*s(t+.07)*.99-w*.28;
    onFace(b,p.side,0,hb+hg*t,d,()=>addMini(b,w,.31*hg,detail,{curve,stone}));
  }
  stone();
  // Ten corner cushions; visible stone courses, not an invented sculptural program.
  if(detail===0){
    const kan=pagas(plan).find(p=>p.kind==='kanika');
    for(let i=1;i<=10;i++){
      const t=(i-.25)/10,k=s(t)*.99,w=kan.w*k*.80,dy=hg*.035;
      for(const x of [-1,1])for(const z of [-1,1]){
        const p=(h-2*plan.step)*k-w*.75;
        b.at(trs(x*p,hb+hg*t-dy/2,z*p),()=>ribbed(b,[[w*.80,0],[w*1.03,dy*.25],[w*1.03,dy*.75],[w*.80,dy]],{ribs:10,depth:.10}));
      }
    }
    // Source documents actual carved niches; unoccupied simplified architectural frames only.
    const bands=badaSections('pancha');
    for(const p of pagas(basePlan).filter(p=>!blind.includes(p.side)&&p.kind!=='raha')){
      for(const [i,band] of [bands.tala,bands.upara].entries()){
        const [a,c]=band, hh=(c-a)*hb*.83,w=Math.min(p.w*1.52,hh*.6);
        onFace(b,p.side,p.t,hb*a+.07*hh,p.d,()=>mundi(stone(),w,hh,1.2*unit,{roof:i?'pidha':'khakhara',figure:false}));
      }
    }
  }
}