import { useEffect, useRef, useState } from 'react';
import { advanceCursor, currentFrame, restoreCursor, type Manner, type PastimeFrame } from './pastime';

const key='lobuddy-pet-animation-v1';
function load() {
  try { return restoreCursor(localStorage.getItem(key)); }
  catch { return 0; }
}

export function usePastime(enabled:boolean, paused:boolean, manner:Manner) {
  const [frame,setFrame]=useState<PastimeFrame>();
  const position=useRef<number|null>(null);
  useEffect(()=>{
    if (!enabled || paused) { setFrame(undefined); return; }
    const reduced=matchMedia('(prefers-reduced-motion: reduce)');
    let timer=0;
    if (position.current===null) position.current=load();
    let checkpoint=position.current;
    const save=()=>{
      const ms=position.current!;
      if (Math.floor(ms)===Math.floor(checkpoint)) return;
      try { localStorage.setItem(key,String(Math.floor(ms))); } catch { /* Keep moving in memory. */ }
      checkpoint=ms;
    };
    const stop=()=>{
      clearInterval(timer);
      save();
    };
    const resume=()=>{
      stop();
      setFrame(undefined);
      if (document.hidden || reduced.matches) return;
      let previous=performance.now()+1100;
      timer=window.setInterval(()=>{
        const now=performance.now();
        if (now<previous) return;
        const before=position.current!;
        const ms=advanceCursor(before,now-previous,false,manner);
        position.current=ms;
        previous=now;
        const next=currentFrame(ms);
        if (Math.abs(ms-checkpoint)>=10_000 || next.scene!==currentFrame(before).scene) save();
        setFrame(prior=>prior?.scene===next.scene && (next.scene==='rest'||next.scene==='settle')?prior:next);
      },250);
    };
    resume();
    document.addEventListener('visibilitychange',resume);
    window.addEventListener('pagehide',stop);
    reduced.addEventListener('change',resume);
    return ()=>{
      stop();
      document.removeEventListener('visibilitychange',resume);
      window.removeEventListener('pagehide',stop);
      reduced.removeEventListener('change',resume);
    };
  },[enabled,paused,manner]);
  return enabled && !paused ? frame : undefined;
}
