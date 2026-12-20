import * as T from 'three';
import { ink, ivory, joint, sides, type Palette, type Sculptor } from './sculpt';
import { makeFace } from './face';

function makeHat(head:T.Group, {egg,badge,cord}:Sculptor, colors:Palette) {
  const cap=joint(head,4,47,-2);
  cap.rotation.z=-.29;
  cap.rotation.x=.09;
  const edge='#224454';
  // Wide asymmetric brim, soft teal crown, black left fin and split tail.
  egg(cap,edge,0,-1,0,64,9.5,51);
  egg(cap,colors.hat,0,1,0,63.5,9.4,51);
  egg(cap,colors.hat,0,7,-2,51.5,21.5,44);
  const fin=joint(cap,-38,2,-7);
  fin.rotation.y=.19;
  fin.scale.z=.63;
  badge(fin,ink,[[0,0],[-30,19],[-27,-4],[-39,-1],[-31,-17],[-6,-26]],-10,20,1.7);
  badge(fin,'#44465b',[[-6,-2],[-29,16],[-25,-7],[-37,-3],[-29,-16],[-7,-22]],11,1,1);
  const tail=joint(cap,46,2,8);
  badge(tail,edge,[[0,3],[19,14],[32,15],[25,0],[36,-8],[17,-12],[-1,-6]],-9,20,1.8);
  badge(tail,colors.hat,[[1,2],[19,13],[31,14],[23,0],[34,-7],[17,-11],[0,-5]],11,1,1.45);
  cord(tail,edge,[[3,-5,14],[14,-3,14],[24,-5,14]],.8);
  // Raised star appliqué and twin silver pins from the original hat.
  const star=joint(cap,-5,23,29);
  star.rotation.x=-.72;
  const points:[number,number][]=[[-18,4],[-6,6],[-3,11],[3,5],[15,4],[10,-1],[16,-5],[6,-5],[5,-12],[-3,-6],[-10,-7],[-8,-1]];
  badge(star,ink,points,0,1.5,1.35);
  badge(star,ivory,points,2,.9,.46);
  const pin=joint(cap,27,10,37);
  for (let i=0;i<2;i++) {
    const tip=joint(pin,i*2,0,0);
    tip.rotation.z=-.3-i*.52;
    const height=23-i*4;
    badge(tip,ink,[[-1,0],[-4,height-7],[0,height],[4,height-7],[1,0]],0,1);
    badge(tip,'#f4faf6',[[0,4],[-2.7,height-7],[0,height-2],[2.7,height-7]],1.4,.7);
  }
  egg(pin,ink,0,0,1,3.7,3.7,3.5);
  egg(pin,'#ffd497',0,.3,3.5,1.7,1.7,1.5);
  const seam=(x:number)=>51*Math.sqrt(.88-x*x/(64*64));
  for (let i=0;i<6;i++) {
    const x=11+i*6.1, y=-1.1+Math.sin(i*.8)*1.45;
    cord(cap,ink,[[x-1.7,y-6,seam(x-1.7)-9],[x-1,y-3,seam(x-1)+1.6],[x+1,y+1,seam(x+1)+4],[x+2,y+5,seam(x+2)-1]],1.41);
  }
  cord(cap,edge,[[7,-3,50],[22,-2,48.4],[39,-4,39],[49,-4,32]],.87);
  return tail;
}

export function makeHead(parent:T.Group, tools:Sculptor, colors:Palette) {
  const {egg,lock}=tools;
  const head=joint(parent,0,119,0);
  const hair=colors.hair;
  const pearl='#ddddea', inner='#9799af', silver='#bbbccd';
  const expression=makeFace(head,tools,colors);
  egg(head,hair,0,11,-9,56,51,49);
  const cascade=joint(head,0,0,-26);
  const locks:T.Group[]=[];
  lock(cascade,inner,[[0,34,-3,6,9],[0,1,-6,51,24],[0,-54,-8,55,20],[0,-80,-5,43,15],[0,-97,0,.2,.4]]);
  // Overlapping tapered layers carry the weight of the hair down the back.
  lock(cascade,silver,[[0,52,3,.2,.2],[0,23,-14,22,18],[0,-36,-19,26,20],
    [0,-72,-20,21,14],[7,-94,-19,10,10],[14,-102,-15,.2,.2]]);
  for (const d of sides) {
    lock(cascade,hair,[[d*9,46,4,2,2],[d*21,21,-11,19,19],[d*29,-13,-19,20,19],
      [d*25,-52,-23,21,20],[d*23,-79,-24,14,12],[d*32,-98,-22,.2,.2]]);
    lock(cascade,pearl,[[d*7,48,7,.1,.1],[d*13,21,-16,13,15],[d*16,-2,-26,12,13],
      [d*14,-26,-31,12,13],[d*9,-54,-31,7,11],[d*11,-73,-29,.1,.1]]);
    const back=joint(cascade,0,-9,1);
    locks.push(back);
    lock(back,silver,[[d*29,32,-6,5,7],[d*36,3,-5,19,22],[d*37,-43,-5,28,19],
      [d*40,-70,-1,22,16],[d*43,-86,1,12,9],[d*35,-97,7,.2,.3]]);
    lock(back,hair,[[d*43,23,2,1,2],[d*44,-6,2,12,13],[d*51,-36,4,15,16],
      [d*54,-56,7,14,14],[d*56,-71,11,7,10],[d*51,-83,16,.2,.2]]);
    lock(back,pearl,[[d*40,8,0,.2,.2],[d*51,-17,7,10,11],[d*58,-37,13,10,10],[d*65,-48,16,6,7],[d*71,-64,19,.2,.1]]);
    const side=joint(head,0,0,0);
    locks.push(side);
    lock(side,hair,[[d*35,42,4,3,4],[d*44,19,9,13,16],[d*48,-8,12,13,19],
      [d*47,-28,14,11,12],[d*38,-44,17,.2,.4]]);
    lock(side,pearl,[[d*42,26,13,1,4],[d*45,9,18,11,13],[d*45,-11,23,10,13],
      [d*43,-30,26,8,10],[d*31,-45,29,.2,.3]]);
    lock(side,hair,[[d*41,29,16,.3,.3],[d*43,10,26,8,12],[d*43,-11,33,7.2,11],[d*39,-25,34,7,8],[d*29,-31,39,.2,.3]]);
    lock(side,pearl,[[d*40,36,10,1,2],[d*48,17,15,9,9],[d*55,7,17,7,7],[d*67,0,17,.2,.3]]);
    lock(side,silver,[[d*41,32,-4,.1,.1],[d*51,15,-5,9,11],[d*52,-10,-7,11,13],
      [d*51,-28,-2,9,10],[d*55,-43,1,.1,.1]]);
  }
  // Deliberately uneven bangs, part and short inner point.
  lock(head,hair,[[-6,48,7,6,12],[-22,37,21,17,15],[-33,19,29,15,14],[-40,7,30,11,10],[-55,-1,24,.1,.3]]);
  lock(head,pearl,[[-5,47,8,4,3],[-17,35,29,15,12],[-23,15,38,13,10],[-28,4,39,8,8],[-37,-3,38,.1,.2]]);
  lock(head,hair,[[11,47,14,4,3],[24,34,25,14,14],[31,18,31,15,13],[38,3,33,10,10],[53,-8,28,.2,.4]]);
  lock(head,pearl,[[7,41,21,3,5],[18,31,31,14,12],[24,16,39,11,10],[32,6,41,7,6],[40,2,39,.2,.3]]);
  lock(head,silver,[[-4,34,32,6,6],[-7,17,42,11,8],[-6,3,44,7,8],[-1,-10,45,.15,.25]]);
  lock(head,pearl,[[0,48,11,.3,.3],[3,36,32,15,13],[3,22,41,15,11],[2,5,44,11,10],[5,-7,47,.2,.2]]);
  lock(head,pearl,[[-4,36,23,.2,.2],[-10,22,40,8,9],[-11,7,47,7,6],[-7,-5,49,.1,.2]]);
  const tail=makeHat(head,tools,colors);
  return {head,expression,cascade,locks,tail};
}
