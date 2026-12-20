import * as T from 'three';
import { enamel, leather, metal } from './finishes';
import { joint, sides, type Point, type Sculptor } from './sculpt';
import { grid, sweep, tau } from './surfaces';

import { crown, curve, panel } from './tideFit';

const obsidian=metal('#312c3a'), silver=metal('#b9b5bf');
const piping=leather('#332f3d'), lagoon=enamel('#038895');
const point=(p:T.Vector3):Point=>[p.x,p.y,p.z];

function brim(head:T.Group,{cord,mesh,detail}:Sculptor) {
  const count=detail?162:72;
  mesh(head,leather('#181828'),grid(count,detail?14:6,panel,true));
  const edge=(f:number)=>Array.from({length:count},(_,i)=>point(panel(i/count,f)));
  cord(head,piping,edge(0),1.33,true);
  cord(head,obsidian,edge(1),1.42,true);
  if(detail) {
    cord(head,metal('#7a7888'),edge(.04),.26,true);
    cord(head,metal('#585266'),edge(.16),.22,true);
    cord(head,piping,edge(.88),.54,true);
    // Raised scrollwork stays in the coordinates of the folded brim.
    for(const [start,end] of [[.135,.233],[.548,.711],[.729,.887]]) {
      const curl=curve([[.02,.73,0],[.36,.42,0],[.71,.32,0],[.91,.46,0],
        [.83,.69,0],[.62,.7,0],[.55,.52,0],[.68,.46,0],[.74,.55,0]]);
      const vine=curl.getPoints(52).map(({x,y})=>point(panel(start+(end-start)*x,y)));
      cord(head,obsidian,vine,.55);
      const [x,y,z]=vine.at(-1)!;
      mesh(head,obsidian,new T.SphereGeometry(.87,8,6),x,y,z);
    }
  }
  mesh(head,leather('#191829'),sweep([[-45,18,-17,2,3],[-56,12,-24,8.3,5],
    [-66,15,-33,6.8,4],[-75,26,-40,.25,.34]],[0,0,1],detail?24:10,detail?6:3));
  cord(head,piping,[[-49,19,-19],[-58,18,-25],[-68,20,-33],[-75,26,-40]],.81);
}

function sail(head:T.Group,{mesh,cord,detail}:Sculptor) {
  mesh(head,{color:'#087b81',surface:'ocean'},grid(detail?96:48,detail?50:21,
    (u,v)=>crown((u-.5)*tau,v),true));
  for(const d of sides) {
    const seam=Array.from({length:17},(_,i)=>point(crown(d*1.48,i*.057,.18)));
    cord(head,'#58adad',seam,.24);
  }
  // Ivory orca in two inlaid shapes with a slit of negative space.
  const mark=(path:[number,number][])=>{
    const outline=path.map(p=>new T.Vector2(...p));
    // Split triangles in parameter space to keep the enamel around the
    // cheek of the fin, including when the camera faces the side.
    const surface=(p:T.Vector2)=>crown(p.x,(p.y+2.9)/8,.65);
    const points:T.Vector3[]=[];
    for(const triangle of T.ShapeUtils.triangulateShape(outline,[])) {
      const [a,b,c]=triangle.map(i=>outline[i]);
      const n=detail?6:3;
      const at=(j:number,k:number)=>surface(a.clone().multiplyScalar(1-(j+k)/n)
        .addScaledVector(b,j/n).addScaledVector(c,k/n));
      for(let j=0;j<n;j++) for(let k=0;k<n-j;k++) {
        points.push(at(j,k),at(j+1,k),at(j,k+1));
        if(j+k+1<n) points.push(at(j,k+1),at(j+1,k),at(j+1,k+1));
      }
    }
    const geo=new T.BufferGeometry().setFromPoints(points);
    geo.setAttribute('uv',new T.Float32BufferAttribute(new Float32Array(points.length*2),2));
    geo.computeVertexNormals();
    mesh(head,enamel('#edf9ff'),geo);
  };
  mark([[-.53,1.17],[-.4,.84],[-.24,.65],[-.02,.62],[.23,.7],[.16,.82],[.18,1],
    [.019,.89],[-.23,.86],[-.38,.95]]);
  mark([[-.04,1.31],[.18,1.16],[.36,1.2],[.5,1.41],[.63,1.46],[.43,1.54],
    [.31,1.82],[.25,1.63],[.21,1.92],[.23,2.27],[.08,1.97],[-.026,1.65],[-.07,1.47],[.085,1.42]]);
}

function coronet(head:T.Group,{mesh,cord,egg,detail}:Sculptor) {
  const pin=joint(head,28,29,54);
  pin.rotation.set(-.33,.43,-.26,'YXZ');
  const loop=(edge:Point[],w:number)=>{
    cord(pin,obsidian,edge,w,true);
    if(detail) cord(pin,metal('#6f7482'),edge.map(([x,y,z])=>[x-.18,y+.1,z+w*.81]),w*.18,true);
  };
  loop([[0,0,0],[-2,10,0],[0,21,-1],[7,31,-1],[8,21,-1],[6,12,0]],1.06);
  loop([[0,0,0],[-8,9,0],[-9,16,0],[-4,22,0],[-2,13,0]],.98);
  for(let j=0;j<3;j++){
    const x=9+j*5,y=19-j*5.2;
    loop([[0,0,0],[x-6,y-2,.4],[x,y,.6],[x+3.5,y-2.7,.6],[x+3,y-6,.7],[x-1,y-8,.9]],1.01);
    const stone=mesh(pin,lagoon,new T.OctahedronGeometry(1),x-.18,y-4.12,1);
    stone.scale.set(1.71,3.38,1.42);
    stone.rotation.z=-.4-j*.23;
    egg(pin,silver,x+.55,y-2.76,2.14,.54,.53,.32);
  }
  cord(pin,piping,[[-1,2,1],[6,10,2],[13,14,2],[17,13,2]],.65);
  egg(pin,lagoon,1.7,6.4,1.36,1.42,2.51,1.3,-.52);
  egg(pin,obsidian,2.1,21.2,.55,1.21,1.3,1.18);
}

function laurel(head:T.Group,{mesh,cord,detail}:Sculptor,rear:boolean) {
  const branch=curve(rear?[
    [-57,3,-21],[-47,0,-48],[-26,-3,-62],[0,-9,-65],[26,-3,-62],[47,0,-48],[57,3,-21],
  ]:[
    [-56,2,31],[-44,8,46],[-31,13,52],[-15,21,53],[-7,24,54],
    [7,21,53],[23,16,50],[39,9,45],[56,2,29],
  ]);
  const z=rear?-1:1;
  if(rear) for(const d of sides) {
    cord(head,leather('#211e28'),[[57*d,3,-21],[56*d,4,-14],[52*d,5,-7],[47*d,7,5]],.81);
    const hook=mesh(head,obsidian,new T.TorusGeometry(1.93,.58,5,14),57*d,3,-21);
    hook.rotation.y=1.25*d;
  }
  cord(head,leather('#211e28'),branch.getPoints(32).map(point),.76);
  for(let i=1;i<16;i++) {
    const t=i/16,p=branch.getPoint(t),s=i%2?1:-1;
    const dir=branch.getTangent(t).multiplyScalar((t<.48?-1:1)*6.3);
    dir.y+=3.74*s;
    const q=p.clone().addScaledVector(dir,.56);
    const r=p.clone().add(dir);
    const leaf=sweep([[...point(p),.54,.4],[...point(q),1.76,1.03],[...point(r),0,0]],
      [0,0,z],detail?12:6,detail?4:2);
    mesh(head,obsidian,leaf);
    if(detail) cord(head,piping,[point(p),[q.x,q.y,q.z+z*1.03],point(r)],.18);
  }
}

function tassel(head:T.Group,d:number,{mesh,cord,egg,detail}:Sculptor) {
  const pivot=joint(head,d*57.8,6.55,27);
  pivot.rotation.y=d*.24;
  mesh(pivot,silver,new T.TorusGeometry(3,.87,detail?10:6,detail?24:12)).rotation.y=1.31;
  cord(pivot,obsidian,[[-5*d,3,-8],[-2*d,1,-4],[0,0,0]],1);
  const globe=mesh(pivot,silver,new T.TorusGeometry(5.71,.74,detail?9:5,detail?36:16),d*.8,-8.4,0);
  globe.scale.y=1.092;
  const cross=mesh(pivot,obsidian,new T.TorusGeometry(5.71,.64,detail?9:5,detail?36:16),d*.8,-8.4,0);
  cross.rotation.y=1.38;
  cord(pivot,silver,[[-6.4,-8.4,.52],[.8*d,-8.4,5.7],[6.4,-8.4,.47]],.61);
  egg(pivot,lagoon,d*.8,-8.4,0,2.27,3.67,2.31);
  for(const i of sides) egg(pivot,obsidian,6.27*i,-8.4,.52,1.01,1.03,1.03);
  const stream=(color:string,path:Point[])=>{
    const line=curve(path);
    mesh(pivot,{color,surface:'satin'},grid(5,detail?30:12,(u,v)=>{
      const p=line.getPoint(v);
      const a=.4+1.2*Math.sin(6*v+d);
      const width=(u-.5)*(2.17+.54*Math.sin(v*Math.PI));
      return p.add(new T.Vector3(width*Math.cos(a),width*v*v,width*Math.sin(a)+u*(1-u)));
    }));
  };
  stream('#c61834',[[d,-14,1],[d*.5,-23,4],[d*1.16,-34,6],[d*3,-43,3],[d*2,-49,1]]);
  stream('#03989d',[[d*5,-9,-1],[d*7,-17,1],[d*12,-24,4],[d*13,-32,3],[d*10,-39,-1]]);
  return pivot;
}

export function makeTideHat(head:T.Group,cascade:T.Group,tools:Sculptor) {
  brim(head,tools);
  sail(head,tools);
  coronet(head,tools);
  laurel(head,tools,false);
  laurel(cascade,tools,true);
  return sides.map(d=>tassel(head,d,tools));
}
