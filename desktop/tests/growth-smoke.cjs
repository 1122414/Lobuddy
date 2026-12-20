// Native renderer, preload, service and SQLite. Synthetic turns and a verified local workflow, no model or personal profile.
const { _electron: electron } = require('playwright');
const assert = require('node:assert/strict');
const { readFileSync, mkdtempSync, mkdirSync, writeFileSync, cpSync, rmSync, symlinkSync } = require('node:fs');
const { join, resolve } = require('node:path');
const { tmpdir } = require('node:os');
const { setTimeout: delay } = require('node:timers/promises');
const { isolatedDesktopArgs } = require('./isolated-desktop.cjs');

// Each BrowserWindow navigates independently. The management page can be
// connected while Playwright still sees about:blank for the pet.
async function surface(app, name) {
  const url = 'lobuddy://app/index.html' + (name === 'manage' ? '' : '?surface=' + name);
  const until = Date.now() + 12000;
  while (Date.now() < until) {
    const page = app.windows().find(window => window.url() === url);
    if (page) {
      await page.waitForLoadState('domcontentloaded', { timeout:12000 });
      return page;
    }
    await delay(50);
  }
  throw Error(name + ' surface did not load');
}

(async () => {
  const root = mkdtempSync(join(tmpdir(), 'lobuddy-growth-native-'));
  const data = join(root, 'data'), workspace = join(root, 'workspace'), appPath = join(root, 'app/desktop');
  let app;
  let stage = 'prepare';
  try {
    const { Store, SECRET_FIELDS } = await import('@lobuddy/service');
    const { ChatSessionSchema, TurnSendSchema, CompanionProfileSchema } = await import('@lobuddy/contracts');
    const { ChatRepository } = await import('../../packages/service/dist/storage/chat.js');
    const { TurnRepository } = await import('../../packages/service/dist/storage/turns.js');
    const { Preferences } = await import('../../packages/service/dist/storage/preferences.js');
    const { MemoryWriteGateway } = await import('../../packages/service/dist/knowledge/gateway.js');
    const { MemoryRepository } = await import('../../packages/service/dist/storage/memory.js');
    mkdirSync(workspace);
    writeFileSync(join(workspace,'source.txt'),'主题：展览\n决定：先校对文字。');
    const packaged = process.env.LOBUDDY_PACKAGE;
    const target = join(root,'Relocated growth.app');
    if (packaged) cpSync(packaged,target,{ recursive:true, verbatimSymlinks:true });
    else {
      // The isolated development root has no dotenv, models, provider binaries or credentials.
      cpSync(resolve(__dirname, '../dist'), join(appPath, 'dist'), { recursive: true });
      symlinkSync(resolve(__dirname, '../../packages'), join(root, 'app/packages'), 'dir');
    }
    const store = new Store(join(data, 'lobuddy.db'), { create: true });
    const turns = new TurnRepository(store), chat = new ChatRepository(store), prefs = new Preferences(store);
    prefs.set('companion_profile', JSON.stringify(CompanionProfileSchema.parse({ completed:true })));
    prefs.set('learning_policy', JSON.stringify({ enabled:true, idle_seconds:3600 }));
    prefs.set('companion_policy', JSON.stringify({ enabled:false }));
    const session = 'studio';
    chat.saveSession(ChatSessionSchema.parse({ id:session, title:'海报练习' }));
    const memory = new MemoryWriteGateway(new MemoryRepository(store),() => {});
    const examples = [
      ['2022-05-03','海报排版要用网格吗？','试试倾斜构图，看看网格是不是限制了视线。'],
      ['2023-08-17','海报排版要放大标题吗？','把标题缩小一次，看看画面里谁先被注意。'],
      ['2024-11-08','海报排版里居中好吗？','试着让一张图偏到边缘，看看视线如何移动。'],
      ['2025-10-21','海报排版怎么开始？','先选一条对齐线，把标题和正文排上去看看。'],
      ['2026-12-16','再聊聊海报排版，我有一版新稿。','可以先看标题和正文的左边缘，再看留白。'],
    ];
    for (const [i, [date,text,reply]] of examples.entries()) {
      const { state } = turns.submit('poster-' + i, TurnSendSchema.parse({ session_id:session, text }));
      state.status = 'completed';
      state.output_text = reply;
      turns.save(state);
      turns.saveReply(state);
      store.run('UPDATE chat_message SET created_at=? WHERE id IN (?,?)',
        date + 'T14:30:00',state.turn_id,state.turn_id + '-reply');
      if (!i) memory.saveGrowth({ turn_id:state.turn_id,revision:1,project_id:'',occurred_at:date+'T14:30:00',
        topic:'海报排版',outcome:'challenged',note:'旧版保留的私密笔记。' });
    }
    store.close();
    writeFileSync(join(data,'presence-config.json'),JSON.stringify({config:{proactiveCareEnabled:true,clipboardAssistEnabled:false}}),{mode:0o600});
    const env = { PATH:process.env.PATH, HOME:root, TMPDIR:tmpdir(), LOBUDDY_DATA_DIR:data,
      LOBUDDY_WORKSPACE:workspace, LOBUDDY_DISABLE_UPDATE_CHECK:'1',LOBUDDY_DISABLE_DAILY_JOURNAL:'1',LOBUDDY_DISABLE_TYPING:'1' };
    for (const key of SECRET_FIELDS) env[key.toUpperCase()] = 'isolated-no-provider';
    const rendererIssues = [];
    const watch = page => {
      page.on('pageerror',error => rendererIssues.push(error.name));
      page.on('console',entry => { if (entry.type() === 'error') rendererIssues.push('console-error'); });
    };
    const launch = async (rhythm=false) => {
      const options = packaged
        ? { executablePath:join(target,'Contents/MacOS/Lobuddy'),args:[`--user-data-dir=${join(root,'electron')}`] }
        : { args:isolatedDesktopArgs(root, appPath) };
      if (!packaged && rhythm) {
        const bootstrap = options.args[0];
        writeFileSync(bootstrap,'require('+JSON.stringify(resolve(__dirname,'rhythm-fixture.cjs'))+');\n'+readFileSync(bootstrap,'utf8'));
      }
      // An unsigned test build must not ask to create an item in the user's login keychain.
      app = await electron.launch({ ...options, args:[...options.args, '--use-mock-keychain'], env, timeout:30000 });
      const page = await surface(app,'manage');
      watch(page);
      page.setDefaultTimeout(12000);
      assert.equal(await page.title(),'Lobuddy');
      await page.getByText('服务已连接', { exact:true }).waitFor();
      await page.getByRole('textbox',{ name:'消息',exact:true }).waitFor();
      return page;
    };
    stage = 'launch';
    let page = await launch();
    const snapshot = async name => {
      if (!process.env.LOBUDDY_GROWTH_PREVIEW_DIR) return;
      const path = join(process.env.LOBUDDY_GROWTH_PREVIEW_DIR, name + '.png');
      await page.screenshot({ path, animations:'disabled', scale:'css' });
    };
    const call = (method, params = {}) => page.evaluate(([method,params]) =>
      window.lobuddy.request(method, params, crypto.randomUUID()), [method,params]);
    const button = name => page.getByRole('button', { name, exact:true });
    const dialog = () => page.getByRole('dialog');
    const checkBounds = async () => {
      assert.ok(await dialog().evaluate(node => {
        const box = node.getBoundingClientRect();
        return Math.abs(box.left + box.right - innerWidth) <= 2 && Math.abs(box.top + box.bottom - innerHeight) <= 2 &&
          box.left >= 0 && box.right <= innerWidth && box.top >= 0 && box.bottom <= innerHeight &&
          node.scrollWidth <= node.clientWidth;
      }), 'dialog stays inside the main window without horizontal overflow');
    };
    assert.equal((await call('service.health')).model_configured, false);
    const pet = await surface(app,'pet');
    await assert.rejects(pet.evaluate(() => window.lobuddy.request('growth.list', {}, crypto.randomUUID())), /main window/);
    await assert.rejects(pet.evaluate(() => window.lobuddy.request('growth.character', {}, crypto.randomUUID())), /main window/);
    assert.equal((await call('config.ui.get')).atmosphere_id,'paper');
    stage = 'quiet chat';
    const latest = page.getByText('可以先看标题和正文的左边缘，再看留白。',{exact:true});
    await latest.waitFor();
    assert.equal(await page.locator('.message.assistant').count(),examples.length);
    assert.equal(await page.locator('article.message time').count(),examples.length,'one timestamp per minute, including date changes');
    assert.equal(await page.locator('article.message[title]').count(),examples.length * 2);
    assert.equal(await page.locator('.message.assistant button').count(),0);
    assert.equal(await page.getByText(/一起成长|记下这次|这次对你来说|复盘|旧版保留的私密笔记/).count(),0);
    assert.equal(await page.locator('main > [role="alert"]').count(),0);
    await button('配置模型').waitFor();
    assert.equal(await page.getByRole('textbox',{name:'消息',exact:true}).getAttribute('placeholder'),'说点什么…');
    await snapshot('chat');
    const main = await app.browserWindow(page);
    await main.evaluate(window => window.setSize(900, 620));
    await page.waitForFunction(() => innerWidth <= 900 && innerHeight <= 620);
    await button('新对话').click();
    await page.getByRole('group',{name:'快捷开场'}).waitFor();
    assert.equal(await page.locator('.empty-friend-hero p').count(),0);
    assert.equal(await button('专注 25 分钟').getAttribute('title'),'陪我专注 25 分钟');
    await page.locator('[data-atmosphere="paper"] .desk-corner').waitFor();
    assert.ok(await page.locator('.desk-corner').evaluate(node => {
      const rect = node.getBoundingClientRect();
      return document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2)?.closest('button')===node &&
        node.closest('.conversation').scrollWidth <= node.closest('.conversation').clientWidth;
    }));
    await snapshot('empty');
    await button('查看相处记录').click();
    await dialog().getByText('海报排版',{exact:true}).waitFor();
    await checkBounds();
    await page.keyboard.press('Escape');
    await dialog().waitFor({state:'detached'});
    await page.getByRole('button',{name:'后台任务',exact:true}).click();
    assert.equal(await button('后台任务').getAttribute('aria-pressed'),'true');
    await button('聊天').click();
    await button('本次关联项目').click();
    await page.getByRole('dialog',{name:'选择关联项目'}).waitFor();
    await button('本次关联项目').click();
    assert.equal(await button('发送').isDisabled(),true);
    stage = 'model setup without overlay';
    const settings = page.getByText('常用设置',{exact:true});
    await button('配置模型').click();
    await settings.waitFor();
    await button('对话').click();
    await button('唤起快速聊天').click();
    const quick = await surface(app,'quick');
    watch(quick);
    quick.setDefaultTimeout(10000);
    const setup = quick.getByRole('button',{name:'配置模型',exact:true});
    await setup.waitFor();
    assert.equal(await quick.locator('.quick-chat > [role="alert"]').count(),0);
    assert.equal(await quick.getByText(/一起成长|相处记录|复盘/).count(),0);
    assert.ok(await quick.locator('.quick-chat > header').evaluate(node => node.scrollWidth <= node.clientWidth));
    if (process.env.LOBUDDY_GROWTH_PREVIEW_DIR) {
      await quick.screenshot({path:join(process.env.LOBUDDY_GROWTH_PREVIEW_DIR,'quick.png'),animations:'disabled',scale:'css'});
    }
    await setup.click();
    await settings.waitFor();
    await quick.evaluate(() => window.lobuddy.windowAction('hide'));
    await button('对话').click();
    stage = 'verified work';
    const initial = await call('growth.list');
    assert.equal(initial.entries.length,1,'no retrospective scan of old messages');
    const targetSession = (await call('session.list')).find(item => item.id !== session);
    assert.ok(targetSession);
    const sent = await call('turn.send',{session_id:targetSession.id,text:'帮我归纳展览资料',
      workflow_id:'source-digest',workflow_input:{sources:['source.txt']}});
    const until = Date.now()+12000;
    let turn;
    do {
      turn = await call('task.get',{turn_id:sent.turn_id});
      if (!['queued','running'].includes(turn.status)) break;
      await delay(60);
    } while (Date.now() < until);
    assert.equal(turn.status,'completed');
    assert.equal((await call('task.outcome',{turn_id:sent.turn_id})).verdict,'verified');
    const before = await call('growth.list');
    assert.equal(before.entries.length,2);
    const observed = before.entries.find(row => row.turn_id === sent.turn_id);
    assert.equal(observed?.topic,'展览资料');
    assert.equal(observed?.outcome,'verified');
    assert.equal(observed?.note,'');
    assert.equal(await dialog().count(),0);
    assert.equal(await page.getByText(/一起成长|复盘|记下这次|相处记录/).count(),0);
    stage = 'restart';
    await app.close(); app = undefined;
    page = await launch();
    assert.deepEqual(await call('growth.list'),before);
    await button('记忆与画像').click();
    await button('相处记录').click();
    await dialog().getByText('展览资料',{exact:true}).waitFor();
    await checkBounds();
    assert.equal(await dialog().locator('input,textarea,form').count(),0);
    assert.equal(await dialog().locator('details[open]').count(),0);
    await snapshot('history');
    const legacy = dialog().locator('details').filter({hasText:'海报排版'});
    await legacy.locator('summary').click();
    await legacy.getByText('旧版保留的私密笔记。').waitFor();
    await legacy.locator('summary').click();
    stage = 'forget';
    const work = dialog().locator('details').filter({hasText:'展览资料'});
    await work.locator('summary').click();
    await button('忘记').click();
    await button('取消').click();
    assert.deepEqual(await call('growth.list'),before);
    await button('忘记').click();
    await button('确认忘记').click();
    await dialog().getByText('海报排版',{exact:true}).waitFor();
    assert.deepEqual(await call('growth.list'),initial);
    await button('关闭相处记录').click();
    assert.equal((await call('session.history',{session_id:targetSession.id})).length,2);
    assert.equal((await call('session.history',{session_id:session})).length,examples.length*2);
    stage = 'linked profile';
    await call('profile.onboarding.save', {user_bio:'准备做第三张海报', user_focus:['展览'], persona_note:'温和'});
    const about = page.getByRole('heading', { name:'初始画像 · 关于我', exact:true });
    await about.click();
    await button('编辑初始画像').click();
    await page.getByRole('dialog', {name:'编辑初始画像'}).waitFor();
    await button('关闭').click();
    await about.click();
    await button('遗忘记忆').click();
    await dialog().getByText(/同时清空初始画像/).waitFor();
    await button('确认遗忘').click();
    await about.waitFor({state:'detached'});
    const profile = (await call('profile.onboarding.get')).profile;
    assert.equal(profile.user_bio,'');
    assert.equal(profile.persona_note,'温和');
    stage = 'character and theme persistence';
    await call('config.ui.set',{ atmosphere_id:'galaxy',intensity:0.4 });
    await app.close(); app = undefined;
    const seed = new Store(join(data,'lobuddy.db'));
    try {
      const repo = new TurnRepository(seed);
      const writer = new MemoryWriteGateway(new MemoryRepository(seed),() => {});
      for (const [i,topic] of ['海报排版','封面设计','插画配色'].entries()) {
        const {state} = repo.submit('sketch-'+i,TurnSendSchema.parse({session_id:session,text:'我做了一版'+topic+'。'}));
        const day = new Date(Date.now()-(6-i)*86400000).toISOString().slice(0,10)+'T15:00:00';
        state.status = 'completed'; state.output_text = '先看留白。';
        repo.save(state); repo.saveReply(state);
        seed.run('UPDATE chat_message SET created_at=? WHERE id IN (?,?)',day,state.turn_id,state.turn_id+'-reply');
        writer.saveGrowth({turn_id:state.turn_id,revision:1,project_id:'',occurred_at:day,topic,outcome:'draft',note:''});
      }
    } finally { seed.close(); }
    page = await launch(true);
    await page.locator('html[data-atmosphere="galaxy"]').waitFor({state:'attached'});
    const petWindow = await surface(app,'pet');
    const learned=petWindow.locator('.pet-body[data-interest="drawing"][data-manner="craft"]');
    const neutral=petWindow.locator('.pet-body:not([data-interest]):not([data-manner])');
    await learned.waitFor({timeout:8000});
    stage='learning withdrawal also reaches the real desktop pet';
    const policy=(await call('learning.get')).policy;
    await call('learning.configure',{...policy,enabled:false});
    await neutral.waitFor({timeout:5000});
    assert.equal(await call('growth.character'),null);
    await call('learning.configure',policy);
    await learned.waitFor({timeout:5000});
    await assert.rejects(petWindow.evaluate(()=>window.lobuddy.request('growth.character',{},crypto.randomUUID())),/main window/);
    stage='character and theme persistence';
    await button('新对话').click();
    await page.locator('.desk-corner[data-interest="drawing"][data-manner="craft"]').waitFor();
    await snapshot('night');
    await call('config.ui.set',{atmosphere_id:'paper',intensity:0.8});
    await page.locator('[data-atmosphere="paper"] .desk-corner[data-interest="drawing"]').waitFor();
    await snapshot('studio');
    await button('查看相处记录').click();
    await dialog().getByText('画小景 · 爱琢磨细节').waitFor();
    await checkBounds();
    await snapshot('character');
    await dialog().locator('details').filter({hasText:'插画配色'}).locator('summary').click();
    await button('忘记').click();
    await button('确认忘记').click();
    await dialog().getByText('插画配色',{exact:true}).waitFor({state:'detached'});
    await dialog().getByText('封面设计',{exact:true}).waitFor();
    assert.equal(await call('growth.character'),null);
    assert.equal(await dialog().locator('.character-line').count(),0);
    await button('关闭相处记录').click();
    await page.locator('.desk-corner:not([data-interest])').waitFor();
    await neutral.waitFor({timeout:5000});
    await petWindow.reload();
    await neutral.waitFor({timeout:5000});
    stage = 'work rhythm permission and quiet settings';
    const prefsNow = await call('companionship.get');
    await call('companionship.configure',{...prefsNow,enabled:true,do_not_disturb:false,daily_limit:3});
    await button('桌宠与专注').click();
    await page.getByRole('tab',{name:'陪伴',exact:true}).click();
    const learn = page.getByRole('checkbox',{name:'学习工作节奏',exact:true});
    await learn.waitFor();
    assert.equal(await learn.isChecked(),false);
    await assert.rejects(petWindow.evaluate(()=>window.lobuddy.petPresenceConfigure({workRhythmEnabled:true})),/陪伴设置/);
    // The page predicate must be synchronous. A promise is truthy while
    // React is still restoring the old checkbox value during the IPC save.
    const verifyRhythm = async enabled => {
      await page.waitForFunction(expected=>{
        const input=document.querySelector('[aria-label="学习工作节奏"]:enabled');
        return input?.checked===expected;
      },enabled);
      assert.equal(await learn.isChecked(),enabled);
      const state=await page.evaluate(()=>window.lobuddy.petPresenceStatus());
      assert.equal(state.config.workRhythmEnabled,enabled);
      const saved=JSON.parse(readFileSync(join(data,'presence-config.json'),'utf8'));
      assert.equal(saved.config.workRhythmEnabled,enabled);
      if(!enabled) assert.equal(saved.rhythm,undefined);
    };
    await learn.click();
    await verifyRhythm(true);
    await page.getByText('等待工作',{exact:true}).waitFor();
    await snapshot('rhythm');
    if (!packaged) {
      stage = 'real pet to quick draft on synthetic pause';
      for (let i=0;i<60 && !await app.evaluate(()=>globalThis.syntheticRhythm.ready());i++) await delay(100);
      assert.equal(await app.evaluate(()=>globalThis.syntheticRhythm.ready()),true);
      assert.deepEqual(await app.evaluate(()=>globalThis.syntheticRhythm.simulate()),[
        [true,null],[true,null],[true,null],[true,'work_writing']]);
      const offer = petWindow.getByRole('button',{name:'一起看这版？',exact:true});
      await offer.waitFor({timeout:5000});
      if (process.env.LOBUDDY_GROWTH_PREVIEW_DIR) await petWindow.screenshot({
        path:join(process.env.LOBUDDY_GROWTH_PREVIEW_DIR,'pause.png'),animations:'disabled',scale:'css'});
      const count = (await call('task.list')).length;
      await offer.click();
      const draftWindow = await surface(app,'quick');
      await draftWindow.waitForFunction(()=>document.querySelector('.composer textarea')?.value.includes('最值得改的地方'),undefined,{timeout:8000});
      assert.equal((await call('task.list')).length,count);
      if (process.env.LOBUDDY_GROWTH_PREVIEW_DIR) await draftWindow.screenshot({
        path:join(process.env.LOBUDDY_GROWTH_PREVIEW_DIR,'pause-draft.png'),animations:'disabled',scale:'css'});
      await draftWindow.evaluate(()=>window.lobuddy.windowAction('hide'));
    }
    stage = 'clear rhythm and update the visible permission';
    await page.bringToFront();
    await learn.click();
    await page.locator('.rhythm-status').waitFor({state:'detached'});
    await verifyRhythm(false);
    assert.deepEqual(rendererIssues,[]);
    console.log('PASS native growth: quiet chat, compact layout, verified work without review, private history, legacy notes, restart, forget and linked profile');
  } catch (error) {
    console.error('Native growth stopped at', stage, error.name, String(error.message).split('\n').slice(0,4).join('\n'));
    process.exitCode = 1;
  } finally {
    if (app) await app.close();
    rmSync(root, {recursive:true, force:true});
  }
})();
