import { closeSync, constants, fstatSync, lstatSync, openSync, readSync } from 'node:fs';
import { join } from 'node:path';
import { JournalEvidenceSchema, JournalPolicySchema, type JournalPolicy } from '@lobuddy/contracts';
import { z } from 'zod';
import { activityDay, journalApp, milestoneDays, type ActivityDay, type DeskDay } from '@lobuddy/domain';

export type SourcePolicy = JournalPolicy & {blocked?:string[];tasksThrough?:string};
type DayCache<T> = Map<string,{version:string; value?:T}>;
const computerPolicy = z.object({enabled:z.boolean(),blockedApps:z.array(z.string().max(256)).max(40)});

// A distinct allowlist for the local stage. The prompt evidence parser still
// strips keystrokes and cannot see this view or any raw report text.
const counts = JournalEvidenceSchema.pick({day:true,activeSeconds:true,hourlySeconds:true})
  .extend({totalKeystrokes:z.number().int().min(0).max(2_000_000).default(0)});

const defaults:JournalPolicy = {enabled:true,trackApps:true,trackWebsites:true,learnFromActivity:true};

export function dateBefore(day:string, offset:number): string {
  return new Date(Date.parse(day) - offset * 86_400_000).toISOString().slice(0,10);
}

function readJson(file:string, limit:number): unknown {
  const fd = openSync(file,constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.size <= 0 || stat.size > limit || stat.nlink !== 1) return;
    const bytes = Buffer.alloc(stat.size);
    if (readSync(fd,bytes,0,stat.size,0) !== stat.size) return;
    return JSON.parse(bytes.toString('utf8'));
  } finally { closeSync(fd); }
}

// Electron owns the journal. Keep labels and durations for conversation
// separate from the local stage counters. Neither consumer caches raw JSON.
// Re-check the authoritative files on every use, including deletion or replacement.
// The report archive, model prose, clipboard and workspace are never sources.
export class JournalSource {
  private readonly dir:string;
  private readonly cache:DayCache<ActivityDay> = new Map();
  private readonly totals:DayCache<DeskDay> = new Map();
  constructor(dataDir:string) { this.dir = join(dataDir,'daily-journal'); }
  clear() { this.cache.clear(); this.totals.clear(); }

  private taskPolicy(policy:JournalPolicy):SourcePolicy {
    if (!policy.taskAwareness) return policy;
    try {
      const file = join(this.dir,'..','computer-use.json');
      if (!lstatSync(file,{throwIfNoEntry:false})) return policy;
      const controls = computerPolicy.parse(readJson(file,32*1024));
      return {...policy,taskAwareness:controls.enabled,blocked:controls.blockedApps.map(name=>name.trim().toLowerCase()).filter(Boolean)};
    } catch { return {...policy,taskAwareness:false}; }
  }

  policy(forDesk=false):SourcePolicy | undefined {
    if (process.env.LOBUDDY_DISABLE_DAILY_JOURNAL === '1') return;
    try {
      if (!lstatSync(this.dir).isDirectory()) return;
      const file = join(this.dir,'config.json');
      // Older installations do not create a config until their first settings change.
      const policy = lstatSync(file,{throwIfNoEntry:false})
        ? JournalPolicySchema.parse(readJson(file,8192)) : defaults;
      if (!policy.enabled || !policy.learnFromActivity) return;
      if (forDesk && (policy.trackApps || policy.trackWebsites || policy.trackTyping!==false)) return policy;
      if (policy.trackApps || policy.trackWebsites) return this.taskPolicy(policy);
    } catch { /* Invalid or unreadable policy cannot authorize an observation. */ }
  }

  private readDay<T>(day:string,cache:DayCache<T>,limit:number,flags:string,project:(raw:unknown)=>T|undefined) {
    try {
      const file=join(this.dir,day+'.json');
      const stat=lstatSync(file,{throwIfNoEntry:false});
      if (!stat?.isFile() || stat.nlink!==1) { cache.delete(day); return; }
      const version=[stat.dev,stat.ino,stat.size,stat.ctimeMs,stat.mtimeMs,flags].join('/');
      const old=cache.get(day);
      if (old?.version===version) return old.value;
      const value=project(readJson(file,512*1024));
      if (cache.size>=limit && !old) cache.delete(cache.keys().next().value!);
      cache.set(day,{version,value});
      return value;
    } catch { cache.delete(day); return; }
  }

  desk(today:string,policy:SourcePolicy):DeskDay[] {
    const days:DeskDay[]=[];
    for (let n=0;n<milestoneDays;n++) {
      const day=dateBefore(today,n);
      if (day <= (policy.ignoreThrough ?? '')) break;
      const entry=this.readDay(day,this.totals,milestoneDays,String(policy.trackTyping),data=>{
        const row=counts.safeParse(data);
        if (!row.success || row.data.day!==day) return;
        if (policy.trackTyping===false) row.data.totalKeystrokes=0;
        return row.data;
      });
      if (entry) days.push(entry);
    }
    return days;
  }

  day(day:string, policy:SourcePolicy): ActivityDay | undefined {
    if (!/^\d{4}-\d{2}-\d{2}$/u.test(day) || day <= (policy.ignoreThrough ?? '')) return;
    const tasksEnabled = policy.taskAwareness && day > (policy.tasksThrough ?? '');
    const flags=JSON.stringify([policy.trackApps,policy.trackWebsites,tasksEnabled,policy.blocked]);
    return this.readDay(day,this.cache,64,flags,data=>{
      const raw=JournalEvidenceSchema.safeParse(data);
      if (raw.success && raw.data.taskResults && policy.blocked?.length) {
        raw.data.taskResults = raw.data.taskResults.filter(task => {
          const names = raw.data.apps.filter(a=>journalApp(a.name,a.category)?.label===task.app).map(a=>a.name);
          return ![...names,task.app].some(name=>policy.blocked!.some(entry=>name.toLowerCase().includes(entry)));
        });
      }
      return raw.success && raw.data.day === day ? activityDay(raw.data,{...policy,taskAwareness:tasksEnabled}) : undefined;
    });
  }

  window(asOf:string,policy:SourcePolicy):ActivityDay[] {
    const days:ActivityDay[] = [];
    for (const [start,end] of [[0,35],[358,373]] as const) {
      for (let n = start;n < end;n++) {
        const entry = this.day(dateBefore(asOf,n),policy);
        if (entry) days.push(entry);
      }
    }
    return days;
  }
}
