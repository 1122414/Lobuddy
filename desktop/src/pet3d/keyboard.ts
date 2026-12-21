import * as T from 'three';
import { keyboardPose, type KeyboardInput } from '../petKeyboard';
import { joint, type Sculptor } from './sculpt';
import { capHeight, caps, depression, makeKeycaps } from './keycaps';
import { makeCasework } from './casework';
import { makeCoffee } from './coffee';

export function makeKeyboard(scene:T.Object3D,tools:Sculptor) {
  const desk=joint(scene);
  const board=joint(desk);
  // Face the keys and their legends towards her. The mat and cup stay put.
  board.rotation.y=Math.PI;
  const light={tier:{value:0},clock:{value:0},glow:{value:0}};
  const arrange=makeCasework(desk,board,tools,light);
  const coffee=makeCoffee(desk,tools);
  const type=makeKeycaps(board,tools.detail,light);
  const palms=[new T.Vector3(),new T.Vector3()];
  const aim=new T.Vector3();
  const frame={palms,across:0,down:0,tap:0};
  let previous:KeyboardInput|undefined;
  let pose:ReturnType<typeof keyboardPose>;
  let focus:typeof caps[number]|undefined;
  let strike=-1, levelAt=-1, lastTier=-1;
  return (input:KeyboardInput,time:number,dt:number,reduced:boolean,inspect:boolean) => {
    desk.visible=input.active;
    if (!input.active) {
      previous=undefined;
      focus=undefined;
      frame.across=frame.down=frame.tap=0;
      return frame;
    }
    const reset=!previous || previous.keyDetailAccess!==input.keyDetailAccess;
    if(previous!==input) {
      if(reset || previous?.pulseId!==input.pulseId) strike=time;
      pose=keyboardPose(input);
      const code=pose.popKey?.code;
      focus=code && pose.activeKeySet.has(code) ? caps.find(k=>k.code===code) : undefined;
      previous=input;
    }
    const {tier,intensity,pulseId}=input;
    if(tier>lastTier && lastTier>=0) levelAt=time;
    lastTier=tier;
    const hit=reduced ? 1 : Math.max(0,1-Math.abs((time-strike-.067)/.103));
    const glow=reduced ? 0 : Math.max(0,1-(time-levelAt)*1.65);
    light.tier.value=tier;
    light.clock.value=reduced?0:time;
    light.glow.value=glow;
    // Push forward and up along the front camera's sightline. The near row
    // clears the skirt and bow while the desk keeps its on-screen footprint.
    desk.position.z=inspect?0:47.5;
    desk.position.y=(inspect?26.9:36.9)+glow*Math.sin(glow*Math.PI)*3;
    desk.rotation.z=intensity==='fever' && !reduced ? .013*Math.sin(time*43) : 0;
    desk.updateMatrix();
    arrange(tier);
    coffee(tier,time,reduced);
    // Follow the same physical cap as the hand, including the offset for
    // the coffee cup. Anonymous pulses only draw attention to the board.
    // A pause lets her look back up before the keyboard itself goes away.
    const watching=pose.activeKeySet.size ? 1 : 1-T.MathUtils.smoothstep(time-strike,.45,1.12);
    aim.set(focus?.x ?? 0,capHeight,focus?.z ?? 0).applyMatrix4(board.matrix);
    frame.across=reduced ? 0 : watching*T.MathUtils.clamp(aim.x/61,-1,1);
    frame.down=reduced ? .8 : watching*(.95+aim.z/350);
    frame.tap=reduced ? 0 : hit;
    const travel=type(input,pose.activeKeySet,hit,dt,reduced,reset);
    for(let i=0;i<2;i++) {
      const target=pose.hands[i];
      const index=caps.findIndex(k=>k.code===target?.code);
      const key=caps[index];
      const d=i===0?1:-1;
      const x=key?.code==='SPACE'?key.x+d*12:key?.x ?? d*29;
      // The shift for the saucer, key travel and upgrade bounce apply to
      // both the contact point and the cap, even on a turned desk.
      const beat=!pose.popKey && !reduced && i===pulseId%2 ? hit*4.1 : 0;
      const height=key ? capHeight-depression*travel[index]+4.28+(1-hit)*5.9 : 15-beat;
      palms[i].set(x,height,key?.z ?? 11).applyMatrix4(board.matrix);
      palms[i].z-=2.62; // Palm to fingertip is measured towards the pet in desk space.
      palms[i].applyMatrix4(desk.matrix);
    }
    return frame;
  };
}
