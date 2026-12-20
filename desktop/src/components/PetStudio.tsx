import { useEffect, useLayoutEffect, useRef, useState, type ComponentProps, type CSSProperties } from 'react';
import { Maximize2, Minimize2, ZoomIn, ZoomOut, CircleAlert, Ear, Hand, Keyboard, MessageCircle, RotateCcw, RotateCw, ShieldQuestion, Smile, CloudCog, Wrench } from 'lucide-react';
import type { CompanionPreferences } from '../../../shared/desktop-protocol';
import type { PetTypingTier } from '../../../shared/desktop-api';
import type { Hobby, PastimeFrame } from '../pastime';
import type { PetAtlasConfig } from '../theme';
import { PET_ACTIVITY_LABELS, PetBody, type PetActivity } from './PetBody';
import { TYPING_TIER_LABELS } from '../companion';

const previewStates: PetActivity[] = ['quiet', 'listening', 'thinking', 'speaking', 'executing', 'approval', 'error'];
const PREVIEW_TYPING_KEYS = [
  { code: 'L', label: 'L', side: 'right' as const },
  { code: 'O', label: 'O', side: 'right' as const },
  { code: 'B', label: 'B', side: 'left' as const },
  { code: 'U', label: 'U', side: 'right' as const },
  { code: 'D', label: 'D', side: 'left' as const },
  { code: 'D', label: 'D', side: 'left' as const },
  { code: 'Y', label: 'Y', side: 'right' as const },
  { code: 'SPACE', label: 'Space', side: 'center' as const },
  { code: 'A', label: 'A', side: 'left' as const },
  { code: 'K', label: 'K', side: 'right' as const },
  { code: 'S', label: 'S', side: 'left' as const },
  { code: 'ENTER', label: '↵', side: 'right' as const },
];

const poses={quiet:Smile,listening:Ear,thinking:CloudCog,speaking:MessageCircle,
  executing:Wrench,approval:ShieldQuestion,error:CircleAlert};
const samples: {label:string;scene:PastimeFrame['scene'];interest?:Hobby}[]=[
  {label:'折纸',scene:'fold'},{label:'纸船',scene:'launch'},{label:'看书',scene:'read'},
  {label:'画画',scene:'read',interest:'drawing'},{label:'写信',scene:'read',interest:'writing'},
  {label:'风车',scene:'read',interest:'making'},{label:'星星',scene:'read',interest:'collecting'},
];

export function RoomSlider({min,max,value,...props}: Omit<ComponentProps<'input'>,'type'|'min'|'max'|'value'> & {
  min:number;max:number;value:number;
}) {
  const percentage=100*(value-min)/(max-min);
  return <input {...props} type="range" min={min} max={max} value={value}
    style={{'--progress':percentage+'%'} as CSSProperties}/>;
}

export function PetStudio({draft,atlas,model}:{
  draft:CompanionPreferences;atlas:PetAtlasConfig;model:boolean;
}) {
  const [previewActivity, setPreviewActivity] = useState<PetActivity>('quiet');
  const [previewTyping, setPreviewTyping] = useState(false);
  const [turn,setTurn]=useState(0);
  const [expanded,setExpanded]=useState(false);
  const [inspect,setInspect]=useState(false);
  const [deskTurn,setDeskTurn]=useState(0);
  const gallery=useRef<HTMLDialogElement>(null);
  const expandButton=useRef<HTMLButtonElement>(null);
  const [tier,setTier]=useState<PetTypingTier>(2);
  const [previewPulse, setPreviewPulse] = useState(0);
  const [sample,setSample]=useState(-1);
  const [progress,setProgress]=useState(0);
  const [fit,setFit]=useState(1.68);
  const [pat,setPat]=useState(0);
  const windowRef=useRef<HTMLDivElement>(null);
  const current=samples[sample];
  const origin=useRef<{x:number;angle:number}|null>(null);
  const canTurn=!!model && draft.sprite!=='custom';
  const closeup=canTurn && previewTyping && expanded && inspect;
  useLayoutEffect(()=>{
    if(expanded) gallery.current?.showModal();
  },[expanded]);
  const previewKey=PREVIEW_TYPING_KEYS[previewPulse%PREVIEW_TYPING_KEYS.length];
  useEffect(()=>{
    const node=windowRef.current;
    if (!node) return;
    const measure=new ResizeObserver(([{contentRect:rect}])=>{
      if(rect.height) setFit(expanded ? Math.min(rect.width*.85/144,rect.height*.942/156)
        : Math.min(rect.width*.671/144,rect.height*.68/156));
    });
    measure.observe(node);
    return ()=>measure.disconnect();
  },[expanded]);

  useEffect(() => {
    if (!previewTyping) return;
    const timer = setInterval(() => {
      setPreviewPulse(value => value + 1);
    }, 240);
    return () => clearInterval(timer);
  }, [previewTyping]);

  useEffect(()=>{
    if (sample<0) return;
    const start=performance.now();
    const tick=window.setInterval(()=>setProgress(((performance.now()-start)/8000)%1),100);
    return ()=>clearInterval(tick);
  },[sample]);
  useEffect(()=>{ if(draft.sprite==='custom') setSample(-1); },[draft.sprite]);
  const angle=closeup?deskTurn:turn;
  const tilt=(degrees:number)=>{
    const clamped=Math.round(Math.max(-180,Math.min(180,degrees)));
    if(closeup) setDeskTurn(clamped); else setTurn(clamped);
  };
  const dimensions={...draft,scale:expanded?fit:fit*(1+((draft.scale ?? 1)-1)*.16)};
  const stage=<div className="pet-stage" data-closeup={closeup}>
    <div ref={windowRef} className="appearance-preview" data-turn={canTurn}
      onPointerDown={event=>{
        if (event.button!==0 || !canTurn || (event.target as Element).closest('button')) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        origin.current={x:event.clientX,angle};
      }}
      onPointerMove={event=>{
        if (origin.current) tilt(origin.current.angle+(event.clientX-origin.current.x)*1.1);
      }}
      onLostPointerCapture={()=>{origin.current=null;}}
      onDoubleClick={event=>{if (canTurn && !(event.target as Element).closest('button')) tilt(0);}}>
      {canTurn && <div className="studio-lens">
        {expanded && previewTyping && <button type="button"
          title={closeup?'查看全身':'键盘特写'} aria-label={closeup?'查看全身':'键盘特写'}
          onClick={()=>{setDeskTurn(0);setInspect(!inspect);}}>
          {closeup?<ZoomOut size={17}/>:<ZoomIn size={17}/>}
        </button>}
        <button ref={expandButton} type="button" aria-label={expanded?'收起预览':'放大预览'}
          title={expanded?'收起预览':'放大预览'} aria-haspopup={expanded?undefined:'dialog'}
          onClick={()=>{if(expanded) gallery.current?.close();else setExpanded(true);}}>
          {expanded?<Minimize2 size={17}/>:<Maximize2 size={15}/>}
        </button>
      </div>}
      <span className="lake-view" aria-hidden="true"/>
      <span className="room-floor" aria-hidden="true"/>
      <PetBody preferences={dimensions} atlasOverride={atlas} pat={pat}
        activity={current || previewTyping ? 'quiet' : previewActivity}
        inspectDesk={closeup} turn={canTurn ? angle*Math.PI/180 : 0}
        pastime={current?{scene:current.scene,progress}:undefined}
        character={current?.interest ? {manner:null,interest:current.interest} : null}
        keyboard={{active:previewTyping,intensity:tier===4?'fever':'steady',
          tier,pulseId:previewPulse,pressedKeys:[previewKey.code],lastKey:previewKey,keyDetailAccess:true}}/>
      {!closeup && draft.sprite!=='custom' && <button type="button" className="sample-action" aria-label="预览小动作"
        title={'预览 · '+samples[(sample+1)%samples.length].label} onClick={()=>{
          setTurn(0);setProgress(0);setPreviewTyping(false);setSample((sample+1)%samples.length);
        }}>
        <span className="toy boat"/>{current && <span>{current.label}</span>}
      </button>}
    </div>
    <div className="turn-controls">
      {previewTyping ? <>
        <Keyboard size={18}/>
        <RoomSlider min={0} max={4} step={1} value={tier}
          onChange={event=>setTier(Number(event.target.value) as PetTypingTier)}
          aria-label="键盘等级预览" title={TYPING_TIER_LABELS[tier]} aria-valuetext={TYPING_TIER_LABELS[tier]} />
        <span>{TYPING_TIER_LABELS[tier]}</span>
      </> : current ?
        <button type="button" onClick={()=>setSample(-1)}>结束预览</button> : canTurn ? <>
        <button type="button" title="向左转" aria-label="向左转" onClick={()=>tilt(turn-30)}><RotateCcw size={16}/></button>
        <RoomSlider min={-180} max={180} step={1} value={turn}
          onChange={event=>setTurn(Number(event.target.value))} onDoubleClick={()=>setTurn(0)}
          aria-label="旋转桌宠" title="左右转身 · 双击回正" aria-valuetext={turn+'°'}/>
        <button type="button" title="向右转" aria-label="向右转" onClick={()=>tilt(turn+30)}><RotateCw size={16}/></button>
      </> : <button type="button" onClick={()=>setPat(value=>value+1)}><Hand size={16}/>摸摸</button>}
    </div>
    <div className="state-preview-bar" role="group" aria-label="动作预览状态">
      <button type="button" aria-label="敲键盘" title="敲键盘" aria-pressed={previewTyping}
        onClick={()=>{setSample(-1);setInspect(false);setPreviewTyping(value=>!value);}}><Keyboard size={19}/></button>
      {previewStates.map(state=>{
        const Mark=poses[state];
        return <button key={state} type="button" aria-label={PET_ACTIVITY_LABELS[state]} title={PET_ACTIVITY_LABELS[state]}
          aria-pressed={!previewTyping && !current && previewActivity===state}
          onClick={()=>{setSample(-1);setPreviewTyping(false);setPreviewActivity(state);}}>
          <Mark size={18}/>
        </button>;
      })}
    </div>
  </div>;
  if(!expanded) return stage;
  return <div>
    <dialog className="studio-gallery" ref={gallery} aria-label="立体预览"
      onClose={()=>{
        setInspect(false);
        setExpanded(false);
        requestAnimationFrame(()=>expandButton.current?.focus({preventScroll:true}));
      }}>
      {stage}
    </dialog>
  </div>;
}
