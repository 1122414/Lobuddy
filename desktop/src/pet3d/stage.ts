import * as T from 'three';
import type { PetRoamState, Keepsake } from '../../../shared/desktop-api';
import type { PetActivity } from '../components/PetBody';
import type { KeyboardInput } from '../petKeyboard';
import { atlasColors, sculptor } from './sculpt';
import { contactLight } from './contact';
import { createPetRig, disposeModel } from './rig';
import { visitors } from './visitors';
import type { VisitEffect, VisitStage } from '../../../shared/desktop-visit';
import type { Disposition, PastimeFrame } from '../pastime';
import { localLight } from './daylight';

export interface Pose {
  activity: PetActivity;
  keyboard: KeyboardInput;
  roaming?: PetRoamState['phase'];
  facing?: PetRoamState['facing'];
  dragging?: boolean;
  sleepy?: boolean;
  focus?: boolean;
  visit?: VisitStage;
  effects?: VisitEffect[];
  hideOwner?: boolean;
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
  const owner=createPetRig(scene,sculptor(detail),palette,classic);
  const {turntable}=owner;
  const guests=visitors(scene,owner,palette,key,edge);
  const light=localLight(key,edge,owner.paint);
  const reduced=window.matchMedia('(prefers-reduced-motion: reduce)');
  const activeFps=32;
  const budget=(count:number)=>[activeFps,24,20,16][count];
  let timer=0,frame=0,previous=0,due=0,clock=0;
  const zone=canvas.closest('.pet-touch') ?? canvas;
  const pointer={zone,x:0,y:0,hover:false};
  const aim=(event:Event)=>{
    if (!(event instanceof PointerEvent)) return;
    const b=(pose().visit?zone:canvas).getBoundingClientRect();
    pointer.x=T.MathUtils.clamp(2*(event.clientX-b.left)/b.width-1,-1,1);
    pointer.y=T.MathUtils.clamp(2*(event.clientY-b.top)/b.height-1,-1,1);
    pointer.hover=true;
  };
  const leave=()=>{pointer.hover=false;};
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
    const seats=pose().visit?.members.length ?? 0;
    const ratio=Math.min(seats>1?1.35:seats?1.65:2,window.devicePixelRatio,2304/w,1728/h);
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
    const s=pose();
    const current=owner.update(s,t,dt,calm,pointer);
    const typing=current.typing || !!s.visit?.members.some(m=>m.activity==='typing');
    if (current.inspect!==inspect || typing!==seated || (typing && current.turning)) {
      inspect=current.inspect;
      seated=typing;
      frameCamera(canvas.clientWidth,canvas.clientHeight);
    }
    const guestFps=guests(s,ms,t,dt,calm,(camera.right-camera.left)/size.x);
    contact.render(scene);
    const solo=current.lively ? activeFps : current.slow ? 7 : current.dancing ? 18 : 13;
    const fps=calm ? 5 : Math.min(budget(s.visit?.members.length ?? 0),Math.max(guestFps,solo));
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
    disposeModel(scene);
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
    const limit=budget(pose().visit?.members.length ?? 0);
    due=Math.min(due,previous+1000/limit-1);
    if (!timer) return;
    clearTimeout(timer);
    timer=0;
    frame=requestAnimationFrame(tick);
  };
}
