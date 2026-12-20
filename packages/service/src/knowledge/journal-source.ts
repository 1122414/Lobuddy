import { closeSync, constants, fstatSync, lstatSync, openSync, readSync } from 'node:fs';
import { join } from 'node:path';
import { JournalEvidenceSchema, JournalPolicySchema, type JournalPolicy } from '@lobuddy/contracts';
import { z } from 'zod';
import { activityDay, journalApp, type ActivityDay } from '@lobuddy/domain';

export type SourcePolicy = JournalPolicy & {blocked?:string[];tasksThrough?:string};
const computerPolicy = z.object({enabled:z.boolean(),blockedApps:z.array(z.string().max(256)).max(40)});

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

// Electron owns the journal. Keep a bounded cache of labels and durations only.
// Re-check the authoritative files on every use, including deletion or replacement.
// The report archive, model prose, clipboard and workspace are never sources.
export class JournalSource {
  private readonly dir:string;
  private readonly cache = new Map<string,{version:string; value?:ActivityDay}>();
  constructor(dataDir:string) { this.dir = join(dataDir,'daily-journal'); }
  clear() { this.cache.clear(); }

  private taskPolicy(policy:JournalPolicy):SourcePolicy {
    if (!policy.taskAwareness) return policy;
    try {
      const file = join(this.dir,'..','computer-use.json');
      if (!lstatSync(file,{throwIfNoEntry:false})) return policy;
      const controls = computerPolicy.parse(readJson(file,32*1024));
      return {...policy,taskAwareness:controls.enabled,blocked:controls.blockedApps.map(name=>name.trim().toLowerCase()).filter(Boolean)};
    } catch { return {...policy,taskAwareness:false}; }
  }

  policy():SourcePolicy | undefined {
    if (process.env.LOBUDDY_DISABLE_DAILY_JOURNAL === '1') return;
    try {
      if (!lstatSync(this.dir).isDirectory()) return;
      const file = join(this.dir,'config.json');
      // Older installations do not create a config until their first settings change.
      const policy = lstatSync(file,{throwIfNoEntry:false})
        ? JournalPolicySchema.parse(readJson(file,8192)) : defaults;
      if (policy.enabled && policy.learnFromActivity && (policy.trackApps || policy.trackWebsites)) return this.taskPolicy(policy);
    } catch { /* Invalid or unreadable policy cannot authorize an observation. */ }
  }

  day(day:string, policy:SourcePolicy): ActivityDay | undefined {
    if (!/^\d{4}-\d{2}-\d{2}$/u.test(day) || day <= (policy.ignoreThrough ?? '')) return;
    try {
      const file = join(this.dir,day+'.json');
      const stat = lstatSync(file,{throwIfNoEntry:false});
      if (!stat?.isFile() || stat.nlink !== 1) { this.cache.delete(day); return; }
      const tasksEnabled = policy.taskAwareness && day > (policy.tasksThrough ?? '');
      const version = [stat.dev,stat.ino,stat.size,stat.ctimeMs,stat.mtimeMs,policy.trackApps,policy.trackWebsites,tasksEnabled,JSON.stringify(policy.blocked)].join('/');
      const old = this.cache.get(day);
      if (old?.version === version) return old.value;
      const raw = JournalEvidenceSchema.safeParse(readJson(file,512*1024));
      if (raw.success && raw.data.taskResults && policy.blocked?.length) {
        raw.data.taskResults = raw.data.taskResults.filter(task => {
          const names = raw.data.apps.filter(a=>journalApp(a.name,a.category)?.label===task.app).map(a=>a.name);
          return ![...names,task.app].some(name=>policy.blocked!.some(entry=>name.toLowerCase().includes(entry)));
        });
      }
      const value = raw.success && raw.data.day === day ? activityDay(raw.data,{...policy,taskAwareness:tasksEnabled}) : undefined;
      if (this.cache.size >= 64) this.cache.delete(this.cache.keys().next().value!);
      this.cache.set(day,{version,value});
      return value;
    } catch { this.cache.delete(day); return; }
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
