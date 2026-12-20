import * as T from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { KEYBOARD_KEYS, keyAccent, keyboardPose, type KeyboardInput } from '../petKeyboard';
import { ink, joint, type Sculptor } from './sculpt';

const unit=1.26, row=1.48;
const keys = KEYBOARD_KEYS.map(key=>({
  ...key, cx:(key.x+key.w/2-71)*unit, cz:(key.y+key.h/2-135.5)*row,
}));

function trimTexture() {
  const canvas=document.createElement('canvas');
  canvas.width=256; canvas.height=2;
  const c=canvas.getContext('2d')!;
  const gradient=c.createLinearGradient(0,0,256,0);
  ['#60a5fa','#c084fc','#f472b6','#34d399'].forEach((color,i)=>gradient.addColorStop(i/3,color));
  c.fillStyle=gradient; c.fillRect(0,0,256,2);
  const texture=new T.CanvasTexture(canvas);
  texture.colorSpace=T.SRGBColorSpace;
  return texture;
}

// One texture for legends. Keys are instanced solids with independent travel.
function legends() {
  const canvas=document.createElement('canvas');
  canvas.width=960; canvas.height=288;
  const c=canvas.getContext('2d')!;
  c.textAlign='center';c.textBaseline='middle';
  c.fillStyle='white';
  for(const key of keys) {
    c.font='bold '+(key.label.length>1 ? 27 : 32)+'px ui-monospace, monospace';
    c.fillText(key.label,480+key.cx*8/unit,144+key.cz*8/row);
  }
  const texture=new T.CanvasTexture(canvas);
  texture.colorSpace=T.SRGBColorSpace;
  return texture;
}

export function makeKeyboard(scene:T.Object3D, tools:Sculptor) {
  const {mesh,box,egg,cord}=tools;
  const desk=joint(scene,0,26,38);
  desk.rotation.x=.67;
  box(desk,'#282d41',0,-6,0,183,7,57,3.5);
  const mat=box(desk,'#12182b',0,-2.2,0,168,3,53,1.5);
  const rim = new T.MeshBasicMaterial({color:'#8193a6'});
  const rgb = new T.MeshBasicMaterial({map:trimTexture()});
  const trim=box(desk,rim,0,-1.3,0,154,4.5,51.9,2.2);
  const lights=box(desk,rgb,0,-1.3,0,154,4.5,51.9,2.2);
  box(desk,'#151c2d',0,.2,0,150,3.5,48.5,1.7);
  const mug=joint(desk,87,0,-4);
  mug.rotation.x=-.34;
  const porcelain='#ffdf9f';
  mesh(mug,porcelain,new T.CylinderGeometry(7.5,6,15,20),0,7.5,0);
  mesh(mug,'#fff5e2',new T.TorusGeometry(7.1,1.15,7,25),0,15,0).rotation.x=Math.PI/2;
  egg(mug,'#59332f',0,14.8,0,6.5,.75,6.5);
  cord(mug,porcelain,[[6,12,0],[11,11,0],[11,6,0],[6,5,0]],1.3);
  const steam=[-1,1].map(d=>{
    const haze=new T.MeshBasicMaterial({color:'#ffedde',transparent:true,depthWrite:false});
    const curl=cord(mug,haze,[[d*3,19,0],[d*2,23,1],[d*3.6,27,1]],.84);
    return {curl,haze};
  });
  const geometry=new RoundedBoxGeometry(11.5,4,7.9,1,1);
  const caps=new T.InstancedMesh(geometry,new T.MeshStandardMaterial({roughness:.57}),keys.length);
  caps.frustumCulled=false;
  desk.add(caps);
  const batch=new T.Object3D(), tint=new T.Color();
  const printing=new T.MeshBasicMaterial({transparent:true,map:legends(),color:ink,depthWrite:false});
  mesh(desk,printing,new T.PlaneGeometry(120*unit,36*row),0,5.6,0).rotation.x=-Math.PI/2;
  const palms=[new T.Vector3(),new T.Vector3()];
  let previous:KeyboardInput|undefined;
  let pose:ReturnType<typeof keyboardPose>;
  let strike=-1, levelAt=-1, lastTier=-1;
  const travel=new Float32Array(keys.length);
  return (input:KeyboardInput,time:number,dt:number,reduced:boolean) => {
    desk.visible=input.active;
    if (!input.active) {previous=undefined;return palms;}
    if (previous !== input) {
      if (!previous || previous.pulseId!==input.pulseId) strike=time;
      pose=keyboardPose(input);
      previous=input;
    }
    const {tier, intensity,pulseId}=input;
    if(tier>lastTier && lastTier>=0) levelAt=time;
    lastTier=tier;
    const hit = reduced ? 1 : Math.max(0,1-Math.abs((time-strike-.067)/.103));
    const glow = reduced ? 0 : Math.max(0,1-(time-levelAt)*1.65);
    desk.position.y=26+glow*Math.sin(glow*Math.PI)*3;
    desk.rotation.z=intensity==='fever' && !reduced ? .013*Math.sin(time*43) : 0;
    desk.updateMatrix();
    mat.visible=tier>=1;
    mug.visible=tier>=2;
    trim.visible=tier!==3;
    lights.visible=tier===3;
    rim.color.set(tier>=4?'#ffbf31':tier>=1?'#93bbcb':'#7182a1').multiplyScalar(1+glow);
    for(const [i,{haze,curl}] of steam.entries()) {
      const t=reduced ? .3 : (time*.78+i*.5)%1;
      curl.position.y=t*8;
      curl.position.x=reduced ? 0 : Math.sin(time*3+i)*1.5;
      haze.opacity=.87*Math.sin(t*Math.PI);
    }
    printing.color.set(tier>=3?'#fff7dc':'#182037');
    for (const [i,key] of keys.entries()) {
      const pressed=pose.activeKeySet.has(key.code);
      travel[i]=reduced ? 0 : Math.max(pressed?Math.max(.37,hit):0,travel[i]-dt*8);
      batch.position.set(key.cx,3.5-1.9*travel[i],key.cz);
      batch.scale.set(key.w*unit/11.5,1,key.h*row/7.9);
      batch.updateMatrix();
      caps.setMatrixAt(i,batch.matrix);
      tint.set(pressed ? keyAccent(i,input) : tier>=3 ? '#38445f' : '#d2d9e6');
      if(pressed) tint.multiplyScalar(1.65);
      caps.setColorAt(i,tint);
    }
    caps.instanceMatrix.needsUpdate=true;
    caps.instanceColor!.needsUpdate=true;
    const spaceLeft=pose.spacePressed && !pose.leftTargetKey && (pose.rightTargetKey || pulseId%2===0);
    for(let i=0;i<2;i++) {
      const isSpace=pose.spacePressed && (i===0 ? spaceLeft : !spaceLeft);
      const target=i===0?pose.leftTargetKey:pose.rightTargetKey;
      const key=keys.find(k=>k.code===(isSpace?'SPACE':target?.code));
      const d=i===0?-1:1;
      const x=isSpace?d*13:key?.cx ?? d*34;
      const z=key?.cz ?? -10;
      palms[i].set(x,key?17-hit*6:19,z-1).applyMatrix4(desk.matrix);
    }
    return palms;
  };
}
