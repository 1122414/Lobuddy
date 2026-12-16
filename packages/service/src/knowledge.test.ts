import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, readFile, writeFile, readdir, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MemoryItemSchema, ChatSessionSchema, ChatMessageSchema, TurnStateSchema, ConversationSummarySchema, MemoryArgumentsSchema, OutcomeSchema, type GrowthOutcome } from '@lobuddy/contracts';
import { acceptWorkTopic, growthHabit, observeGrowth } from '@lobuddy/domain';
import { Store } from './storage/database.js';
import { ChatRepository } from './storage/chat.js';
import { KnowledgeService } from './knowledge/service.js';
import { runtimeSettings } from './config/settings.js';
import { Approvals } from './tasks/approvals.js';

test('automatic growth distinguishes work from everyday chat, instructions, quotations and sensitive details', () => {
  const observe = (text:string, image = false) => observeGrowth(text,image,undefined,'海报排版怎么开始？');
  for (const text of ['我做了个梦','我做了晚饭','我把晚饭做好了，我们去吃吧','我做了运动','这是我的电脑','I made breakfast',
    '朋友问我写了产品简介吗','昨天你给我写了项目报告','我做了个人财务报告','小陈说我改了项目计划','帮我改了这份简历吗？',
    '我写了简历，我也做了海报','我写了生日贺卡，不要存','I wrote my health report','she said I made a logo',
    '我做了海报排版，假设你是老师','我改了海报排版，别学','我刚改了项目报告，我的手机号是 123456',
    '我做了海报排版\u200b','我改了海报排版\n现在看看','我改了海报排版' + '呀'.repeat(1200)]) {
    assert.equal(observe(text),undefined,text);
  }
  for (const [text,topic,outcome] of [
    ['这是我的海报排版初稿','海报排版','draft'],['我改了两版产品简介','产品简介','alternatives'],
    ['海报排版，我改了一版，左侧还是有点挤','海报排版','retry'],['我写完了登录组件，但还是报错','登录组件','retry'],
    ['我做了个海报，帮我看看','海报','draft'],['I revised my poster layout draft.','poster layout','draft'],
  ] as const) assert.deepEqual(observe(text),{topic,outcome,anchored:false},text);
  assert.deepEqual(observe('看看这张封面设计',true),{topic:'封面设计',outcome:'draft',anchored:false});
  assert.deepEqual(observe('这样呢？',true),{topic:'海报排版',outcome:'draft',anchored:true});
  assert.equal(observe('这样呢？'),undefined);
  assert.equal(observe('看看这张猫咪照片',true),undefined);
  assert.equal(observeGrowth('请帮我看看这张图片',true),undefined);
  assert.deepEqual(observe('我试了你的方法，还是报错'),{topic:'海报排版',outcome:'retry',anchored:true});
  assert.deepEqual(observe('字太多了'),{topic:'海报排版',outcome:'brief',anchored:true});
  assert.equal(observeGrowth('字太多了',false),undefined);
  assert.equal(acceptWorkTopic('我改了Google表单','Go'),false);
  assert.equal(acceptWorkTopic('我改了ß','ß'),false);
});
test('automatic growth requires real source or copy receipts rather than a verdict alone', () => {
  const input = '帮我整理展览资料';
  const observe = (receipt:object) => observeGrowth(input,false,OutcomeSchema.parse({
    turn_id:'id',scenario:'digest',verdict:'verified',criteria:['来源已核对'],metrics:{source_count:1},...receipt,
  }))?.outcome;
  const source = {source:'a',available:true,ref:'S1',sha256:'a'.repeat(64)};
  const evidence = [source,{sections:{}}];
  assert.equal(observe({evidence}),'verified');
  assert.equal(observe({scenario:'organize',evidence:[{source:'a',target:'b',sha256:source.sha256}]}),'verified');
  for (const invalid of [{evidence:[]},{evidence:[{}]},{evidence:[{sections:{}}]},{evidence,criteria:[]},
    {evidence,metrics:{source_count:2}},{evidence:[{...source,available:false}]},{evidence:[{...source,sha256:''}]},
    {scenario:'organize',evidence:[source]},{evidence,verdict:'unknown'},{evidence,scenario:'chat'}]) {
    assert.equal(observe(invalid),undefined);
  }
});
test('growth habits require different days, move with new feedback and yield to listening or difficulty', () => {
  const day = (year: number, outcome: GrowthOutcome) =>
    ({turn_id:`turn-${year}-${outcome}`,revision:1,occurred_at:year + '-01-01T10:00:00',outcome});
  const older = [2022,2021,2020].map(year => day(year,'challenged'));
  assert.equal(growthHabit(Array.from({length:50},() => day(2022,'challenged'))),null);
  assert.equal(growthHabit([day(2022,'hinted'),...older]),null);
  assert.equal(growthHabit([day(2023,'stuck'),...older]),null);
  assert.equal(growthHabit([day(2023,'heard'),...older]),null);
  assert.equal(growthHabit([day(2023,'retry'),...older]),null);
  assert.equal(growthHabit([day(2023,'brief'),...older]),null);
  const newer = [day(2024,'hinted'),day(2023,'independent')];
  assert.equal(growthHabit([...newer,...older])?.outcome,'challenged');
  assert.equal(growthHabit([day(2025,'delivered'),...newer,...older]),null);
  for (const outcome of ['heard','hinted','independent','delivered','challenged','draft','brief','alternatives','verified'] as const) {
    const habit = growthHabit([...[2025,2024,2023].map(year => day(year,outcome)),...older]);
    assert.equal(habit?.outcome,outcome);
    assert.equal(habit.days_considered,5);
    assert.ok(habit.description);
  }
});

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'lobuddy-knowledge-')), data = join(root, 'data'), workspace = join(root, 'workspace');
  await mkdir(workspace); const store = new Store(join(data, 'lobuddy.db'), { create: true });
  const settings = runtimeSettings({ data, workspace, logs: join(root, 'logs') });
  const knowledge = new KnowledgeService(store, () => settings), chat = new ChatRepository(store);
  chat.saveSession(ChatSessionSchema.parse({ id: 's' }));
  chat.saveMessage(ChatMessageSchema.parse({ id: 't', session_id: 's', role: 'user', content: '请保存项目选择，稍后我确认' }));
  const state = TurnStateSchema.parse({ session_id: 's', turn_id: 't', task_id: 'task', engine_id: 'e', input_text: '请保存项目选择，稍后我确认', lane: 'foreground', status: 'running' });
  return { root, workspace, store, settings, knowledge, chat, state, close: async () => { store.close(); await rm(root, { recursive: true, force: true }); } };
}
test('bootstrap profiles retain IDs, skip empty user names and update only changed values', async () => {
  const f = await fixture();
  try {
    f.settings.pet_name = 'TestPet'; f.settings.user_name = ''; f.knowledge.bootstrap();
    assert.equal(f.knowledge.repo.list('user_profile').length, 0);
    const pet = f.knowledge.repo.list('system_profile')[0]!;
    assert.match(pet.content, /TestPet/); assert.equal(pet.source, 'bootstrap');
    f.settings.user_name = 'Alice'; f.knowledge.bootstrap();
    const user = f.knowledge.repo.list('user_profile')[0]!; assert.match(user.content, /Alice/);
    f.knowledge.bootstrap(); assert.deepEqual(f.knowledge.repo.get(user.id), user); assert.deepEqual(f.knowledge.repo.get(pet.id), pet);
    f.settings.pet_name = 'NewPet'; f.settings.user_name = 'Bob'; f.knowledge.bootstrap();
    assert.match(f.knowledge.repo.get(pet.id)!.content, /NewPet/); assert.match(f.knowledge.repo.get(user.id)!.content, /Bob/);
    assert.doesNotMatch(f.knowledge.repo.get(user.id)!.content, /Alice/);
    f.settings.user_name = ''; f.knowledge.bootstrap();
    assert.equal(f.knowledge.repo.list('user_profile', 'active').length, 0); assert.equal(f.knowledge.repo.get(user.id)!.status, 'deprecated');
    assert.doesNotMatch(await readFile(join(f.workspace, 'USER.md'), 'utf8'), /Alice|Bob/);
  } finally { await f.close(); }
});
test('legacy profile import backs up before projection, rolls back partial admission and never revives forgotten rows', async () => {
  const f = await fixture(), directory = join(f.settings.data_dir,'memory'), path = join(directory,'USER.md');
  try {
    await mkdir(directory,{ recursive: true });
    const source = '# User\n\n## Basic Notes\n- 喜欢台湾口音\n- email user@example.com\n';
    await writeFile(path,source);
    f.store.connection.exec("CREATE TRIGGER fail_second_import BEFORE INSERT ON memory_item WHEN NEW.content LIKE 'email %' BEGIN SELECT RAISE(ABORT, 'injected database failure'); END");
    assert.throws(() => f.knowledge.bootstrap(),/injected database failure/);
    assert.equal(f.knowledge.repo.list('user_profile').length,0);
    assert.equal(await readFile(path,'utf8'),source);
    const backups = (await readdir(directory)).filter(value => value.endsWith('.bak'));
    assert.equal(backups.length,1); assert.equal(await readFile(join(directory,backups[0]!),'utf8'),source);
    f.store.connection.exec('DROP TRIGGER fail_second_import');
    f.knowledge.bootstrap();
    const records = f.knowledge.repo.list('user_profile'); assert.equal(records.length,2);
    assert.ok(records.every(item => item.source === 'migration' && item.confidence === 0.9 && item.priority === 70));
    assert.doesNotMatch(JSON.stringify(records),/user@example.com/);
    assert.match(f.knowledge.context({ ...f.state, session_id: 'other' }),/喜欢台湾口音/);
    new KnowledgeService(f.store,() => f.settings).bootstrap();
    assert.deepEqual(f.knowledge.repo.list('user_profile'),records);
    for (const item of records) f.knowledge.deleteMemory(item.id);
    await writeFile(path,source);
    new KnowledgeService(f.store,() => f.settings).bootstrap();
    assert.equal(f.knowledge.repo.list('user_profile').length,0);
  } finally { await f.close(); }
});
test('legacy import respects its switch and SQLite authority, rejects unsafe sources and deprecates invalid identities', async () => {
  const f = await fixture(), directory = join(f.settings.data_dir,'memory'), path = join(directory,'USER.md');
  try {
    await mkdir(directory,{ recursive: true }); await writeFile(path,'## Notes\n- 旧偏好\n');
    f.settings.memory_enable_migration = false; f.knowledge.bootstrap();
    assert.equal(f.knowledge.repo.list('user_profile').length,0); assert.match(await readFile(path,'utf8'),/旧偏好/);
    f.settings.memory_enable_migration = true;
    await rm(path); await symlink(join(f.workspace,'outside.md'),path); await writeFile(join(f.workspace,'outside.md'),'## Notes\n- 外部内容\n');
    assert.throws(() => f.knowledge.bootstrap(),/文件/);
    assert.equal(f.knowledge.repo.list('user_profile').length,0);
    await rm(path); await writeFile(path,'<!-- Generated by Lobuddy MemoryService -->\n## Notes\n- 已遗忘的投影\n');
    f.knowledge.bootstrap(); assert.equal(f.knowledge.repo.list('user_profile').length,0);
    for (const [id,type,content] of [['bad-user','user_profile',"The user's name is 谁."],['bad-pet','system_profile','My name is what.'],['valid','user_profile','喜欢 Who 乐队']] as const) {
      f.knowledge.repo.save(MemoryItemSchema.parse({ id, memory_type: type, content, source: 'migration' }));
    }
    f.knowledge.bootstrap();
    assert.equal(f.knowledge.repo.get('bad-user')!.status,'deprecated'); assert.equal(f.knowledge.repo.get('bad-pet')!.status,'deprecated');
    assert.equal(f.knowledge.repo.get('valid')!.status,'active');
    assert.doesNotMatch(f.knowledge.context(f.state),/name is 谁|name is what|已遗忘/);
    f.knowledge.prepare({ ...f.state, input_text: '你叫什么？' });
    assert.equal(f.knowledge.repo.list('system_profile','active').filter(item => item.source === 'strong_signal').length,0);
  } finally { await f.close(); }
});
test('manual correction preserves existing identity and provenance, invalidates summaries and erases all projections on deletion', async () => {
  const f = await fixture();
  try {
    const old = f.knowledge.gateway.saveAdmitted(MemoryItemSchema.parse({ id: 'old-id', memory_type: 'user_profile', content: '茉莉花茶', source_message_id: 'old-message', source_session_id: 'old-session' }));
    f.knowledge.gateway.saveSummary(ConversationSummarySchema.parse({ id: 'summary', session_id: 's', summary_type: 'semantic',
      content: JSON.stringify([{ kind: 'decision', content: 'outdated-name', source_ids: ['t'] }]) }));
    assert.match(f.knowledge.context(f.state), /茉莉花茶/);
    const saved = f.knowledge.saveMemory({ memory_id: old.id, memory_type: 'user_profile', title: '茶', content: '白桃乌龙茶' }, 'edit');
    assert.equal(saved.id, old.id); assert.equal(saved.source, 'manual'); assert.equal(saved.source_message_id, 'old-message');
    assert.equal(saved.source_session_id, 'old-session'); assert.equal(saved.confidence, 1);
    assert.match(f.knowledge.context({ ...f.state, session_id: 'other' }), /白桃乌龙茶/);
    assert.doesNotMatch(f.knowledge.context(f.state), /茉莉花茶|outdated-name/);
    assert.equal(f.knowledge.repo.summaries('s')[0]!.id, 'summary');
    await f.knowledge.relationship.analyze('s', async prompt => {
      assert.doesNotMatch(prompt, /outdated-name/);
      return JSON.stringify({ memories: [], summary: [] });
    });
    assert.equal(f.knowledge.deleteMemory(old.id), true);
    assert.equal(f.knowledge.deleteMemory(old.id), false);
    for (const path of [join(f.workspace, 'USER.md'), join(f.settings.data_dir, 'memory/USER.md')]) assert.doesNotMatch(await readFile(path, 'utf8'), /白桃乌龙茶/);
    assert.equal(new KnowledgeService(f.store, () => f.settings).repo.get(old.id), undefined);
    const safe = f.knowledge.saveMemory({ memory_id: null, memory_type: 'user_profile', title: 'safe', content: 'Token sk-abcdefghijklmnopqrstuvwxyz123456 user@example.com' }, 'safe');
    assert.doesNotMatch(JSON.stringify(safe), /sk-abcdefghijklmnopqrstuvwxyz123456|user@example.com/);
  } finally { await f.close(); }
});
test('approved memory tools preserve provenance and confidence; denial, cancellation, expiry and missing sources never write', async () => {
  const f = await fixture();
  let approvals: Approvals;
  let decision = false, active = true, revoke = false, emitError = false;
  approvals = new Approvals((_state, _kind, data) => {
    if (emitError) throw Error('delivery failed');
    queueMicrotask(() => { if (revoke) active = false; approvals.resolve(data.approval_id!, decision); if (!active) approvals.deny(); });
  });
  const tools = f.knowledge.tools(approvals), signal = new AbortController().signal;
  const request = (content: string, confidence = 0.95) => ({ callId: content, name: 'lobuddy_memory_propose' as const,
    arguments: MemoryArgumentsSchema.parse({ memory_type: 'project_memory', title: 'Choice', content, confidence }) });
  try {
    await assert.rejects(tools(request('denied'), f.state, signal, () => active));
    decision = true; revoke = true; await assert.rejects(tools(request('revoked'), f.state, signal, () => active));
    active = true; revoke = false; emitError = true; await assert.rejects(tools(request('no delivery'), f.state, signal, () => active));
    emitError = false;
    const abort = new AbortController(); abort.abort(); await assert.rejects(tools(request('cancelled'), f.state, abort.signal, () => active));
    assert.deepEqual(f.knowledge.repo.list('project_memory'), []);
    const result = JSON.parse(await tools(request('Use SQLite for project'), f.state, signal, () => active));
    assert.equal(result.accepted.length, 1); const item = result.accepted[0];
    assert.equal(item.source, 'ai_patch'); assert.equal(item.source_session_id, 's'); assert.equal(item.source_message_id, 't');
    assert.equal(item.confidence, 0.95); assert.deepEqual(f.knowledge.repo.get(item.id), item);
    f.settings.memory_gateway_min_confidence = 0.9;
    const review = JSON.parse(await tools(request('Uncertain project choice', 0.8), f.state, signal, () => active));
    assert.deepEqual(review.accepted, []); assert.equal(review.needs_review[0].status, 'needs_review');
    assert.doesNotMatch(f.knowledge.context(f.state), /Uncertain project choice/);
    assert.equal(f.knowledge.repo.list('project_memory').length, 2);
    f.settings.memory_gateway_min_confidence = 0.5; f.settings.memory_min_confidence = 0.95;
    const independent = JSON.parse(await tools(request('Independent admission threshold',0.7),f.state,signal,() => active));
    assert.equal(independent.accepted[0].confidence,0.7); assert.equal(independent.accepted[0].status,'active');
    const empty = JSON.parse(await tools(request('   '),f.state,signal,() => active));
    assert.equal(empty.rejected[0].reason,'empty_content');
    f.knowledge.relationship.blockSource('t');
    await assert.rejects(tools(request('stale source'), f.state, signal, () => active), /来源已失效/);
    assert.equal(f.knowledge.repo.list('project_memory').length, 0); assert.deepEqual(approvals.list(), []);
  } finally { approvals.deny(); await f.close(); }
});
test('ordinary explicit memory tools save exact evidence without a second approval', async () => {
  const f = await fixture(); let requested = 0;
  try {
    const text = '我喜欢白茶'; f.chat.saveMessage(ChatMessageSchema.parse({ id: 't', session_id: 's', role: 'user', content: text }));
    const tools = f.knowledge.tools(new Approvals(() => { requested++; throw Error('must not ask twice'); }));
    const request = { callId: 'remember', name: 'lobuddy_memory_propose' as const, arguments: MemoryArgumentsSchema.parse({ memory_type: 'user_profile', title: '茶', content: '喜欢白茶', confidence: 0.95 }) };
    const first = JSON.parse(await tools(request,{ ...f.state, input_text: text },new AbortController().signal,() => true));
    const again = JSON.parse(await tools(request,{ ...f.state, input_text: text },new AbortController().signal,() => true));
    assert.equal(first.id,again.id); assert.equal(first.content,text); assert.equal(first.status,'active'); assert.equal(requested,0);
    assert.equal(f.knowledge.repo.get(first.id)!.source_message_id,'t');
  } finally { await f.close(); }
});
test('episodic recall applies character and proportional caps independently of utterance and profile size', async () => {
  const f = await fixture();
  try {
    const query = 'React';
    f.knowledge.gateway.saveAdmitted(MemoryItemSchema.parse({ id: 'recall', memory_type: 'episodic_memory', content: 'Used React before' }));
    f.settings.memory_prompt_budget_chars = 100; f.settings.memory_prompt_budget_percent = 0.1;
    assert.doesNotMatch(f.knowledge.context({ ...f.state, input_text: query }),/Relevant Past Memory/);
    f.settings.memory_prompt_budget_percent = 1;
    assert.match(f.knowledge.context({ ...f.state, input_text: query }),/Relevant Past Memory/);
    f.settings.memory_prompt_budget_chars = 20;
    assert.doesNotMatch(f.knowledge.context({ ...f.state, input_text: query }),/Relevant Past Memory/);
    f.settings.memory_prompt_budget_chars = 100;
    f.knowledge.gateway.saveAdmitted(MemoryItemSchema.parse({ id: 'fixed', memory_type: 'user_profile', content: 'x'.repeat(80) }));
    assert.match(f.knowledge.context({ ...f.state, input_text: query }),/Relevant Past Memory/);
    f.settings.memory_prompt_budget_percent = 0;
    assert.doesNotMatch(f.knowledge.context({ ...f.state, input_text: query }),/Relevant Past Memory/);
  } finally { await f.close(); }
});

test('manual expression correction supersedes automatic preferences and deleted focus experiences never reappear', async () => {
  const f = await fixture();
  try {
    const content = '以后回答简短一点';
    f.chat.saveMessage(ChatMessageSchema.parse({ id: 'preference',session_id: 's',role: 'user',content }));
    f.knowledge.relationship.immediate('s','preference',content); assert.match(f.knowledge.context(f.state),/以后回答简短一点/);
    f.knowledge.savePreference({ kind: 'tone',content: '请详细解释' },'manual-correction');
    const restarted = new KnowledgeService(f.store,() => f.settings), other = { ...f.state,session_id: 'other' };
    assert.match(restarted.context(other),/请详细解释/); assert.doesNotMatch(restarted.context(other),/以后回答简短一点/);
    restarted.savePreference({ kind: 'tone',content: '' },'manual-delete'); assert.doesNotMatch(restarted.context(other),/请详细解释/);
    restarted.recordFocus('focus-one',25); restarted.recordFocus('focus-one',25);
    const experiences = restarted.repo.list('episodic_memory').filter(item => item.source === 'app_event');
    assert.equal(experiences.length,1); assert.match(experiences[0]!.content,/一起完成/);
    restarted.deleteMemory(experiences[0]!.id); restarted.recordFocus('focus-one',25);
    assert.equal(restarted.repo.get(experiences[0]!.id),undefined); assert.doesNotMatch(restarted.context(other),/一起完成/);
  } finally { await f.close(); }
});
test('a growing preference history leaves room for a matching episode and complete guidance', async () => {
  const f = await fixture();
  try {
    const episode = f.knowledge.archiveKnowledge({ title: '星桥',summary: '星桥的入口是银杉门' });
    let last = '';
    for (let i = 0; i < 42; i++) {
      const id = `practice-${i}`;
      last = `我喜欢练习第${i}题` + '🌲'.repeat(770);
      f.chat.saveMessage(ChatMessageSchema.parse({ id,session_id: 's',role: 'user',content: last }));
      assert.equal(f.knowledge.relationship.admit({ kind: 'preference',key: id,source_ids: [id],quote: last,content: last },'s')?.status,'active');
    }
    f.knowledge.savePreference({kind:'boundary',content:'不要主动提起露营'});
    assert.equal(f.knowledge.repo.recall('星桥','s')[0]?.id,episode.memory.id);
    const prompt = f.knowledge.context({ ...f.state, input_text: '星桥' });
    assert.ok([...prompt].length <= 32000);
    assert.match(prompt,/银杉门/);
    assert.match(prompt,/不要主动提起露营/);
    assert.match(prompt,/lobuddy_memory_propose/);
    assert.equal(prompt.split(last).length,2);
    assert.equal(prompt.split('不要主动提起露营').length,2);
    f.knowledge.skillContext = () => '太长的技能' + '长'.repeat(32000);
    f.knowledge.projectContext = () => '很长的项目' + '长'.repeat(32000);
    const crowded = f.knowledge.context({ ...f.state, input_text: '星桥' });
    assert.match(crowded,/银杉门/);
    assert.doesNotMatch(crowded,/太长的技能|很长的项目/);
    assert.ok([...crowded].length <= 32000);
    f.settings.memory_prompt_budget_chars = 32000;
    f.settings.memory_prompt_budget_percent = 1;
    for (let i = 0; i < 6; i++) {
      f.knowledge.gateway.saveManual(MemoryItemSchema.parse({ id:'long-' + i,memory_type:i < 2 ? 'user_profile' : 'episodic_memory',
        title:i < 2 ? '相处 · 表达方式' : '星桥',content:'🌲'.repeat(1900) }));
    }
    const wire = f.knowledge.context({ ...f.state,input_text:'星桥' });
    assert.match(wire,/银杉门/);
    assert.ok(wire.length <= 32000, 'DSH checks UTF-16 units, not code points');
    f.knowledge.dialogueContext = () => '安'.repeat(6400);
    f.knowledge.growthContext = () => '先给一条关键线索';
    const imageTurn = f.knowledge.context({...f.state,input_text:'星桥',image_id:'a'.repeat(64)});
    assert.ok(imageTurn.length + 2200 <= 32000);
    assert.match(imageTurn,/银杉门/);
    assert.match(imageTurn,/先给一条关键线索/);
    f.settings.memory_prompt_budget_percent = 0;
    assert.doesNotMatch(f.knowledge.context({ ...f.state, input_text: '星桥' }),/银杉门/);
  } finally { await f.close(); }
});
test('context ranks hot memories by priority, excludes expired records and keeps irrelevant skill bodies out', async () => {
  const f = await fixture();
  try {
    for (const [id, priority, expires_at] of [['Low priority info', 10, null], ['High priority info', 99, null], ['Expired info', 100, '2000-01-01T00:00:00']] as const)
      f.knowledge.gateway.saveAdmitted(MemoryItemSchema.parse({ id, memory_type: 'user_profile', content: id, priority, expires_at }));
    f.knowledge.gateway.saveAdmitted(MemoryItemSchema.parse({ id: 'system', memory_type: 'system_profile', content: 'Be helpful' }));
    const context = f.knowledge.context(f.state);
    assert.ok(context.indexOf('High priority info') < context.indexOf('Low priority info')); assert.match(context, /Be helpful/); assert.doesNotMatch(context, /Expired info/);
    f.settings.memory_hot_user_profile_tokens = 5;
    assert.match(f.knowledge.context(f.state), /High priority info/);
    assert.doesNotMatch(f.knowledge.context(f.state), /Low priority info/);
    const before = f.knowledge.repo.list();
    for (const prompt of ['我是谁', '你是谁', 'who am I?', 'who are you?']) f.knowledge.prepare({ ...f.state, input_text: prompt });
    assert.deepEqual(f.knowledge.repo.list(), before);
    f.knowledge.prepare({ ...f.state, input_text: '以后叫你小满' });
    assert.equal(f.knowledge.repo.list('system_profile').find(item => item.source === 'strong_signal')!.source_message_id, 't');
  } finally { await f.close(); }
});

test('knowledge archive writes KNOWLEDGE.md projections, enables future chat recall, deduplicates and respects deletion', async () => {
  const f = await fixture();
  try {
    const prompt = f.knowledge.context({ ...f.state, input_text: '明日方舟出现新干员了' });
    assert.match(prompt, /lobuddy_web_search/);
    assert.match(prompt, /lobuddy_knowledge_archive/);

    const first = f.knowledge.archiveKnowledge({
      title: '明日方舟新干员情报',
      summary: '六星特种干员已公布技能组，主打元素损伤与爆发输出。',
      url: 'https://ak.hypergryph.com/news/202612#section',
      source_label: '明日方舟官网',
    });
    assert.equal(first.deduplicated, false);
    assert.equal(first.archived_path, 'workspace/KNOWLEDGE.md');
    assert.equal(first.memory.source, 'knowledge_archive');
    assert.equal(first.memory.title, '资料 · 明日方舟新干员情报');

    const second = f.knowledge.archiveKnowledge({
      title: '明日方舟新干员情报（更新）',
      summary: '六星特种干员已公布技能组与天赋详情。',
      url: 'https://ak.hypergryph.com/news/202612',
      source_label: '明日方舟官网',
    });
    assert.equal(second.deduplicated, true);
    assert.equal(second.memory.id, first.memory.id);

    const workspaceDoc = await readFile(join(f.workspace, 'KNOWLEDGE.md'), 'utf8');
    const dataDoc = await readFile(join(f.root, 'data/memory/KNOWLEDGE.md'), 'utf8');
    assert.match(workspaceDoc, /资料 · 明日方舟新干员情报/);
    assert.match(workspaceDoc, /六星特种干员已公布技能组与天赋详情/);
    assert.match(workspaceDoc, /https:\/\/ak\.hypergryph\.com\/news\/202612/);
    assert.equal(dataDoc.slice(dataDoc.indexOf('-->')), workspaceDoc.slice(workspaceDoc.indexOf('-->')));

    const recalled = f.knowledge.context({ ...f.state, input_text: '明日方舟新干员技能怎么样？' });
    assert.match(recalled, /Relevant Past Memory/);
    assert.match(recalled, /六星特种干员已公布技能组与天赋详情/);

    assert.throws(() => f.knowledge.archiveKnowledge({ title: 'bad', summary: 'x', url: 'file:///etc/passwd' }));
    assert.throws(() => f.knowledge.archiveKnowledge({ title: 'bad', summary: 'sk-1234567890abcdefghijklmnop' }));

    assert.equal(f.knowledge.deleteMemory(first.memory.id), true);
    assert.doesNotMatch(await readFile(join(f.workspace, 'KNOWLEDGE.md'), 'utf8'), /明日方舟新干员/);
    assert.doesNotMatch(f.knowledge.context({ ...f.state, input_text: '明日方舟新干员技能怎么样？' }), /六星特种干员/);
  } finally { await f.close(); }
});
