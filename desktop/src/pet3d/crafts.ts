import * as T from 'three';
import type { Hobby } from '../pastime';
import { batchPaintedParts, joint, type Sculptor } from './sculpt';

const wave=(v:number)=>Math.sin(v*Math.PI*2);
const ease=(v:number)=>T.MathUtils.smoothstep(v,0,1);
type Work = NonNullable<Hobby>;
type Act = (p:number,t:number,hands:T.Vector3[])=>number;
type Model = (node:T.Group,tools:Sculptor)=>Act;

// All contact points below are relative to the little object. Transforming
// them with the prop keeps both wrists with it as she lifts or tilts it.
const drawing:Model=(node,{box,badge,egg,cord})=>{
  const easel=joint(node,-9,0,0);
  box(easel,'#ab5a3c',0,0,0,52,39,3.5,1.8);
  box(easel,'#fff6d6',0,0,2,48,35,1.6,.65);
  box(easel,'#92cfcb',0,1,3,43,29,1,.4);
  egg(easel,'#ff9748',9,8,4,5.6,5.6,1);
  badge(easel,'#428085',[[-21,-12],[-21,0],[-11,11],[8,-12]],3.5,.65,.24);
  badge(easel,'#fbf1d1',[[-16,5],[-11,11],[-5,4],[-11,6],[-13,4]],4.4,.35,.14);
  badge(easel,'#215560',[[-14,-12],[10,4],[21,-5],[21,-12]],4.4,.6,.23);
  box(easel,'#387792',0,-10,5.2,43,7,1,.26);
  cord(easel,'#f8d88e',[[-4,-9,6],[1,-9,6],[3,-9,6]],.8);
  const brush=joint(node);
  cord(brush,'#964538',[[3,2,0],[14,10,0],[23,16,0]],1.9);
  cord(brush,'#f7b346',[[3,2,0],[9,6,0]],2.1);
  egg(brush,'#fbdd86',1,.6,0,4.3,2.1,2.2,.65);
  return (p,t,hands)=>{
    const x=-3+10*wave(5*p),y=-6+3*wave(10*p);
    brush.position.set(x,y,8);
    brush.rotation.z=.16*wave(p*4);
    hands[0].set(-32,-11,3);
    hands[1].set(x+14,y+10,10);
    return x/38+.12*Math.sin(t);
  };
};

const writing:Model=(node,{box,badge,cord,egg})=>{
  const note=joint(node,-8,0,0);
  box(note,'#c7744a',0,0,0,46,38,2,1);
  box(note,'#fff0c2',0,0,1,44,36,2,.74);
  const lines=Array.from({length:4},(_,i)=>{
    const line=joint(note,-15,10-6*i,2.5);
    const length=[15,28,26,21][i];
    box(line,i?'#795447':'#bc4d3f',length/2,0,0,length,1.9,1.4,.68);
    return line;
  });
  const seal=joint(note,14,-11,3);
  egg(seal,'#b12337',0,0,0,5.4,5.4,1.3);
  egg(seal,'#f7a952',0,.25,1.3,2.7,2.7,.45);
  const pen=joint(node);
  cord(pen,'#343143',[[0,0,0],[12,11,0],[22,21,0]],1.3);
  badge(pen,'#ce594c',[[6,6],[9,19],[16,26],[29,29],[24,17],[18,14],[21,14],[14,9]],.6,.9,.26);
  cord(pen,'#ffbd62',[[3,3,2],[11,11,2],[22,23,2]],.78);
  return (p,_t,hands)=>{
    const stroke=p*5, row=Math.min(3,Math.floor(stroke));
    const x=stroke<4 ? -23+[15,28,26,21][row]*(stroke%1) : 6;
    const y=stroke<4 ? 10-row*6+1.6*wave(42*p) : -11;
    lines.forEach((item,i)=>{item.scale.x=Math.max(.02,ease(stroke-i));});
    seal.scale.setScalar(ease(stroke-3.95));
    pen.position.set(x,y,5);
    pen.rotation.z=.1*wave(21*p);
    hands[0].set(-28,-11,3);
    hands[1].set(x+14,y+11,8);
    return x/45;
  };
};

const making:Model=(node,{badge,box,egg})=>{
  box(node,'#a65a35',9,0,0,4,46,4,1.5);
  const wheel=joint(node,9,14,2);
  const colors=['#e85846','#ffbd4e','#3aafad','#466aa4'];
  for(const [i,color] of colors.entries()){
    const blade=joint(wheel);
    blade.rotation.z=i*Math.PI/2;
    badge(blade,color,[[0,0],[-6,14],[2,25],[14,14]],0,1.2,.35);
    badge(blade,'#fff0c9',[[0,0],[2,25],[14,14]],1.65,.6,.16);
  }
  egg(wheel,'#754237',0,0,2,5,5,2.5);
  egg(wheel,'#ffd769',0,0,4,3.5,3.5,2);
  return (p,_t,hands)=>{
    const turn=p*4, tap=turn%1;
    const reach=Math.max(0,1-Math.abs(tap-.12)/.12);
    wheel.rotation.z=-Math.PI*2*(Math.floor(turn)+ease((tap-.11)*1.55));
    hands[0].set(-27+13*reach,-3+17*reach,4);
    hands[1].set(10,-12,2);
    return reach>.5?-.34:.23;
  };
};

const collecting:Model=(node,{badge,box,egg})=>{
  const lid=joint(node,0,0,-6);
  box(lid,'#295365',0,10,0,57,22,3,2);
  box(lid,'#548a8f',0,11,1.5,51,16,1,.42);
  box(node,'#244655',0,-7,0,58,17,14,2);
  box(node,'#438491',0,-8,6,55,11,3,1.4);
  box(node,'#e08c45',0,-1,7,58,3,2,1);
  box(node,'#ffcb70',0,-5,8,8,9,2,.85);
  const treasures=['#ef6c51','#ffcc5f','#9df7dd'].map((color,i)=>{
    const gem=joint(node,(i-1)*16,0,0);
    const outline=Array.from({length:10},(_,j)=>{
      const r=j%2 ? 4 : 9.2;
      return [r*Math.sin(j*Math.PI/5),r*Math.cos(j*Math.PI/5)] as [number,number];
    });
    badge(gem,color,outline,0,2,.57);
    egg(gem,'#fff7df',-1,2,2.4,1.8,1.5,.7);
    return gem;
  });
  return (p,t,hands)=>{
    lid.rotation.x=-1.3+ease(Math.min(p,1-p)*11);
    const slot=Math.min(2,Math.floor(p*3));
    const lift=Math.sin(Math.PI*(p*3%1));
    treasures.forEach((gem,i)=>{
      gem.position.y=6+(i===slot ? lift*15 : 0);
      gem.rotation.z=.23*Math.sin(t+i);
    });
    hands[0].set(-27,-10,8);
    hands[1].set(25,-10,8);
    return (slot-1)*.42;
  };
};

const models:Record<Work,Model>={drawing,writing,making,collecting};

export function makeCrafts(root:T.Group,tools:Sculptor) {
  const objects=new Map<Work,{node:T.Group;act:Act}>();
  const hands=[new T.Vector3(),new T.Vector3()];
  let current:T.Group|undefined;
  return (work:Hobby,p:number,t:number)=>{
    if (current) current.visible=false;
    if (!work) return;
    let model=objects.get(work);
    if (!model) {
      const node=joint(root);
      model={node,act:models[work](node,tools)};
      batchPaintedParts(node);
      objects.set(work,model);
    }
    const {node,act}=model;
    current=node;
    node.visible=true;
    const reveal=ease(Math.min(p,1-p)*15);
    node.position.set(0,27+19*reveal+Math.sin(t*1.8),42);
    node.rotation.set(.17,.12*Math.sin(t*.7),-.09+.06*Math.sin(t));
    node.scale.setScalar(.24+.76*reveal);
    const x=act(p,t,hands);
    node.updateMatrix();
    hands.forEach(hand=>hand.applyMatrix4(node.matrix));
    return {hands,x,y:.96,tilt:-.095+.04*Math.sin(t)};
  };
}
