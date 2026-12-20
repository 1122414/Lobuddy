const assert = require('node:assert/strict');
const { setTimeout: delay } = require('node:timers/promises');
const { join } = require('node:path');

module.exports = async function checkPetDesk({app,page,preview,surface,answers}) {
  const pet = await surface(app,'pet');
  const errors = [];
  const snap = async (win,name) => {
    if (preview) await win.screenshot({path:join(preview,name+'.png'),omitBackground:true,scale:'css'});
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
    for (const win of [page,pet]) win.on('pageerror',err=>errors.push(err.name));
    await pet.waitForFunction(()=>document.querySelector('.pet-label')?.textContent === '安静');
    await snap(pet,'idle');
    await pet.locator('.pet-touch').click();
    const quick = await surface(app,'quick');
    quick.on('pageerror',err=>errors.push(err.name));
    const line = quick.locator('[data-layout="line"]');
    const input = quick.getByRole('textbox',{name:'消息',exact:true});
    const button = name => quick.getByRole('button',{name,exact:true});
    await line.waitFor();
    await button('开启语音陪伴').waitFor();
    const start = await details();
    assert.deepEqual([start.width,start.height,start.focused],[284,40,false]);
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
    await quick.getByRole('tab',{name:'简报'}).click();
    await quick.getByRole('tab',{name:'对话'}).click();
    await button('收成一行').click();
    await line.waitFor();
    assert.equal(await input.inputValue(),'刚才那句话');
    await input.press('Escape');
    await visibility(false);
    await pet.locator('.pet-touch').click();
    await visibility(true);
    assert.equal(await input.inputValue(),'刚才那句话');
    stage = 'reply';
    await input.press('Enter');
    await quick.locator('.line-reply').getByText(answers.empty,{exact:true}).waitFor();
    const reply = await details();
    assert.deepEqual(reply.pet,start.pet);
    assert.deepEqual([reply.height,reply.y+reply.height],[116,start.y+start.height]);
    await snap(quick,'reply');
    await quick.getByTitle('展开阅读').click();
    await quick.locator('.conversation').getByText(answers.empty,{exact:true}).waitFor();
    await button('收成一行').click();
    await button('收起回复').click();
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
    await button('关闭快速聊天').click();
    await visibility(false);
    assert.deepEqual(errors,[]);
  } catch (error) {
    console.error('Pet desk failed',stage,error.name,error.stack?.match(/pet-desk-checks\.cjs:\d+/u)?.[0],errors);
    throw error;
  }
};
