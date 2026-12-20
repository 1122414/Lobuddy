import * as T from 'three';
import { sides, type Palette, type Sculptor } from './sculpt';
import { grid, signedPower, tau } from './surfaces';

type Paint = string | CanvasGradient;

function brush(c:CanvasRenderingContext2D) {
  function oval(x:number,y:number,w:number,h:number,fill:Paint,tilt=0) {
    c.fillStyle=fill;
    c.beginPath();
    c.ellipse(x,y,w,h,tilt,0,tau);
    c.fill();
  }
  function line(path:string,color:Paint,size:number) {
    c.lineCap='round';
    c.strokeStyle=color;
    c.lineWidth=size;
    c.stroke(new Path2D(path));
  }
  function fill(path:string,color:Paint) {
    c.fillStyle=color;
    c.fill(new Path2D(path));
  }
  function wash(x:number,y:number,w:number,h:number,color:string) {
    c.save();
    c.translate(x,y);
    c.scale(w,h);
    const glow=c.createRadialGradient(0,0,0,0,0,1);
    glow.addColorStop(0,color);
    glow.addColorStop(1,color.slice(0,7)+'00');
    oval(0,0,1,1,glow);
    c.restore();
  }
  return {oval,line,fill,wash};
}

// Paint the radial fibres and the lower caustic just once. Iris motion
// and eyelid closure are independent, including during a speaking frame.
function rubyIris(iris:string) {
  const disc=document.createElement('canvas');
  disc.width=disc.height=320;
  const c=disc.getContext('2d')!;
  c.setTransform(320/22,0,0,320/22,160,160);
  const {oval,wash,line}=brush(c);
  const ruby=c.createLinearGradient(0,-9,0,10);
  for(const [stop,color] of [[0,'#260c23'],[.28,'#54102b'],[.53,iris],[.75,'#fa354c'],[1,'#ffad94']] as const)
    ruby.addColorStop(stop,color);
  oval(0,0,10.05,10.85,'#53142a');
  oval(0,0,9.5,10.42,ruby);
  for(let i=0;i<87;i++) {
    c.rotate(tau/87);
    const a=4.15+1.81*Math.sin(i*43.7);
    line('M'+a+' 0L'+(8.7+.48*Math.cos(i*4.6))+' 0',i%3 ? '#ffd9cc38' : '#40001a38',i%5 ? .115:.18);
  }
  wash(0,7.45,8.8,5.8,'#ffbd9699');
  wash(0,8.52,5.5,3.2,'#ffebc8b0');
  wash(0,-.5,4.9,6,'#7d0118b0');
  oval(0,-.63,1.52,3.05,'#590a22');
  oval(0,-1,1.27,2.52,'#36081b');
  const reflection=c.createLinearGradient(-9,0,9,0);
  reflection.addColorStop(0,'#e5dcff00');
  reflection.addColorStop(.46,'#ffe8f34d');
  reflection.addColorStop(1,'#fff1fa00');
  oval(0,-5.65,9.31,1.32,reflection,-.058);
  oval(0,-4.53,.91,1.14,'#fff8f3');
  wash(0,-4.5,2.3,2.5,'#ff888041');
  for(const d of sides) {
    oval(d*6.58,4.26,.91,.21,'#fff8ee',d*.67);
    oval(d*5.25,6.11,.39,.35,'#fff3e5');
    oval(d*8.5,1.4,.56,.14,'#ffd2cd',d*.35);
  }
  return disc;
}

function cheeks(detail:boolean) {
  // Fuller low cheeks, a short chin and a small highlight at the nose.
  const geo=grid(detail?112:72,detail?68:44,(u,v)=>{
    const a=(u-.5)*tau,b=Math.PI*(.5-v);
    const y=3+46*signedPower(Math.sin(b),.81);
    const r=Math.pow(Math.max(.00001,Math.cos(b)),.58);
    const taper=1-.25*T.MathUtils.smoothstep(y,-12,10);
    const x=53*r*signedPower(Math.sin(a),.88)*taper;
    const nose=Math.exp(-x*x*.091-(y+25)**2/6);
    // Round the lens into the cheek without a hard edge on the eyelids.
    const radius=((Math.abs(x)-21.1)/15.9)**2+((y+17.7)/10.42)**2;
    const lens=Math.max(0,1-radius)**2;
    const cheekDepth=Math.pow(Math.max(.00001,Math.cos(b)),.32);
    const z=1+42*cheekDepth*signedPower(Math.cos(a),1.25)*taper+(Math.cos(a)>0 ? nose*1.91+lens*2.17 : 0);
    return new T.Vector3(x,y,z);
  },true);
  const {position,uv}=geo.attributes;
  for(let i=0;i<position.count;i++) {
    const x=position.getX(i), y=position.getY(i);
    uv.setXY(i,x/108+.5,position.getZ(i)>0 ? (y+44)/54 : .99);
  }
  return geo;
}

export function makeFace(head:T.Group,{mesh,detail}:Sculptor,{iris,classic}:Palette) {
  const canvas=document.createElement('canvas');
  canvas.width=detail?1024:512;
  canvas.height=canvas.width/2;
  const c=canvas.getContext('2d')!;
  const {oval,fill,line,wash}=brush(c);
  const ruby=rubyIris('#'+new T.Color(iris).lerp(new T.Color(classic?'#bd0b32':'#cb0327'),classic?.69:.88).getHexString());
  const texture=new T.CanvasTexture(canvas);
  texture.colorSpace=T.SRGBColorSpace;
  texture.generateMipmaps=false;
  texture.minFilter=T.LinearFilter;
  const skin=new T.MeshStandardMaterial({map:texture,roughness:.87,emissiveMap:texture,
    emissive:'#ffffff',emissiveIntensity:.21});
  mesh(head,skin,cheeks(detail));
  let last='';
  return (x:number,y:number,open:number,smile:number,speech:number,shy:number) => {
    open=Math.min(1,open);
    const next=[x,y,open,smile,speech,shy].map(v=>Math.round(v*22)).join('/');
    if (next===last) return;
    last=next;
    c.setTransform(canvas.width/108,0,0,canvas.height/54,canvas.width/2,10*canvas.height/54);
    const skinTone=c.createLinearGradient(0,-6,0,44);
    for(const [stop,color] of [[0,'#df938e'],[.32,'#ffd6c5'],[.64,'#ffe3d9'],[.86,'#ffddd2'],[1,'#f5b1a3']] as const)
      skinTone.addColorStop(stop,color);
    c.fillStyle=skinTone;
    c.fillRect(-55,-11,110,56);
    if(!classic) {
      c.fillStyle='rgba(254,237,236,.29)';
      c.fillRect(-55,-11,110,56);
    }
    wash(0,22,23,15,'#fff6edcc');
    for(const d of sides) {
      c.save();
      c.scale(d,1);
      wash(35,22,17,18,classic?'#e8657080':'#d5587248');
      wash(26,29.4,14+smile*3,7.4,classic?'#ff746e99':'#ff74707d');
      for(let i=0;i<6;i++) {
        const q=i*1.35;
        line('M'+(21.8+q)+' '+(27.5+.3*Math.sin(i))+' l1.35 2.6','#ff6f7257',.22);
      }
      wash(30,15,15,9,'#cc536968');
      c.translate(21,17);
      c.save();
      c.translate(0,1.31-shy*2);
      c.rotate(.09*shy+(classic?0:.096));
      fill('M-11 -11 Q-4 -17 10 -10 Q-5 -14.4 -11 -11','#a16f8377');
      fill('M-11 -12 Q-5 -17.2 10 -10.8 Q-6 -15 -11 -12','#a793a2');
      c.restore();

      const lid=5-12.5*open, bend=smile*4-shy*1.8+(classic?0:open*.83);
      const upper='M-11.7 '+(lid+3.25)+' C-8 '+(lid-.12-bend)+' 10 '+(lid-.63-bend)+' 17.3 '+lid;
      if(open>.08) {
        c.save();
        c.clip(new Path2D(upper+' Q15.4 12 -8.15 7.4 Q-11.2 5 -11.7 '+(lid+3.25)));
        const sclera=c.createLinearGradient(0,lid,0,7.8);
        sclera.addColorStop(0,'#b77c85');
        sclera.addColorStop(.47,'#ffe9e7');
        sclera.addColorStop(1,'#fff8f8');
        c.fillStyle=sclera;
        c.fillRect(-14,-13,35,27);
        const gx=x*d*3.63-.55, gy=y*1.81+.43;
        const radius=classic?10.8:10.45;
        c.drawImage(ruby,gx-radius,gy-11,2*radius,22);
        const shade=c.createLinearGradient(0,lid,0,lid+6.6);
        shade.addColorStop(0,'#2d081b99');shade.addColorStop(1,'#3d011000');
        c.fillStyle=shade;
        c.fillRect(-14,-11,34,24);
        if(open>.88) {
          oval(gx,gy-4.5,.72,.96,'#fff8f3');
          oval(-5.89+gx*.43,gy-3.71,.42,.27,'#fff0e9ca');
          wash(gx,gy-4.5,1.71,1.69,'#ffffff64');
        }
        if(!classic && open>.83) {
          oval(gx-d*3.58,gy-3.32,1.02,.79,'#fff7f4',-.36*d);
          oval(gx+d*1.65,gy+5.15,.44,.32,'#ffdfc9');
        }
        c.restore();
        line('M-6.5 7.52 Q1 8.42 6.6 7.83','#cf4f61ad',.38);
        wash(-1,8.3,9,2.1,'#ff898339');
        fill('M15.6 '+lid+' Q15.8 '+(lid+7*open)+' 12.1 5.7 Q17 1.8 19 '+lid,'#511a25');
      }
      c.save();
      c.translate(0,lid);
      fill('M-11.9 4 Q-9 '+(-2.5-bend)+' 17 -1.8 L24.4 -2.8 Q21 1.2 17.6 1.3 Q-5 '+(-.15-bend)+' -11.9 4','#421424');
      fill('M-11.8 3.4 Q-8 '+(-3.1-bend)+' 16 -2.45 Q21 -1.9 24 -2.8 Q21.5 .36 17.6 .75 Q-3 '+(-.44-bend)+' -11.8 3.4','#260e1b');
      fill('M10 -1.4L14 -4Q13 -1.9 9 -.9 M5 -1.55L8.8 -3.8Q7 -1 6 -.8','#351020');
      line('M-10 -.22 Q-4 -4.6 4 -3.68','#a935405e',.42);
      line('M-6 -1.15 Q-2 -2.05 5 -2.46','#9c576372',.32);
      c.restore();
      c.restore();
    }
    wash(0,26.4,2.55,1.69,'#ed91706e');
    oval(0,25,.55,.26,'#fffdf3');
    if(speech>.12 && !classic) {
      const shade=c.createLinearGradient(0,30,0,37);
      shade.addColorStop(0,'#4d1026');
      shade.addColorStop(1,'#a32641');
      const width=2.98+.81*speech, top=33.05-speech*2.74, lower=33.33+speech*3.46;
      const lips='M-'+width+' 32.64 Q0 '+top+' '+width+' 32.64 Q'+width+' '+lower+' 0 '+lower+
        ' Q-'+width+' '+lower+' -'+width+' 32.64';
      c.save();
      c.clip(new Path2D(lips));
      c.fillStyle=shade;
      c.fillRect(-5,29,10,10);
      oval(0,lower+.18,2.54,speech*1.63,'#ff8f99');
      if(speech>.58) oval(0,32.12-speech*1.51,2.72,.9,'#fff1e7');
      c.restore();
      line(lips,'#91243a',.31);
    } else if(speech>.12) {
      oval(0,33.2,3.8,1.05+speech*3.14,'#8b2039');
      oval(0,33.4+speech*1.84,2.62,speech*1.53,'#ff9992');
    } else if(!classic) {
      const h=34.35+smile*3.05-shy*3.87;
      line('M-3.85 33.12 Q-2.5 '+h+' 0 33.46 Q2.5 '+h+' 3.85 33.12','#92243b',.53);
      wash(0,34.34,3.72,1.38,'#f091902f');
    } else {
      const h=34.88+smile*1.62-shy*4;
      line('M-5.9 32.67 Q-3.56 '+h+' 0 33.34 Q3.56 '+h+' 5.9 32.67','#af3039',.53);
    }
    texture.needsUpdate=true;
  };
}
