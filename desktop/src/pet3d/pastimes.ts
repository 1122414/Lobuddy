import * as T from 'three';
import { batchPaintedParts, joint, sides, type Sculptor } from './sculpt';
import type { Disposition, PastimeFrame } from '../pastime';
import { makeCrafts } from './crafts';

const smooth=(v:number)=>T.MathUtils.smoothstep(v,0,1);
const tau=Math.PI*2;

function makeBoat(node:T.Group, {badge,box,cord}:Sculptor) {
  const boat=joint(node);
  const folds:T.Group[]=[], sails:T.Group[]=[];
  box(boat,'#ed9d4f',0,-5,0,35,1,11,.4);
  for (const d of sides) {
    const crease=joint(boat,0,-5,d*5.2);
    folds.push(crease);
    badge(crease,d>0?'#ffd388':'#eda455',[[-17,0],[17,0],[31,16],[0,12],[-31,16]],0,.5,.2);
    badge(crease,d>0?'#f3ae56':'#f8bb68',[[-17,.3],[15,.3],[0,12],[-30,15]],.68,.16,.15);
    badge(crease,'#ffdda1',[[0,12],[30,15],[17,.5]],.82,.15,.12);
    cord(crease,'#fff2c1',[[-29,16,1],[0,12,1],[29,16,1]],.45);
    const sail=joint(boat,0,-4,d*3.6);
    sails.push(sail);
    badge(sail,d>0?'#ffe7ae':'#ffce75',[[-16,0],[0,26],[16,0]],0,.55,.25);
    badge(sail,'#f3b45b',[[0,24],[15,0],[0,0]],.7,.35,.15);
  }
  return {boat,pose:(p:number)=>{
    const tuck=smooth((p-.2)*2);
    for (let i=0;i<2;i++) {
      const d=sides[i];
      folds[i].rotation.x=d*(Math.PI/2-1.15*smooth((p-.12-i*.29)*2.7));
      sails[i].rotation.x=d*(-Math.PI/2+1.45*tuck);
    }
  }};
}

function makeBook(node:T.Group, {box,egg}:Sculptor) {
  const book=joint(node);
  const covers=sides.map(d=>{
    const side=joint(book);
    box(side,'#275462',d*15,0,1,30,32,3,1);
    box(side,'#f9e6c1',d*14.7,.2,-1.4,27,29,3,1);
    box(side,'#d8a565',d*15,0,2.7,24,26,.7,.34);
    box(side,'#396876',d*15,0,3.1,22,24,.65,.31);
    if (d>0) {
      egg(side,'#eda862',14,2,4,5.5,5.5,.6);
      egg(side,'#396876',16,3,4.3,4.9,4.9,.6);
      box(side,'#ffde95',21,5,4,3.8,3.8,1,.5).rotation.z=.785;
    } else {
      for (let j=0;j<3;j++) box(side,'#edbd72',-15,4-j*4,4,14-j*3,.94,.6,.2);
    }
    return side;
  });
  box(book,'#1c4255',0,0,1,4,32,5,1.8);
  box(book,'#b42f44',-6,-17,0,3,10,1,.4).rotation.z=-.12;
  const page=joint(book,0,0,-3);
  box(page,'#fff8df',13.4,1,0,26.6,29,.6,.27);
  return {book,covers,page};
}

export function makePastimes(scene:T.Object3D, tools:Sculptor) {
  const props=joint(scene);
  const {boat,pose}=makeBoat(props,tools);
  const {book,covers,page}=makeBook(props,tools);
  batchPaintedParts(props);
  const craft=makeCrafts(props,tools);
  const hands=[new T.Vector3(),new T.Vector3()];
  let previous='',p=0;
  return (frame:PastimeFrame|undefined, t:number,dt:number, character?:Disposition)=>{
    const {scene:phase,progress=0}=frame ?? {};
    const reading=phase==='read', folding=phase==='fold', launching=phase==='launch', watching=phase==='watch';
    book.visible=reading && !character?.interest;
    boat.visible=folding || launching || watching;
    p=previous===phase ? T.MathUtils.damp(p,progress,12,dt) : progress;
    previous=phase ?? '';
    const working=craft(reading ? character?.interest ?? null : null,p,t);
    if (working || (!book.visible && !boat.visible)) return working;
    if (reading) {
      const open=smooth(Math.min(p,1-p)*15);
      const flip=smooth(Math.max(0,(p*5%1-.84)/.16));
      book.position.set(0,31+22*open+Math.sin(2*t),34);
      book.rotation.set(.35+.11*Math.sin(t),-.09+.04*Math.sin(.7*t),Math.sin(t)*.04);
      book.scale.setScalar(.24+.76*open);
      page.rotation.y=.36+flip*(Math.PI-.72);
      page.position.y=2*Math.sin(flip*Math.PI);
      for(const [i,d] of sides.entries()){
        covers[i].rotation.y=d*(1.23-.92*open+.03*Math.sin(1.1*t));
        hands[i].set(d*(13+13*open),book.position.y-6+(i?7*Math.sin(flip*Math.PI):0),35);
      }
      return {hands,x:Math.sin(p*tau*10)*.48,y:1,tilt:-.085};
    }
    const opening=folding?smooth(p*8):1;
    const launch=launching?smooth((p-.18)*1.8):watching?1:0;
    const direction=character?.manner==='explore' ? -1 : 1;
    const bob=Math.sin(t*1.9);
    pose(folding?p:1);
    boat.scale.setScalar((.34+.66*opening)*(1-launch*.41)*(watching?smooth((1-p)*9):1));
    boat.position.set(direction*launch*74,29+18*opening-37*launch+15*Math.sin(launch*Math.PI)+bob,32-launch*22);
    boat.rotation.set(.64-.39*(folding?p:1),-.22+.1*bob,-.08+.09*Math.sin(t*1.5)+.17*launch*direction);
    const hold=launching?1-smooth((p-.16)*3.6):folding?1:0;
    for (const [i,d] of sides.entries()) {
      const presses=character?.manner==='craft'?7:4;
      const press=folding ? Math.sin(tau*(p*presses+i*.5)) :
        launching && character?.manner==='test' && p<.17 ? Math.sin(p*tau*10)*.5 : 0;
      hands[i].set(d*(32-hold*(10-press*5))+15*hold*launch*direction,41+hold*(boat.position.y+5*press-41),14+hold*26);
    }
    return {hands:hold?hands:undefined,x:.23*bob+direction*launch*.72,y:1,tilt:.09*bob-direction*launch*.11};
  };
}
