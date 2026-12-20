import * as T from 'three';
import { ink, sides, type Palette, type Sculptor } from './sculpt';

// The face is an ellipsoid with a local expression map. The eyes, lashes
// and blush follow its curvature and the eyelids close independently of gaze.
export function makeFace(head: T.Group, {mesh}: Sculptor, {iris}: Palette) {
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=512;
  const c=canvas.getContext('2d')!;
  const texture=new T.CanvasTexture(canvas);
  texture.colorSpace=T.SRGBColorSpace;
  texture.generateMipmaps=false;
  texture.minFilter=T.LinearFilter;
  const geometry=new T.SphereGeometry(1,56,40);
  const {position,uv}=geometry.attributes;
  for(let i=0;i<position.count;i++) uv.setXY(i,position.getX(i)*.5+.5,position.getY(i)*.5+.5);
  const material=new T.MeshStandardMaterial({map:texture,roughness:.92,emissive:'#45231c',emissiveIntensity:.27});
  const face=mesh(head,material,geometry,0,-1,5);
  face.scale.set(49,42,43);
  const ellipse=(x:number,y:number,w:number,h:number,fill:string|CanvasGradient)=>{
    c.fillStyle=fill;
    c.beginPath();
    c.ellipse(x,y,w,h,0,0,Math.PI*2);
    c.fill();
  };
  let last='';
  return (x:number,y:number,open:number,smile:number,speech:number,shy:number) => {
    const next=[x,y,open,smile,speech,shy].map(v=>Math.round(v*20)).join('/');
    if (next===last) return;
    last=next;
    c.setTransform(512/98,0,0,512/84,256,256);
    const skin=c.createLinearGradient(0,-32,0,38);
    skin.addColorStop(0,'#edb19a');
    skin.addColorStop(.48,'#ffe4d2');
    skin.addColorStop(.8,'#ffe8d8');
    skin.addColorStop(1,'#ffdfc4');
    c.fillStyle=skin;
    c.fillRect(-49,-42,98,84);
    c.lineCap='round';
    for(const d of sides) {
      c.save();
      c.scale(d,1);
      const blush=c.createRadialGradient(28,21,1,28,21,11+smile*3);
      blush.addColorStop(0,'#ff706aab'); blush.addColorStop(1,'#ff938000');
      ellipse(28,21,16,13,blush);
      for (let i=0;i<3;i++) {
        c.beginPath(); c.moveTo(26+3*i,20); c.lineTo(24.8+3*i,22);
        c.lineWidth=.85; c.strokeStyle='#ef777a'; c.stroke();
      }
      c.translate(21,9);
      c.beginPath();
      c.moveTo(-5,-13-shy*2);c.quadraticCurveTo(1,-16-shy*3,7,-14+shy);
      c.lineWidth=1.55;c.strokeStyle='#914e55';c.stroke();
      const upper=6-13*open;
      if(open>.09){
        c.save();
        c.beginPath();
        c.moveTo(-12,upper);c.quadraticCurveTo(-11,13,0,12);
        c.quadraticCurveTo(14,12,12,upper-1);
        c.closePath();
        c.clip();
        c.fillStyle='#fff7eb';c.fillRect(-14,-18,28,32);
        const gx=x*d*2.6-.9, gy=y*2.2;
        const ruby=c.createLinearGradient(0,-7,0,12);
        ruby.addColorStop(0,'#470d29'); ruby.addColorStop(.43,'#ac2034');
        ruby.addColorStop(.8,iris); ruby.addColorStop(1,'#ffbb89');
        ellipse(gx,gy-.4,10.5,12.6,'#5e2034');
        ellipse(gx,gy-.7,9.6,11.9,ruby);
        ellipse(gx,gy-2,4.1,6.7,'#64122694');
        ellipse(gx,gy+7.5,6.3,2.9,'#ffb4a2a6');
        ellipse(gx-4.1*d,gy-3.7,2.2,2.9,'#fffbef');
        ellipse(gx+4.8*d,gy+4.3,1.15,1.2,'#fff7de');
        ellipse(gx+6.4*d,gy+1.8,.55,.55,'#ffddc1');
        c.restore();
      }
      c.strokeStyle=ink; c.lineWidth=3.5;
      c.beginPath(); c.moveTo(-11.8,upper+.45);
      c.quadraticCurveTo(0,upper-.75-smile*7+shy*4,12.4,upper-.15); c.stroke();
      c.lineWidth=2.3;c.beginPath();c.moveTo(9.6,upper-.8);
      c.quadraticCurveTo(13,upper+.4,14.8,upper-3.8);c.stroke();
      if(open>.4) {
        c.beginPath();c.moveTo(12,upper);c.quadraticCurveTo(14,upper+4,11.7,upper+10*open);
        c.lineWidth=1.8;c.stroke();
      }
      c.restore();
    }
    const mouth=25+shy;
    if(speech>.12) {
      ellipse(0,mouth,3.5,1.4+speech*3.5,'#922f43');
      ellipse(0,mouth+speech*2.7,2.45,speech*1.4,'#ff9890');
    } else {
      c.strokeStyle='#b84c50';c.lineWidth=1.45;
      c.beginPath(); c.moveTo(-4.3,mouth-.1); c.quadraticCurveTo(.4,mouth+2+smile*2-shy*4,4.3,mouth-.7); c.stroke();
    }
    texture.needsUpdate=true;
  };
}
