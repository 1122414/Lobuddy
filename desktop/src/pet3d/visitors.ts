import * as T from 'three';
import { atlasColors, sculptor, type Palette } from './sculpt';
import { createPetRig, disposeModel } from './rig';
import { localLight } from './daylight';
import { makeVisitProps } from './visitProps';
import type { Pose } from './stage';
import type { VisitMember } from '../../../shared/desktop-visit';

type Rig=ReturnType<typeof createPetRig>;
type Guest={rig:Rig;classic:boolean;light:()=>void;member?:VisitMember;pose?:Pose};
function guestPose(member:VisitMember):Pose {
  const typing=member.activity==='typing';
  return {activity:'quiet',keyboard:{active:typing,intensity:typing?'steady':'idle',
    tier:member.typingTier,pulseId:Number(member.keyPulse),keyDetailAccess:false},
    focus:member.activity==='focus',listening:member.activity==='music',sleepy:member.activity==='sleepy'};
}

// No second renderer, observer or time source. Each rig owns its disposable
// geometry. The seat ID is valid only for the current room.
export function visitors(scene:T.Scene,owner:Rig,base:Palette,key:T.DirectionalLight,rim:T.DirectionalLight) {
  const actors=new Map<number,Guest>();
  let alternative:Palette|undefined,loading=false;
  const props:ReturnType<typeof makeVisitProps>[]=[];
  return (s:Pose,ms:number,t:number,dt:number,calm:boolean,units:number)=>{
    const {visit,effects}=s;
    const seats=visit?.members ?? [];
    for (const [id,guest] of actors) {
      if (seats.some(m=>m.seatId===id && (m.preset==='classic')===guest.classic)) continue;
      scene.remove(guest.rig.root);
      disposeModel(guest.rig.root);
      actors.delete(id);
    }
    owner.root.visible=!s.hideOwner;
    owner.root.position.x=0;
    owner.root.rotation.z=0;
    if (!visit || !seats.length) {
      for (const prop of props) {scene.remove(prop.group);disposeModel(prop.group);}
      props.length=0;
      return 0;
    }
    const stride=visit.layout.direction*visit.layout.step*units;
    const origin=-stride*seats.length/2;
    owner.root.position.x=origin;
    let fps=0;
    for (const [index,member] of seats.entries()) {
      const classic=member.preset==='classic';
      let guest=actors.get(member.seatId);
      if (!guest) {
        if (classic!==base.classic && !alternative) {
          if (!loading) {
            loading=true;
            void atlasColors(classic).then(p=>{alternative=p;},()=>{alternative={...base,classic};});
          }
          continue;
        }
        const rig=createPetRig(scene,sculptor(false),classic===base.classic?base:alternative!,classic);
        guest={rig,classic,light:localLight(key,rim,rig.paint)};
        actors.set(member.seatId,guest);
      }
      const {rig}=guest;
      rig.root.position.x=origin+stride*(index+1);
      rig.root.rotation.z=0;
      if (member!==guest.member || guest.pose?.perched!==s.perched) {
        guest.member=member;
        guest.pose={...guestPose(member),perched:s.perched};
      }
      guest.light();
      const state=rig.update(guest.pose!,calm?0:t+.79*(index+1),dt,calm);
      fps=Math.max(fps,state.lively?24:state.dancing?18:state.slow?7:12);
    }
    for (const prop of props) prop.group.visible=false;
    if (!effects?.length || visit.muted) return fps;
    const seat=(id:number)=>id===visit.seatId ? owner : actors.get(id)?.rig;
    let used=0;
    for (const {from,to,gesture:{kind},started} of effects) {
      const sender=seat(from),recipient=seat(to);
      if (!sender || !recipient || kind==='short_note') continue;
      const u=T.MathUtils.clamp((ms-started)/(kind==='poke'?820:kind==='offer_coffee'?2200:1550),0,1);
      if (u>=1) continue;
      if (kind==='poke') {
        const wave=calm?0:Math.sin(u*Math.PI*5)*(1-u);
        recipient.root.rotation.z=.069*wave;
        recipient.root.position.x+=5*wave;
      } else {
        if (!props[used]) props.push(makeVisitProps(scene));
        const prop=props[used++];
        prop.group.visible=true;
        prop.move(kind,sender.root.position.x,recipient.root.position.x,u,calm);
      }
      fps=24;
    }
    return fps;
  };
}
