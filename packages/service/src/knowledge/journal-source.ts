import { closeSync, constants, fstatSync, lstatSync, openSync, readSync } from 'node:fs';
import { join } from 'node:path';
import { JournalEvidenceSchema, JournalPolicySchema, type JournalPolicy } from '@lobuddy/contracts';
import { activityDay, type ActivityDay } from '@lobuddy/domain';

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

  policy():JournalPolicy | undefined {
    if (process.env.LOBUDDY_DISABLE_DAILY_JOURNAL === '1') return;
    try {
      if (!lstatSync(this.dir).isDirectory()) return;
      const file = join(this.dir,'config.json');
      // Older installations do not create a config until their first settings change.
      const policy = lstatSync(file,{throwIfNoEntry:false})
        ? JournalPolicySchema.parse(readJson(file,8192)) : defaults;
      if (policy.enabled && policy.learnFromActivity && (policy.trackApps || policy.trackWebsites)) return policy;
    } catch { /* Invalid or unreadable policy cannot authorize an observation. */ }
  }

  day(day:string, policy:JournalPolicy): ActivityDay | undefined {
    if (!/^\d{4}-\d{2}-\d{2}$/u.test(day) || day <= (policy.ignoreThrough ?? '')) return;
    try {
      const file = join(this.dir,day+'.json');
      const stat = lstatSync(file,{throwIfNoEntry:false});
      if (!stat?.isFile() || stat.nlink !== 1) { this.cache.delete(day); return; }
      const version = [stat.dev,stat.ino,stat.size,stat.ctimeMs,stat.mtimeMs,policy.trackApps,policy.trackWebsites].join('/');
      const old = this.cache.get(day);
      if (old?.version === version) return old.value;
      const raw = JournalEvidenceSchema.safeParse(readJson(file,512*1024));
      const value = raw.success && raw.data.day === day ? activityDay(raw.data,policy) : undefined;
      if (this.cache.size >= 64) this.cache.delete(this.cache.keys().next().value!);
      this.cache.set(day,{version,value});
      return value;
    } catch { this.cache.delete(day); return; }
  }

  window(asOf:string,policy:JournalPolicy):ActivityDay[] {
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
