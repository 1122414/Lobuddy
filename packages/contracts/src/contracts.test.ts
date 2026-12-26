import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { z } from 'zod';
import { unicodeString } from './values.js';
import { requestSchemas, responseSchemas, MethodSchema, ToolRequestSchema, ScheduleResolveSchema, EmptySchema, DelegationConfirmSchema, WorkflowDefinitionSchema, RepeatRuleSchema,
  SourceShareSchema, DelegationSpecSchema, ServerFrameSchema, ConfigureArgumentsSchema, GrowthHabitSchema } from './index.js';

// These request shapes are only historical fixtures. No runtime method may accept them.
const DelegationReferenceSchema = z.strictObject({
  "delegation_id": unicodeString({"min":1,"max":128}),
});
const RecoveryRequestSchema = z.strictObject({
  "delegation_id": unicodeString({"min":1,"max":128}),
  "revision": z.number().int().safe().min(1),
  "action": z.enum(["inspect","resume_readonly"]).default("inspect"),
});
const DelegationEditSchema = z.strictObject({
  "delegation_id": unicodeString({"min":1,"max":128}),
  "revision": z.number().int().safe().min(1),
  "spec": DelegationSpecSchema,
});
const DelegationChangeSchema = z.strictObject({
  "delegation_id": unicodeString({"min":1,"max":128}),
  "revision": z.number().int().safe().min(1),
});
const retired = new Map<string, z.ZodType>(Object.entries({
  "schedule.get": DelegationReferenceSchema,
  "schedule.resolve": ScheduleResolveSchema,
  "delegation.recover": RecoveryRequestSchema,
  "delegation.create": DelegationSpecSchema,
  "delegation.list": EmptySchema,
  "delegation.get": DelegationReferenceSchema,
  "delegation.confirm": DelegationConfirmSchema,
  "delegation.edit": DelegationEditSchema,
  "delegation.pause": DelegationChangeSchema,
  "delegation.resume": DelegationChangeSchema,
  "delegation.cancel": DelegationChangeSchema,
  "delegation.run": DelegationChangeSchema,
}));

test('988 frozen inputs preserve historical parsing and the wire rejects every retired method', async () => {
  const samples = JSON.parse(await readFile(new URL('../../../migration/baseline/cases.json', import.meta.url), 'utf8')) as {
    id: string; method: string; input: unknown; accepted: boolean; result?: unknown }[];
  assert.equal(new Set(samples.map(sample => sample.method)).size, 110);
  assert.deepEqual(Object.keys(requestSchemas).filter(method => !samples.some(sample => sample.method === method)),
    ['profile.onboarding.get','profile.onboarding.save','growth.character','growth.milestones','growth.get','growth.save','growth.list','growth.forget','courtyard.album','visit.history','companion.import_avatar','briefing.preferences.get','briefing.preferences.configure','briefing.preferences.reset','usage.today','config.pricing.get','config.pricing.set','config.locks.get','config.locks.set','evolve.get','evolve.configure','evolve.apply','evolve.rollback','evolve.discard','watchlist.list','watchlist.save','watchlist.delete','watchlist.refresh','briefing.feed.list','briefing.feed.feedback','knowledge.archive','activity.review','plugin.media_lens.get','plugin.media_lens.configure','plugin.media_lens.doctor','plugin.mcp.list','plugin.mcp.save','plugin.mcp.delete','plugin.mcp.doctor','config.ui.get','config.ui.set','config.changes.list','config.revert','care.get','care.configure','care.update','care.preset','companionship.presented','companionship.visibility','discovery.get','discovery.configure','discovery.refresh','companionship.accept','companion.chatter','butler.daily_narrative','journal.revoke','journal.task_support','session.update','session.delete']);
  assert.equal(Object.keys(requestSchemas).length, 157);
  assert.equal(retired.size, 12);
  assert.equal(samples.filter(sample => retired.has(sample.method)).length, 148);
  assert.equal(ToolRequestSchema.safeParse({callId:'old',name:'lobuddy_delegation_manage',arguments:{action:'list'}}).success,false);
  assert.ok(requestSchemas['journal.task_support'].safeParse({focus:{app:'Codex',kind:'构建'}}).success);
  assert.ok(!requestSchemas['journal.task_support'].safeParse({focus:{app:'Codex',kind:'构建',title:'no raw labels'}}).success);
  assert.ok(!requestSchemas['journal.revoke'].safeParse({day:'2026-01-01'}).success);
  assert.deepEqual(Object.keys(responseSchemas).sort(), Object.keys(requestSchemas).sort());
  assert.equal(samples.length, 988);
  for (const sample of samples) {
    const live = MethodSchema.safeParse(sample.method);
    assert.equal(live.success, !retired.has(sample.method), sample.id);
    const result = (live.success ? requestSchemas[live.data] : retired.get(sample.method)!).safeParse(sample.input);
    assert.equal(result.success, sample.accepted, sample.id);
    if (result.success) assert.deepEqual(result.data, sample.result, sample.id);
  }
});

test('growth accepts only bounded user feedback, never supplied scope, decision, timestamp or source text', () => {
  const review = {turn_id:'turn',revision:0,topic:'海报',outcome:'independent'};
  assert.deepEqual(requestSchemas['growth.save'].parse(review),{...review,note:''});
  for (const invalid of [{turn_id:''},{revision:-1},{revision:1.2},{topic:'  '},{topic:'字'.repeat(33)},
    {topic:'海\n报'},{outcome:'other'},{project_id:'project'},{approach:'review'},{occurred_at:'2020-01-01'},
    {source:'forged'},{habit:{}},{note:'树'.repeat(161)},{note:'line\nline'},
    {anchor_id:'other'},{anchor_reply:'other-reply'},...['draft','retry','verified','alternatives','brief'].map(outcome => ({outcome}))]) {
    assert.ok(!requestSchemas['growth.save'].safeParse({...review,...invalid}).success);
  }
  assert.ok(!requestSchemas['growth.forget'].safeParse({turn_id:'turn',revision:0}).success);
  assert.ok(!requestSchemas['growth.milestones'].safeParse({day:'2026-12-25'}).success);
  assert.ok(!responseSchemas['growth.milestones'].safeParse({night:false,timeline:[{kind:'gold',day:'2026-02-30'}]}).success);
  assert.ok(!responseSchemas['growth.milestones'].safeParse({night:true,timeline:[],title:'no raw material'}).success);
  assert.ok(!requestSchemas['companion.save'].safeParse({dock_mode:'other'}).success);
  assert.ok(!requestSchemas['companion.save'].safeParse({media_rhythm:'true'}).success);
  assert.ok(!requestSchemas['growth.character'].safeParse({session_id:'',topic:'x'}).success);
  assert.ok(!responseSchemas['growth.character'].safeParse({manner:null,interest:null}).success);
  assert.ok(!responseSchemas['growth.character'].safeParse({manner:'test',interest:null,topic:'unexpected'}).success);
  assert.ok(!requestSchemas['growth.list'].safeParse({limit:51}).success);
});
test('growth habit evidence must use distinct recent dates and a positive outcome', () => {
  const sources = ['2025-02-28','2024-02-29','2023-02-28'].map((day,i) => ({day,turn_id:'t'+i,revision:1}));
  const habit = {outcome:'challenged',description:'先想个反例',days_considered:3,sources};
  assert.ok(GrowthHabitSchema.safeParse(habit).success);
  for (const invalid of [{outcome:'stuck'},{outcome:'retry'},{days_considered:2},{days_considered:6},
    {sources:[...sources,{day:'2022-02-28',turn_id:'t4',revision:1}]},{sources:[...sources].reverse()},
    {sources:sources.slice(1)},...[{day:'2024-02-29'},{day:'2025-02-29'},{turn_id:'t1'},{revision:0}]
      .map(fields => ({sources:[{...sources[0],...fields},...sources.slice(1)]}))]) {
    assert.ok(!GrowthHabitSchema.safeParse({...habit,...invalid}).success);
  }
});
test('explicit handoff accepts only a bounded notice and optional session identity', () => {
  const parse = requestSchemas['companionship.accept'];
  assert.deepEqual(parse.parse({ notice_id: 'shown' }), { notice_id: 'shown', session_id: '' });
  for (const bad of [{}, { notice_id: '' }, { notice_id: 'x'.repeat(129) }, { notice_id: 'shown', text: 'forged' },
    { notice_id: 'shown', session_id: 1 }]) assert.equal(parse.safeParse(bad).success, false);
});

test('public discovery has bounded explicit configuration without URL, credentials or duplicate repositories', () => {
  const parse = requestSchemas['discovery.configure'];
  assert.deepEqual(parse.parse({}),{ revision: 0,enabled: false,interests: [],repositories: [] });
  const valid = { enabled: true,interests: ['AI 陪伴'],repositories: ['moeru-ai/airi'] };
  assert.equal(parse.parse({ ...valid,repositories: ['MOERU-AI/AIRI'] }).repositories[0],'moeru-ai/airi');
  for (const bad of [{ enabled: true },{ ...valid,revision: -1 },{ ...valid,token: 'forbidden' },
    { ...valid,repositories: ['https://localhost/private'] },{ ...valid,repositories: ['owner/../private'] },
    { ...valid,repositories: ['a/b','A/B'] },{ ...valid,repositories: ['a/b','c/d','e/f','g/h'] },
    { ...valid,interests: Array.from({length: 7},(_,i) => String(i)) }]) assert.equal(parse.safeParse(bad).success,false);
});

test('historical unsafe workflow graphs remain rejected', () => {
  const original = { name: 'synthetic', nodes: [{ id: 'result', kind: 'output' }] };
  for (const change of [{ nodes: [] }, { nodes: [{ id: 'x', kind: 'python', prompt: 'print(1)' }] },
    { nodes: [{ id: 'a', kind: 'context', after: ['b'] }, { id: 'b', kind: 'output' }] },
    { nodes: [{ id: 'a', kind: 'tool', tool: 'lobuddy_read_file' }, { id: 'b', kind: 'output' }] },
    { nodes: [{ id: 'a', kind: 'output', source: 'input.__class__()' }] }, { repairs: 3 }, { eval_answers: 'tamper' }]) {
    assert.equal(WorkflowDefinitionSchema.safeParse({ ...original, ...change }).success, false);
  }
});

test('historical invalid repeat rules, source scope and explicit acceptance are enforced', () => {
  for (const bad of [{ frequency: 'cron' }, { frequency: 'daily' }, { frequency: 'daily', local_time: '25:00' },
    { frequency: 'weekly', local_time: '09:00' }, { frequency: 'weekly', local_time: '09:00', weekdays: [7] },
    { frequency: 'weekly', local_time: '09:00', weekdays: [1, 1] }, { frequency: 'once', weekdays: [1] }, { end_at: Infinity }]) {
    assert.equal(RepeatRuleSchema.safeParse(bad).success, false);
  }
  assert.equal(SourceShareSchema.safeParse({ title: 'x', text: 'x', project_id: 'p', session_id: 's' }).success, false);
  assert.equal(DelegationSpecSchema.safeParse({ goal: 'x', criteria: ['模型自称完成'], wait: { kind: 'user' } }).success, false);
});

test('Unicode boundaries count code points and unsafe integer loss is rejected', () => {
  assert.equal(requestSchemas['session.create'].safeParse({ title: '😀'.repeat(100) }).success, true);
  assert.equal(requestSchemas['session.create'].safeParse({ title: '😀'.repeat(101) }).success, false);
  assert.equal(requestSchemas['project.bind'].safeParse({ session_id: 's', revision: Number.MAX_SAFE_INTEGER + 1 }).success, false);
  const result = DelegationSpecSchema.parse({ goal: '\u0085hello\u0085', criteria: ['通知按规则投递（不代表已读）'], wait: { kind: 'user' } });
  assert.equal(result.goal, 'hello');
});

test('mismatched protocol and malformed outgoing values cannot cross the boundary', () => {
  assert.equal(ServerFrameSchema.safeParse({ kind: 'ready', protocol: 1 }).success, false);
  assert.equal(responseSchemas['approval.resolve'].safeParse({ accepted: 'yes' }).success, false);
  assert.equal(responseSchemas['service.health'].safeParse({ protocol: 2 }).success, false);
});

test('chat-to-configure schema rejects Tier 3 secrets, security bypasses and out-of-range values', () => {
  assert.equal(ConfigureArgumentsSchema.safeParse({ changes: { atmosphere_id: 'afterglow', theme_intensity: 0.65, pet_scale: 1.25 }, reason: '用户要求晚霞主题' }).success, true);
  for (const bad of [
    { changes: { llm_api_key: 'sk-secret' } },
    { changes: { fish_api_key: 'fish-secret' } },
    { changes: { shell_enabled: true } },
    { changes: { guardrails_enabled: false } },
    { changes: { workspace_path: '/tmp' } },
    { changes: { pet_scale: 5 } },
    { changes: { llm_base_url: 'file:///etc/passwd' } },
    { changes: { atmosphere_id: 'neon' } },
    { changes: { theme_intensity: 2 } },
    { changes: { daily_limit: 99 } },
  ]) {
    assert.equal(ConfigureArgumentsSchema.safeParse(bad).success, false, JSON.stringify(bad));
  }
});

test('courtyard only accepts finite keepsakes and a bounded, deduplicated local album', () => {
  const item = {piece:'boat',detail:'sun',with:'visitor'};
  const stamp = {...item,first:'2022-02-08',latest:'2026-02-08',days:2};
  const keep = (v:unknown) => requestSchemas['courtyard.album'].safeParse({op:'keep', item:v}).success;
  const valid = (...items:unknown[]) => responseSchemas['courtyard.album'].safeParse({learning:true,items}).success;
  assert.ok(keep(item) && valid(stamp));
  for (const bad of [stamp, {...item,nickname:'hi'}, {...item,piece:'other'}, {...item,detail:'link'}]) assert.equal(keep(bad),false);
  assert.equal(valid(stamp,stamp),false);
  for (const bad of [{latest:'2026-02-30'},{days:7000},{first:'2027-01-01'},{message:'hi'}]) assert.equal(valid({...stamp,...bad}),false);
});

test('the Electron CommonJS entry exposes the same contracts as service ESM imports',async()=>{
  const electron=createRequire(import.meta.url)('@lobuddy/contracts');
  const service=await import('@lobuddy/contracts');
  for (const [name,schema] of Object.entries(service)) {
    assert.equal(electron[name],schema,'Lost contract '+name);
  }
  assert.equal(electron.requestSchemas['visit.history'],service.VisitHistoryRequestSchema);
});
