import type { PetStageCue } from '../../shared/desktop-api';
export type Disposition = PetStageCue['character'];
export type Manner = NonNullable<Disposition>['manner'];
export type Hobby = NonNullable<Disposition>['interest'];

// A single bounded cursor represents the visible action. No wall-clock time,
// key, application name or inferred preference belongs in this checkpoint.
const scenes = [
  ['settle', 9_000],
  ['fold', 18_000],
  ['launch', 6_000],
  ['watch', 27_000],
  ['rest', 29_000],
  ['read', 46_000],
  ['rest', 81_000],
] as const;
export type Pastime = (typeof scenes)[number][0];
export interface PastimeFrame { scene: Pastime; progress: number }
export const cycleMs=scenes.reduce((total,[,ms])=>total+ms,0);

export function restoreCursor(raw:string|null) {
  if (!raw || !/^\d{1,6}$/u.test(raw)) return 0;
  const ms=Number(raw);
  return ms<cycleMs ? ms : 0;
}

export function advanceCursor(current:number,elapsed:number,paused:boolean,manner:Manner=null) {
  if (paused || !Number.isFinite(elapsed) || elapsed<0 || elapsed>1500) return current;
  const {scene,progress}=currentFrame(current);
  let speed=1;
  if (manner==='quiet') speed=scene==='rest' || scene==='settle' ? .47 : .82;
  if (manner==='craft' && scene==='fold') speed=.73;
  if (manner==='test' && scene==='launch' && progress<.17) speed=.4;
  return (current+elapsed*speed)%cycleMs;
}

export function currentFrame(ms:number):PastimeFrame {
  for(const [scene,duration] of scenes) {
    if(ms<duration) return {scene,progress:ms/duration};
    ms-=duration;
  }
  return {scene:'settle',progress:0};
}
