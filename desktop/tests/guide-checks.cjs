const assert = require('node:assert/strict');
const { setTimeout:delay } = require('node:timers/promises');
const { writeFileSync,readFileSync } = require('node:fs');
const { join } = require('node:path');

module.exports = async function checkGuide({app,quick,snap,preview,dir,date}) {
  const errors=[];
  quick.on('pageerror',err=>errors.push(err.name));
  const box = quick.getByRole('textbox',{name:'消息',exact:true});
  const toggle = quick.getByRole('button',{name:'只指路',exact:true});
  const dialog = quick.getByRole('dialog');
  const approve = dialog.getByRole('button',{name:'允许本次'});
  const configure = patch=>app.evaluate((_,patch)=>{Object.assign(globalThis.lobuddyTestWindow,patch);},patch);
  const sleepUntil = async (fn,timeout=6000) => {
    const end=Date.now()+timeout;
    do {
      const value=await fn();
      if (value) return value;
      await delay(40);
    } while(Date.now()<end);
    throw Error('guide did not reach expected state');
  };
  const shown = () => app.evaluate(({BrowserWindow})=>{
    const overlay=BrowserWindow.getAllWindows().find(win=>win.getTitle()==='Lobuddy Guide' && win.isVisible());
    if (!overlay) return null;
    const style=decodeURIComponent(overlay.webContents.getURL()).match(/<body class="(brief|step|normal)">/u)?.[1];
    return {style,bounds:overlay.getBounds(),focused:overlay.isFocused(),focusable:overlay.isFocusable(),
      inputTransparent:overlay.testPassthrough,alwaysOnTop:overlay.isAlwaysOnTop()};
  });
  const capture = async name => {
    if (!preview) return;
    await delay(420);
    const bytes=await app.evaluate(async({BrowserWindow})=>{
      const win=BrowserWindow.getAllWindows().find(item=>item.getTitle()==='Lobuddy Guide' && item.isVisible());
      return (await win.webContents.capturePage()).toPNG().toString('base64');
    });
    writeFileSync(join(preview,'guide-'+name+'.png'),Buffer.from(bytes,'base64'));
  };
  let stage='arm';
  try {
    await toggle.click();
    assert.equal(await toggle.getAttribute('aria-pressed'),'true');
    assert.equal(await box.getAttribute('placeholder'),'控件名，如 设置 → 导出');
    await snap(quick,'guide-armed');
    await box.press('Escape');
    assert.equal(await toggle.getAttribute('aria-pressed'),'false');
    assert.ok(await quick.evaluate(()=>document.visibilityState==='visible'));
    const selfPid=await app.evaluate(()=>process.pid);
    stage='native foreground metadata';
    const native=await app.evaluate(()=>globalThis.lobuddyTestWindow.checkOwnApp());
    assert.ok(native.valid);
    console.log('PASS AppKit identity and PID check',native.own?'self':'other foreground rejected');
    const control = {id:3,role:'AXButton',title:'Export…',x:320,y:260,w:114,h:34,cx:377,cy:277,secure:false};
    await configure({controls:[control],pid:selfPid,app:'Lobuddy'});
    stage='decline';
    await box.fill('导出');
    await toggle.click();
    await box.press('Enter');
    await dialog.getByText(/只指路 · 导出/).waitFor();
    await snap(quick,'guide-approval');
    await dialog.getByRole('button',{name:'拒绝'}).click();
    await quick.getByText('已停止指路。',{exact:true}).waitFor();
    assert.equal(await shown(),null);
    stage='allow and wait for exterior';
    await box.fill('指给我看导出按钮');
    await box.press('Enter');
    await approve.click();
    const waiting = await sleepUntil(shown);
    assert.equal(waiting.bounds.width,208);
    await capture('switch');
    stage='overlay';
    await configure({pid:32123,app:'Code'});
    const mark=await sleepUntil(async()=>{ const result=await shown(); return result && result.bounds.width !== 208 ? result : null; });
    assert.ok(mark.inputTransparent && mark.alwaysOnTop && !mark.focused && !mark.focusable);
    assert.equal(mark.bounds.x,control.x-9);
    assert.ok(mark.bounds.y<control.y && mark.bounds.y+mark.bounds.height>control.y+control.h);
    await capture('marker');
    await quick.getByText('我把位置圈出来了。',{exact:true}).waitFor();
    await snap(quick,'guide-done');
    stage='abort';
    await configure({esc:true});
    await sleepUntil(async()=>!(await shown()));
    assert.equal(await app.evaluate(()=>globalThis.lobuddyTestWindow.actions),0);
    await configure({esc:false});
    stage='target moved';
    await toggle.click();
    await box.fill('导出'); await box.press('Enter');
    await approve.click();
    await sleepUntil(shown);
    await configure({controls:[{...control,x:530,cx:587}]});
    await sleepUntil(async()=>!(await shown()));
    assert.equal(await toggle.getAttribute('aria-pressed'),'false');
    stage='adaptive guide';
    const focus={app:'Codex',kind:'测试',subject:'语音'};
    const dayFile=n=>join(dir,date(n)+'.json');
    const read=n=>JSON.parse(readFileSync(dayFile(n),'utf8'));
    const source=read(1);
    await configure({app:'Codex',phase:'Ready',controls:[{...control,title:'Run tests'}]});
    for (const [last,style] of [['passed','brief'],['failed','step']]) {
      for (const n of [1,2,3]) writeFileSync(dayFile(n),JSON.stringify({...source,day:date(n),
        taskResults:[{...focus,last,hadFailure:last==='failed',guided:false}]}));
      await box.fill('只指路：运行测试'); await box.press('Enter');
      await approve.click();
      const current=await sleepUntil(shown);
      assert.equal(current.style,style);
      await capture(style);
      await configure({esc:true});
      await sleepUntil(async()=>!(await shown()));
      await configure({esc:false});
    }
    stage='observe a stable task after pointing';
    const after=await app.evaluate(()=>{
      const state=globalThis.lobuddyTestWindow;
      state.phase='Running tests';
      return state.reads;
    });
    await sleepUntil(()=>app.evaluate((_,after)=>globalThis.lobuddyTestWindow.reads>=after+3,after),11_000);
    await configure({phase:'All tests passed'});
    const result=await sleepUntil(()=>read(0).taskResults?.find(item=>item.app==='Codex'),11_000);
    assert.deepEqual(result,{...focus,last:'passed',hadFailure:false,guided:true});
    assert.doesNotMatch(JSON.stringify(read(0)),/voice\.ts|DO_NOT_FORWARD_TITLES|private-project-209/);
    assert.equal(await quick.evaluate(async()=>Object.hasOwn((await window.lobuddy.dailyJournalStatus()).today,'taskResults')),false);
    console.log('PASS task history: quiet and extended guides, gated labels on disk, no raw controls');
    assert.deepEqual(errors,[]);
    console.log('PASS guide: declined, local-only, no focus or mouse capture, Esc, moved control',mark.bounds);
  } catch (error) {
    console.error('Guide failed',stage,error.name,error.stack?.match(/guide-checks\.cjs:\d+/u)?.[0]);
    throw error;
  }
};
