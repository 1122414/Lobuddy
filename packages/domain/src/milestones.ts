import type { Milestones, ScheduleRhythm } from '@lobuddy/contracts';
import { localDayDelta } from './continuity.js';

export type DeskDay = { day:string; activeSeconds:number; totalKeystrokes:number; hourlySeconds:number[] };
export type FocusDay = { day:string; minutes:number };
type Sleep = { start:number; end:number; rhythm:ScheduleRhythm };

export function nightHour(hour:number, {start,end,rhythm}:Sleep) {
  if (![hour,start,end].every(n=>Number.isInteger(n) && n>=0 && n<=23)) return false;
  // An explicit sleepy window takes precedence over the initial profile.
  if (start===23 && end===6) start={early:22,regular:23,night_owl:0}[rhythm];
  return start>end ? hour>=start || hour<end : hour>=start && hour<end;
}

// Use local calendar dates, not elapsed 24-hour periods. Removing a source can
// move a crossing to a later day or remove it entirely. Nothing is awarded twice.
export const milestoneDays = 90;
export function projectMilestones(today:string, hour:number, sleep:Sleep,
    activity:readonly DeskDay[], focus:readonly FocusDay[]):Milestones {
  const days=new Map<string,{keys:number;seconds:number;minutes:number}>();
  const eligible=(day:string)=>day<=today && localDayDelta(today,day)<milestoneDays;
  let night=false;
  for (const row of activity) {
    if (!eligible(row.day)) continue;
    days.set(row.day,{keys:row.totalKeystrokes,seconds:row.activeSeconds,minutes:0});
    // Tea is a moment of care, never an incentive to keep working at night.
    if (row.day===today && nightHour(hour,sleep) && (row.hourlySeconds[hour] ?? 0)>0) night=true;
  }
  for (const row of focus) {
    if (!eligible(row.day)) continue;
    const current=days.get(row.day) ?? {keys:0,seconds:0,minutes:0};
    current.minutes+=row.minutes;
    days.set(row.day,current);
  }
  const timeline:Milestones['timeline']=[];
  const mark=(kind:typeof timeline[number]['kind'], day:string)=>{
    if (!timeline.some(m=>m.kind===kind)) timeline.push({kind,day});
  };
  let previous='',streak=0,minutes=0;
  for (const day of [...days.keys()].sort()) {
    const entry=days.get(day)!;
    if (entry.seconds<60 && entry.keys<30 && entry.minutes===0) continue;
    streak=previous && localDayDelta(day,previous)===1 ? streak+1 : 1;
    previous=day;
    if (streak===7) mark('week',day);
    if (streak===30) mark('month',day);
    if (entry.keys>=7000) mark('gold',day);
    minutes+=entry.minutes;
    if (minutes>=100) mark('focus',day);
  }
  return {timeline:timeline.reverse(),night};
}
