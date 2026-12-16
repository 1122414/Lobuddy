import { z } from 'zod';
import type { DailyActivityCategory, WorkRhythmState } from '../../shared/desktop-api';
import { localDayKey } from './typing-tracker';

const Day = z.iso.date();
const Block = z.strictObject({
  day:Day, kind:z.enum(['code','writing']), period:z.enum(['am','pm','evening']),
  minutes:z.number().int().min(10).max(120).multipleOf(5),
});
export const RhythmHistorySchema = z.strictObject({
  samples:z.array(Block).max(42),
  offered:Day.optional(), dismissed:Day.optional(), skips:z.number().int().min(0).max(3).default(0),
}).refine(h=>new Set(h.samples.map(s=>[s.day,s.kind,s.period].join('/'))).size === h.samples.length);
export type RhythmHistory = z.infer<typeof RhythmHistorySchema>;
type Sample = z.infer<typeof Block>;
export type WorkKind = Sample['kind'];
const elapsedDays = (day:string,since:string) => (Date.parse(day)-Date.parse(since))/86_400_000;

export function workKind(category?:DailyActivityCategory):WorkKind | undefined {
  if (category === '编程开发') return 'code';
  if (category === '效率写作') return 'writing';
}

function samplePeriod(now:number):Sample['period'] {
  const h = new Date(now).getHours();
  return h < 12 ? 'am' : h < 18 ? 'pm' : 'evening';
}

export function snoozed(history:RhythmHistory, today:string) {
  return Boolean(history.dismissed && history.skips &&
    elapsedDays(today,history.dismissed) < [0,2,4,7][history.skips]);
}

export function dismissWork(history:RhythmHistory,now:number):RhythmHistory {
  const dismissed = localDayKey(now);
  const recent = history.dismissed && elapsedDays(dismissed,history.dismissed)<21;
  return {...history,dismissed,skips:recent ? Math.min(3,history.skips+1) : 1};
}

type Signal = {kind?:WorkKind; idleSeconds:number; isTyping:boolean; kpm:number};
type Decision = {state:WorkRhythmState; hold:boolean; offeredKind?:WorkKind; save?:RhythmHistory};
const PAUSE_SECONDS = 24;

// A work span starts after consent. Never import durations from earlier journal
// samples. Gaps, a changed category or a lock discard the interrupted span.
export class WorkRhythm {
  private span?:{kind:WorkKind;start:number;last:number;day:string;period:Sample['period']};
  reset() { this.span = undefined; }
  observe(now:number,signal:Signal,history:RhythmHistory):Decision {
    const {kind,idleSeconds,isTyping,kpm} = signal;
    const day = localDayKey(now), span = this.span;
    const quiet = snoozed(history,day);
    const retained = history.samples.filter(s=>elapsedDays(day,s.day)>=0 && elapsedDays(day,s.day)<28);
    const save = retained.length === history.samples.length ? undefined : {...history,samples:retained};
    if (!kind || !Number.isFinite(idleSeconds) || idleSeconds < 0 || idleSeconds >= 90) {
      this.reset();
      return {state:quiet ? 'snoozed' : 'waiting',hold:false,save};
    }
    const active = isTyping || kpm >= 25 || idleSeconds < PAUSE_SECONDS;
    if (!span || span.kind !== kind || now < span.last || now-span.last > 30_000 || span.day !== day) {
      this.span = active ? {kind,day,period:samplePeriod(now),start:now,last:now} : undefined;
      return {state:quiet ? 'snoozed' : active ? 'working' : 'waiting',hold:active,save};
    }
    span.last = now;
    if (active) return {state:quiet ? 'snoozed' : 'working',hold:true,save};
    this.reset();
    const minutes = (now - span.start - idleSeconds*1000)/60_000;
    if (minutes<10) return {state:quiet ? 'snoozed' : 'waiting',hold:false,save};
    const period = span.period;
    const similar = retained.filter(s=>s.kind===kind && s.period===period);
    const previous = similar.filter(s=>s.day<day).slice(-7).map(s=>s.minutes).sort((a,b)=>a-b);
    const typical = previous.length >= 3 ? previous[Math.floor(previous.length/2)] : undefined;
    const next = {...history,samples:retained};
    if (!similar.some(s=>s.day===day)) {
      next.samples = [...retained.slice(-41),{day,kind,period,minutes:Math.min(120,Math.round(minutes/5)*5)}];
    }
    // Do not count a short pause as evidence of dislike. Silence costs only today's opportunity.
    const ready = !quiet && typical && history.offered !== day && minutes >= typical*0.8;
    return {state:quiet ? 'snoozed' : 'pause',hold:false,offeredKind:ready ? kind : undefined,
      save:next.samples===retained ? save : next};
  }
}
