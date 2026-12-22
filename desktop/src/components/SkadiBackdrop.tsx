import { useEffect, useState } from 'react';
import abyssArt from '../assets/skadi-theme/abyss.webp';
import crimsonArt from '../assets/skadi-theme/crimson.webp';
import tideArt from '../assets/skadi-theme/tide.webp';
import {
  readUiThemePrefs,
  resolveSkadiSpacetime,
  subscribeUiPrefs,
  type SkadiSpacetime,
} from '../theme';

const ARTS: Record<SkadiSpacetime, string> = {
  tide: tideArt,
  crimson: crimsonArt,
  abyss: abyssArt,
};

const ORDER: SkadiSpacetime[] = ['tide', 'crimson', 'abyss'];

/** Full-viewport Skadi art + fade/fog layers; hidden in classic atmosphere mode. */
export function SkadiBackdrop() {
  const [prefs, setPrefs] = useState(() => readUiThemePrefs());
  const [tick, setTick] = useState(0);

  useEffect(() => subscribeUiPrefs(() => setPrefs(readUiThemePrefs())), []);

  useEffect(() => {
    if (prefs.skadiMode !== 'auto') return;
    const id = window.setInterval(() => setTick(n => n + 1), 60_000);
    return () => window.clearInterval(id);
  }, [prefs.skadiMode]);

  const spacetime = resolveSkadiSpacetime(prefs);
  void tick;

  if (!spacetime) return null;

  return (
    <div className="skadi-sky" aria-hidden="true">
      {ORDER.map(id => (
        <img
          key={id}
          src={ARTS[id]}
          alt=""
          data-art={id}
          className={id === spacetime ? 'on breathe' : undefined}
          draggable={false}
        />
      ))}
      <div className="skadi-manage-blur" />
      <div className="skadi-veil" />
    </div>
  );
}
