import * as T from 'three';
import type { Keepsake } from '../../../shared/desktop-api';
import { batchPaintedParts, joint, sides, type Sculptor } from './sculpt';
import { enamel, metal } from './finishes';
import { loft } from './surfaces';

const brass=metal('#eeb45f'),bronze=metal('#8f5534'),sea=enamel('#196473'),ivory=enamel('#fff1de');
const star:[number,number][]=[[0,9],[2,2],[7,0],[2,-2],[0,-9],[-2,-2],[-7,0],[-2,2]];

function nightTray(parent:T.Group,tools:Sculptor) {
  const {mesh,egg,box,cord,badge}=tools;
  const tray=joint(parent,73,0,0);
  box(tray,bronze,0,1,0,60,2,23,1);
  box(tray,brass,0,2.2,0,59,1,23,.5);
  const pot=joint(tray,-12,3,4);
  pot.rotation.x=.24;
  egg(pot,sea,0,1,0,12.8,2,11.5);
  cord(pot,ivory,[[-7,6,0],[-12,7,0],[-14,11,0],[-12,14,0],[-8,13,0]],1.55);
  mesh(pot,ivory,loft([[15,9.6,9.6],[12,9.1,9.1],[6,7.9,7.9],[3,5.2,5.2],[1,5,5]],1,18));
  egg(pot,'#ae5220',0,14.8,0,8.9,.55,8.9);
  mesh(pot,brass,new T.TorusGeometry(9.25,.76,5,20),0,15,0).rotation.x=Math.PI/2;
  badge(pot,sea,star.map(([x,y])=>[x*.55,9+y*.49]),9,.2,.1);
  const mist=joint(pot,0,16,0);
  const steam=new T.MeshBasicMaterial({color:'#fff4d1',transparent:true,opacity:.67,depthWrite:false});
  for (const d of sides) {
    cord(mist,steam,[[d*3,2,0],[d*3+1.8,7,0],[d*3-1,11,0],[d*3+1,14+d*2,0]],.86);
  }
  const lamp=joint(tray,14,3,-1);
  mesh(lamp,sea,loft([[5,6,6],[3,10,10],[0,11,11]],1,16));
  mesh(lamp,brass,new T.CylinderGeometry(1.8,3,17,12),0,12,0);
  const bulb=new T.MeshBasicMaterial({color:'#fff8bb'});
  egg(lamp,bulb,0,21,0,6.3,8,6.3);
  mesh(lamp,brass,loft([[37,1,1],[34,7,7],[24,13,13],[22,14,14]],1,16));
  mesh(lamp,sea,loft([[36,3,3],[34,7.3,7.3],[30,10.2,10.2],[24,13.83,13.83]],1,16));
  egg(lamp,brass,0,38,0,2.7,2.7,2.7);
  const glow=new T.ShaderMaterial({
    transparent:true,depthWrite:false,uniforms:{warmth:{value:.5}},
    vertexShader:`varying vec2 v;void main(){
      v=uv*2.-1.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
    }`,
    fragmentShader:`varying vec2 v;uniform float warmth;void main(){
      float a=max(0.,1.-length(v));
      gl_FragColor=vec4(1.,.54,.12,warmth*a*a);
      #include <colorspace_fragment>
    }`,
  });
  mesh(lamp,glow,new T.PlaneGeometry(54,54),0,20,12);
  return (visible:boolean,t:number)=>{
    tray.visible=visible;
    if (!visible) return;
    mist.rotation.z=.14*Math.sin(t*1.6);
    steam.opacity=.58+.18*Math.sin(t*1.93);
    glow.uniforms.warmth.value=.66+.06*Math.sin(t*1.4);
  };
}

export function makeKeepsakes(scene:T.Group,tools:Sculptor) {
  const {mesh,egg,box,badge}=tools;
  // In the orthographic view the shelf sits in front of the wrist's
  // entire arc. Keep solid objects apart even during a pose transition.
  const root=joint(scene,0,0,76);
  const tray=nightTray(root,tools);
  const shelf=joint(root);
  const week=joint(shelf),month=joint(shelf),gold=joint(shelf),focus=joint(shelf);
  // A sea-glass medal grows a star at thirty days. The other two mementos
  // have independent sources and can disappear in any order.
  box(week,bronze,0,2,0,19,4,9,1.2);
  egg(week,brass,0,12,0,10.1,10.1,4);
  egg(week,sea,0,12,1.7,8.4,8.4,3.4);
  egg(week,ivory,-1.7,12,4.5,5.3,5.3,1);
  egg(week,sea,1,14,4.8,4.5,4.6,1);
  badge(month,brass,star,6,.62,.3);
  box(gold,bronze,0,4,0,19,7,17,2);
  box(gold,metal('#ffcb73'),0,10,0,17,13,16,2.3);
  box(gold,enamel('#ffe2a0'),0,16.4,0,14,1.3,13,.56);
  badge(gold,bronze,star.map(([x,y])=>[x*.63,10+y*.53]),8.1,.3,.1);
  gold.rotation.set(.25,.27,0);
  for (const d of sides) {
    box(focus,brass,0,14+12*d,0,19,3.5,13,1.3);
    box(focus,bronze,8*d,14,0,1.8,22,3,.68);
    const sand=mesh(focus,sea,new T.CylinderGeometry(6,1.25,10.7,12),0,14+5*d,0);
    if (d<0) sand.rotation.z=Math.PI;
    egg(focus,brass,0,14+7*d,4.2,4,2,1);
  }
  box(focus,ivory,0,14,1.8,.8,9,.8,.25);
  batchPaintedParts(root);
  return (visible:boolean,night:boolean,items:readonly Keepsake[]|undefined,perched:number,t:number)=>{
    root.visible=visible && !!(night || items?.length);
    if (!root.visible) return;
    root.position.y=perched*38;
    tray(night,t);
    const has=(key:Keepsake)=>!!items?.includes(key);
    month.visible=has('month');
    week.visible=has('week') || month.visible;
    gold.visible=has('gold');
    focus.visible=has('focus');
    const count=Number(week.visible)+Number(gold.visible)+Number(focus.visible);
    let x=count===3 ? -53 : count===2 ? -74 : -76;
    for (const item of [gold,focus,week]) {
      if (!item.visible) continue;
      item.position.x=x;
      x-=23;
    }
    month.position.set(week.position.x-6,20,0);
  };
}
