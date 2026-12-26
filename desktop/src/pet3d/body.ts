import * as T from 'three';
import { flesh, leather } from './finishes';
import { joint, sides, type Palette, type Point, type Sculptor } from './sculpt';
import { grid, loft, sweep, tau } from './surfaces';
import { tideDress, tideSleeve, tideBoot, glove } from './tideDress';
import { boot, buckle, coatDye, dress, gold, linen, red } from './tailor';

function shoes(root:T.Group,d:number,tools:Sculptor) {
  const {mesh,egg,cord}=tools;
  const leg=joint(root,d*8.66,38,0);
  mesh(leg,boot,loft([[6,8.6,10],[3,9.1,10.8],[0,9,11],[-3.4,8.78,10.4],
    [-3.8,9.02,10.64],[-5.4,8.98,10.4],[-5.8,8.21,10],[-5.81,7.12,8.7]],.89));
  mesh(leg,flesh,loft([[0,8.2,9.8],[-6,7.9,9.06],[-9.7,7.08,8.71],[-14,6.8,8.1]]));
  const knee=joint(leg,0,-13,0);
  const sock=joint(knee,0,13,0);
  mesh(sock,linen,loft([[-12,6.75,8.16],[-12.2,7.3,8.44],[-13.49,7.3,8.5],[-13.65,7.02,8.3],
    [-17.3,7.08,8.29],[-21.8,6.73,7.93],[-26.4,6.18,7.34]]));
  for(const t of sides) {
    mesh(sock,boot,grid(30,2,(u,v)=>{
      const angle=u*tau;
      return new T.Vector3(7.18*Math.sin(angle),-17.24+3.08*t*Math.sin(angle)-1.5*v,8.59*Math.cos(angle));
    },true));
  }
  const shoe=joint(knee,0,-20,0);
  mesh(shoe,boot,loft([[10.66,6.8,8.08],[10.24,7.41,8.71,.52],[9.53,7.04,9.57,1.49],
    [8.33,7.36,11.14,2.89],[7.4,7.95,12.45,4.11],[5.97,8.19,12.84,4.51],[3.5,8.3,12.76,4.48]],.72));
  mesh(shoe,red,loft([[4.22,8.09,12.76,4.5],[3.89,8.45,13.09,4.51],[2.94,8.46,13.15,4.52],
    [2.53,8.25,13.05,4.52]],.7));
  mesh(shoe,leather('#1a1721'),loft([[2.8,8.28,12.98,4.55],[2.59,8.58,13.22,4.52],
    [.57,8.51,13.11,4.52],[.06,8.23,12.91,4.5],[0,.1,.1,4.5]],.69));
  // Cut the outsole up between the heel and toe in profile.
  for(const child of shoe.children) {
    if(!(child instanceof T.Mesh)) continue;
    const g=child.geometry,p=g.attributes.position;
    for(let i=0;i<p.count;i++) {
      if(p.getY(i)>2.9) continue;
      const z=p.getZ(i);
      p.setY(i,p.getY(i)+1.31*Math.exp(-((z-1.86)**4)/59)*(1-p.getY(i)/3));
    }
    g.computeVertexNormals();
  }
  const arch=Array.from({length:9},(_,i)=>{
    const a=(i-4)*.338;
    return [7.8*Math.sin(a),5+4.52*Math.cos(a),8.45+2.9*Math.cos(a)] as Point;
  });
  cord(shoe,boot,arch,1.02);
  cord(shoe,'#875660',arch.map(([x,y,z])=>[x,y-.33,z+.9]),.16);
  // The strap wraps over the toe. Seat the buckle on the sloping
  // leather rather than in a vertical plane inside the vamp.
  const strap:Point[]=[[7.94*d,4.8,8.4],[6.91*d,6.02,13.3],[4.32*d,7.08,15.13],[2.1*d,8.55,12.66]];
  cord(shoe,boot,strap,1.27);
  cord(shoe,'#8f6673',strap.map(([x,y,z])=>[x,y+.92,z+.72]),.137);
  const tab=joint(shoe,d*4.18,7.46,15.68);
  tab.rotation.set(-.68,d*.38,-d*.46,'YXZ');
  buckle(tab,tools,0,0,0,3.69,2.9);
  egg(shoe,gold,6.84*d,6.15,13.71,.56,.56,.53);
  const topline=Array.from({length:15},(_,i)=>{
    const a=(i-7)*.17;
    return [8.51*Math.sign(a)*Math.abs(Math.sin(a))**.7,4.01,4.52+13.04*Math.cos(a)**.7] as Point;
  });
  cord(shoe,'#7b4d56',topline,.155);
  return {leg,knee};
}

function palm(root:T.Group,d:number,tools:Sculptor,classic:boolean) {
  const {mesh,egg}=tools;
  const fingers=classic?flesh:glove;
  const surface=classic || d===1 ? fingers : leather('#214254');
  const hand=joint(root);
  egg(hand,surface,0,4.36,-.29,4.47,4.46,4.59);
  mesh(hand,surface,loft([[6.5,3.82,3.44],[4.6,4.36,4.16],[1,5.04,4.4],
    [-1.26,4.8,4.21],[-3,3.96,3.3],[-3.86,.32,.22]],.81,22));
  for(let i=0;i<4;i++) {
    const x=d*(i-1.5)*2.18,y=[-4.3,-4.66,-4.3,-3.57][i];
    mesh(hand,fingers,sweep([[x,.57,1.49,1.29,1.66],[x,-1.8,1.95,1.37,1.9],
      [x*.97,y+1.27,1.04,1.26,1.53],[x*.95,y+.43,.23,1.03,1.13],
      [x*.94,y,-.67,.57,.61],[x*.94,y-.05,-1.05,.04,.03]],[0,0,1],12,3));
  }
  mesh(hand,surface,sweep([[-2.92*d,3.5,.49,1.38,1.43],[-4.34*d,1,1.61,2.13,1.98],
    [-4.95*d,-.96,1.75,1.81,1.75],[-4.71*d,-2.29,.89,1.24,1.34],[-4.36*d,-2.98,.48,0,0]]));
  if(!classic && d===1) {
    egg(hand,'#154858',0,1.6,4.13,2.23,1.97,.46);
    egg(hand,'#8df6ed',0,1.6,4.48,1.8,1.64,.4);
    egg(hand,'#f4fffc',-.36*d,1.67,4.76,1.37,1.2,.36);
    for(const i of sides) egg(hand,'#145263',2.71*i,3.74,3.29,.53,.47,.39);
  } else if(!classic) {
    mesh(hand,leather('#7795a1'),loft([[4.33,2.92,.31,3.33],[2.6,4.13,.7,3.41],[.1,3.86,.83,3.92],[-1.64,.32,.41,4.1]]));
    egg(hand,'#87ece5',0,1.9,4.23,.82,1.11,.54);
  }
  return hand;
}

function classicSleeve(upper:T.Group,lower:T.Group,d:number,tools:Sculptor,colors:Palette) {
  const {mesh,cord,egg}=tools;
  const coat=coatDye(colors);
  mesh(upper,flesh,loft([[6.8,.1,.1],[6,4.3,4.97],[3.24,6.19,7.19],[0,6.86,7.63],
    [-6,6.64,7.13],[-13,6,6.8],[-17,5.47,6.51]]));
  mesh(upper,coat,loft([[7.05,1,2],[6.53,4.36,5.19],[4.21,6.68,7.5],[2.73,7.42,8.01],[2.36,6.9,7.68]]));
  for(const t of sides) {
    mesh(upper,boot,grid(28,2,(u,v)=>{
      const theta=tau*u;
      return new T.Vector3(7.06*Math.sin(theta),-4.76+t*3.51*Math.sin(theta)-2.22*v,
        (7.84+t*.14)*Math.cos(theta));
    },true));
  }
  egg(upper,gold,0,-5.92,7.99,1,1,.59);
  egg(upper,boot,0,-5.92,8.49,.45,.44,.23);
  buckle(upper,tools,4.07*d,-4.02,6.05,2.42,2.03,.36*d);
  // The volume is pinched above and below the gathered cotton cuff.
  const puff=loft([[3.9,5.21,5.51],[2.19,6.81,7.41],[1.24,7.23,7.84],[-.43,7.51,8.16],
    [-2.84,7.21,7.82],[-4,7.54,8.3],[-5.93,7.91,8.7],[-7.92,7.8,8.18],
    [-9.8,6.34,7.42],[-11.32,5.74,6.91]]);
  const p=puff.attributes.position;
  for(let i=0;i<p.count;i++) {
    const a=Math.atan2(p.getX(i),p.getZ(i));
    const fold=.62*Math.sin(3*a+.08*p.getY(i))+.31*Math.cos(6*a);
    p.setY(i,p.getY(i)+fold);
  }
  puff.computeVertexNormals();
  mesh(lower,linen,puff);
  mesh(lower,boot,loft([[-7.91,6.94,7.53],[-8.52,8.21,8.5],[-9.72,8.31,8.59],
    [-13.69,7.24,7.51],[-15.13,7.36,7.63],[-15.58,7.18,7.21],[-15.72,3.34,3.51]]));
  mesh(lower,coat,loft([[-9.45,8.41,8.74],[-9.91,8.49,8.87],[-13.87,7.53,7.98],[-14.6,7.54,7.91]]));
  cord(lower,red,[[0,-8.93,8.71],[.47*d,-11.93,8.53],[1.22*d,-14.2,7.82]],1.28);
  buckle(lower,tools,.54*d,-11.76,9.32,4.72,3.4,.04*d);
  for(const i of sides) egg(lower,gold,4.42*i,-12,7.33,.44,.44,.45);
  for(const [y,w,h] of [[-9.78,8.51,8.9],[-14.12,7.57,8.05]]) {
    const seam=Array.from({length:24},(_,i)=>[w*Math.sin(tau*i/24),y,h*Math.cos(tau*i/24)] as Point);
    cord(lower,'#e27a70',seam,.127,true);
  }
  for(const i of sides) {
    cord(lower,red,[[2.17*i,-2.95,7.49],[.16*i,-5.98,8.71+i*.19],[-2.15*i,-8.63,8.2]],.38);
    egg(lower,gold,i*2.1,-3.03,7.61,.54,.51,.39);
  }
}

function sleeve(parent:T.Group,d:number,tools:Sculptor,colors:Palette) {
  const shoulder=new T.Vector3(16.8*d,66.08,.6);
  const upper=joint(parent),lower=joint(parent),hand=palm(parent,d,tools,colors.classic);
  if(colors.classic) classicSleeve(upper,lower,d,tools,colors);
  const bell=colors.classic?null:tideSleeve(upper,lower,d,tools);
  const down=new T.Vector3(0,-1,0),elbow=new T.Vector3(),axis=new T.Vector3(),wrist=new T.Vector3();
  function align(part:T.Group,start:T.Vector3,end:T.Vector3) {
    axis.subVectors(end,start);
    part.position.copy(start);
    part.scale.y=Math.max(.38,axis.length()/15);
    part.quaternion.setFromUnitVectors(down,axis.normalize());
  }
  return (target:T.Vector3,extension:number,grip=0,roll=0) => {
    // Separate the hand from the forearm so the wrist stays inside the
    // cuff, even on the far keyboard rows and during the book animation.
    hand.position.copy(target);
    hand.rotation.set(-.787*extension,-.15*d,.24*d*(1-extension)*(1-Math.abs(grip))+grip*1.5-roll);
    hand.scale.setScalar(1+.24*Math.abs(grip));
    wrist.set(0,4.61*hand.scale.y,0).applyQuaternion(hand.quaternion).add(target);
    const reach=shoulder.distanceTo(wrist);
    const bend=Math.sqrt(Math.max(0,15**2-reach**2*.25));
    elbow.lerpVectors(shoulder,wrist,.52);
    elbow.x+=d*(1.5+bend*.21);
    elbow.y+=1.8-extension*8;
    elbow.z-=3+bend*.16;
    if(bell) {
      // The elbow sits forward under the puff. A backward elbow on
      // the resting figure hides the strap under the raised flounce.
      elbow.z+=(1-extension)*(4.38+bend*.15);
      elbow.y+=1.12*(1-extension);
    }
    align(upper,shoulder,elbow);
    align(lower,elbow,wrist);
    if(bell) {
      // Fold back the ruffle as the glove reaches the page or cheek.
      // Only the outer fabric moves, leaving hand targets untouched.
      const reach=T.MathUtils.smoothstep(target.z,11,31);
      const raised=T.MathUtils.smoothstep(target.y,44,68);
      const tuck=Math.max(extension,reach*(.64+.52*raised));
      bell.scale.set(1-.22*tuck,.94-.33*tuck,1-.22*tuck);
    }
  };
}

export function makeBody(root:T.Group,tools:Sculptor,colors:Palette) {
  const {chest,cape}=colors.classic?dress(root,tools,colors):tideDress(root,tools);
  const legs=sides.map(d=>colors.classic?shoes(root,d,tools):tideBoot(root,d,tools));
  const arms=sides.map(d=>sleeve(chest,d,tools,colors));
  function poseLeg(i:number,step:number,lift:number,snuggle:number,perched:number,t:number) {
    const {leg,knee}=legs[i],d=sides[i];
    // Fold at the hip, then let the boot hang from the knee. Counter-rotation
    // keeps the toe below the skirt while the two shins swing out of phase.
    const bend=perched*1.04;
    leg.rotation.set(step*.69-lift*(.32+.12*d*Math.sin(t*6))-bend,
      d*.09,d*(.011+.14*lift+.1*snuggle+.075*perched));
    knee.rotation.x=bend-perched*(.23+d*.2*Math.sin(t*2.36));
  }
  return {chest,cape,poseLeg,arms};
}
