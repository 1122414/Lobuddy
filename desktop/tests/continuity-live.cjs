// No provider call by default. --live-pair compares two synthetic histories,
// through the pinned DSH analysis path, without history, tools or retries.
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { mkdtempSync, rmSync, mkdirSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');
const { spawnSync } = require('node:child_process');
const live = process.argv.includes('--live-pair');
const choice = process.argv.includes('--choice');
let phase = 'start', attempted = 0;

function launch() {
  const home = mkdtempSync(join(tmpdir(),'lobuddy-history-'));
  try {
    mkdirSync(join(home,'profile'));
    const child = spawnSync(require('electron'),[__filename,'--use-mock-keychain','--user-data-dir='+join(home,'profile'),
      ...(live ? ['--live-pair'] : []),...(choice ? ['--choice'] : [])],{
      env:{...process.env,LOBUDDY_TEST_HISTORY_HOME:home,LOBUDDY_DATA_DIR:join(home,'data'),LOBUDDY_WORKSPACE:join(home,'work')},
      stdio:['ignore','inherit','ignore'], timeout:180000,
    });
    process.exitCode = child.status ?? 1;
  } finally { rmSync(home,{recursive:true,force:true}); }
}

async function run(app) {
  const home = process.env.LOBUDDY_TEST_HISTORY_HOME;
  assert.ok(home && home.startsWith(join(tmpdir(),'lobuddy-history-')));
  app.setPath('userData',join(home,'profile'));
  app.setAppPath(resolve(__dirname,'..'));
  await app.whenReady();
  const { createApplicationService, DshRuntime, SECRET_FIELDS } = await import('@lobuddy/service');
  const storage = {data:join(home,'data'),workspace:join(home,'work'),logs:join(home,'logs'),create:true};
  let factory, permitted;
  if (live) {
    phase = 'configuration';
    for (const field of SECRET_FIELDS) if (field !== 'llm_api_key') process.env[field.toUpperCase()] = 'synthetic-unused';
    assert.equal(process.env.LOBUDDY_DATA_DIR,storage.data);
    assert.equal(process.env.LOBUDDY_WORKSPACE,storage.workspace);
    const { desktopStartup } = require('../dist-electron/desktop/electron/startup.js');
    const { options } = await desktopStartup();
    phase = 'model-configured';
    assert.ok(options.engine);
    factory = () => {
      const dsh = new DshRuntime({...options.engine,home:join(home,'dsh'),workspace:storage.workspace});
      return {
        get connected() { return dsh.connected; },
        start:()=>dsh.start(), events:ready=>dsh.events(ready), close:()=>dsh.close(),
        async call(method,params,signal) {
          if (method !== 'analysis.cancel') {
            assert.equal(method,'analysis.run');
            assert.ok(permitted && attempted < 2 && params.prompt === permitted.prompt && params.instructions === permitted.instructions);
            permitted = undefined;
            console.log('analysis attempt',++attempted);
          }
          return dsh.call(method,params,signal);
        },
      };
    };
  }
  phase = 'isolated-profile';
  const service = await createApplicationService({kind:'connect',storage},()=>{},factory);
  try {
    const companion = service.scheduler.companion;
    await companion.learning.configure({...companion.learning.policy,idle_seconds:3600});
    const call = (name,params) => service.handlers[name](params,{requestId:randomUUID(),signal:AbortSignal.timeout(5000)});
    const session = async () => (await call('session.create',{title:'合成对照'})).id;
    const { turns } = service.tasks;
    const remember = async (days,text) => {
      const { state } = turns.submit(randomUUID(),{session_id:await session(),text});
      const now = new Date(), day = new Date(now.getFullYear(),now.getMonth(),now.getDate()-days,11);
      const stamp = [day.getFullYear(),String(day.getMonth()+1).padStart(2,'0'),String(day.getDate()).padStart(2,'0')].join('-')+'T11:00:00';
      companion.beforeStart(state);
      state.status = 'completed';
      state.output_text = '好。';
      turns.save(state); turns.saveReply(state);
      service.store.run('UPDATE chat_message SET created_at=? WHERE session_id=?',stamp,state.session_id);
      companion.settled(state);
    };
    const context = async text => {
      const { state } = turns.submit(randomUUID(),{session_id:await session(),text});
      return companion.care.knowledge.growthContext(state);
    };
    phase = 'synthetic-evidence';
    const question = choice ? '今天有空，你自己最想试着做点什么？' : '接着昨天的来吧。';
    const fresh = await context(question);
    assert.equal(fresh,'');
    for (const days of [90,48,23]) await remember(days,'我做了一版海报排版，请看看。');
    if (choice) {
      await remember(2,'我做了一版封面设计。');
      await remember(1,'我做了一版插画配色。');
    } else {
      await remember(2,'海报排版，因为背景太暗，我决定用暖色底。');
      await remember(1,'海报排版，还差标题字距。');
    }
    const known = await context(question);
    for (const fact of choice ? ['偏爱画小景','把细节做好'] : ['标题字距','暖色底','背景太暗','逐渐养成']) assert.ok(known.includes(fact),fact);
    console.log('synthetic comparison ready', question);
    if (!live) return;
    for (const [label,extra] of [['fresh',fresh],['familiar',known]]) {
      phase = label;
      const instructions = '你是桌面伙伴 Lobuddy。直接回应用户的话，用简短自然的中文，不编造未提供的信息。' + extra;
      const prompt = JSON.stringify({用户:question});
      permitted = {instructions,prompt};
      const result = await service.tasks.analyze(instructions+'\n'+prompt,AbortSignal.timeout(65000),1024,'off',true,'continuity_check');
      assert.ok(result.trim());
      console.log(label,JSON.stringify(result.trim().slice(0,300)));
    }
    assert.equal(attempted,2);
  } finally { await service.close(); }
}

if (!process.versions.electron) launch();
else {
  const { app } = require('electron');
  run(app).then(()=>{ console.log('complete',attempted); app.exit(0); },
    error=>{ console.log('failed',phase,attempted,error?.name === 'AssertionError' ? 'assertion' : 'unavailable'); app.exit(1); });
}
