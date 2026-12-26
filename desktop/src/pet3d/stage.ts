import * as T from 'three';
import type { PetRoamState, Keepsake } from '../../../shared/desktop-api';
import type { PetActivity } from '../components/PetBody';
import type { KeyboardInput } from '../petKeyboard';
import { atlasColors, batchPaintedParts, joint, sculptor } from './sculpt';
import { contactLight } from './contact';
import { makeHead } from './head';
import { makeBody } from './body';
import { listeningGrip, makeTideStaff } from './tideStaff';
import { makePastimes } from './pastimes';
import type { Disposition, PastimeFrame } from '../pastime';
import { localLight } from './daylight';
import { makeKeepsakes } from './keepsakes';
import { makeKeyboard } from './keyboard';

export interface Pose {
  activity: PetActivity;
  keyboard: KeyboardInput;
  roaming?: PetRoamState['phase'];
  facing?: PetRoamState['facing'];
  dragging?: boolean;
  sleepy?: boolean;
  focus?: boolean;
  peek?: boolean;
  perched?: boolean;
  listening?: boolean;
  night?: boolean;
  keepsakes?: readonly Keepsake[];
  turn?: number;
  inspectDesk?: boolean;
  pat?: number;
  pastime?: PastimeFrame;
  character?: Disposition;
}

function disposeScene(scene:T.Scene) {
  const resources=new Set<{dispose:()=>void}>();
  scene.traverse(object=>{
    if (object instanceof T.InstancedMesh) resources.add(object);
    if (!(object instanceof T.Mesh)) return;
    resources.add(object.geometry);
    resources.add(object.material);
    if (object.material.map) resources.add(object.material.map);
    if (object.material instanceof T.ShaderMaterial) {
      for(const uniform of Object.values(object.material.uniforms))
        if(uniform.value instanceof T.Texture) resources.add(uniform.value);
    }
  });
  for (const resource of resources) resource.dispose();
}

export async function mountBody(canvas:HTMLCanvasElement, classic:boolean, pose:()=>Pose,
    fallback:()=>void, signal:AbortSignal) {
  const palette=await atlasColors(classic);
  if (signal.aborted) return;
  const renderer=new T.WebGLRenderer({
    // contactLight already multisamples colour and depth. The canvas only receives a full-screen quad.
    canvas,alpha:true,antialias:false,depth:false,powerPreference:'low-power',failIfMajorPerformanceCaveat:true,
  });
  renderer.setClearColor(0,0);
  const scene=new T.Scene();
  const camera=new T.OrthographicCamera(-112,112,109,-109,1,950);
  camera.position.set(0,106,500);
  camera.lookAt(0,106,0);
  const key=new T.DirectionalLight('#fff7ef',1.85);
  key.position.set(-180,310,250);
  const edge=new T.DirectionalLight('#bddeff',2.7);
  edge.position.set(180,200,-240);
  const fill=new T.HemisphereLight('#f9f9ff','#f1e2ee',1.63);
  const bounce=new T.DirectionalLight('#ffecdf',.54);
  bounce.position.set(50,-60,100);
  scene.add(fill,key,edge,bounce);
  const detail=!!canvas.closest('.pet-studio');
  const contact=contactLight(renderer,camera,detail);
  const tools=sculptor(detail);
  // Rotate the whole scene around her feet. Hands and props share the same local space.
  const turntable=joint(scene);
  const actor=joint(turntable);
  const {head,cascade,expression,locks,tassels}=makeHead(actor,tools,palette);
  const {arms,poseLeg,chest,cape}=makeBody(actor,tools,palette);
  const staff=classic ? null : makeTideStaff(chest,tools);
  const light=localLight(key,edge,batchPaintedParts(actor));
  let keepsakes:ReturnType<typeof makeKeepsakes> | undefined;
  const type=makeKeyboard(turntable,tools);
  const life=makePastimes(turntable,tools);
  const reduced=window.matchMedia('(prefers-reduced-motion: reduce)');
  const hands=[new T.Vector3(-31,44,6),new T.Vector3(31,44,6)];
  const target=new T.Vector3(),inverse=new T.Quaternion();
  const rollAxis=new T.Vector3(0,0,1);
  let x=0,y=0,gazeX=0,gazeY=0,hover=false,lastPat=0,patAt=-10;
  let tilt=0,pitch=0,yaw=0,lean=0,lift=0,stride=0,sway=0,drowse=0,singing=0,grip=0,reach=0;
  const activeFps=32;
  let timer=0,frame=0,previous=0,due=0,clock=0;
  let perch=0,music=0,nightTime=0;
  const zone=canvas.closest('.pet-touch') ?? canvas;
  const aim=(event:Event)=>{
    if (!(event instanceof PointerEvent)) return;
    const b=canvas.getBoundingClientRect();
    x=T.MathUtils.clamp(2*(event.clientX-b.left)/b.width-1,-1,1);
    y=T.MathUtils.clamp(2*(event.clientY-b.top)/b.height-1,-1,1);
    hover=true;
  };
  const leave=()=>{hover=false;};
  const stop=()=>{
    clearTimeout(timer);
    timer=0;
    cancelAnimationFrame(frame);
    previous=0;
  };
  const size=new T.Vector2();
  const observer=new ResizeObserver(resize);
  let shown=true,inspect=false,seated=false;
  const visible=new IntersectionObserver(entries=>{
    shown=entries[0]?.isIntersecting ?? true;
    restart();
  });
  function resize(){
    const w=canvas.clientWidth,h=canvas.clientHeight;
    if (!w || !h || signal.aborted) return;
    const ratio=Math.min(2,window.devicePixelRatio,2304/w,1728/h);
    if(size.x===w && size.y===h && renderer.getPixelRatio()===ratio) return;
    size.set(w,h);
    renderer.setDrawingBufferSize(w,h,ratio);
    frameCamera(w,h);
    // Assigning either canvas dimension clears it. ResizeObserver runs
    // after rAF, so waiting for the next callback would paint an empty frame.
    stop();
    render(performance.now());
  }
  function frameCamera(w:number,h:number) {
    if(!w || !h) return;
    const side=Math.abs(Math.sin(turntable.rotation.y));
    // The high fin is on the left and moves up fastest when turning
    // away from it. Add headroom without losing the near desk corner.
    const diagonal=Math.max(0,-Math.sin(turntable.rotation.y))*Math.max(0,Math.cos(turntable.rotation.y));
    // A keystroke lifts the fin above its resting silhouette. Raising
    // both centre and half-height keeps the desk's bottom edge fixed.
    const lift=seated?5.3+17*diagonal:0;
    // The new boots extend to the floor. Keep the earlier space for the
    // hover tools without pushing the high wing out of the top of frame.
    const footroom=!classic && !seated ? 2.5 : 0;
    camera.position.y=inspect?26.9:106-(seated?side*5:0)+lift-footroom;
    camera.top=inspect?Math.max(54+side*26,113*h/w) : 109+(seated?side*19:0)+lift+footroom;
    camera.bottom=-camera.top;
    camera.left=-camera.top*w/h;
    camera.right=-camera.left;
    camera.updateProjectionMatrix();
    contact.resize(canvas.width,canvas.height);
  }
  function restart(){
    stop();
    if (shown && !document.hidden && !signal.aborted) frame=requestAnimationFrame(render);
  }
  function tick(stamp:number) {
    // ProMotion may deliver rAF before the requested frame interval.
    if (stamp<due) frame=requestAnimationFrame(tick);
    else render(stamp);
  }
  function render(ms:number) {
    try { draw(ms); }
    catch { stop(); fallback(); }
  }
  function draw(ms:number) {
    if (signal.aborted || !shown || document.hidden) return;
    const dt=previous ? Math.min(.1,(ms-previous)/1000) : 1/30;
    clock+=dt;
    previous=ms;
    light();
    const calm=reduced.matches, t=calm ? 0 : clock;
    const s=pose(), typing=s.keyboard.active, walking=s.roaming==='walking' && !typing;
    const thinking=s.activity==='thinking'||s.activity==='executing';
    const hearing=s.activity==='listening';
    const alert=s.activity==='approval';
    const quiet=s.activity==='quiet';
    const drag=!!s.dragging, peek=s.peek || s.roaming==='peeking';
    const dir=s.facing==='left' ? -1 : 1;
    if(s.pat && s.pat!==lastPat){lastPat=s.pat;patAt=t;}
    const joy=calm?0:Math.max(0,1-(t-patAt)/1.25);
    const snuggle=Math.min(1,joy*2.5);
    const damp=(v:number,dest:number,rate=9)=>calm?dest:T.MathUtils.damp(v,dest,rate,dt);
    const edgePose=s.peek && !drag && !typing ? dir : 0;
    // Only tuck the torso once the stage reaches the edge. Sampling the
    // slide keeps the feet upright even if the first frame is late.
    if (!edgePose || calm) grip=edgePose;
    else if (grip!==edgePose) {
      const box=zone.getBoundingClientRect();
      const inset=Math.abs(box.left+box.width/2-(dir>0?0:window.innerWidth));
      grip=dir*(1-T.MathUtils.smoothstep(inset,1,box.width*.32));
    }
    const hold=Math.abs(grip);
    const {sin,PI}=Math;
    const sitting=!!s.perched && !edgePose && !drag && !typing && !walking;
    perch=damp(perch,sitting?1:0,typing?22:12);
    const relaxed=quiet && !typing && !drag && !walking && !s.focus && !s.sleepy && !snuggle;
    const dancing=s.listening && relaxed;
    // A task claims the wrist on its first frame. An idle pause can fade out.
    music=relaxed ? damp(music,dancing?1:0,10) : 0;
    const beat=calm ? 0 : music*sin(2*PI*1.42*t);
    const beatSway=calm ? 0 : music*sin(PI*1.42*t-.39);
    const glance=sitting && relaxed && !hover && !calm && !dancing ?
      T.MathUtils.smoothstep(sin(.55*t-.8),.84,1) : 0;
    const atDesk=!edgePose && !drag && !walking && !typing && quiet;
    if (!s.night) nightTime=0;
    else if (atDesk && relaxed && !hover && !dancing && !calm) nightTime+=dt;
    const rub=atDesk && s.night && relaxed && !hover && !dancing && !calm ?
      1-T.MathUtils.smoothstep(Math.abs(nightTime%43-6.5),.52,1.32) : 0;
    const hobby=life(calm || typing || drag || edgePose || !quiet || sitting || dancing || s.night ? undefined : s.pastime,t,dt,s.character);
    if (!keepsakes && (s.night || s.keepsakes?.length)) keepsakes=makeKeepsakes(turntable,tools);
    stride=damp(stride,walking?1:0);
    lift=damp(lift,drag?1:0,17);
    drowse=damp(drowse,!edgePose && !typing && quiet && !hover && !walking && !drag && s.sleepy?1:0,3);
    const closeup=detail && typing && !!s.inspectDesk;
    const {palms,across,down,tap}=type(s.keyboard,t,dt,calm,closeup);
    const watching=typing && !classic && !drag && down>0;
    const classicTyping=typing && classic;
    const pace=s.keyboard.intensity==='fever'?22:s.keyboard.intensity==='steady'?15:10;
    const bob=classicTyping ? sin(t*pace)*.86 : -tap;
    const breath=calm?0:sin(t*2.22)*(s.character?.manner==='quiet' ? .68 : 1.08);
    const look=hover && !drag && !calm && !s.focus && !watching;
    const nod=calm?0:.022*sin(t*1.68);
    const oldYaw=yaw;
    if(watching) {
      // Eyes lead the head. The slower neck response filters quick changes
      // of hand. A resting pointer cannot distract her from a tap.
      gazeX=damp(gazeX,across,20);
      gazeY=damp(gazeY,down,20);
      yaw=damp(yaw,gazeX*.22,5.4);
      pitch=damp(pitch,.006+.32*gazeY+.026*tap+drowse*.42+.12*snuggle);
      tilt=damp(tilt,-.042*gazeX+snuggle*.14-drowse*.17);
    } else {
      gazeX=damp(gazeX,hobby?hobby.x:look?x:classicTyping?sin(t*4)*.4:thinking?-.72:peek?dir:sin(t*.73)*.18,15);
      gazeY=damp(gazeY,hobby?hobby.y:look?y:classicTyping?.9:thinking?-.9:hearing?-.35:glance,15);
      yaw=damp(yaw,edgePose?dir*.22+gazeX*.05:classicTyping?gazeX*.09:look?gazeX*.53:peek?dir*.45:thinking?-.19:gazeX*.23+nod,6.4);
      pitch=damp(pitch,edgePose?.045+gazeY*.08:.006+gazeY*.22+glance*.08+rub*.34+drowse*.42+.12*snuggle+.068*beat+(classicTyping?bob*.023:nod*.4));
      tilt=drag?0:damp(tilt,edgePose?-dir*.09+nod:(hobby?hobby.tilt:look?-.19*gazeX:alert?.11:hearing?-.16:thinking?.1:nod+.088*beatSway-.1*rub)+snuggle*.14-drowse*.17);
    }
    lean=damp(lean,typing || edgePose || drag ? 0 : walking?dir*.73:look?gazeX*.19:s.turn===undefined?-.065:0,7);
    sway=damp(sway,(oldYaw-yaw)*5,5);
    const turning=turntable.rotation.y!==(s.turn ?? 0);
    turntable.rotation.y=s.turn ?? 0;
    if(closeup!==inspect || typing!==seated || (typing && turning)) {
      inspect=closeup;
      seated=typing;
      actor.visible=!inspect;
      frameCamera(canvas.clientWidth,canvas.clientHeight);
    }
    // Keep the cup, keys and fingertips on a level desk. Pitch the entire
    // turntable after yawing it, and lower the camera towards a profile.
    const azimuth=turntable.rotation.y;
    const forward=Math.max(0,Math.cos(azimuth));
    const angle=inspect?.667:typing?.18+.487*forward*(1-.68*Math.abs(sin(azimuth))):0;
    const elevation=s.perched ? damp(turntable.rotation.x,angle,18) : angle;
    turntable.rotation.x=elevation;
    // Let the keyboard leave and the desk level out before returning the tray.
    keepsakes?.(atDesk && !hobby && Math.abs(elevation)<.05,!!s.night,s.keepsakes,perch,t);
    turntable.position.y=26.9*(1-Math.cos(elevation))+(inspect ? 0 : 34.5*sin(elevation)*Math.cos(azimuth));
    // Keep the torso behind the edge. Pivot about the neck and counter-
    // rotate the head so she can rest her chin against the upper glove.
    reach=damp(reach,edgePose && look ? 1 : 0,10);
    const roll=-.76*grip;
    actor.rotation.set(0,lean,roll+.028*stride*sin(t*8));
    actor.position.x=grip*(23+3*reach+breath*.8)+119*sin(roll);
    actor.position.y=beat*.9+119*(1-Math.cos(roll))+hold*1.8+breath*.48+stride*Math.abs(sin(t*8))*3.3+lift*5+joy*Math.abs(sin((t-patAt)*10))*4;
    chest.position.y=breath*.55+bob*.32;
    head.position.y=119+breath*.44+bob-drowse*3-rub*4;
    head.rotation.set(pitch-elevation*forward,yaw,tilt,'YXZ');
    if (edgePose) head.quaternion.premultiply(inverse.setFromAxisAngle(rollAxis,-roll));
    cascade.scale.y=1-.105*hold;
    cascade.rotation.set(-pitch*.64+elevation*forward*.83-.05*stride,.04*sin(t*1.5)+sway,-tilt*.57+stride*dir*.21-grip*.46);
    locks.forEach((lock,i)=>{lock.rotation.z=.022*sin(t*2+i*1.8)+sway*.14+.038*beatSway;});
    tassels.forEach((part,i)=>{
      part.rotation.z=classic ? nod*1.8+.14*snuggle+sway*.4+.1*beat :
        -tilt*.8+sway*.34+.095*beat+(calm ? 0 : .042*sin(2.6*t+i*.75)+.07*stride*sin(7*t));
    });
    cape.rotation.set(.03*sin(t*1.6)+stride*.48-.14*perch,0,dir*stride*.28);
    cape.scale.y=1-.09*perch;
    const blink=calm ? 0 : Math.max(0,1-Math.abs((t+1.1)%4.13-.12)*8.4,1-Math.abs((t+.74)%8.26-.12)*9.8);
    const syllable=classic ? .56+.41*sin(t*17) : .48+.31*sin(t*16.4+.62*sin(3.7*t))+.13*sin(9.4*t);
    const voice=s.activity==='speaking' ? syllable : 0;
    // The prop shares the same wrist as the keyboard. A keystroke or a
    // hobby takes that hand back immediately, including on the first frame.
    const occupied=typing || drag || walking || !!hobby || snuggle>.2 || !!edgePose;
    const conducting=!!dancing && !occupied;
    singing=!staff || occupied ? 0 : damp(singing,voice>0 || conducting ? 1 : 0,12);
    const dip=watching ? Math.max(0,gazeY) : 0;
    const open=(1-blink)*(1-rub)*(1-drowse)*(1-snuggle)*(1-.116*dip)+.16*lift;
    expression(gazeX*(1+.32*dip),gazeY+3.52*dip,open,snuggle,Math.max(voice,lift*.7),s.activity==='error'?1:0);
    for (let i=0;i<2;i++) {
      const d=i===0?-1:1;
      const step=sin(t*8+PI*i)*stride;
      poseLeg(i,step,lift,snuggle,perch,t);
      if (hold) {
        const top=d!==dir;
        target.set(dir*7.5,top?77.6:52,top?31:23);
        target.sub(actor.position).applyQuaternion(inverse.copy(actor.quaternion).invert());
        target.y-=chest.position.y;
      } else if (typing || hobby?.hands) {
        target.copy(hobby?.hands?.[i] ?? palms[i]).applyQuaternion(inverse.copy(actor.quaternion).invert());
        target.y-=actor.position.y+chest.position.y;
      } else {
        target.set(d*(classic?31.2:33.2),(classic?44.3:38.9)+breath+5*Math.abs(step),6+step*20);
        if (perch) {
          target.x+=d*3.3*perch;
          target.y+=(43.1-target.y)*perch;
          target.z+=perch*11;
        }
        if (rub && i===1) {
          target.x+=(20.5+2.1*sin(13*t)-target.x)*rub;
          target.y+=(86.7+1.1*sin(16*t)-target.y)*rub;
          // The hand swings forward before rising, clearing the chin.
          target.z+=(46-target.z)*Math.min(1,rub*1.8);
        } else if(conducting && staff && i===0) listeningGrip(target,perch,beat,beatSway);
        else if(thinking && i===1) target.set(10,73+breath,31);
        else if(hearing || snuggle>.2) target.set(15*d,66+breath+snuggle*3,28);
        else if(voice && staff && !occupied && i===0) target.set(-42+sin(t*2.7)*1.35,51.5+sin(t*3.1)*2.7,28);
        else if((alert || s.activity==='speaking') && i===0) target.set(-45+sin(t*9)*4,72+sin(t*5)*4,20);
        if(drag) target.set(d*52,51+sin(t*6)*4,10);
      }
      hands[i].lerp(target,calm ? 1 : Math.max(hold,1-Math.exp(-dt*(typing?37:15))));
      arms[i](hands[i],typing?1:0,grip,roll);
    }
    const pulse=conducting ? (calm ? .66 : .59+.38*sin(3.14*t)) : voice;
    staff?.(hands[0],singing,pulse,conducting || music>.01);
    contact.render(scene);
    const lively=(edgePose && hold<.995) || (perch>.01 && perch<.99) || rub || typing || walking || hover || drag || joy || !quiet || turning;
    const fps=calm ? 5 : lively ? activeFps : s.focus || drowse>.95 ? 7 : dancing ? 18 : 13;
    due=ms+1000/fps-1;
    timer=window.setTimeout(()=>{timer=0;frame=requestAnimationFrame(tick);},Math.max(1,1000/fps-9));
  }
  const onLost=(event:Event)=>{event.preventDefault();stop();fallback();};
  zone.addEventListener('pointermove',aim);
  zone.addEventListener('pointerleave',leave);
  canvas.addEventListener('webglcontextlost',onLost);
  document.addEventListener('visibilitychange',restart);
  reduced.addEventListener('change',restart);
  signal.addEventListener('abort',()=>{
    stop();
    observer.disconnect();
    visible.disconnect();
    reduced.removeEventListener('change',restart);
    document.removeEventListener('visibilitychange',restart);
    canvas.removeEventListener('webglcontextlost',onLost);
    zone.removeEventListener('pointermove',aim);
    zone.removeEventListener('pointerleave',leave);
    disposeScene(scene);
    contact.dispose();
    renderer.dispose();
    if (!renderer.getContext().isContextLost()) renderer.forceContextLoss();
  },{once:true});
  observer.observe(canvas);
  visible.observe(canvas);
  resize();
  // The first key can interrupt a 5 fps wait. Further pulses share the
  // active frame budget and sample the latest pose in the same loop.
  return () => {
    if (signal.aborted || !shown || document.hidden) return;
    due=Math.min(due,previous+1000/activeFps-1);
    if (!timer) return;
    clearTimeout(timer);
    timer=0;
    frame=requestAnimationFrame(tick);
  };
}
