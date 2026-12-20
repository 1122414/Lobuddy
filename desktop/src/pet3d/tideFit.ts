import * as T from 'three';
import type { Point } from './sculpt';

export const curve=(path:Point[],closed=false)=>
  new T.CatmullRomCurve3(path.map(p=>new T.Vector3(...p)),closed,'catmullrom',.39);

// The inner edge sits across the hair. Its matching outer edge is pulled
// upwards into the tall left wing and turned down at the right temple.
const seam=curve([[0,35,53],[19,28,50],[32,21,45],[47,12,35],[54,7,19],[57,7,0],
  [55,9,-23],[41,16,-43],[22,22,-56],[0,25,-60],[-26,22,-53],[-45,15,-39],[-55,9,-21],
  [-57,10,0],[-51,18,23],[-39,29,37],[-27,35,46],[-15,38,49]],true);
const rim=curve([[0,43,56],[19,35,56],[34,27,54],[53,25,46],[71,30,29],[65,14,0],
  [65,13,-28],[54,16,-47],[31,29,-58],[3,37,-63],[-25,46,-58],[-49,42,-49],[-65,56,-28],
  [-62,80,-5],[-48,59,31],[-38,53,45],[-31,50,51],[-20,46,55]],true);

export function panel(u:number,v:number) {
  const a=seam.getPoint(u),b=rim.getPoint(u);
  const normal=new T.Vector3(b.x,0,b.z).normalize();
  return b.lerp(a,v).addScaledVector(normal,Math.sin(Math.PI*v)*3.6);
}

// The fabric narrows into a swept fin. Keep the whale inlay on the same
// curved panel as the crown when seen in profile.
const widths=curve([[.12,.1,0],[5.3,5.5,0],[11,12,0],[15,18,0],[21,27,0],
  [32,36,0],[44,44,0],[55,53,0],[56,54,0]]);
const spine=curve([[-13,76,-5],[-4,74,-3],[4,70,-2],[9,64,-1],[12,55,0],[10,49,0],[6,43,0],[1,35,0],[0,25,0]]);
export function crown(t:number,v:number,bias=0):T.Vector3 {
  if(v>.75) {
    const anchor=seam.getPoint((t/(Math.PI*2)+1)%1);
    return crown(t,.75,bias).lerp(anchor,(v-.75)*4);
  }
  const p=spine.getPoint(v),r=widths.getPoint(v);
  const x=(r.x+bias)*Math.sin(t);
  const z=(r.y+bias)*Math.cos(t);
  const fold=Math.cos(4*t+v)*Math.sin(Math.PI*v);
  return p.add(new T.Vector3(x,fold-((.16*x+.055*z)*v+.12*x)*v,z));
}

// Cache the polar cross-section once, instead of searching for the brim
// at every hair vertex. Its two ends are the same point at the forehead.
const fit=Array.from({length:257},(_,i)=>{
  const angle=i*Math.PI/128;
  let lo=0,hi=1;
  for(let n=0;n<14;n++) {
    const t=(lo+hi)*.5, p=seam.getPoint(t);
    if(Math.atan2(p.x,p.z)+(t>.5?2*Math.PI:0)<angle) lo=t;
    else hi=t;
  }
  const p=seam.getPoint((lo+hi)*.5);
  return {radius:Math.hypot(p.x,p.z),y:p.y};
});

export function tuck(geo:T.BufferGeometry) {
  const p=geo.attributes.position;
  for(let i=0;i<p.count;i++) {
    const y=p.getY(i);
    if(y< -34) continue;
    const x=p.getX(i),z=p.getZ(i),r=Math.hypot(x,z);
    const angle=(Math.atan2(x,z)/Math.PI*128+256)%256;
    const j=Math.floor(angle),a=fit[j],b=fit[j+1];
    const level=y-T.MathUtils.lerp(a.y,b.y,angle-j);
    const radius=T.MathUtils.lerp(a.radius,b.radius,angle-j);
    const limit=Math.min(radius-6.7-.55*Math.max(0,level+2),51-Math.max(0,y-25)*1.42);
    if(r<limit || r<1e-6) continue;
    const inside=limit+5.4*(1-Math.exp((limit-r)/5.4));
    const blend=T.MathUtils.smoothstep(level,-39,1);
    const f=T.MathUtils.lerp(1,inside/r,blend);
    p.setXYZ(i,x*f,y,z*f);
  }
  geo.computeVertexNormals();
  return geo;
}
