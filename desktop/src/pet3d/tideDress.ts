import * as T from 'three';
import { cloth, enamel, flesh, leather, metal } from './finishes';
import { joint, sides, type Paint, type Point, type Sculptor } from './sculpt';
import { drape, grid, loft, sweep, tau, type Flounce } from './surfaces';
import { buckle } from './tailor';

const garnet={color:'#c6122c',surface:'taffeta'} as const;
const cherry={color:'#e12537',surface:'taffeta'} as const;
const shadow=cloth('#700e24'), silk=cloth('#28222e'), ink=leather('#1d1926');
const pearl=metal('#c6c0c3'), hematite=metal('#5d5560'), facing=enamel('#096a70');
export const glove=enamel('#0b8993');

function frill(node:T.Group,{cord,mesh,detail}:Sculptor,paint:Paint,edge:Paint,pattern:Flounce) {
  const cloth=drape(pattern);
  const count=pattern.pleats*(detail?10:5);
  mesh(node,paint,grid(count,detail?10:5,cloth,true));
  const hem=Array.from({length:count},(_,i)=>cloth(i/count,1).toArray() as Point);
  cord(node,edge,hem,.28,true);
  if(detail) {
    const seam=Array.from({length:count},(_,i)=>cloth(i/count,.915).toArray() as Point);
    cord(node,edge,seam,.096,true);
  }
}

function bodice(chest:T.Group,{mesh,egg,cord,detail}:Sculptor) {
  mesh(chest,flesh,loft([[84,7,8],[74,7,8],[70,11,9],[65,18,11],[62,15,10]]));
  mesh(chest,garnet,loft([[72,8,8],[69,12.3,10.6],[66,16,12.6],[62,17.9,13.9],
    [59,17.8,14.1],[55,16,13.3],[52,14.31,12.48],[47,14.63,12.39],[43,17,14]],.88));
  mesh(chest,shadow,loft([[77,8,8.8],[75,8.94,9.63],[72,9,9.9],[70,8.4,10.4]]));
  mesh(chest,ink,loft([[74,9.1,9.9],[73.6,9.4,10.03],[71.66,9.41,10.3]]));
  for(const d of sides) {
    cord(chest,facing,[[7*d,74,3],[10*d,70,7],[13*d,67,8.46],[15*d,65,7],[18*d,63,3]],.71);
    cord(chest,shadow,[[6.4*d,69,10],[10*d,63,12.29],[10*d,58,12.3],[8*d,52,11.43],[9*d,47,10.02]],.45);
    if(detail) cord(chest,'#f45d62',[[6.1*d,69,10],[9.44*d,63,12.57],[9.38*d,58,12.52],[7.5*d,52,11.5]],.135);
    cord(chest,ink,[[6*d,71,8],[10*d,68,8.8],[14*d,65,9.44],[17*d,61,6.2]],.41);
    egg(chest,pearl,13*d,66,9.77,.6,.61,.4);
    for(const y of [54.4,51.4]) {
      egg(chest,hematite,2.38*d,y,13.31,.59,.59,.43);
      cord(chest,'#eddacf',[[2.38*d,y,13.59],[0,y-1.15,13.98],[-2.38*d,y-2.6,13.42]],.22);
    }
    egg(chest,garnet,3.42*d,72.73,10.21,3.8,2.47,2.24,.36*d);
  }
  // The jabot is cut in three overlapping, pleated fans.
  for(let i=0;i<3;i++) {
    const fan=(u:number,v:number)=>{
      const x=u*2-1, wave=Math.cos(x*Math.PI*3.1+i*.77);
      return new T.Vector3(x*(2.8+i*.67+v*4.55),72.5-4.61*i-7.84*v+1.3*x*x+wave*.77*v,
        11+2.5*i+(4.86-i*.85)*v+x*x*-.99+wave*1.15*v);
    };
    mesh(chest,silk,grid(detail?48:22,6,fan));
    cord(chest,ink,Array.from({length:32},(_,j)=>fan(j/31,1).toArray() as Point),.33);
    if(detail) cord(chest,hematite,Array.from({length:32},(_,j)=>fan(j/31,.87).toArray() as Point),.14);
  }
  const clasp=mesh(chest,pearl,new T.OctahedronGeometry(1),0,71.65,14.65);
  clasp.scale.set(2.46,3.33,1.19);
  const ruby=mesh(chest,enamel('#ab0823'),new T.OctahedronGeometry(1),0,71.65,15.28);
  ruby.scale.set(1.8,2.6,1.19);
}

function sash(node:T.Group,{mesh,cord,box,egg,detail}:Sculptor) {
  for(const d of sides) {
    const belt=(u:number,v:number)=>{
      const a=(u-.5)*tau;
      const r=.77*Math.sin(Math.PI*v)+d*.49;
      return new T.Vector3((16.55+r)*Math.sin(a),-.9+4.71*d*Math.sin(a)-6.4*v,
        (14.09+r)*Math.cos(a));
    };
    mesh(node,ink,grid(detail?70:40,6,belt,true));
    for(const v of [0,1]) cord(node,'#53414e',Array.from({length:46},(_,i)=>belt(i/46,v).toArray() as Point),.27,true);
    mesh(node,garnet,sweep([[10,-6,16,1.64,1.6],[10+4.38*d,-5,16-d*.9,4.14,2.11],
      [10+6.69*d,-4.8,16-d*1.7,3.77,1.7],[10+7.19*d,-5,16-d*2,0,0]],[0,0,1],16,4));
    cord(node,shadow,[[11,-5.9,17.55],[10+d*4,-5.24,18.26-d],[10+d*5.7,-5.11,18.1-d*1.4]],.27);
    mesh(node,cherry,sweep([[10,-5,16,1,1],[10+1*d,-10,17.42,2.36,.92],
      [10+3.7*d,-17,19.64,2.62,.76],[10+5*d,-22-2*d,21-d*2,3.23,.75]],[0,0,1],12,4));
  }
  box(node,cherry,10,-5.4,17.51,3.85,4.37,3.46,1.29);
  for(const d of sides) {
    cord(node,shadow,[[10+d*1.48,-3.7,18.52],[10+d*1.48,-5.4,19],[10+d*1.48,-7.1,18.52]],.19);
    egg(node,pearl,10+d*2.38,-5.63,18.36,.38,.38,.42);
  }
  const clasp:Point[]=[[-5,1.48,16],[-1.1,-5.72,16.88],[-9.5,-7.74,15.8]];
  for(let i=0;i<3;i++) {
    cord(node,pearl,[clasp[i],clasp[(i+1)%3]],.52);
    egg(node,pearl,...clasp[i],.59,.58,.56);
  }
  const inlay=mesh(node,ink,new T.ConeGeometry(4.35,.89,3),-5.18,-4.11,15.87);
  inlay.rotation.x=Math.PI/2;
  inlay.rotation.y=-.12;
  egg(node,pearl,-4.61,-6.76,16.14,.87,.72,.72);
  // A tiny rectangular token suspended from the knot on the right hip.
  const tag=joint(node,16.2,-11.48,15.1);
  tag.rotation.set(-.59,.27,.27,'YXZ');
  cord(tag,ink,[[0,3,0],[0,1.2,.47],[0,-2,0]],.83);
  box(tag,pearl,0,-4.5,0,3.93,7.82,.87,.31);
  box(tag,leather('#653447'),0,-4.5,.43,3.34,7.19,.36,.19);
  egg(tag,pearl,0,-1.71,.78,.58,.58,.37);
  mesh(tag,pearl,new T.OctahedronGeometry(1),0,-4.96,.71).scale.set(1.19,1.8,.44);
}

function skirt(cape:T.Group,tools:Sculptor) {
  const {mesh,cord,detail}=tools;
  // A dark underskirt, then two offset scarlet flounces. All hang from
  // the same hip joint, including the diagonal train at the left.
  frill(cape,tools,silk,ink,{neck:[-9,17,15],hem:[-25,25,19],pleats:12,amplitude:2.04,phase:2.4,bias:-1});
  frill(cape,tools,garnet,shadow,{neck:[-7,17,14],hem:[-21.6,27.5,21],pleats:13,amplitude:2.56,phase:1.2,bias:.6});
  frill(cape,tools,cherry,garnet,{neck:[-4,16.5,13.4],hem:[-16,23.6,19],pleats:10,amplitude:2.13,phase:.5,bias:2.75});
  for(const d of sides) {
    const train=(u:number,v:number)=>{
      const a=.91+1.68*u;
      const fold=1.36*Math.cos(a*5.4+v*2)+.82*Math.cos(a*8-v*2);
      const scallop=Math.sin(u*Math.PI);
      const r=(19+14*v+2.25*v*fold)*Math.sin(a);
      return new T.Vector3(d*(r+3*v),-5-v*(28+6*scallop+fold-4*d-14*u**4),
        (15+7*v+2*v*fold)*Math.cos(a)-v*4.32);
    };
    mesh(cape,garnet,grid(detail?52:28,detail?16:8,train));
    mesh(cape,ink,grid(detail?52:28,5,(u,v)=>train(u,.84+v*.16).add(new T.Vector3(d*.14,-.48,.13))));
    cord(cape,shadow,Array.from({length:40},(_,i)=>train(i/39,1).toArray() as Point),.57);
    const tip=(u:number,v:number)=>{
      const bend=3.1*Math.sin(v*3*Math.PI)+2.1*Math.cos(v*8+u*2);
      const width=(u-.5)*(5.4+7.3*v),twist=v*4.31+.46*d;
      return new T.Vector3(d*(18+v*20.44+width*Math.cos(twist)+bend),-8-v*(37+1.66*Math.cos(u*tau)+3.1*u*d),
        10.5+v*4.3+4.37*Math.sin(5*v+2*u)+width*Math.sin(twist)+2*Math.cos(v*9+u*tau));
    };
    for(const i of sides)
      mesh(cape,i===d?silk:garnet,grid(detail?10:4,detail?38:16,(u,v)=>tip(.5*(u+(i===1?1:0)),v)));
    for(const u of [0,1]) cord(cape,u?silk:shadow,Array.from({length:30},(_,i)=>tip(u,i/29).toArray() as Point),.29);
  }
  for(let i=0;i<4;i++) {
    const panel=(u:number,v:number)=>{
      const x=u*2-1;
      const wave=Math.sin(x*6.3+i);
      return new T.Vector3(-6-4.32*i-5.16*v+x*(3.3+3.34*v),-5-6.63*i-9.31*v+1.52*x+v*wave,
        14.08+2.72*i+v*6.46-x*x*1.68+wave*v*1.41);
    };
    mesh(cape,silk,grid(detail?36:17,7,panel));
    cord(cape,'#504656',Array.from({length:29},(_,j)=>panel(j/28,1).toArray() as Point),.27);
  }
}

export function tideDress(root:T.Group,tools:Sculptor) {
  const chest=joint(root),cape=joint(chest,0,53,0);
  bodice(chest,tools);
  tools.mesh(chest,silk,loft([[48,15.1,13.6],[40,17,14],[34,19,14],[31,18.5,13],[31,1,1]],.81));
  skirt(cape,tools);
  sash(cape,tools);
  return {chest,cape};
}

export function tideSleeve(upper:T.Group,lower:T.Group,d:number,tools:Sculptor) {
  const {mesh,egg,cord,detail}=tools;
  mesh(upper,flesh,loft([[6.59,.1,.1],[6,4.34,5.16],[3.16,6.27,7.46],[0,6.89,7.73],
    [-6,6.64,7.13],[-14,6.41,7.28]]));
  mesh(upper,facing,loft([[1.4,6.68,7.8],[1,7.69,8.33],[-1,8.41,8.74],[-5,8,8.59]]));
  frill(upper,tools,cherry,shadow,{neck:[-.3,7.71,8.46],hem:[-10.91,9.13,9.67],
    pleats:7,amplitude:1.14,phase:.61*d,curve:1.39});
  mesh(upper,ink,loft([[-7.72,8.87,9.88],[-8.04,10.37,11.19],[-12.31,10.09,11.07],
    [-12.69,9.21,9.87],[-14.5,6.8,7.93]]));
  buckle(upper,tools,d*1.44,-10.19,11.18,5.13,3.83,0,pearl);
  egg(upper,hematite,d*-3.9,-10.36,10.49,.71,.75,.64);
  if(d===1) {
    for(let i=0;i<3;i++) {
      const x=(i-1)*4.51;
      const tab=mesh(upper,i===1?pearl:ink,new T.OctahedronGeometry(1),x,-4.41,10.44-.045*x*x);
      tab.scale.set(2.24,3.16,1.23);
      tab.rotation.z=-.21;
    }
  }
  mesh(lower,garnet,loft([[3.04,6.2,7.61],[.12,8.35,8.4],[-5.24,8,8],[-9.11,6,6.3],[-14,4.55,4.95]]));
  mesh(lower,ink,loft([[-9.14,6.32,6.64],[-10,6.39,6.57],[-14.76,5.54,5.77],[-15.12,3.94,4.21]]));
  mesh(lower,glove,loft([[-12.76,6.39,6.64],[-13.96,6.23,6.46]]));
  const bell=joint(lower);
  frill(bell,tools,shadow,ink,{neck:[-4.3,8.4,8.4],hem:[-15.31,12.5,12.69],pleats:9,amplitude:1.51,phase:.46*d,bias:-1.3*d});
  frill(bell,tools,silk,ink,{neck:[-2.33,8.38,8.53],hem:[-15.71,14.76,15.21],pleats:9,amplitude:1.91,phase:d,bias:-1.05*d,curve:.64});
  frill(bell,tools,garnet,shadow,{neck:[2.36,8.49,9.11],hem:[-10.91,14.21,14.38],pleats:8,amplitude:1.88,phase:.78*d,bias:-1.03*d});
  if(detail) {
    const hem=Array.from({length:34},(_,i)=>[10.18*Math.sin(tau*i/34),-11.86,11.19*Math.cos(tau*i/34)] as Point);
    cord(upper,'#a38887',hem,.11,true);
  }
  return bell;
}

export function tideBoot(root:T.Group,d:number,{mesh,cord,egg,detail}:Sculptor) {
  const leg=joint(root,d*9.37,38,0);
  mesh(leg,ink,loft([[7,8.4,10],[2,8.7,10.3],[-4.1,8.78,10.2],[-6.31,8.24,9.4]]));
  mesh(leg,flesh,loft([[-4,8.03,9.38],[-11,7.56,8.97],[-20,6.57,8.44]]));
  if(d===1) for(const k of sides) {
    mesh(leg,ink,grid(36,3,(u,v)=>{
      const a=u*tau;
      return new T.Vector3((7.9+k*.13)*Math.sin(a),-11.75+k*3.79*Math.sin(a)-1.41*v,(9.16+k*.14)*Math.cos(a));
    },true));
  }
  const knee=joint(leg,0,-16,0);
  const white=leather('#e9e5e9'),heel=joint(knee,0,-22,0);
  mesh(heel,white,loft([[21,7.89,9],[18,7.66,8.78],[16.13,7.16,8.62],[12,6.83,8.58,.32],
    [9.69,6.86,9.38,1.5],[8.13,7.27,11.1,2.86],[7.46,7.58,12.33,4],
    [6.11,8.02,12.83,4.31],[3.18,8.18,12.82,4.34],[2.26,8.12,12.71,4.39]],.72));
  mesh(heel,ink,loft([[3.13,8.2,12.89,4.29],[2.76,8.63,13.16,4.37],[.61,8.51,13.11,4.47],
    [.07,8.23,12.92,4.47],[0,.2,.2,4.5]],.71));
  mesh(heel,leather('#c4c2cd'),loft([[21.83,7.42,8.56],[21.5,8.94,9.83],[20.84,9,10.01],[17.19,8.38,9.67],
    [16.63,7.21,8.71]],.84));
  for(const [y,w,h] of [[21.52,8.97,9.83],[17.22,8.34,9.64],[3.44,8.19,12.71]]) {
    const ring=Array.from({length:34},(_,i)=>[w*Math.sin(tau*i/34),y,h*Math.cos(tau*i/34)+(y<5?4.43:0)] as Point);
    cord(heel,pearl,ring,.27,true);
  }
  const jewel=(rx:number,ry:number,z:number,color:Paint)=>{
    mesh(heel,color,new T.OctahedronGeometry(1),0,15.22,z).scale.set(rx,ry,1.28);
  };
  jewel(4.96,5.53,9.94,hematite);
  jewel(4.62,5.17,10.27,pearl);
  jewel(3.36,3.87,10.8,metal('#bd162b'));
  egg(heel,'#ffe9de',-.91,17.4,11.38,.39,.3,.28);
  mesh(heel,shadow,loft([[21.96,1.02,.38,9.79],[21.4,1.1,.53,9.96],
    [19.76,1.08,.37,10.12],[19.55,.63,.22,10.11]]));
  // Welt, piping and the heel seam stay on the shoe when she takes a step.
  cord(heel,'#9a92a5',[[0,17.11,-8.7],[0,11,-8.29],[0,6,-8.58],[0,3,-8.72]],.21);
  for(const y of [11.14,12.02]) {
    const trim=Array.from({length:27},(_,i)=>{
      const a=tau*i/27;
      return [7.17*Math.sin(a),y+.42*Math.cos(2*a),8.76*Math.cos(a)+.39] as Point;
    });
    cord(heel,y>12?pearl:'#c1b6bf',trim,.22,true);
  }
  for(const k of sides) {
    egg(heel,hematite,k*4.56,17.42,8.45,.57,.55,.55);
    cord(heel,ink,[[4.58*k,17.41,8.52],[5.13*k,14.24,7.61],[4.46*k,11.62,8.76],[3.91*k,10.3,10.22]],.23);
    cord(heel,ink,[[3.91*k,10.32,10.24],[1*k,9.83,11.22],[-3.71*k,8.13,13.91]],.31);
    egg(heel,hematite,k*3.76,8.17,13.91,.43,.48,.42);
    if(detail) cord(heel,'#aaa2b4',[[7.79*k,3.51,10.26],[7.19*k,6.34,11.94],[4.63*k,7.92,13.7],[0,8.02,14.59]],.18);
    egg(heel,pearl,k*3.91,10.3,10.27,.49,.5,.41);
  }
  return {leg,knee};
}
