// Lingaraj east entrance inner pair. Sides as viewed from outside.
// Same arguments as kit/ornament.lion. No world state or transform inference.
export const leftGuardian = figure([48,144,171],[110,167,187]);
export const rightGuardian = figure([193,51,78],[117,171,129]);

function figure(top,trim) {
  return function lion(b,s,{quality=1,paint}={}) {
    const fine=quality===2, close=quality>0;
    const color=rgb=>{ if(paint) b.use('plaster_paint',rgb); };
    const coat=()=>paint?.coat?.(), dark=()=>paint?.dark?.();
    const white=()=>paint?.white?.(), copper=()=>paint?.mane?.();
    const red=()=>color([176,41,65]);
    const both=fn=>{ for(const k of [-1,1]) fn(k); };
    const oval=(x,y,z,w,h,d,n=8,r=4)=>
      b.ellipsoid(s*x,s*y,s*z,s*w,s*h,s*d,n,r);
    const cord=(points,r,n=5)=>b.tube(points.map(p=>p.map(v=>s*v)),r*s,n);

    // Closed horizontal courses [height, half width, half depth, forward offset].
    // Adjacent courses determine the change of girth and lean for normals.
    function carve(rows,n) {
      const rings=rows.map(([y,w,d,z],i)=>{
        const lo=rows[Math.max(0,i-1)], hi=rows[Math.min(rows.length-1,i+1)];
        return Array.from({length:n},(_,j)=>{
          const a=2*Math.PI*j/n, u=Math.sin(a), v=Math.cos(a);
          const nx=d*u, nz=w*v;
          const ny=-(nx*u*(hi[1]-lo[1])+nz*(v*(hi[2]-lo[2])+hi[3]-lo[3]))/(hi[0]-lo[0]);
          const l=Math.hypot(nx,ny,nz);
          return b.vertex(s*w*u,s*y,s*(z+d*v),nx/l,ny/l,nz/l,s*w*u,s*y);
        });
      });
      rings.forEach((row,i)=>{
        if(i) {
          const prev=rings[i-1];
          row.forEach((p,j)=>{
            const t=(j+1)%n;
            b.tri(prev[j],prev[t],row[t]);
            b.tri(prev[j],row[t],p);
          });
        }
        if(!i || i===rows.length-1) {
          const [y,w,d,z]=rows[i], c=b.vertex(0,y*s,z*s,0,i?1:-1,0,0,0);
          const rim=row.map((_,j)=>{
            const a=2*Math.PI*j/n, x=w*Math.sin(a), dz=d*Math.cos(a);
            return b.vertex(x*s,y*s,(z+dz)*s,0,i?1:-1,0,x*s,dz*s);
          });
          rim.forEach((p,j)=>{
            const q=rim[(j+1)%n];
            if(i) b.tri(c,p,q);
            else b.tri(c,q,p);
          });
        }
      });
    }

    coat();
    const sides=fine?16:close?8:5;
    carve([[.035,.116,.128,-.112],[.135,.166,.196,-.096],
      [.34,.201,.228,-.005],[.485,.196,.191,.014],[.595,.151,.144,.022]],sides);
    carve([[.526,.116,.116,.094],[.624,.176,.176,.083],
      [.76,.178,.181,.061],[.86,.141,.144,.042]],sides);
    both(k=>{
      oval(k*.151,.148,-.117,.098,.148,.167,fine?10:5,fine?5:3);
      oval(k*.159,.055,.165,.091,.055,.148,fine?10:6,close?4:2);
    });
    // Both raise the same paw. The opposite limb bears down onto the foot.
    const limb=fine?8:4;
    cord([[-.159,.114,-.12],[-.159,.076,.178]],.065,limb);
    cord([[.14,.431,.058],[.155,.256,.12],[.159,.061,.17]],.065,limb);
    cord([[-.143,.455,.056],[-.169,.342,.151],[-.164,.45,.259]],.066,limb);
    oval(-.164,.469,.279,.079,.062,.077,close?8:5,close?4:2);
    oval(0,.653,.263,.14,.066,.109,fine?12:6,close?5:3);
    dark();
    oval(0,.601,.27,.155,.039,.076,close?8:6,close?4:2);
    red();
    oval(0,.533,.311,.057,.09,.031,close?8:5,close?4:2);
    color(top);
    oval(0,.95,.042,.06,.05,.059,close?8:5,close?4:2);
    coat();
    carve([[.816,.157,.158,.04],[.903,.089,.102,.042],
           [.937,.041,.049,.042]],sides);
    if(!close) return;

    // Close-fitting ruff, swept cheek paint and outlined eyes.
    copper();
    oval(0,.659,-.036,.196,.212,.185,10,5);
    both(k=>{
      copper();
      if(fine) for(let i=0;i<4;i++)
        oval(k*(.145+.024*Math.sin(i)),.524+.064*i,.032,.045,.058,.088,7,4);
      coat();
      oval(k*.173,.805,.068,.04,.075,.054,8,4);
      red();
      oval(k*.187,.809,.108,.022,.054,.019,6,3);
      dark();
      oval(k*.083,.741,.224,.061,.041,.024,8,4);
      white();
      oval(k*.083,.741,.234,.05,.032,.021,8,4);
      dark();
      oval(k*.081,.741,.25,.022,.023,.011,6,3);
      cord([[.013,.761,.245],[.05,.796,.231],[.102,.799,.199],
            [.141,.77,.166]].map(([x,y,z])=>[k*x,y,z]),.009);
      cord([[0,.61,.345],[k*.052,.608,.34],[k*.107,.627,.321],
            [k*.147,.662,.265],[k*.163,.659,.201]],.019,6);
    });
    dark();
    oval(0,.665,.364,.035,.018,.019,8,3);
    white();
    oval(0,.581,.328,.116,.012,.015,10,3);
    red();
    oval(0,.804,.208,.019,.018,.013,6,3);
    copper();
    oval(0,.85,.042,.161,.026,.16,10,3);
    coat();
    if(!fine) return;

    // Shallow bands at crown and neck. Rear contours and toe divisions estimated.
    color([249,209,113]);
    oval(0,.873,.042,.146,.018,.147,14,3);
    red();
    oval(0,.921,.042,.073,.016,.076,10,3);
    color(trim);
    cord([[-.17,.527,.095],[-.123,.473,.177],[0,.431,.219],
          [.123,.473,.177],[.17,.527,.095]],.021,7);
    oval(0,.418,.224,.032,.041,.019,8,4);
    red();
    oval(-.16,.446,.328,.056,.044,.021,8,3);
    for(let i=0;i<4;i++) {
      const t=i-1.5, z=.303-.012*t*t;
      both(k=>{
        const x=k*(.159+t*.04);
        coat();
        oval(x,.043,z-.022,.028,.04,.047,6,3);
        white();
        oval(x,.026,z+.018,.016,.023,.029,6,3);
      });
      white();
      oval(-.164+.03*t,.48-.007*t*t,.351-.006*t*t,.016,.021,.024,6,3);
    }
    coat();
  };
}
