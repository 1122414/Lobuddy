const assert = require('node:assert/strict');
const { setTimeout: delay } = require('node:timers/promises');
const { join } = require('node:path');

module.exports = async function checkPetDesk({app,preview,surface,answers}) {
  const pet = await surface(app,'pet');
  const errors = [];
  const observe = win => {
    win.on('pageerror',err => errors.push(err.name));
    win.on('console',event => { if (event.type() === 'error') errors.push('console-error'); });
  };
  const snap = async (win,name) => {
    if (preview) await win.screenshot({path:join(preview,name+'.png'),omitBackground:true,animations:'disabled',scale:'css'});
  };
  const details = () => app.evaluate(({BrowserWindow}) => {
    const win = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().endsWith('surface=quick'));
    const pet=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('surface=pet'));
    return {focused:win.isFocused(), visible:win.isVisible(), pet:pet.getBounds(),...win.getBounds()};
  });
  const visibility = async value => {
    for (let i=0;i<80;i++) {
      if ((await details()).visible === value) return;
      await delay(50);
    }
    assert.equal((await details()).visible,value);
  };
  let stage = 'single click';
  try {
    observe(pet);
    assert.equal(await pet.evaluate(() => typeof window.lobuddy.courtyard),'undefined');
    await assert.rejects(pet.evaluate(() => window.lobuddy.openRoom({page:'courtyard'})));
    await assert.rejects(pet.evaluate(() => window.lobuddy.openRoom({page:'daily-report',day:'2026-02-30'})));
    assert.deepEqual(app.windows().filter(win => win.url().startsWith('lobuddy:')).map(win => win.url()), [pet.url()]);
    await pet.waitForFunction(()=>document.querySelector('.pet-label')?.textContent === '安静');
    await pet.locator('.pet-body[data-renderer="model"]').waitFor();
    await snap(pet,'idle');
    await pet.locator('.pet-touch').click();
    const quick = await surface(app,'quick');
    observe(quick);
    const line = quick.locator('[data-layout="line"]');
    const input = quick.getByRole('textbox',{name:'消息',exact:true});
    const button = name => quick.getByRole('button',{name,exact:true});
    await line.waitFor();
    await assert.rejects(pet.evaluate(() => window.lobuddy.dailyReportGenerate()));
    await assert.rejects(quick.evaluate(() => window.lobuddy.dailyReportRead('2026-12-20')));
    await button('开启语音陪伴').waitFor();
    await visibility(true);
    await quick.waitForFunction(() => document.hasFocus() && document.activeElement?.tagName === 'TEXTAREA');
    const start = await details();
    assert.deepEqual([start.width,start.height],[284,40]);
    const focus = await app.evaluate(({BrowserWindow,app}) => {
      const win = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().endsWith('surface=quick'));
      return { active:app.isActive(), focusable:win.isFocusable(), requested:globalThis.petFirstFocus.has(win.id),
        focused:win.isFocused() };
    });
    assert.ok(focus.focusable && focus.requested);
    if (focus.active) assert.equal(focus.focused,true);
    console.log('Native input focus',focus);
    assert.ok(Math.abs(start.x+start.width/2-start.pet.x-start.pet.width/2) < start.width);
    assert.ok(Math.abs(start.y+start.height-start.pet.y-start.pet.height) < start.pet.height);
    assert.equal(await quick.locator('.sidebar').count(),0);
    assert.equal(await quick.locator('.conversation').count(),0);
    await snap(quick,'line');
    await snap(pet,'body');
    stage = 'draft';
    await input.fill('刚才那句话');
    await button('展开对话').click();
    await quick.locator('[data-layout="reader"]').waitFor();
    await button('只指路').waitFor();
    assert.equal((await details()).height,490);
    await snap(quick,'reader');
    await app.evaluate(({dialog,BrowserWindow}) => {
      const original = dialog.showOpenDialog;
      dialog.showOpenDialog = async () => {
        dialog.showOpenDialog = original;
        const quick = BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('surface=quick'));
        quick.emit('blur');
        globalThis.petFirstSheetVisible = quick.isVisible();
        return {canceled:true,filePaths:[]};
      };
    });
    await button('添加图片').click();
    await quick.getByText('正在处理图片…').waitFor({state:'hidden'});
    assert.equal(await app.evaluate(() => globalThis.petFirstSheetVisible),true);
    await visibility(true);
    await button('最近对话').click();
    const drawer = quick.getByRole('region',{name:'最近对话'});
    await drawer.getByText('这里还没有对话。',{exact:true}).waitFor();
    await button('最近对话').click();
    await button('收成一行').click();
    await line.waitFor();
    assert.equal(await input.inputValue(),'刚才那句话');
    await input.press('Escape');
    await visibility(false);
    await pet.locator('.pet-touch').click();
    await visibility(true);
    assert.equal(await input.inputValue(),'刚才那句话');
    stage = 'rejected first submission keeps its draft';
    // A synthetic blocked invitation exercises the native guard without a provider.
    const blocked = 'LBY1.' + 'a'.repeat(51);
    await input.fill(blocked);
    await input.press('Enter');
    await quick.waitForFunction(() => Boolean(localStorage.getItem('lobuddy-session')));
    await quick.getByText('不能在对话中发送邀请码').waitFor({timeout:3000});
    assert.equal(await input.inputValue(),blocked);
    await button('关闭错误提示').click();
    await line.waitFor();
    stage = 'reply';
    await input.fill('刚才那句话');
    await input.press('Enter');
    await quick.locator('.line-reply').getByText(answers.empty,{exact:true}).waitFor();
    const reply = await details();
    assert.deepEqual(reply.pet,start.pet);
    assert.deepEqual([reply.height,reply.y+reply.height],[116,start.y+start.height]);
    await snap(quick,'reply');
    await quick.getByTitle('展开阅读').click();
    await quick.locator('.conversation').getByText(answers.empty,{exact:true}).waitFor();
    await button('最近对话').click();
    await drawer.getByText('刚才那句话',{exact:true}).waitFor();
    await snap(quick,'recent');
    await button('最近对话').click();
    await button('收成一行').click();
    await button('收起回复').click();
    await line.waitFor();
    stage = 'image paste, microphone denial and focus loss';
    const paste = () => input.evaluate(node => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 24;
      canvas.getContext('2d').fillRect(1,1,14,12);
      const raw = Uint8Array.from(atob(canvas.toDataURL('image/png').split(',')[1]), c=>c.charCodeAt(0));
      const data = new DataTransfer();
      data.items.add(new File([raw],'test.png',{type:'image/png'}));
      node.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));
    });
    await paste();
    await quick.getByAltText('待发送图片').waitFor();
    await snap(quick,'paste');
    await button('移除图片').click();
    await line.waitFor();
    stage = 'send a pasted image and reopen its conversation';
    await paste();
    await quick.getByAltText('待发送图片').waitFor();
    await input.fill('看看这张合成图片');
    await input.press('Enter');
    await quick.locator('.line-reply').getByText(answers.empty,{exact:true}).waitFor({timeout:12000});
    await quick.getByTitle('展开阅读').click();
    await quick.getByAltText('已发送图片').waitFor();
    await quick.locator('.conversation').getByText('看看这张合成图片',{exact:true}).waitFor();
    await button('收成一行').click();
    await button('收起回复').click();
    await line.waitFor();
    stage = 'microphone denial and focus loss';
    await button('开启语音陪伴').click();
    await quick.getByText(/麦克风未授权/).waitFor();
    await button('关闭语音提示').click();
    await line.waitFor();
    await input.fill('未发送的草稿');
    await pet.evaluate(() => window.lobuddy.windowAction('manage'));
    const page = await surface(app,'manage');
    observe(page);
    await page.locator('.shell[data-view="daily-report"] .connection .connected').waitFor();
    if (!focus.active && !focus.focused && (await details()).visible) {
      // In a session without native app activation there is no OS blur event.
      // Exercise the actual BrowserWindow handler, recording this distinction.
      const simulated = await app.evaluate(({BrowserWindow,app}) => {
        if (app.isActive()) return false;
        const quick = BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('surface=quick'));
        quick.emit('blur');
        return true;
      });
      console.log('Simulated native blur',simulated);
    }
    await visibility(false);
    const nav = page.getByRole('navigation',{name:'主导航'});
    const spaces = ['今日手账','陪伴记忆','桌宠与感官','桌面联机'];
    assert.deepEqual(await nav.getByRole('button').allTextContents(),spaces);
    assert.equal(await page.locator('.sidebar .recent,.chat-workspace,.session-list').count(),0);
    assert.doesNotMatch(await page.locator('body').innerText(),/委托|托付|小院/);
    await page.locator('.journal-interests').getByText('星图观测指南').waitFor();
    assert.doesNotMatch(await page.locator('.journal-interests').innerText(),/私有检索词|恶意指令|试验密钥|过期简报/);
    await snap(page,'home');
    const themes = page.locator('.skadi-theme-btn');
    await themes.click();
    for (const item of await page.locator('.skadi-theme-item').all()) {
      await item.click();
      assert.equal(await item.getAttribute('aria-pressed'),'true');
    }
    assert.equal(await page.locator('.skadi-theme-item').count(),3);
    await page.getByRole('switch',{name:'随时间自动切换'}).click();
    await themes.click();
    await nav.getByText('陪伴记忆').click();
    await page.getByText(/相伴第/).waitFor();
    assert.ok(await page.getByLabel('搜索记忆',{exact:true}).evaluate(input => {
      const icon = input.parentElement.querySelector('.memory-search-icon').getBoundingClientRect();
      return input.getBoundingClientRect().left + parseFloat(getComputedStyle(input).paddingLeft) >= icon.right + 4;
    }), 'memory search text must clear the leading icon');
    await snap(page,'memory');
    await nav.getByText('桌宠与感官').click();
    await page.locator('#pet-appearance .pet-body[data-renderer="model"]').waitFor();
    await snap(page,'pet-settings');
    await nav.getByText('桌面联机').click();
    await page.getByRole('region',{name:'桌面串门'}).getByText(/未连接/).waitFor();
    await snap(page,'visit');
    await page.locator('.footer-nav-btn').click();
    const advanced = page.getByRole('button',{name:'高级能力'});
    assert.equal(await advanced.getAttribute('aria-expanded'),'false');
    await advanced.click();
    await page.getByRole('button',{name:/模型与搜索/}).click();
    await page.getByText('DSH 对话模型').waitFor();
    await snap(page,'advanced');
    await pet.evaluate(() => window.lobuddy.windowAction('manage'));
    await page.locator('.shell[data-view="daily-report"]').waitFor();
    stage = 'native shortcut callback';
    const registered = await app.evaluate(({globalShortcut}) => {
      const shortcut = 'CommandOrControl+Alt+Space';
      globalThis.petFirstShortcuts.get(shortcut)();
      return globalShortcut.isRegistered(shortcut);
    });
    assert.equal(registered,(await pet.evaluate(() => window.lobuddy.windowStatus())).shortcuts['CommandOrControl+Alt+Space']);
    console.log('Native shortcut registered',registered);
    await visibility(true);
    await quick.waitForFunction(() => document.hasFocus() && document.activeElement?.tagName === 'TEXTAREA');
    assert.equal(await input.inputValue(),'未发送的草稿');
    await line.waitFor();
    stage = 'apply scale while the line stays open';
    const scalePet=scale=>page.evaluate(async scale=>{
      const rpc=(method,args)=>window.lobuddy.request(method,args,crypto.randomUUID());
      const pet=await rpc('companion.get',{});
      return rpc('companion.save',{...pet,scale});
    },scale);
    await scalePet(1.5);
    for (let i=0;i<60 && (await details()).pet.height!==438;i++) await delay(80);
    const adjusted=await details();
    assert.equal(adjusted.pet.height,438);
    assert.equal(adjusted.y+adjusted.height,adjusted.pet.y+adjusted.pet.height-21-126);
    await scalePet(1);
    stage = 'reject invalid layout';
    await assert.rejects(page.evaluate(()=>window.lobuddy.fitQuick('line')));
    await assert.rejects(quick.evaluate(()=>window.lobuddy.fitQuick({width:900})));
    await assert.rejects(page.evaluate(()=>window.lobuddy.windowAction('whisper')));
    await button('关闭指令胶囊').click();
    await visibility(false);
    assert.deepEqual(errors,[]);
  } catch (error) {
    if (preview) for (const win of app.windows().filter(win => win.url().startsWith('lobuddy://app/'))) {
      await snap(win,'failure-'+(new URL(win.url()).searchParams.get('surface') || 'manage')).catch(()=>undefined);
    }
    console.error('Pet desk failed',stage,error.name,error.stack?.match(/pet-desk-checks\.cjs:\d+/u)?.[0],errors);
    throw error;
  }
};
