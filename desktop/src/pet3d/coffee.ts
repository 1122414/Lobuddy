import * as T from 'three';
import { TessellateModifier } from 'three/addons/modifiers/TessellateModifier.js';
import { enamel, metal } from './finishes';
import { batchPaintedParts, joint, sides, type Sculptor } from './sculpt';
import { grid, loft, tau } from './surfaces';

function rosetta() {
  const art=document.createElement('canvas');
  art.width=art.height=384;
  const c=art.getContext('2d')!;
  c.translate(192,192);
  c.scale(1.87,1.87);
  const crema=c.createRadialGradient(0,-16,2,0,0,103);
  crema.addColorStop(0,'#bd7542');crema.addColorStop(.66,'#864124');
  crema.addColorStop(.9,'#502318');crema.addColorStop(.98,'#b4703e');crema.addColorStop(1,'#fbdcb1');
  c.fillStyle=crema;
  c.fillRect(-103,-103,206,206);
  c.lineCap='round';
  for(let i=0;i<125;i++) {
    const t=i*2.39,r=86+9*Math.sin(12.382*i);
    c.fillStyle='#ffd99d8b';
    c.beginPath();
    c.arc(r*Math.sin(t),r*Math.cos(t),.73+.57*Math.sin(i),0,tau);
    c.fill();
  }
  c.strokeStyle='#eabd84';c.lineWidth=2.3;
  c.beginPath();c.ellipse(.2,4,79,71,.02,.14,3.97);c.stroke();
  c.fillStyle='#fff3d9';
  c.fill(new Path2D('M0 -23 C-36 -43 -14 -62 0 -51 C14 -62 36 -43 0 -23'));
  for(const d of sides) {
    c.save();c.scale(d,1);
    for(let i=0;i<5;i++) {
      c.save();
      c.translate(0,-9+i*14);
      c.scale(.54+.146*i,.65+i*.067);
      c.fill(new Path2D('M0 0 C12 -24 30 -14 48 -41 C46 -10 23 -15 0 8 Z'));
      c.restore();
    }
    c.restore();
  }
  c.fill(new Path2D('M-2 -38 Q-5 37 1 72 Q3 15 1 -38 Z'));
  const texture=new T.CanvasTexture(art);
  texture.colorSpace=T.SRGBColorSpace;
  texture.anisotropy=4;
  return new T.MeshBasicMaterial({map:texture});
}

function giltPattern(mug:T.Group,{mesh}:Sculptor) {
  // Gold transfer wrapped around the tapered cup.
  const shape=new T.Shape();
  shape.moveTo(-4.3,-1.8);
  shape.quadraticCurveTo(-2.3,2.5,.4,2.4);
  shape.lineTo(-.6,3.51);
  shape.quadraticCurveTo(1.12,3.15,1.58,2.32);
  shape.quadraticCurveTo(4.27,2.1,4.68,.31);
  shape.quadraticCurveTo(1.91,.61,1.57,-.6);
  shape.lineTo(.24,-1.92);shape.lineTo(.52,-.36);
  shape.quadraticCurveTo(-2.26,-.43,-3.47,-2.07);
  shape.lineTo(-3.08,-3.24);shape.lineTo(-4.43,-2.5);shape.lineTo(-5.84,-2.71);
  shape.closePath();
  const pieces=[shape];
  for(const [x,y,w] of [[4.77,-2.01,.62],[-4.8,2.41,.56],[6.39,1.45,.85]]) {
    pieces.push(new T.Shape(Array.from({length:8},(_,i)=>new T.Vector2(
      x+Math.sin(i*tau/8)*w*(i%2?.28:1), y+Math.cos(i*tau/8)*w*(i%2?.36:1.75)))));
  }
  // Subdivide long chords before wrapping or they cut through the glaze.
  const pattern=new TessellateModifier(.84,7).modify(new T.ShapeGeometry(pieces));
  const p=pattern.attributes.position;
  for(let i=0;i<p.count;i++) {
    const a=p.getX(i)/7;
    const y=10.35+p.getY(i);
    const r=7.61+.14*(y-7);
    p.setXYZ(i,r*Math.sin(a),y,r*Math.cos(a));
  }
  pattern.computeVertexNormals();
  mesh(mug,metal('#bd6f26'),pattern);
}

export function makeCoffee(desk:T.Group,tools:Sculptor) {
  const {mesh,cord}=tools;
  const saucer=joint(desk,79.4,-4.02,1.4);
  const cup=joint(saucer,0,.02,0);
  const glaze=enamel('#fff5e5'),gilt=metal('#ffc674');
  mesh(saucer,glaze,loft([[.82,.1,.1],[.82,6.3,6.3],[1.24,8.5,8.5],[2.03,10.75,10.75],
    [2.29,11.11,11.11],[2,11.35,11.35],[1.31,11.22,11.22],[.14,8.4,8.4],[0,.03,.03]],1,44));
  mesh(saucer,gilt,new T.TorusGeometry(11.1,.27,7,42),0,2.21,0).rotation.x=-Math.PI/2;
  mesh(cup,glaze,loft([[13.5,7.27,7.27],[17.28,7.94,7.94],[17.79,8.29,8.29],
    [17.66,8.66,8.66],[17.05,8.78,8.78],[13,8.23,8.23],[7,7.39,7.39],[4.4,7.08,7.08],
    [2.41,6.57,6.57],[1.75,5.66,5.66],[.85,5.62,5.62],[.78,.1,.1]],1,48));
  for(const [h,r,size] of [[17.67,8.49,.34],[1.64,5.91,.38],[3.33,6.91,.24]])
    mesh(cup,gilt,new T.TorusGeometry(r,size,7,42),0,h,0).rotation.x=-Math.PI/2;
  cord(cup,gilt,[[7.4,13.79,0],[11.63,15.18,0],[14.05,13.37,0],[14.4,10.52,0],
    [12.95,7.77,0],[10.24,5.81,0],[6.8,5.33,0]],1.19);
  mesh(cup,rosetta(),new T.CircleGeometry(7.87,48),0,16.61,0).rotation.x=-Math.PI/2;
  giltPattern(cup,tools);
  batchPaintedParts(saucer);
  const steam=sides.map(d=>{
    const veil=new T.MeshBasicMaterial({color:'#fff5dc',transparent:true,side:T.DoubleSide,depthWrite:false});
    const ribbon=mesh(cup,veil,grid(1,18,(u,t)=>{
      const spread=Math.sin(t*Math.PI)*(1.81+.75*d);
      return new T.Vector3(1.26*d+2.14*Math.sin(6.2*t+d)+(u-.5)*spread,17.1+17.1*t,-1+2.24*t);
    }));
    return {veil,ribbon};
  });
  return (tier:number,t:number,reduced:boolean)=>{
    saucer.visible=tier>=2;
    if(!saucer.visible) return;
    for(const [i,{veil,ribbon}] of steam.entries()) {
      const phase=reduced ? .33 : (t*.63+i*.5)%1;
      ribbon.position.y=phase*10;
      ribbon.position.x=reduced ? 0 : Math.sin(t*2.74+i)*1.56;
      ribbon.scale.x=.64+.74*phase;
      veil.opacity=.61*Math.sin(phase*Math.PI);
    }
  };
}
