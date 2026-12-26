import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile, mkdir, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { requestSchemas, responseSchemas, type Method, type ResultsByMethod, TurnSendSchema, DelegationViewSchema, DelegationRunSchema, NotificationViewSchema, OutcomeSchema } from '@lobuddy/contracts';
import { createApplicationService } from './application-service.js';
import type { Handler } from './rpc-server.js';
async function until(check: () => boolean) { const start = Date.now(); while (!check()) { if (Date.now() - start > 5000) throw Error('condition timed out'); await delay(5); } }
async function fixture() {
  const root = await mkdtemp(join(tmpdir(),'lobuddy-delegation-ts-'));
  const options = { kind: 'connect',storage: { data: join(root,'data'),workspace: join(root,'workspace'),logs: join(root,'logs'),create: true } };
  let service = await createApplicationService(options,() => {});
  async function call<M extends Method>(method: M,input: unknown = {},id: string = randomUUID()): Promise<ResultsByMethod[M]> {
    const handler = service.handlers[method] as Handler<M>; assert.ok(handler,method);
    return responseSchemas[method].parse(await handler(requestSchemas[method].parse(input) as Parameters<Handler<M>>[0],{ requestId: id,signal: new AbortController().signal })) as ResultsByMethod[M];
  }
  await writeFile(join(root,'workspace/source.txt'),'决定：下周交付。\n待办：补充使用说明。');
  return { root,call,service: () => service,restart: async () => { await service.close(); options.storage.create = false; service = await createApplicationService(options,() => {}); },
    close: async () => { await service.close(); await rm(root,{ recursive: true,force: true }); } };
}
test('legacy delegations, queued dispatches and reminders stay inert and byte-identical across startup, wake and delivery', async () => {
  const f = await fixture();
  try {
    const db = f.service().store, now = Date.now()/1000;
    const memory = await f.call('memory.save',{memory_type:'user_profile',title:'偏好',content:'保留我的蓝色书签'});
    const item = DelegationViewSchema.parse({id:'old',revision:1,status:'scheduled',created_at:now-120,updated_at:now-90,
      authorized_at:now-90,expires_at:now+3600,spec:{goal:'不应重放的历史提醒',criteria:['通知按规则投递（不代表已读）'],wait:{kind:'time',at:now-30}}});
    const run = DelegationRunSchema.parse({id:'run',delegation_id:item.id,revision:1,trigger_id:'old-request',
      workflow_version:'notification',status:'running',created_at:now-60});
    db.run('INSERT INTO delegation VALUES(?,?)',item.id,JSON.stringify(item));
    db.run('INSERT INTO delegation_revision VALUES(?,?,?)',item.id,1,JSON.stringify(item));
    db.run('INSERT INTO delegation_run VALUES(?,?,?,NULL,?)',run.id,item.id,run.trigger_id,JSON.stringify(run));
    db.run('INSERT INTO schedule_dispatch VALUES(?,?,?,0)','queued',item.id,1);
    db.run('INSERT INTO delegation_schedule VALUES(?,?,?)',item.id,'legacy',now-30);
    for (const reason of ['task_result','reminder']) {
      const notice = NotificationViewSchema.parse({id:reason,reason,source_id:run.id,delegation_id:item.id,
        text:item.spec.goal,planned_at:now-30,created_at:now-30});
      db.run('INSERT INTO notification VALUES(?,?)',notice.id,JSON.stringify(notice));
    }
    const session = await f.call('session.create',{title:'历史对话'});
    const {tasks} = f.service();
    const {state} = tasks.turns.submit('legacy-request',TurnSendSchema.parse({
      session_id:session.id,lane:'background',text:'旧任务',
    }),turn => { turn.delegation_id=item.id; turn.run_id=run.id; });
    state.status='completed'; state.output_text='当时的回复';
    tasks.ledger.finish(state);
    const archive = () => ['delegation','delegation_revision','delegation_run','delegation_schedule','delegation_event',
      'schedule_owner','schedule_dispatch','notification','service_turn','jev_decision','ts_migration']
      .map(table => f.service().store.connection.prepare('SELECT * FROM ' + table + ' ORDER BY rowid').all());
    const before = archive();
    for (let i = 0; i < 2; i++) {
      await f.restart();
      assert.deepEqual(Object.keys(f.service().handlers).filter(name=>/^(delegation|schedule)\./.test(name)),[]);
      await f.call('runtime.power',{suspended:true});
      await f.service().scheduler.tick();
      await f.call('runtime.power',{suspended:false});
      await f.call('companionship.trigger',{event:'app_returned'});
      await f.service().scheduler.tick();
      assert.equal(await f.call('notification.next'),null);
      assert.deepEqual(await f.call('notification.list'),[]);
      await assert.rejects(f.call('notification.read',{notification_id:'reminder'}));
      assert.doesNotMatch(JSON.stringify(await f.call('activity.review')),/不应重放|delegation/);
      assert.deepEqual(await f.call('task.list'),[]);
      const history = await f.call('session.history',{session_id:session.id});
      assert.deepEqual(history.map(message=>message.content),['旧任务','当时的回复']);
      assert.deepEqual(archive(),before);
      assert.deepEqual((await f.call('memory.list',{query:'蓝色书签'})).find(item=>item.id===memory.id),memory);
    }
  } finally { await f.close(); }
});

test('power suspension blocks new work and delivery, explicit digest requests settle only once after resume and restart',async () => {
  const f = await fixture();
  try {
    const session = await f.call('session.create',{title:'本地归纳'});
    const params = {session_id:session.id,text:'归纳指定资料',lane:'background',workflow_id:'source-digest',workflow_input:{sources:['source.txt']}};
    await f.call('runtime.power',{suspended:true});
    await assert.rejects(f.call('turn.send',params,'digest'));
    assert.equal(await f.call('notification.next'),null);
    await f.call('runtime.power',{suspended:false});
    const turn = await f.call('turn.send',params,'digest');
    await until(() => !f.service().tasks.busy);
    assert.equal(turn.workflow_version,'builtin-source-digest-1');
    assert.equal((await f.call('task.outcome',{turn_id:turn.turn_id})).verdict,'verified');
    const progress = await f.call('progress.get');
    await f.restart();
    assert.equal((await f.call('turn.send',params,'digest')).turn_id,turn.turn_id);
    assert.deepEqual(await f.call('progress.get'),progress);
    assert.equal((await f.call('notification.list')).length,1);
    assert.equal((await f.call('jev.status')).calls_today,0);
  } finally { await f.close(); }
});

test('explicit workflow copies still require approval, rejection and cancellation leave no copy',async () => {
  const f = await fixture();
  try {
    const session = await f.call('session.create',{title:'分类副本'});
    await mkdir(join(f.root,'workspace/inbox')); await writeFile(join(f.root,'workspace/inbox/a.txt'),'keep original');
    for (const action of ['reject','cancel','approve']) {
      const turn = await f.call('turn.send',{session_id:session.id,text:'创建副本',workflow_id:'organize-files',
        workflow_input:{source:'inbox',output:'out-'+action}});
      await until(() => f.service().tasks.approvals.list().length > 0);
      const approval = f.service().tasks.approvals.list()[0]!;
      if (action === 'cancel') await f.call('turn.cancel',{turn_id:turn.turn_id});
      assert.equal((await f.call('approval.resolve',{approval_id:approval.approval_id,approved:action!=='reject'})).accepted,action!=='cancel');
      await until(() => !f.service().tasks.busy);
      if (action === 'approve') assert.equal(await readFile(join(f.root,'workspace/out-approve/txt/a.txt'),'utf8'),'keep original');
      else await assert.rejects(readFile(join(f.root,'workspace/out-'+action+'/txt/a.txt')));
      assert.equal((await f.call('task.get',{turn_id:turn.turn_id})).status,action==='cancel'?'cancelled':action==='approve'?'completed':'failed');
    }
  } finally { await f.close(); }
});

test('settlement failure rolls back notifications and task status with the original transaction',async () => {
  const f = await fixture();
  try {
    const tasks = f.service().tasks;
    const session = await f.call('session.create',{ title: '事务回归' });
    const state = tasks.turns.submit('atomic',TurnSendSchema.parse({session_id:session.id,text:'本地归纳',lane:'background'})).state;
    state.status = 'completed'; state.output_text = '源文件证据';
    tasks.ledger.outcomes.save(OutcomeSchema.parse({ turn_id: state.turn_id,verdict: 'verified',scenario: 'digest',reason: '已核对来源' }));
    assert.throws(() => tasks.ledger.finish(state,() => { throw Error('fault before commit'); }),/fault/);
    assert.equal(tasks.turns.get(state.turn_id).status,'queued');
    for (const table of ['notification','turn_settlement']) assert.equal(f.service().store.connection.prepare('SELECT count(*) n FROM '+table).get()!.n,0);
    tasks.ledger.finish(state); tasks.ledger.finish(state);
    for (const table of ['notification','turn_settlement']) assert.equal(f.service().store.connection.prepare('SELECT count(*) n FROM '+table).get()!.n,1);
  } finally { await f.close(); }
});
