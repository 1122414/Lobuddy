import * as T from 'three';
import type { Expression, FaceBrush } from './face';
import { sides, type Sculptor } from './sculpt';
import { tideEyes, tideLid } from './surfaces';

// Local eye coordinates run from the inner to the outer corner on both
// sides. The pupil follows the gaze, the catchlight stays on the key side.
function eyes({c,oval,wash,fill,line}:FaceBrush,tint:string,curve:T.CubicBezierCurve,view:T.Vector3) {
  const ruby=c.createLinearGradient(0,-9,0,9.5);
  ruby.addColorStop(0,'#390921');
  ruby.addColorStop(.32,'#6d021d');
  ruby.addColorStop(.55,tint);
  ruby.addColorStop(.78,'#f82b46');
  ruby.addColorStop(1,'#ff7564');
  const edgeShade=c.createRadialGradient(0,1.81,2,0,1.21,10);
  edgeShade.addColorStop(0,'#ff444100');
  edgeShade.addColorStop(.78,'#62001914');
  edgeShade.addColorStop(1,'#4c01279c');
  const pupil=c.createLinearGradient(0,-4,0,4);
  pupil.addColorStop(0,'#5c071e');
  pupil.addColorStop(1,'#c50928');
  const white=c.createLinearGradient(0,-8,0,8);
  white.addColorStop(0,'#925666');
  white.addColorStop(.46,'#f5dae0');
  white.addColorStop(1,'#fffbfa');

  return (d:number,x:number,y:number,open:number,smile:number,shy:number)=>{
    c.save();
    c.translate(tideEyes.x,tideEyes.y);
    c.save();
    c.translate(0,-.42-smile-shy-1.1*Math.max(0,d*x));
    c.rotate(.12*shy);
    fill('M-7.82 -16.61 Q-6.72 -18.83 -3.63 -18.47 Q3.23 -18.13 8 -14.4 Q2 -16.79 -3.5 -16.51 Q-8.37 -15.88 -7.82 -16.61','#b5485a');
    c.restore();

    // Interpolate each lid towards the same curve. A blink closes down
    // while a pat lifts the outer cheeks into a crescent.
    const {v0,v1,v2,v3}=curve;
    const corner=v0.y,top=v1.y+1.3*open;
    const base=(1-open)*(6.9-9.6*smile)+8.51*open;
    const upper=`M${v0.x} ${v0.y} C${v1.x} ${v1.y} ${v2.x} ${v2.y} ${v3.x} ${v3.y}`;
    if(open>.025) {
      c.save();
      const edge=corner+10.9*open;
      const lower=' C14.74 '+edge+' 9.5 '+base+' 1 '+base+
        ' C-8.18 '+base+' -11.87 '+edge+' -11.15 '+corner;
      c.clip(new Path2D(upper+lower+'Z'));
      c.fillStyle=white;
      c.fillRect(-12,-12,30,25);
      c.save();
      c.translate(x*d*2.62-.1,y*.98);
      oval(0,0,9.47,9.55,'#680824');
      oval(0,0,8.92,9.2,ruby);
      wash(0,6,7.8,4.33,'#ff6856bd');
      oval(0,6.19,5.91,3.74,'#ff95796d');
      wash(0,7.35,6.75,3.54,'#ffbf908d');
      oval(0,0,8.92,9.2,edgeShade);
      oval(0,-.28,3.33,4.13,pupil);
      wash(0,-4.93,9.1,1.7,'#f0d5ff66');
      c.restore();
      const shade=c.createLinearGradient(0,top,0,top+10.1);
      shade.addColorStop(0,'#230017f2');
      shade.addColorStop(1,'#40062500');
      c.fillStyle=shade;
      c.fillRect(-12,-12,30,25);
      const glint=d*(1.97*x-1.48+3.35*view.x),h=-4.61+.68*y-2.96*view.y;
      wash(glint,h,3.54,3.28,'#f6d3fa60');
      oval(glint,h,1.55,1.5,'#ffeeedf0');
      oval(glint+.09*d,h+.08,1.16,1.21,'#facacecf');
      wash(glint-.2*d,h-.4,1.5,1.5,'#ffffffdb');
      c.restore();
    }
    const ink='#230d18';
    if(open>.1) {
      c.save();
      // As the smile lifts the outer lid, carry the short lashes with it.
      c.translate(0,corner-2.7*smile*(1-open));
      c.scale(1,open);
      fill('M10 -2.4 Q14 -1.9 17.84 -4.3 Q17.3 -2.25 16.6 -1.22 L18.42 -1.93 Q17.65 1.43 16.37 2.28 Q15.78 7.81 11.37 9.83 Q16.02 4.5 14.08 .11 Z',ink);
      fill('M4.82 -3.3 Q9 -4.08 12.65 -6.12 Q11.29 -3.15 8.71 -2.68',ink);
      c.restore();
      c.save();
      c.globalAlpha=open;
      line('M-8 '+(top-1.54)+' Q-2 '+(top-5.28)+' 9 '+(top-1.1),'#b74d5d70',.43);
      c.restore();
    }
    fill(upper+' Q17.4 '+(corner-.84)+' 18.1 '+(corner-2.18)+
      ' C8.5 '+(top-1.95)+' -7.14 '+(top-5.45)+' -11.15 '+corner,ink);
    line(upper,'#340918',.49);
    if(open>.2) {
      c.save();
      c.translate(.2,top);
      c.scale(1,open);
      fill('M-9.38 1.72 Q-4.93 -3.28 6.22 -.84 Q-4.13 -1.97 -9.38 1.72','#99495676');
      c.restore();
    }
    c.restore();
  };
}

function mouth({c,oval,line,wash}:FaceBrush,smile:number,speech:number,shy:number) {
  if(speech>.12) {
    const shade=c.createLinearGradient(0,27,0,34);
    shade.addColorStop(0,'#4d1026');
    shade.addColorStop(1,'#a32641');
    const width=2.98+.81*speech, top=30.05-speech*2.74, lower=30.33+speech*3.46;
    const lips='M-'+width+' 29.64 Q0 '+top+' '+width+' 29.64 Q'+width+' '+lower+' 0 '+lower+
      ' Q-'+width+' '+lower+' -'+width+' 29.64';
    c.save();
    c.clip(new Path2D(lips));
    c.fillStyle=shade;
    c.fillRect(-5,26,10,10);
    oval(0,lower+.18,2.54,speech*1.63,'#ff8f99');
    if(speech>.58) oval(0,29.12-speech*1.51,2.72,.9,'#fff1e7');
    c.restore();
    line(lips,'#91243a',.31);
  } else {
    const w=3.86+smile*.78;
    const arc='M-'+w+' 28.74 Q0 '+(32.58+smile*1.25-shy*5.77)+' '+w+' 28.74';
    wash(0,30.7,5,1.84,'#fc868652');
    line(arc,'#da243e',.61);
  }
}

export function tideExpression(brush:FaceBrush,tint:string,head:T.Group,tools:Sculptor,view:T.Vector3):Expression {
  const {c,oval,line,wash}=brush;
  const lid=tideLid(tools.detail);
  const coat=new T.MeshPhongMaterial({color:'#300d1b',specular:'#682945',shininess:23,side:T.DoubleSide});
  for(const d of sides) tools.mesh(head,coat,lid.geometry).scale.x=d;
  const paintEye=eyes(brush,tint,lid.curve,view);
  const skin=c.createLinearGradient(0,-15,0,44);
  skin.addColorStop(0,'#e5a7a5');
  skin.addColorStop(.43,'#ffcfcb');
  skin.addColorStop(.68,'#ffd9d5');
  skin.addColorStop(.91,'#ffddd6');
  skin.addColorStop(1,'#f7b5ab');
  return (x,y,open,smile,speech,shy)=>{
    lid.move(open,smile);
    c.fillStyle=skin;
    c.fillRect(-55,-19,110,64);
    wash(0,19,23,18,'#ffedea70');
    for(const d of sides) {
      c.save();
      c.scale(d,1);
      wash(34,14,12,20,'#ffdbc8b0');
      wash(23.2,26,17+smile*3,11,'#ff657eb4');
      wash(22,27.5,11,6,'#ff8a984c');
      for(let i=0;i<4;i++) {
        // Keep the little blush marks parallel across the face.
        const q=18.65+i*2.23;
        line('M'+(q-d*.95)+' 27.25 l'+(d*1.9)+' -2.4','#f93c58cf',.5);
      }
      paintEye(d,x,y,open,smile,shy);
      c.restore();
    }
    wash(0,22.74,1.84,1.89,'#e77e8496');
    oval(-.21,21.89,.34,.28,'#fff9f3');
    c.save();
    c.translate(0,.882);
    mouth(brush,smile,speech,shy);
    c.restore();
  };
}
