// Native renderer, preload, service and SQLite. Only prepared local turns, no model or personal profile.
const { _electron: electron } = require('playwright');
const assert = require('node:assert/strict');
const { mkdtempSync, mkdirSync, cpSync, rmSync, symlinkSync } = require('node:fs');
const { join, resolve } = require('node:path');
const { tmpdir } = require('node:os');
const { isolatedDesktopArgs } = require('./isolated-desktop.cjs');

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
    mkdirSync(workspace);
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
    const ids = [];
    for (const [i, text] of ['海报排版怎么开始？', '再聊聊海报排版，我有一版新稿。'].entries()) {
      const { state } = turns.submit('poster-' + i, TurnSendSchema.parse({ session_id:session, text }));
      state.status = 'completed';
      state.output_text = i ? '可以先看标题和正文的左边缘，再看留白。' : '先选一条对齐线，把标题和正文排上去看看。';
      turns.save(state);
      turns.saveReply(state);
      store.run('UPDATE chat_message SET created_at=? WHERE id IN (?,?)',
        i ? '2026-12-16T14:30:00' : '2025-10-21T09:20:00',state.turn_id,state.turn_id + '-reply');
      ids.push(state.turn_id);
    }
    store.close();
    const env = { PATH:process.env.PATH, HOME:root, TMPDIR:tmpdir(), LOBUDDY_DATA_DIR:data, LOBUDDY_WORKSPACE:workspace };
    for (const key of SECRET_FIELDS) env[key.toUpperCase()] = 'isolated-no-provider';
    const launch = async () => {
      const options = packaged
        ? { executablePath:join(target,'Contents/MacOS/Lobuddy'),args:[`--user-data-dir=${join(root,'electron')}`] }
        : { args:isolatedDesktopArgs(root, appPath) };
      // An unsigned test build must not ask to create an item in the user's login keychain.
      app = await electron.launch({ ...options, args:[...options.args, '--use-mock-keychain'], env, timeout:30000 });
      const page = await app.firstWindow();
      page.setDefaultTimeout(12000);
      await page.getByText('服务已连接', { exact:true }).waitFor();
      await page.getByRole('button', { name:'一起成长', exact:true }).last().waitFor();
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
    const pet = app.windows().find(w => w.url().includes('surface=pet'));
    assert.ok(pet);
    await assert.rejects(pet.evaluate(() => window.lobuddy.request('growth.list', {}, crypto.randomUUID())), /main window/);
    await snapshot('chat');
    const main = await app.browserWindow(page);
    await main.evaluate(window => window.setSize(900, 620));
    await page.waitForFunction(() => innerWidth <= 900 && innerHeight <= 620);
    stage = 'review';
    for (const [index, note] of ['我先定了对齐线。','这次我自己找到了留白的节奏。'].entries()) {
      await button('一起成长').nth(index).click();
      const topic = page.getByLabel('下次聊到什么话题时用得上？');
      assert.equal(await topic.inputValue(), index ? '海报排版' : '');
      if (!index) await topic.fill('无关话题');
      await page.getByLabel('我自己解决了').check();
      await page.getByPlaceholder('比如「这次我学会了先定对齐线」').fill(note);
      await checkBounds();
      if (index) await snapshot('review');
      if (!index) {
        await button('记下这次经历').click();
        await dialog().getByRole('alert').filter({ hasText:'从原问题中选' }).waitFor();
        assert.equal((await call('growth.list')).entries.length, 0);
        await topic.fill('海报排版');
      }
      await button('记下这次经历').click();
      await dialog().getByText(index ? /连续两次自己解决了/ : /先给一条线索/).waitFor();
      if (index) await snapshot('next');
      await button('完成').click();
    }
    const before = await call('growth.list');
    assert.equal(before.entries[0].approach, 'review');
    assert.deepEqual(before.entries.map(entry => entry.turn_id), [...ids].reverse());
    stage = 'restart';
    await app.close(); app = undefined;
    page = await launch();
    assert.deepEqual(await call('growth.list'), before);
    await button('记忆与画像').click();
    await button('一起成长的记录').click();
    await dialog().getByText('这次我自己找到了留白的节奏。').waitFor();
    await dialog().getByText('让你先试，再帮你检查', {exact:true}).waitFor();
    await checkBounds();
    await snapshot('history');
    assert.equal(await button('查看与修改').count(), 2);
    stage = 'correct';
    await button('查看与修改').last().click();
    await page.getByLabel('一点提示就够了').check();
    await button('保存修改').click();
    await dialog().getByText('这段经历已记下').waitFor();
    await button('回看记录').click();
    await dialog().getByText(/先给一条线索/).first().waitFor();
    assert.equal((await call('growth.list')).entries[0].approach, 'hint');
    stage = 'forget';
    await button('查看与修改').first().click();
    await button('遗忘这次').click();
    await button('取消').click();
    assert.equal((await call('growth.list')).entries.length, 2);
    await button('遗忘这次').click();
    await button('确认遗忘').click();
    await dialog().getByText(/已遗忘这次复盘/).waitFor();
    await button('完成').click();
    assert.equal((await call('growth.list')).entries.length, 1);
    assert.equal((await call('session.history', {session_id:session})).length, 4);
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
    console.log('PASS native growth: surface, compact layout, validation, two reviews, restart, timeline, correction, cancel, forget and linked profile');
  } catch (error) {
    console.error('Native growth stopped at', stage, error.name, String(error.message).split('\n').slice(0,4).join('\n'));
    process.exitCode = 1;
  } finally {
    if (app) await app.close();
    rmSync(root, {recursive:true, force:true});
  }
})();
