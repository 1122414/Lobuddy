// Two real, isolated Electron residents. Loopback only. No system clipboard, model or user profile.
const {_electron:electron} = require('playwright');
const assert = require('node:assert/strict');
const {mkdtempSync,mkdirSync,writeFileSync,cpSync,rmSync,symlinkSync} = require('node:fs');
const {join,resolve} = require('node:path');
const {tmpdir} = require('node:os');
const {setTimeout:delay} = require('node:timers/promises');
const {isolatedDesktopArgs} = require('./isolated-desktop.cjs');

const packaged = process.env.LOBUDDY_PACKAGE;
const images = process.env.LOBUDDY_GROWTH_PREVIEW_DIR;
const apps = new Set(), issues = [], peers = [];
const root = mkdtempSync(join(tmpdir(),'lobuddy-courtyard-'));
const bundle = join(root,'Relocated courtyard.app');
let stage = 'prepare';

async function surface(app,name) {
  const url = 'lobuddy://app/index.html'+(name==='manage'?'':'?surface='+name);
  const end = Date.now()+15_000;
  while(Date.now()<end) {
    const page = app.windows().find(w=>w.url()===url);
    if(page) {
      page.setDefaultTimeout(14_000);
      page.on('pageerror',e=>issues.push(e.name));
      page.on('console',e=>{if(e.type()==='error') issues.push('console error');});
      await page.waitForLoadState('domcontentloaded');
      return page;
    }
    await delay(50);
  }
  throw Error('Missing desktop surface');
}

async function profile(id,quiet) {
  const {Store,SECRET_FIELDS} = await import('@lobuddy/service');
  const {ChatSessionSchema,TurnSendSchema,CompanionProfileSchema} = await import('@lobuddy/contracts');
  const {Preferences} = await import('../../packages/service/dist/storage/preferences.js');
  const {ChatRepository} = await import('../../packages/service/dist/storage/chat.js');
  const {TurnRepository} = await import('../../packages/service/dist/storage/turns.js');
  const {MemoryWriteGateway} = await import('../../packages/service/dist/knowledge/gateway.js');
  const {MemoryRepository} = await import('../../packages/service/dist/storage/memory.js');
  const dir=join(root,id),data=join(dir,'data'),workspace=join(dir,'workspace'),appPath=join(dir,'app/desktop');
  mkdirSync(workspace,{recursive:true});
  if(!packaged) {
    cpSync(resolve(__dirname,'../dist'),join(appPath,'dist'),{recursive:true});
    symlinkSync(resolve(__dirname,'../../packages'),join(dir,'app/packages'),'dir');
  }
  const db = new Store(join(data,'lobuddy.db'),{create:true});
  try {
    const prefs = new Preferences(db), turns = new TurnRepository(db);
    prefs.set('companion_profile',JSON.stringify(CompanionProfileSchema.parse({completed:true})));
    prefs.set('learning_policy',JSON.stringify({enabled:true,idle_seconds:3600}));
    prefs.set('companion_policy',JSON.stringify({enabled:false}));
    new ChatRepository(db).saveSession(ChatSessionSchema.parse({id:'art',title:quiet?'阅读':'写生'}));
    const memory = new MemoryWriteGateway(new MemoryRepository(db));
    const topics = quiet ? ['旅行计划','资料整理','文章摘要'] : ['海报排版','封面设计','插画配色'];
    for(const [i,topic] of topics.entries()) {
      const text = quiet ? topic+'，请只说结论。' : '我做了一版'+topic+'。';
      const {state} = turns.submit('garden-'+i,TurnSendSchema.parse({session_id:'art',text}));
      const day = new Date(Date.now()-(6-i)*86400000).toISOString().slice(0,10)+'T15:00:00';
      state.status='completed';state.output_text='先看留白。';
      turns.save(state);turns.saveReply(state);
      db.run('UPDATE chat_message SET created_at=? WHERE id IN (?,?)',day,state.turn_id,state.turn_id+'-reply');
      memory.saveGrowth({turn_id:state.turn_id,revision:1,project_id:'',occurred_at:day,topic,outcome:quiet?'brief':'draft',note:''});
    }
  } finally {db.close();}
  writeFileSync(join(data,'presence-config.json'),JSON.stringify({config:{proactiveCareEnabled:true,clipboardAssistEnabled:false}}),{mode:0o600});
  const env={PATH:process.env.PATH,HOME:dir,TMPDIR:tmpdir(),LOBUDDY_DATA_DIR:data,LOBUDDY_WORKSPACE:workspace,
    LOBUDDY_DISABLE_UPDATE_CHECK:'1',LOBUDDY_DISABLE_DAILY_JOURNAL:'1',LOBUDDY_DISABLE_TYPING:'1'};
  for(const key of SECRET_FIELDS) env[key.toUpperCase()]='isolated-no-provider';
  return async ()=>{
    const executable=packaged?{executablePath:join(bundle,'Contents/MacOS/Lobuddy')}:{};
    const args=packaged?[]:isolatedDesktopArgs(dir,appPath);
    const app = await electron.launch({...executable,args:[...args,'--user-data-dir='+join(dir,'electron'),'--use-mock-keychain'],env,timeout:30_000});
    apps.add(app);
    const page = await surface(app,'manage');
    await page.getByText('服务已连接',{exact:true}).waitFor();
    // Do not continue to the copy button if this in-memory clipboard replacement is unavailable.
    assert.ok(await app.evaluate(({clipboard})=>{
      const capture = value=>{globalThis.courtyardTicket=value;};
      clipboard.writeText=capture;
      return clipboard.writeText===capture;
    }));
    const main = await app.browserWindow(page);
    const click = name=>page.getByRole('button',{name,exact:true}).click();
    const view = ()=>page.evaluate(()=>window.lobuddy.courtyard({op:'read'}));
    const snapshot = async name=>{
      if (!images) return;
      await page.screenshot({path:join(images,'courtyard-'+name+'.png'),animations:'disabled',scale:'css'});
    };
    const check = async ()=>{
      assert.ok(await page.locator('.yard-page').evaluate(node=>{
        const stage=node.querySelector('.yard-stage').getBoundingClientRect();
        const visible=[...node.querySelectorAll('.yard-name,.yard-speech,.yard-figure')].every(child=>{
          const box=child.getBoundingClientRect();
          return box.left>=stage.left && box.right<=stage.right && box.top>=stage.top && box.bottom<=stage.bottom;
        });
        return visible && node.scrollWidth<=node.clientWidth && node.scrollHeight<=node.clientHeight+1;
      }));
    };
    const clock=await page.evaluate(hour=>new Date(2026,11,16,hour,8).getTime(),quiet?21:11);
    await page.clock.setFixedTime(clock);
    if(quiet) {
      await main.evaluate(win=>win.setSize(900,620));
      await page.waitForFunction(()=>innerWidth<=900 && innerHeight<=620);
      await page.emulateMedia({reducedMotion:'reduce'});
    }
    const character=await page.evaluate(()=>window.lobuddy.request('growth.character',{},crypto.randomUUID()));
    assert.equal(character?.manner,quiet?'quiet':'craft');
    await click('桌宠与专注');
    await page.getByRole('tab',{name:'小院'}).click();
    await page.locator('.yard-page[data-role=home]').waitFor();
    await page.locator('.yard-resident[data-me=true] [data-renderer=model]').waitFor();
    await check();
    return {app,page,click,view,check,snapshot};
  };
}

async function run() {
  if (packaged) cpSync(packaged,bundle,{recursive:true,verbatimSymlinks:true});
  const owner = await profile('owner',false), visitor = await profile('visitor',true);
  stage='open host';
  const a = await owner();
  await a.snapshot('home');
  const pet = await surface(a.app,'pet');
  await assert.rejects(pet.evaluate(()=>window.lobuddy.courtyard({op:'read'})));
  await assert.rejects(a.page.evaluate(()=>window.lobuddy.request('courtyard.album',{op:'read'},crypto.randomUUID())));
  await assert.rejects(a.page.evaluate(()=>window.lobuddy.courtyard({op:'invite',scope:'lan',host:'example.invalid'})));
  stage='local meeting';
  await a.click('请小满来玩');
  await a.page.locator('.yard-page[data-role=neighbor]').waitFor();
  await a.page.locator('[data-moment=offer]').waitFor();
  assert.equal(await a.page.locator('.yard-resident[data-me=false] .pet-body').count(),0);
  await a.snapshot('neighbor');
  await a.click('歇一会儿');
  await a.page.locator('.yard-resident[data-resting=true]').waitFor();
  await a.click('继续');
  await a.click('离开');
  assert.equal((await a.view()).album.items.length,0);
  stage='open guest';
  const b = await visitor();
  await b.snapshot('compact');
  stage='invitation';
  await a.click('邀请朋友');
  await a.click('仅本机');
  await a.snapshot('invite');
  await a.click('生成一次性邀请码');
  await a.click('复制邀请码');
  const ticket=await a.app.evaluate(()=>globalThis.courtyardTicket);
  assert.ok(typeof ticket==='string' && ticket.startsWith('LBY1.'));
  assert.equal(JSON.stringify(await a.view()).includes(ticket),false);
  stage='join';
  await b.click('加入');await b.click('仅本机');
  const code=b.page.getByLabel('邀请码',{exact:true});
  const submit=b.page.getByRole('dialog').getByRole('button',{name:'加入',exact:true});
  await code.fill('invalid');
  await submit.click();
  await b.page.getByRole('alert').waitFor();
  assert.equal(await code.inputValue(),'');
  await code.fill(ticket);await submit.click();
  await b.page.locator('.yard-page[data-role=guest] .yard-resident[data-me=true]').waitFor();
  stage='autonomous negotiation';
  await a.page.locator('[data-moment=offer]').waitFor();
  await a.snapshot('offer');
  await a.click('对话');
  await a.page.getByRole('button',{name:'回到小院'}).waitFor();
  await b.page.locator('[data-moment=answer]').waitFor();
  await b.check();
  await b.snapshot('reply');
  await a.click('回到小院');
  await a.page.locator('[data-moment=make]').waitFor();
  await a.snapshot('make');
  await b.page.locator('[data-moment=finish]').waitFor();
  await b.page.getByRole('button',{name:'小院收藏'}).waitFor();
  await a.page.getByRole('button',{name:'小院收藏'}).waitFor();
  await a.check();await b.check();
  await a.snapshot('finished');await b.snapshot('night');
  const first = await a.view(), second = await b.view();
  assert.deepEqual(first.album,second.album);
  assert.deepEqual(first.album.items.map(({piece,detail,with:origin})=>[piece,detail,origin]),[['painting','moon','visitor']]);
  assert.equal(JSON.stringify(second).includes('海报'),false);
  stage='collection and controls';
  await b.click('小院收藏');
  await b.snapshot('album');
  await b.page.keyboard.press('Escape');
  await b.click('歇一会儿');
  await a.page.locator('.yard-resident[data-resting=true]').waitFor();
  stage='four participants';
  const {Courtyard} = require('../dist-electron/desktop/electron/courtyard');
  // Two additional residents in this Node process use the same real loopback protocol.
  const records=[[],[]];
  for (let i=0;i<2;i++) {
    const peer = new Courtyard({
      album:async p=>{if(p.op==='keep') records[i].push(p.item);return {learning:true,items:[]};},
      character:async()=>i ? {interest:'making',manner:'explore'} : {interest:'writing',manner:'craft'},
      changed:()=>{},copy:()=>assert.fail('a guest cannot create a ticket'),
    });
    peers.push(peer);
    await a.click('邀请朋友');
    await a.click('复制邀请码');
    const code=await a.app.evaluate(()=>globalThis.courtyardTicket);
    assert.ok(code!==ticket);
    await peer.command({op:'join',scope:'device',code});
    await a.page.locator('.yard-resident').nth(i+2).waitFor();
  }
  await b.page.locator('.yard-resident').nth(3).waitFor();
  await b.check();
  await b.snapshot('four');
  await a.page.locator('[data-moment=counter]').waitFor();
  await a.snapshot('counter');
  await a.page.locator('[data-moment=finish]').waitFor();
  await a.check();
  await a.snapshot('group');
  const group=await a.view();
  assert.equal(group.scene.moment.piece,'kite');
  assert.equal(group.scene.moment.detail,'petal');
  assert.deepEqual([group.scene.moment.lead,group.scene.moment.friend],[2,3]);
  assert.equal(group.scene.moment.countered,true);
  assert.deepEqual(group.album,first.album);
  assert.deepEqual((await b.view()).album,second.album);
  for (const pair of records) assert.deepEqual(pair,[{piece:'kite',detail:'petal',with:'visitor'}]);
  assert.deepEqual((await a.view()).album,first.album);
  for(const peer of peers) peer.stop();
  await b.click('继续');
  await a.page.locator('.yard-resident[data-resting=true]').waitFor({state:'detached'});
  await a.app.evaluate(({powerMonitor})=>{powerMonitor.emit('lock-screen');powerMonitor.emit('unlock-screen');});
  await b.page.locator('.yard-page[data-role=home]').waitFor();
  assert.equal((await a.view()).role,'home');
  assert.equal((await b.view()).notice,'lost');
  stage='restart, local forgetting';
  await a.app.close();apps.delete(a.app);
  const reopened=await owner();
  assert.deepEqual((await reopened.view()).album,first.album);
  await reopened.click('小院收藏');
  await reopened.click('忘记这件作品');
  await reopened.click('确认忘记');
  await reopened.page.getByText('还没有一起做的作品。').waitFor();
  assert.equal((await reopened.view()).album.items.length,0);
  assert.deepEqual((await b.view()).album,second.album);
  await reopened.app.close();apps.delete(reopened.app);
  stage='local collection in the landscape';
  const {Store} = await import('@lobuddy/service');
  const {MemoryWriteGateway} = await import('../../packages/service/dist/knowledge/gateway.js');
  const {MemoryRepository} = await import('../../packages/service/dist/storage/memory.js');
  const db = new Store(join(root,'owner','data','lobuddy.db'));
  try {
    const writer = new MemoryWriteGateway(new MemoryRepository(db));
    for(const [piece,detail] of [['garden','sun'],['boat','star'],['kite','petal'],['painting','moon']])
      writer.courtyard({op:'keep',item:{piece,detail,with:'visitor'}},true);
  } finally {db.close();}
  const decorated=await owner();
  assert.equal(await decorated.page.locator('.yard-made').count(),3);
  await decorated.snapshot('decorated');
  await decorated.click('小院收藏');
  await decorated.snapshot('shelf');
  await decorated.page.getByRole('button',{name:'小花风筝，访客'}).click();
  await decorated.click('忘记这件作品');
  await decorated.click('确认忘记');
  await decorated.page.locator('.yard-stamps button').nth(3).waitFor({state:'detached'});
  await decorated.page.keyboard.press('Escape');
  assert.equal(await decorated.page.locator('.yard-made-kite').count(),0);
  await decorated.click('请小满来玩');
  await decorated.page.locator('.yard-made').nth(2).waitFor();
  await decorated.snapshot('garden');
  // An autonomous completion while a removal is armed must not change its target.
  await decorated.click('小院收藏');
  await decorated.click('忘记这件作品');
  await decorated.page.locator('[data-moment=finish]').waitFor();
  await decorated.page.locator('.yard-stamps button').nth(3).waitFor();
  assert.equal(await decorated.page.locator('.yard-feature strong').innerText(),'月亮海边小画');
  await decorated.click('确认忘记');
  await decorated.page.locator('.yard-stamps button').nth(3).waitFor({state:'detached'});
  const latest=await decorated.view();
  assert.equal(latest.album.items[0].with,'neighbor');
  assert.ok(!latest.album.items.some(s=>s.piece==='painting' && s.with==='visitor'));
  await decorated.page.keyboard.press('Escape');
  await decorated.click('离开');
  assert.deepEqual(issues,[]);
  console.log('PASS two isolated Electron profiles + two loopback guests: autonomous proposal, counterproposal, 4 seats, collection, lock, restart and independent removal');
}

run().catch(error=>{
  console.error('FAIL courtyard',stage,error.name, String(error.message).split('\n').slice(0,4).join('\n').replace(/LBY1\.[A-Za-z0-9_-]+/gi,'[private]'));
  process.exitCode=1;
}).finally(async()=>{
  for(const peer of peers) peer.stop();
  for(const app of apps) await app.close().catch(()=>undefined);
  rmSync(root,{recursive:true,force:true});
});
