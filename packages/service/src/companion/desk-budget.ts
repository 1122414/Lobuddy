import { z } from 'zod';
import { Preferences } from '../storage/preferences.js';
import type { Store } from '../storage/database.js';

export const DAY = 86_400_000;
export const MODEL = 'workbuddy/deepseek-v4.1-flash';
export const Identity = z.string().regex(/^[a-f0-9]{64}$/);
const Stamp = z.int().nonnegative();
const Reservation = z.strictObject({ at: Stamp, id: Identity, kind: z.enum(['open','reply','direct']) });
type Entry = z.infer<typeof Reservation>;
const Ledger = z.strictObject({ entries: z.array(Reservation).max(40).default([]) });
const key = 'desk_friend_reservations_v1';

// All starts and replies share the same application service and single SQLite writer.
// Tokens are bounded per request by the DSH bridge (7000 input bytes, 1024 output tokens).
export class PairBudget {
  private prefs: Preferences;
  constructor(store: Store, private clock = Date.now) { this.prefs = new Preferences(store); }
  private current(now: number): Entry[] {
    return Ledger.parse(this.prefs.json(key)).entries.filter(entry => entry.at > now - DAY);
  }
  usage() {
    const rows = this.current(this.clock()), direct = rows.filter(r => r.kind === 'direct').length;
    return { direct, social: rows.length - direct, encounters: rows.filter(r => r.kind === 'open').length };
  }
  reserve(id: string, kind: Entry['kind']): boolean {
    const at = this.clock(), entries = this.current(at);
    if (entries.some(row => row.at > at || (row.id === id && row.kind === kind))) return false;
    const social = entries.filter(r => r.kind !== 'direct');
    if (kind === 'direct') {
      if (entries.length - social.length >= 32 || entries.some(r => r.id === id)) return false;
    } else {
      if (social.length >= 4) return false;
      if (kind === 'open') {
        if (entries.some(r => r.id === id) || social.filter(r => r.kind === 'open').length >= 2 ||
          social.some(r => r.kind === 'open' && at - r.at < 4 * 3600_000)) return false;
      } else if (!social.some(row => row.id === id && row.kind === 'open' && at - row.at < 120_000)) return false;
    }
    entries.push({ id, kind, at });
    this.prefs.set(key, JSON.stringify(Ledger.parse({ entries })));
    return true;
  }
}

export function magpieEndpoint(engine?: { model: string; baseUrl: string }): string | undefined {
  if (engine?.model !== MODEL) return;
  try {
    const url = new URL(engine.baseUrl);
    if (url.protocol === 'http:' && ['127.0.0.1','localhost','[::1]'].includes(url.hostname) &&
        url.port && !url.username && !url.password && !url.search && !url.hash && /^\/v1\/?$/.test(url.pathname)) return url.origin;
  } catch { /* Invalid route disables the optional integration. */ }
  return;
}

// A history read can disallow a spend. It is never a promise of remaining credits.
export function recentHeadroom(data: unknown, now: number): boolean {
  if (!data || typeof data !== 'object' || !('data' in data) || !Array.isArray(data.data)) return false;
  const accounts = data.data.filter(row => row?.provider === 'workbuddy');
  if (accounts.length !== 1) return false;
  const lines: unknown = accounts[0].lines;
  if (!Array.isArray(lines) || !lines.length || lines.length > 32) return false;
  return lines.every(line => {
    const points: unknown = line?.points;
    if (!Array.isArray(points) || !points.length) return false;
    const p = points.at(-1);
    if (typeof p?.at !== 'string' || typeof p?.resetsAt !== 'string' || typeof p?.start !== 'string' ||
        typeof p?.left !== 'number' || !(p.left > 25 && p.left <= 100)) return false;
    const at = Date.parse(p.at);
    return at <= now && now - at <= 3600_000 && Date.parse(p.start) <= at && Date.parse(p.resetsAt) > now;
  });
}

export async function hasHeadroom(engine: { model: string; baseUrl: string }, signal: AbortSignal): Promise<boolean> {
  const endpoint = magpieEndpoint(engine);
  if (!endpoint) return false;
  try {
    const reply = await fetch(endpoint + '/v1/magpie/quotas/history?days=1&provider=workbuddy', {
      signal: AbortSignal.any([signal, AbortSignal.timeout(3000)]), redirect: 'error', headers: { accept: 'application/json' },
    });
    if (!reply.ok || !reply.body) return false;
    const bytes: Buffer[] = [];
    let size = 0;
    for await (const chunk of reply.body) {
      if ((size += chunk.length) > 1_048_576) return false;
      bytes.push(Buffer.from(chunk));
    }
    return recentHeadroom(JSON.parse(Buffer.concat(bytes).toString('utf8')), Date.now());
  } catch { return false; }
}
