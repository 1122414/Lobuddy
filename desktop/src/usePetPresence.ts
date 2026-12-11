import { useEffect, useState } from 'react';
import type { PetPresenceState } from '../../shared/desktop-api';

export function usePetPresence() {
  const [state, setState] = useState<PetPresenceState | null>(null);
  useEffect(() => {
    let live = true, received = false;
    const stop = window.lobuddy?.onPetPresence?.(next => {
      received = true;
      if (live) setState(next);
    });
    void window.lobuddy?.petPresenceStatus?.().then(initial => {
      if (live && !received) setState(initial);
    }).catch(() => undefined);
    return () => { live = false; stop?.(); };
  }, []);
  return state;
}
