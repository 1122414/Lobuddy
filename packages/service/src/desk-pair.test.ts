import assert from 'node:assert/strict';
import { randomBytes, createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { connect } from 'node:net';
import { test, type TestContext } from 'node:test';
import { LearningPolicySchema } from '@lobuddy/contracts';
import { DeskPair, DeskRequest, type DeskOptions } from './companion/desk-pair.js';
import { DAY, magpieEndpoint, MODEL, PairBudget, recentHeadroom } from './companion/desk-budget.js';
import { openDeskLink } from './companion/desk-link.js';
import { Store } from './storage/database.js';
import { LearningRepository } from './storage/learning.js';
import { KnowledgeService } from './knowledge/service.js';
import { runtimeSettings } from './config/settings.js';

const id = (n: number) => createHash('sha256').update(String(n)).digest('hex');
function fixture(t: TestContext, clock = Date.now()) {
  const root = mkdtempSync('/tmp/lobuddy-friend-'), data = join(root,'data'), workspace = join(root,'workspace');
  mkdirSync(workspace);
  let store: Store, learning: LearningRepository, knowledge: KnowledgeService;
  let headroom = true, social = true;
  const calls: string[] = [];
  const policy = LearningPolicySchema.parse({ enabled: true,daily_calls: 30, daily_input_tokens: 160000,daily_output_tokens: 20000 });
  const open = (create: boolean) => {
    store = new Store(join(data,'lobuddy.db'),{create});
    knowledge = new KnowledgeService(store,() => runtimeSettings({data,workspace,logs:join(root,'logs')}));
    learning = new LearningRepository(store);
    const options: DeskOptions = {
      knowledge, clock: () => clock, state: () => ({connected:true,busy:false,social}),
      headroom: async () => headroom,
      reserveBackground: admit => learning.reserveOnce(clock/1000,policy,{calls:1,input_tokens:8192,output_tokens:1024},admit),
      analyze: async prompt => {
        calls.push(prompt);
        return JSON.stringify(prompt.startsWith('你是大肥鱼') ? { text:'这艘船有点歪',keep:'star' } :
          { text:'我想叫它不沉号',name:'不沉号',keep:'whale' });
      },
    };
    return options;
  };
  const options = open(true);
  const signal = new AbortController().signal;
  t.after(() => { store.close(); rmSync(root,{force:true,recursive:true}); });
  return { data, options, signal, calls, policy, now: () => clock, usage: () => learning.usage(clock/1000),
    meet: (n = 1) => ({op:'meet',id:id(n),at:clock,event:'boat',past:['只有鱼知道的画名']}),
    direct: (n: number) => ({op:'direct',id:id(n),role:'buddy',turns:[],past:[],world:null,text:'说说今天的小船'}),
    low() { headroom = false; }, pause() { social = false; }, advance(delta: number) { clock += delta; },
    reopen() { store.close(); return open(false); } };
}

test('only an unambiguous fresh WorkBuddy window with headroom permits social inference',() => {
  const base = { model:MODEL,baseUrl:'http://127.0.0.1:3425/v1' };
  assert.equal(magpieEndpoint(base),'http://127.0.0.1:3425');
  for (const baseUrl of ['http://example.org/v1','http://127.0.0.1:3425/wrong','http://user@localhost:3000/v1']) {
    assert.equal(magpieEndpoint({...base,baseUrl}),undefined);
  }
  assert.equal(magpieEndpoint({...base,model:'other'}),undefined);
  const now = Date.now(), iso = (n: number) => new Date(now + n).toISOString();
  const point = { left:65, at:iso(-5000),start:iso(-DAY),resetsAt:iso(DAY) };
  const row = { provider:'workbuddy',lines:[{points:[point]}] };
  const ok = (patch: object) => recentHeadroom({data:[{...row,lines:[{points:[{...point,...patch}]}]}]},now);
  assert.equal(ok({}),true);
  for (const patch of [{left:25},{left:0},{left:101},{left:'60'},{at:iso(-DAY)},{at:iso(20)},{resetsAt:iso(-1)}]) {
    assert.equal(ok(patch),false);
  }
  for (const data of [[],[row,row],[{...row,lines:[]}],[{...row,provider:'other'}]]) assert.equal(recentHeadroom({data},now),false);
});

test('private channels share a budget and identity, but only awake fish can use the local inbox', async t => {
  const f = fixture(t), pair = new DeskPair(f.options);
  const world = {activity:'看海',boats:2,paintings:3};
  const inbox = {...f.direct(1),channel:'tide',role:'fish',world};
  for (const patch of [{channel:'other'},{role:'buddy'},{world:null},{world:{...world,secret:'hidden'}}]) {
    assert.equal(DeskRequest.safeParse({...inbox,...patch}).success,false);
  }
  for (const activity of ['打盹','睡觉']) {
    assert.equal(await pair.handle({...inbox,world:{...world,activity}},f.signal),null);
  }
  assert.equal(pair.budget.usage().direct,0);
  assert.equal(f.calls.length,0);
  assert.ok(await pair.handle(inbox,f.signal));
  assert.match(f.calls[0]!,/^你是大肥鱼/u);
  assert.match(f.calls[0]!,/潮汐信箱/u);
  assert.doesNotMatch(f.calls[0]!,/QQ/u);
  const view = JSON.parse(f.calls[0]!.split('\n').at(-1)!);
  assert.deepEqual(view.now,{activity:world.activity});
  assert.equal(view.totals,undefined);
  assert.doesNotMatch(f.calls[0]!,/"boats"|"paintings"/u);
  assert.ok(await pair.handle({...f.direct(2),role:'fish',world},f.signal));
  assert.match(f.calls[1]!,/QQ/u);
  assert.doesNotMatch(f.calls[1]!,/潮汐信箱/u);
  assert.equal(pair.budget.usage().direct,2);
  assert.equal(pair.budget.usage().social,0);
});

test('a count of completed works is never part of the current scene',async t => {
  const f = fixture(t), pair = new DeskPair(f.options);
  const world = {activity:'看海',boats:53,paintings:27};
  const ask = (n:number,text:string) => pair.handle({...f.direct(n),role:'fish',world,text},f.signal);
  await ask(1,'要是今天有空，你想干点什么？');
  await ask(2,'你一共折过几艘纸船，画了多少幅画？');
  const [ordinary,counts] = f.calls.map(prompt => JSON.parse(prompt.split('\n').at(-1)!));
  assert.deepEqual(ordinary.now,{activity:'看海'});
  assert.equal(ordinary.totals,undefined);
  assert.doesNotMatch(f.calls[0]!,/53|27/u);
  assert.deepEqual(counts.now,ordinary.now);
  assert.deepEqual(counts.totals,{累计折过的纸船:53,累计完成的画作:27});
  assert.equal(pair.budget.usage().direct,2);
});

test('two distinct perspectives survive restart, a deleted memory stops contributing, direct chats stay separate',async t => {
  const f = fixture(t), pair = new DeskPair(f.options);
  const result = await pair.handle(f.meet(),f.signal) as { note:string; keep:string };
  assert.match(result.note,/不沉号/u); assert.match(result.note,/星空/u); assert.equal(result.keep,'star');
  assert.match(f.calls[0]!,/只有鱼知道的画名/u); assert.doesNotMatch(f.calls[1]!,/只有鱼知道的画名/u);
  assert.match(f.calls[1]!,/这艘船有点歪/u);
  const options = f.reopen(), again = new DeskPair(options);
  assert.match(again.context('大肥鱼'),/鲸鱼/u); assert.equal(again.context('其他话题'),'');
  assert.equal(await again.handle(f.meet(),f.signal),null);
  assert.equal(f.usage().calls,2);
  assert.ok(await again.handle(f.direct(4),f.signal));
  assert.match(f.calls[2]!,/不沉号/u);
  const item = options.knowledge.repo.list('episodic_memory','active','desk_friend')[0]!;
  assert.equal(options.knowledge.deleteMemory(item.id),true);
  assert.equal(again.context('大肥鱼'),'');
  assert.ok(await again.handle(f.direct(5),f.signal));
  assert.doesNotMatch(f.calls[3]!,/不沉号/u);
  assert.equal(again.budget.usage().social,2); assert.equal(again.budget.usage().direct,2);
  assert.equal(f.usage().calls,2);
});

test('no implicit retries or added speakers after timeout, malformed output, or simultaneous events',async t => {
  const f = fixture(t, new Date(2026, 0, 15, 10).getTime());
  const pair = new DeskPair({...f.options,analyze:async () => { throw Error('timeout'); }});
  const rows = await Promise.allSettled(Array.from({length:100},()=>pair.handle(f.meet(),f.signal)));
  assert.equal(rows.filter(row => row.status === 'rejected').length,1);
  const again = new DeskPair({...f.reopen(),analyze:async () => '{"text":"追问？","tool":"run"}'});
  assert.equal(await again.handle(f.meet(),f.signal),null);
  f.advance(5*3600_000);
  await assert.rejects(again.handle(f.meet(2),f.signal));
  assert.equal(again.budget.usage().social,2);
  assert.equal(f.usage().calls,2);
  for (const event of ['painting','receipt','reply','timer','qq','tool']) {
    assert.equal(DeskRequest.safeParse({...f.meet(),event}).success,false);
  }
  assert.equal(DeskRequest.safeParse({...f.direct(3),turns:[{from:'fish',text:'private'}]}).success,false);
  assert.equal(await again.handle({...f.meet(),at:f.now()-181000},f.signal),null);
});

test('midnight resets the local day but preserves the rolling social budget', async t => {
  const f = fixture(t, new Date(2026, 0, 15, 22).getTime());
  const pair = new DeskPair({...f.options,analyze:async () => { throw Error('timeout'); }});
  await assert.rejects(pair.handle(f.meet(),f.signal), /timeout/);
  assert.equal(f.usage().calls,1);
  f.advance(5 * 3600_000);
  assert.equal(f.usage().calls,0);
  assert.equal(pair.budget.usage().social,1);
  assert.equal(await pair.handle(f.meet(),f.signal),null);
  await assert.rejects(pair.handle(f.meet(2),f.signal), /timeout/);
  assert.equal(f.usage().calls,1);
  assert.equal(pair.budget.usage().social,2);
});

test('an invitation depends on the spoken offer in either direction, without a third model call', async t => {
  for (const first of ['fish','buddy']) {
    for (const [invite,offer,spoken,share,expected] of [
      [true,'whale','鲸鱼',true,'whale'],[true,'light','灯塔',true,'light'],
      [false,'whale','鲸鱼',false,'star'],[true,'whale','大海',true,'star'],
      [true,'whale','鲸鱼',false,'whale'],
    ] as const) {
      const f=fixture(t);
      const inputs:string[]=[];
      const pair=new DeskPair({...f.options,analyze:async prompt=>{
        inputs.push(prompt);
        return JSON.stringify(inputs.length===1 ? {text:'你来挑一个吧？',invite,keep:'star'} :
          {text:'我想送你一座小小的'+spoken,offer,keep:'sail',share});
      }});
      const out=await pair.handle({...f.meet(),event:first==='fish'?'boat':'page'},f.signal) as {
        keep:string;share?:{role:string;idea:string}};
      assert.equal(inputs.length,2);
      assert.equal(JSON.parse(inputs[1]!.split('\n').at(-1)!).invited,invite);
      assert.equal(pair.budget.usage().social,2);
      const label=expected==='whale'?'鲸鱼':expected==='light'?'灯塔':'星空';
      if (first==='fish') {
        assert.equal(out.keep,expected);
        assert.equal(pair.context('看看'+label),'');
        assert.ok(pair.context('帆船'));
      } else {
        assert.equal(out.keep,'sail');
        assert.ok(pair.context('看看'+label));
        assert.equal(pair.context('帆船'),'');
      }
      if (share && expected===offer) assert.deepEqual(out.share,{role:first==='fish'?'buddy':'fish',idea:offer});
      else assert.equal(out.share,undefined);
    }
  }
});

test('headroom, idle, background budget, revocation and silence veto further calls',async t => {
  const f=fixture(t);
  const pair = new DeskPair(f.options);
  f.policy.daily_calls=0;
  assert.equal(await pair.handle(f.meet(),f.signal),null);
  assert.equal(pair.budget.usage().social,0);
  f.policy.daily_calls=10;
  f.low();
  assert.equal(await pair.handle(f.meet(),f.signal),null);
  assert.equal(f.calls.length,0);
  const off=new DeskPair({...f.options,headroom: async()=>true,analyze:async()=> '{"text":""}'});
  assert.equal(await off.handle(f.meet(),f.signal),null);
  assert.equal(off.budget.usage().social,1);
  f.advance(5*3600_000);
  const paused=new DeskPair({...f.options,headroom: async()=>true,analyze:async()=> { f.pause();return '{"text":"想继续吗？"}'; }});
  assert.equal(await paused.handle(f.meet(2),f.signal),null);
  assert.equal(paused.budget.usage().social,2);
  assert.equal(paused.context('大肥鱼'),'');
  assert.ok(await paused.handle(f.direct(7),f.signal));
});

test('seven days of continuous attempts respect all rolling windows including delayed replies',t => {
  const f=fixture(t);
  let budget=new PairBudget(f.options.knowledge.store,f.now);
  const accepted: number[]=[];
  for(let n=0;n<7*1440;n++) {
    if (n && n%2317===0) budget=new PairBudget(f.reopen().knowledge.store,f.now);
    if(budget.reserve(id(n),'open')) accepted.push(f.now());
    if(n>0 && budget.reserve(id(n-1),'reply')) accepted.push(f.now());
    f.advance(60_000);
  }
  assert.equal(accepted.length,28);
  for(const at of accepted) assert.ok(accepted.filter(n=>n>at-DAY && n<=at).length<=4);
  assert.equal(budget.reserve(id(0),'reply'),false);
  for (let i=0;i<32;i++) assert.equal(budget.reserve(id(20000+i),'direct'),true);
  assert.equal(budget.reserve(id(25000),'direct'),false);
});

test('local socket is opt-in, authenticated, bounded, and revocable',async t => {
  const f=fixture(t),dir=join(f.data,'desk-link');
  assert.equal(await openDeskLink(f.data,f.options),undefined);
  mkdirSync(dir,{mode:0o700});
  const key=randomBytes(32).toString('hex'),permit=join(dir,'permit');
  writeFileSync(permit,JSON.stringify({key,mode:'direct'}),{mode:0o600});
  const link=await openDeskLink(f.data,f.options); assert.ok(link);
  const send = (token: string, request: object) => new Promise<string>((resolve,reject) => {
    const socket=connect(join(dir,'peer.sock'));
    socket.on('error',reject);
    let out='';
    socket.on('data',data => { out+=data; });
    socket.once('end',()=>resolve(out.trim()));
    socket.write(JSON.stringify({ key:token,request })+'\n');
  });
  try {
    assert.equal(await send(id(3),f.direct(2)),'null');
    assert.equal(await send(key,f.meet()),'null');
    assert.equal(f.calls.length,0);
    assert.match(await send(key,f.direct(3)),/不沉号/u);
    unlinkSync(permit);
    assert.equal(await send(key,f.direct(4)),'null');
    assert.equal(f.calls.length,1);
  } finally { await link.close(); }
});

test('an independent discovery may initiate once, and an in-flight memory deletion invalidates the reply',async t => {
  const f=fixture(t), now=f.now()/1000;
  const discovery={id:id(40),repository:'test/project',title:'Test',text:'never copy this release body',
    url:'https://github.com/test/project/releases/tag/v1',published_at:now-7200,checked_at:now,expires_at:now+6000};
  const options: DeskOptions={...f.options,character:()=>({interest:'writing',manner:null}),state:()=>({connected:true,social:true,busy:false,discovery})};
  const pair=new DeskPair(options);
  const release={...f.meet(),event:'release',id:discovery.id};
  assert.equal(await pair.handle({...release,id:id(41)},f.signal),null);
  assert.ok(await pair.handle(release,f.signal));
  assert.match(f.calls[0]!,/^你是浊蒂/u);
  assert.match(f.calls[0]!,/你最近喜欢写小故事/u);
  assert.doesNotMatch(f.calls[1]!,/你最近喜欢写小故事/u);
  assert.doesNotMatch(f.calls.join(''),/never copy this release body/u);
  const item=options.knowledge.repo.list('episodic_memory','active','desk_friend')[0]!;
  f.advance(5*3600_000);
  const next=new DeskPair({...options,analyze:async()=>{
    options.knowledge.deleteMemory(item.id);
    return '{"text":"这一句需要撤回"}';
  }});
  assert.equal(await next.handle(f.meet(25),f.signal),null);
  assert.equal(next.budget.usage().social,3);
  assert.equal(next.context('大肥鱼'),'');
});
