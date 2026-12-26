import { Coffee, Hand, MessageCircle, Send } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { VisitEffect, VisitGesture, VisitMember, VisitStage } from '../../../shared/desktop-visit';
import './visitSeats.css';

export const activityName:Record<VisitMember['activity'],string>={
  typing:'打字中',focus:'专注中',music:'听歌中',sleepy:'打盹中',idle:'在身边',away:'暂离',
};
const actions=[
  ['poke','戳一戳',Hand],['paper_plane','扔纸飞机',Send],
  ['offer_coffee','递咖啡',Coffee],['short_note','飘短气泡',MessageCircle],
] as const;

export function useVisitEffects(visit?:VisitStage) {
  const [effects,set]=useState<VisitEffect[]>([]);
  const enabled=!!visit?.members.length && !visit.muted;
  const note=(e:VisitEffect)=>e.gesture.kind==='short_note';
  useEffect(()=>{
    if (!enabled) {set([]);return;}
    return window.lobuddy?.onVisitGesture(event=>{
      const next={...event,started:performance.now()};
      // A note has its own six seconds, even when both people send one
      // together or follow it with a different gesture.
      set(current=>[...current.filter(e=>e.from!==next.from || note(e)!==note(next)),next]);
    });
  },[enabled]);
  useEffect(()=>{
    if (!effects.length) return;
    const expires=(e:VisitEffect)=>e.started+(note(e)?6000:2250);
    const first=Math.min(...effects.map(expires));
    const timer=setTimeout(()=>set(current=>current.filter(e=>expires(e)>performance.now())),Math.ceil(first-performance.now()));
    return ()=>clearTimeout(timer);
  },[effects]);
  return effects;
}

export function VisitSeats({visit,effects}:{visit:VisitStage;effects:VisitEffect[]}) {
  const [selected,choose]=useState<number>();
  const [hint,hintAt]=useState<number>();
  const {layout:{scale,step,direction},members,muted,seatId}=visit;
  const offset=(i:number)=>'calc(50% + '+(direction*step*(i+1))+'px)';
  useEffect(()=>{
    if (selected===undefined) return;
    if (muted || !members.some(m=>m.seatId===selected)) {choose(undefined);return;}
  },[members,muted,selected]);
  useEffect(()=>{
    if (selected===undefined) return;
    const close=()=>choose(undefined);
    const timer=setTimeout(close,7000);
    const outside=(e:PointerEvent)=>{if (!(e.target as Element).closest('.visit-seat')) close();};
    document.addEventListener('pointerdown',outside);
    return ()=>{clearTimeout(timer);document.removeEventListener('pointerdown',outside);};
  },[selected]);
  useEffect(()=>{
    if (hint===undefined) return;
    const timer=setTimeout(()=>hintAt(undefined),1700);
    return ()=>clearTimeout(timer);
  },[hint]);
  const act=(to:number,kind:VisitGesture['kind'])=>{
    choose(undefined);
    void window.lobuddy?.visitInteract(kind==='short_note'?{op:'compose',to}:{op:'send',to,gesture:{kind}})
      .catch(()=>hintAt(to));
  };
  return <>
    {members.map(({seatId:id,nickname,preset,activity,typingTier},i)=>{
      const open=selected===id && !muted;
      const effect=effects.findLast(e=>e.gesture.kind!=='short_note' && (e.to===id || e.from===id));
      return <div key={id} className="visit-seat" data-seat={id} data-activity={activity} data-tier={typingTier}
        data-effect={effect?.gesture.kind}
        style={{left:offset(i),width:144*scale,height:156*scale}}>
        <button type="button" className="visit-touch" data-pet-hit aria-label={'与'+nickname+'互动'}
          aria-expanded={open} title={nickname+' · '+activityName[activity]}
          onClick={()=>muted?hintAt(id):choose(open?undefined:id)}>
          <span className="visit-atlas" data-preset={preset} aria-hidden="true"/>
          <span className="visit-badge"><i/><bdi>{hint===id?(muted?'已静音':'稍后再试'):nickname}</bdi></span>
        </button>
        {open && <div className="visit-ring" role="group" aria-label={'给'+nickname+'的轻互动'}>
          {actions.map(([kind,label,Icon])=><button key={kind} type="button" data-pet-hit
            aria-label={label} title={label} onClick={()=>act(id,kind)}><Icon size={17} strokeWidth={1.9}/></button>)}
        </div>}
      </div>;
    })}
    {effects.map(({from,to,gesture})=>{
      if (gesture.kind!=='short_note') return;
      const guest=members.findIndex(m=>m.seatId===(from===seatId?to:from));
      if (guest<0) return;
      return <bdi key={from} role="status" className="visit-note" style={{left:offset(from===seatId?-1:guest),maxWidth:step-8}}>
        {gesture.text}
      </bdi>;
    })}
  </>;
}
