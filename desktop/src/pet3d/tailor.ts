import * as T from 'three';
import { cloth, enamel, flesh, leather, metal } from './finishes';
import { joint, sides, type Paint, type Palette, type Point, type Sculptor } from './sculpt';
import { grid, loft } from './surfaces';

export const gold=metal('#edba89'), boot=leather('#2c1d2b'), red=leather('#9f162d');
export const linen=cloth('#fff2f2');
const silk=cloth('#c42139');

export function buckle(node:T.Group, {box,cord}:Sculptor,x:number,y:number,z:number,w:number,h:number,angle=0,trim:Paint=gold) {
  const b=box(node,boot,x,y,z,w+.36,h+.2,.78,.21);
  b.rotation.z=angle;
  const c=Math.cos(angle),s=Math.sin(angle);
  const at=(u:number,v:number):Point=>[x+u*c-v*s,y+u*s+v*c,z+.52];
  const ends:Point[]=[];
  for(const d of sides) {
    ends.push(at(-w*d*.5,h*d*.26),at(-w*d*.41,h*d*.5),at(w*d*.39,h*d*.5),at(w*d*.5,h*d*.32));
  }
  cord(node,trim,ends,.296,true);
  cord(node,trim,[at(-w*.49,0),at(w*.04,0)],.17);
}

export function coatDye(colors:Palette) {
  return leather('#'+new T.Color(colors.coat).lerp(new T.Color('#b61f36'),.71).getHexString());
}

function skirt(cape:T.Group,{mesh,cord,egg}:Sculptor,d:number,coat:Paint) {
  // Fitted split tails around the shorts. The black facing, piping and
  // pockets follow the same curved pattern and swing from the belt.
  const surface=(u:number,v:number,offset=0)=>{
    const theta=.634+u*2.455+.091*Math.sin(v*2.8);
    const flare=v*(1-.13*Math.sin(v*3.1));
    const r=offset+v*(1.17*Math.sin(12*u+v)-.44*Math.sin(21*u-2*v));
    const hem=31-4.2*Math.sin(Math.PI*u)+3.7*Math.exp(-20*u);
    return new T.Vector3(
      d*(17.1+21.8*flare+r)*Math.sin(theta),
      -v*hem,
      (15.9+9.3*flare+r)*Math.cos(theta)-flare*8.3,
    );
  };
  const along=(u:number,offset:number,v0=0,v1=1)=>Array.from({length:9},
    (_,i)=>surface(u,v0+(v1-v0)*i/8,offset).toArray() as Point);
  const across=(v:number,offset:number)=>Array.from({length:30},
    (_,i)=>surface(i/29,v,offset).toArray() as Point);
  mesh(cape,boot,grid(36,15,(u,v)=>surface(u,v)));
  mesh(cape,coat,grid(36,15,(u,v)=>surface(.026+u*.96,v*.919,.46)));
  mesh(cape,red,grid(36,13,(u,v)=>surface(u,v,-.46)));
  for(const u of [.016,.172,.486,.896]) cord(cape,boot,along(u,.51),.38);
  for(const u of [.052,.155,.497]) cord(cape,'#e56c77',along(u,.51,.01,.92),.136);
  cord(cape,'#78243a',across(.93,.33),.43);
  cord(cape,'#5e1a2d',across(1,0),.39);
  cord(cape,'#f67b7d',across(.893,.5),.16);
  const pocket=(u:number,v:number,r:number)=>surface(.086+u*.185,.284+v*.424+.03*u,r);
  const flap=(u:number)=>.235+.093*(1-Math.abs(2*u-1));
  const lower=(u:number,v:number)=>pocket(u,v,1.17+.43*Math.sin(u*Math.PI)*Math.sin(v*Math.PI));
  const upper=(u:number,v:number)=>pocket(u,v*flap(u),1.93+.34*Math.sin(v*Math.PI));
  mesh(cape,red,grid(10,8,lower));
  mesh(cape,coat,grid(10,5,upper));
  for(const cloth of [lower,upper]) {
    for(const u of [0,1]) cord(cape,boot,Array.from({length:7},
      (_,i)=>cloth(u,i/6).toArray() as Point),.25);
    cord(cape,boot,Array.from({length:11},(_,i)=>cloth(i/10,1).toArray() as Point),.31);
    cord(cape,'#e56c77',Array.from({length:11},
      (_,i)=>cloth(.06+.088*i,cloth===lower?.934:.82).toArray() as Point),.115);
  }
  mesh(cape,boot,grid(5,8,(u,v)=>pocket(.4+.2*u,.184+.59*v,2.29-.51*v)));
  egg(cape,gold,...pocket(.5,.25,2.36).toArray() as Point,.59,.59,.58);
  egg(cape,gold,...pocket(.5,.68,1.99).toArray() as Point,.42,.42,.44);
}

export function dress(root:T.Group,tools:Sculptor,colors:Palette) {
  const {mesh,cord,egg,box,badge}=tools;
  const chest=joint(root),cape=joint(chest,0,53,0);
  const coat=coatDye(colors);
  mesh(chest,flesh,loft([[83,7,8],[76,7,8],[69,10,9]]));
  mesh(chest,linen,loft([[73,11,9],[67,17.3,11],[60,15,12],[53,14,11],[48,14.4,11],[43,16,12]],.84));
  mesh(chest,boot,loft([[71,12.5,9],[67,18,11.7],[58,15.5,12.2],[53,15,11.6],[49,16,12]],.88));
  mesh(chest,boot,loft([[47,15.5,11],[42,17.2,12],[36,17,11.8],[34,11,10]],.86));
  for(const d of sides) {
    skirt(cape,tools,d,coat);
    mesh(chest,coat,grid(15,9,(u,v)=>{
      const a=.74+2.33*u;
      const x=17.99+Math.sin(v*6)*1.07;
      return new T.Vector3(d*x*Math.sin(a),73.26-v*20.84,13.6*Math.cos(a));
    }));
    mesh(chest,red,grid(12,6,(u,v)=>{
      const a=.5+2.26*u;
      return new T.Vector3(d*(11+v*7.96)*Math.sin(a),75-v*5.62,(9+v*5.07)*Math.cos(a));
    }));
    const panel=(fabric:Paint,points:[number,number][],z:number,bevel=.21)=>
      badge(chest,fabric,points.map(([x,y])=>[x*d,y]),z,.6,bevel);
    // Vest, pleated shirt, notched lapels, tied ribbons and collar.
    panel(linen,[[0,54],[13.5,54],[16.3,44.7],[5.6,39.9],[0,46]],12.32);
    panel(boot,[[3,67],[14,68],[14.4,51],[6.25,48.1],[1,53.9]],13.3);
    panel(boot,[[13.7,75],[19.9,71.9],[15,68],[10.5,54],[7.3,66]],13.48);
    panel(coat,[[10.9,75.3],[18.9,71.5],[12.7,69.2],[9.1,65.9]],13.94);
    panel(boot,[[6.7,71],[15.7,67.7],[10.35,55.3],[8.25,56]],14.3);
    panel(coat,[[7.7,70.1],[14.75,67.5],[10.45,57.3]],14.88);
    panel(linen,[[-.16,74.8],[6.54,75.8],[7.9,70],[.46,63.9]],14.72);
    panel(red,[[.12,68],[8.37,71.64],[6.9,67.67],[.26,65.91]],15.69);
    panel(silk,[[.16,68],[1.97,67.4],[4.07,60.15],[1.11,57.83]],15.42);
    cord(chest,'#be868c',[[.7*d,45.5,13.18],[5.6*d,40.5,13.18],[13*d,43.55,13.18]],.129);
    cord(chest,'#df6d75',[[8.13*d,69.59,15.71],[11*d,68.4,15.71],[14.36*d,67.33,15.71]],.13);
    cord(chest,'#742235',[[8.89*d,73.7,15.2],[9.84*d,70.1,15.2],[10.64*d,67.88,15.7]],.31);
    cord(chest,'#b5999e',[[2.21*d,74.9,15.62],[.92*d,72.64,15.62],[0,69.49,15.62]],.17);
    for(const [x,y,z] of [[11.83,66.71,15.85],[15,71.89,15.09],[6.4,59.88,14.32],[6.39,57.7,14.41]])
      egg(chest,gold,x*d,y,z,.64,.63,.54);
    cord(chest,'#744758',[[5.9*d,62.42,14.37],[5.48*d,56,14.32],[6.24*d,50.1,14.06]],.16);
    cord(chest,'#dba9ab',[[1*d,51.62,13.38],[1*d,49.1,13.38],[1*d,45.42,13.19]],.11);
    buckle(chest,tools,6.36*d,56.52,14.76,1.68,1.73);
    const strap=box(chest,red,14.52*d,52.53,14.12,6.8,3.64,1.79,.49);
    strap.rotation.z=.24*d;
    buckle(chest,tools,13.84*d,52.66,15.07,3.4,3,.23*d);
    box(chest,red,13*d,39.7,11.41,3.78,8.4,2.97,.59);
    buckle(chest,tools,12.98*d,37.65,13.64,3.71,3.78);
  }
  box(chest,boot,0,53.75,14.87,24.1,3.4,1.82,.76);
  for(const y of [52.63,54.87]) cord(chest,'#674452',[[-11,y,15.72],[0,y,15.76],[11,y,15.72]],.16);
  for(const d of sides) buckle(chest,tools,d*6.96,53.7,15.96,1.48,2.46);
  buckle(chest,tools,0,53.74,16.03,3.97,2.8);
  for(const y of [50,47.9,45.8]) egg(chest,gold,0,y,13.56,.49,.46,.45);
  egg(chest,gold,0,67.83,16.75,3.35,2.88,1.94);
  egg(chest,enamel('#740425'),0,67.86,17.42,2.73,2.32,1.98);
  egg(chest,enamel('#e02434'),0,66.99,18.22,2.2,1.41,1.02);
  egg(chest,'#fff4e1',-.91,68.74,19.21,.4,.24,.21);
  egg(chest,'#ffe2ad',1.32,66.8,18.97,.32,.18,.21);
  // Bend the sewn pieces, including the edges and hardware, around the
  // same ellipsoidal rib cage. Curving only the fabric floats the clasps.
  for(const part of chest.children) {
    if(!(part instanceof T.Mesh)) continue;
    part.updateMatrix();
    const geometry=part.geometry.clone().applyMatrix4(part.matrix);
    const p=geometry.attributes.position;
    for(let i=0;i<p.count;i++) {
      const z=p.getZ(i);
      const bend=p.getY(i)<41?.015:.025;
      if(z>0) p.setZ(i,z-bend*Math.max(0,Math.abs(p.getX(i))-2)**2*T.MathUtils.smoothstep(z,0,13));
    }
    geometry.computeVertexNormals();
    part.position.set(0,0,0);
    part.rotation.set(0,0,0);
    part.scale.setScalar(1);
    part.geometry=geometry;
  }
  return {chest,cape};
}
