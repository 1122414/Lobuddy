const assert = require('node:assert/strict');
const { join } = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');

module.exports = async function checkPastimes({app,page,preview,surface,restart}) {
  const errors=[];
  let pet=await surface(app,'pet');
  const watch=()=>{
    pet.setDefaultTimeout(25000);
    pet.on('pageerror',err=>errors.push(err.name));
    page.on('pageerror',err=>errors.push(err.name));
  };
  watch();
  const snap=async name=>{
    await delay(300);
    if(preview) await pet.screenshot({path:join(preview,name+'.png'),scale:'device',omitBackground:true});
  };
  const phase=async scene=>{
    await pet.waitForFunction(expected=>(document.querySelector('.pet-body')?.dataset.pastime || '')===expected,scene);
  };
  const cursor=()=>pet.evaluate(()=>Number(localStorage.getItem('lobuddy-pet-animation-v1')));
  const reset=async ms=>{
    await pet.evaluate(ms=>localStorage.setItem('lobuddy-pet-animation-v1',String(ms)),ms);
    await pet.reload();
    await pet.mouse.move(0,0);
    await pet.locator('[data-renderer="model"]').waitFor();
  };
  const visibility=async expected=>{
    for (let i=0;i<60;i++){
      const shown=await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()
        .find(win=>win.webContents.getURL().endsWith('surface=quick'))?.isVisible());
      if (shown===expected) return;
      await delay(50);
    }
    assert.fail('native visibility of the input did not change');
  };
  const send=message=>app.evaluate(({BrowserWindow},value)=>{
    const win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('surface=pet'));
    win.webContents.send('pet:typing',{isTyping:value,enabled:true,available:true,todayCount:2,kpm:35,
      intensity:value?'light':'idle',tier:0,pulseId:2,pressedKeys:[],keyDetailAccess:false});
  },message);
  let stage='let her start';
  try {
    await pet.mouse.move(0,0);
    if (process.argv.includes('--pet-character')) {
      stage='arm contact and withdrawal across four synthetic interests';
      await reset(104000);
      await phase('read');
      for (const [interest,manner] of [['drawing','craft'],['writing','quiet'],['making','test'],['collecting','explore'],[null,null]]) {
        await app.evaluate(({BrowserWindow},character)=>{
          const win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('surface=pet'));
          win.webContents.send('pet:stage',{paused:false,character});
        },interest?{interest,manner}:null);
        await phase(interest || 'read');
        await pet.locator('[data-renderer="model"]').waitFor();
        await delay(540);
        await snap(interest || 'book-again');
      }
      assert.equal(await pet.locator('[data-manner],[data-interest]').count(),0);
      assert.deepEqual(errors,[]);
      return;
    }
    await phase('fold');
    await snap('fold-first');
    stage='a key interrupts folding';
    await send(true);
    await pet.locator('.pet-keyboard-prop').waitFor();
    await phase('');
    const folded=await cursor();
    assert.ok(folded>=9000 && folded<27000);
    await delay(1550);
    assert.equal(await cursor(),folded);
    await send(false);
    await phase('fold');
    stage='chat pauses and restores the same fold';
    await pet.evaluate(()=>window.lobuddy.windowAction('whisper'));
    const quick=await surface(app,'quick');
    await quick.locator('.quick-line').waitFor();
    await visibility(true);
    stage='pause while quick is visible';
    await phase('');
    const before=await cursor();
    assert.ok(before>=folded && before<27000);
    stage='resume after hiding quick';
    await quick.evaluate(()=>window.lobuddy.windowAction('hide'));
    await visibility(false);
    await phase('fold');
    await delay(430);
    await send(true);
    await phase('');
    const saved=await cursor();
    assert.ok(saved>before && saved<27000);
    stage='restart with saved progress';
    ({app,page}=await restart());
    pet=await surface(app,'pet');
    watch();
    await pet.mouse.move(0,0);
    await phase('fold');
    assert.equal(await cursor(),saved);
    await snap('fold-resumed');
    stage='finish and launch';
    await phase('launch');
    await snap('launch');
    await phase('watch');
    await snap('boat');
    stage='reading in another part of the cycle';
    await send(true); await phase('');
    await reset(105000);
    await phase('read'); await snap('reading');
    await pet.emulateMedia({reducedMotion:'reduce'});
    await phase('');
    await pet.emulateMedia({reducedMotion:'no-preference'});
    await phase('read');
    stage='toggle';
    await page.getByRole('button',{name:'桌宠与感官',exact:true}).click();
    const choice=page.getByRole('checkbox',{name:'空闲时做自己的小事'});
    await choice.uncheck();
    await phase('');
    await delay(1400);
    assert.equal(await pet.locator('[data-pastime]').count(),0);
    await choice.check();
    await phase('read');
    assert.equal(await pet.locator('.pet-bubble').count(),0);
    assert.deepEqual(errors,[]);
  } catch(error) {
    console.error('Pastime check',stage,error.name,error.stack?.match(/pastime-checks\.cjs:\d+/u)?.[0],
      await pet.evaluate(()=>{
        let cue;
        window.lobuddy.onPetStage(value=>{cue=value});
        return {cue,hidden:document.hidden,roam:document.querySelector('.pet-touch')?.className,
          presence:document.querySelector('.pet-surface')?.dataset.mood, hover:!!document.querySelector('.pet-stage:hover'),
          bubble:!!document.querySelector('.pet-bubble'),scene:document.querySelector('.pet-body')?.dataset.pastime};
      }),errors);
    throw error;
  }
};
