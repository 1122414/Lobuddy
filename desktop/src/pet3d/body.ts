import * as T from 'three';
import { garnet, ink, ivory, joint, sides, skin, type Palette, type Sculptor } from './sculpt';

function sleeve(parent:T.Group, d:number, {egg,cord,box}:Sculptor, colors:Palette) {
  const shoulder = new T.Vector3(23*d,68,2);
  const upper=joint(parent), lower=joint(parent);
  egg(upper,ink,0,-8,-1.3,8.75,13.5,8.2);
  egg(upper,ivory,0,-9,0,8.6,13.4,9.2);
  egg(upper,colors.coat,0,-2,.6,9.1,6.8,9.2);
  for (const dir of sides) {
    cord(upper,ink,[[-7*dir,-4,6],[0,-10,9.6],[7*dir,-16,5.4]],1.3);
  }
  egg(lower,ivory,0,-9,0,8.3,13,8.2);
  for(const [y,w,color] of [[-4,8.5,ink],[-13,8.8,ink],[-15,9,colors.coat],[-18,9.3,ivory],[-20,8.7,ink]] as const)
    egg(lower,color,0,y,0,w,2.3,w);
  box(lower,'#efb979',0,-15,8,4.1,3,1.5,.5);
  const hand=joint(parent);
  egg(hand,skin,0,0,0,8,7.7,7.8);
  egg(hand,skin,-5.8*d,0,3,3.1,4.4,3.4,-.45*d);
  for(let i=-1;i<=1;i++) egg(hand,skin,i*3,-3.9,2.4,2.8,3.7,3.8);
  const down=new T.Vector3(0,-1,0), elbow=new T.Vector3(), axis=new T.Vector3();
  function align(part:T.Group, start:T.Vector3, end:T.Vector3) {
    axis.subVectors(end,start);
    part.position.copy(start);
    part.scale.y=Math.max(.22,(axis.length()-(part===lower?5:0))/21);
    part.quaternion.setFromUnitVectors(down,axis.normalize());
  }
  // A two-link chibi arm with a lateral elbow pole. The fingertip stays
  // pinned to its target while the soft sleeves compress on the inside reach.
  return (target:T.Vector3, extension:number) => {
    const bend=Math.sqrt(Math.max(0,25*25-shoulder.distanceToSquared(target)*.25));
    elbow.lerpVectors(shoulder,target,.48);
    elbow.x+=d*(3+bend*.29);
    elbow.y-=1+bend*.13;
    elbow.z+=extension*3-bend*.18;
    align(upper,shoulder,elbow);
    align(lower,elbow,target);
    hand.position.copy(target);
    hand.rotation.set(.56*extension,-.1*d,.16*d*(1-extension));
  };
}

export function makeBody(root:T.Group, tools:Sculptor, colors:Palette) {
  const {egg,cord,box,lock,badge}=tools;
  const coat=colors.coat;
  const chest=joint(root);
  const cape=joint(chest,0,74,-11);
  lock(cape,garnet,[[0,1,0,23,7],[0,-13,-2,32,8],[0,-43,-4,38,7],[0,-47,-5,.2,.2]]);
  egg(chest,skin,0,78,0,10,12,10);
  egg(chest,ink,0,55,0,23,25,17);
  lock(chest,ivory,[[0,78,0,16,10],[0,68,2,22,16],[0,50,4,19,15],[0,39,3,21,15],[0,38,3,.5,.5]]);
  egg(chest,ink,0,38,0,25,5,21);
  egg(chest,'#39364b',0,41,2,24.4,4.1,20.4);
  box(chest,'#efc991',0,41,22,8.8,4.3,1.6,1);
  box(chest,ink,0,41,23,5.8,2.3,.8,.4);
  const legs:T.Group[]=[];
  const arms=[];
  for(const d of sides) {
    lock(cape,coat,[[d*17,1,2,3,2],[d*24,-5,3,9,6],[d*30,-36,3,9,5],[d*35,-48,5,9,4],[d*41,-57,8,.1,.2]]);
    cord(cape,garnet,[[d*24,-7,10],[d*31,-29,10],[d*39,-45,10]],1.2);
    // Red lapels over the white shirt, little cross straps and buckles.
    cord(chest,ink,[[d*17,73,12],[d*15,60,17],[d*16,43,17]],3);
    cord(chest,coat,[[d*21,72,14],[d*18,58,16],[d*19,43,17]],1.65);
    badge(chest,ink,[[0,75],[d*18,77],[d*9,62]],16,3);
    badge(chest,ivory,[[d*2,75],[d*16,76],[d*9,65]],19,1.4);
    badge(chest,coat,[[d*13,75],[d*25,73],[d*21,65],[d*15,63]],15,3);
    egg(chest,'#f6cf89',d*15,58,20,1.37,1.37,1.36);
    const leg=joint(root,d*13,38,0);
    legs.push(leg);
    egg(leg,ink,0,-1,0,11.1,6,11.2);
    egg(leg,skin,0,-13,1,9.25,14,9.8);
    egg(leg,ivory,0,-20,1,9.7,8,10.3);
    egg(leg,ink,0,-16,1,10,2.1,10.8);
    for(const dir of sides) cord(leg,ink,[[dir*8,-17,7],[0,-22,11.4],[-dir*8,-26,9]],1.15);
    egg(leg,ink,0,-29,4,11.4,6,15);
    egg(leg,coat,0,-28,5,11.1,4.4,14.9);
    egg(leg,ink,0,-26.3,3,11.2,4.4,15.6);
    box(leg,'#d69478',0,-25,18.5,5.6,2.2,1.1,.6);
    arms.push(sleeve(chest,d,tools,colors));
  }
  badge(chest,ink,[[0,75],[-6,61],[0,55],[6,61]],21,2);
  badge(chest,coat,[[0,73],[-5,61],[0,56],[5,61]],23,2);
  egg(chest,garnet,0,72,23,4.5,4.7,3);
  egg(chest,'#ffe4ad',0,72,25.4,2.1,2.2,1.3);
  return {chest,legs,arms,cape};
}
