import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DelegationSpecSchema, DelegationConfirmSchema, RepeatRuleSchema } from '@lobuddy/contracts';
import { nextOccurrence, resolveWallTime, delegationJson } from '@lobuddy/domain';
import { Store } from './storage/database.js';
import { NotificationRepository } from './storage/notifications.js';
const stamp = (value: string) => Date.parse(value) / 1000;
async function fixture() {
  const root = await mkdtemp(join(tmpdir(),'lobuddy-schedule-ts-')), store = new Store(join(root,'lobuddy.db'),{ create: true });
  let now = stamp('2026-10-21T09:00:00+08:00');
  const clock = () => now, notifications = new NotificationRepository(store,clock);
  return { clock,notifications,advance: (seconds: number) => { now += seconds; },
    close: async () => { store.close(); await rm(root,{ recursive: true,force: true }); } };
}
test('calendar keeps the saved zone, rejects gaps, skips impossible recurrence and uses only the first fold', () => {
  assert.equal(resolveWallTime('2030-10-19T09:00','America/New_York'),stamp('2030-10-19T13:00:00Z'));
  assert.equal(resolveWallTime('2030-10-19T09:00','Asia/Shanghai'),stamp('2030-10-19T01:00:00Z'));
  for (const [wall,zone] of [['2026-03-08T02:30','America/New_York'],['2026-02-30T09:00','Asia/Shanghai'],['2030-10-19T09:00','not-a-zone'],['2030-10-19T09:00Z','Asia/Shanghai']]) assert.throws(() => resolveWallTime(wall!,zone!));
  assert.equal(resolveWallTime('2026-11-01T01:30','America/New_York'),stamp('2026-11-01T01:30:00-04:00'));
  for (const [frequency,after,expected] of [
    ['daily','2026-03-08T00:00:00-05:00','2026-03-09T02:30:00-04:00'],
    ['daily','2026-03-07T02:30:00-05:00','2026-03-09T02:30:00-04:00'],
    ['weekly','2026-03-07T00:00:00-05:00','2026-03-15T02:30:00-04:00'],
  ]) assert.equal(nextOccurrence(RepeatRuleSchema.parse({ frequency,local_time: '02:30',weekdays: frequency === 'weekly' ? [6] : [] }),'America/New_York',stamp(after!)),stamp(expected!));
  const rule = RepeatRuleSchema.parse({ frequency: 'daily',local_time: '01:30' });
  const first = nextOccurrence(rule,'America/New_York',stamp('2026-11-01T00:00:00-04:00'))!;
  assert.equal(first,stamp('2026-11-01T01:30:00-04:00'));
  assert.equal(nextOccurrence(rule,'America/New_York',first),stamp('2026-11-02T01:30:00-05:00'));
  const weekly = RepeatRuleSchema.parse({ frequency: 'weekly',local_time: '20:00',weekdays: [4],end_at: stamp('2026-10-23T21:00:00+08:00') });
  const end = nextOccurrence(weekly,'Asia/Shanghai',stamp('2026-10-19T12:00:00Z'))!;
  assert.equal(end,stamp('2026-10-23T20:00:00+08:00')); assert.equal(nextOccurrence(weekly,'Asia/Shanghai',end),null);
});
test('delegation request bytes preserve old Pydantic float defaults and scientific notation', async () => {
  const fixtures = JSON.parse(await readFile(new URL('../../../migration/fixtures/delegation-identity.json',import.meta.url),'utf8')) as { kind: string;input: unknown;serialized: string }[];
  for (const row of fixtures) {
    const value = row.kind === 'spec' ? DelegationSpecSchema.parse(row.input) : DelegationConfirmSchema.parse(row.input);
    assert.equal(delegationJson(value),row.serialized);
  }
});
test('notification batching keeps receipts separate, rejects revoked leases and survives a backwards clock', async () => {
  const f = await fixture();
  try {
    const { NotificationViewSchema } = await import('@lobuddy/contracts');
    for (let i = 0; i < 3; i++) f.notifications.put(NotificationViewSchema.parse({ id: String(i), reason: 'task_result', source_id: String(i), text: '结果', planned_at: f.clock(), created_at: f.clock() }));
    assert.equal(f.notifications.next(true), null);
    const batch = f.notifications.next(false)!; assert.equal(batch.count, 3); assert.equal(f.notifications.next(false), null);
    f.advance(16);
    const replacement = f.notifications.next(false)!;
    assert.equal(replacement.count,3); assert.notEqual(replacement.batch_id,batch.batch_id);
    assert.equal(f.notifications.displayed(batch.batch_id,false),false);
    assert.ok(f.notifications.list().every(n => n.read_at === null && n.delivered_at === null));
    f.notifications.valid = () => false; assert.equal(f.notifications.displayed(replacement.batch_id, false), false);
    f.notifications.valid = () => true;
    assert.equal(f.notifications.displayed(replacement.batch_id, false), true); assert.equal(f.notifications.displayed(replacement.batch_id, false), true);
    assert.ok(f.notifications.list().every(n => n.read_at === null && n.delivered_at === f.clock()));
    const receipt = f.notifications.read('0'); assert.equal(receipt.read_at, f.clock());
    f.advance(-100); assert.equal(f.notifications.next(false),null); f.advance(100);
    assert.equal(f.notifications.next(false), null); assert.equal(f.notifications.list().length, 3);
    assert.equal(f.notifications.read('0').read_at, receipt.read_at);
  } finally { await f.close(); }
});
