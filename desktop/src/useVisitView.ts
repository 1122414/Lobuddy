import { useEffect, useState } from 'react';
import type { VisitView } from '../../shared/desktop-visit';

// The native snapshot may resolve after the first live update.
export function useVisitView(enabled=true) {
  const [view,setView]=useState<VisitView>();
  useEffect(()=>{
    if (!enabled || !window.lobuddy?.visit) return;
    let active=true;
    const receive=(next:VisitView)=>{
      if (active) setView(old=>old && old.revision>=next.revision ? old : next);
    };
    const off=window.lobuddy.onVisitChanged(receive);
    void window.lobuddy.visit({op:'read'}).then(receive).catch(()=>{});
    return ()=>{active=false;off();};
  },[enabled]);
  return view;
}
