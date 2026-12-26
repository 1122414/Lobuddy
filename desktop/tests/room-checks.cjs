const assert=require('node:assert/strict');
const {join}=require('node:path');
const {setTimeout:delay}=require('node:timers/promises');
const sharp=require('sharp');

// The circle can be centred while the artwork inside drifts. Measure the
// red eyes in the default avatar, excluding the ribbon below the face.
async function checkBrandAvatar(page) {
  const avatar=page.locator('.brand-avatar');
  await avatar.locator('img').evaluate(image=>image.decode());
  const {data,info:{width,height}}=await sharp(await avatar.screenshot({scale:'device'}))
    .ensureAlpha().raw().toBuffer({resolveWithObject:true});
  let n=0,sumX=0,sumY=0;
  for(let y=Math.round(height*.3);y<height*.7;y++) for(let x=0;x<width;x++) {
    const i=4*(y*width+x),r=data[i];
    if(r>165 && data[i+1]<r*.77 && data[i+2]<r*.75) {
      sumX+=x+.5;
      sumY+=y+.5;
      n++;
    }
  }
  assert.ok(n>width*height*.005,'missing eyes in sidebar avatar');
  assert.ok(Math.abs(sumX/n/width-.5)<.04 && Math.abs(sumY/n/height-.5)<.04,
    `sidebar avatar off-centre at ${width} × ${height}`);
}

module.exports=async function checkRoom({app,page,surface,preview}) {
  const pet=await surface(app,'pet');
  const issues=[];
  for (const win of [pet,page]) {
    win.setDefaultTimeout(9000);
    win.on('pageerror',error=>issues.push(error.name));
    win.on('response',response=>{
      if(response.url().includes('/room/') && !response.ok()) issues.push(response.status());
    });
  }
  let stage='first open';
  const button=(name,win=page)=>win.getByRole('button',{name,exact:true});
  const read=(method,params={})=>page.evaluate(([method,params])=>window.lobuddy.request(method,params,crypto.randomUUID()),[method,params]);
  const snap=async(name,win=page)=>{
    await delay(260);
    if(preview) await win.screenshot({path:join(preview,name+'.png'),scale:'css',omitBackground:win===pet});
  };
  const bounds=async(scrolled=false)=>{
    const errors=await page.evaluate(atEnd=>{
      const fail=[];
      const check=(node,condition)=>{if (condition) fail.push(node.getAttribute('aria-label')||node.className);};
      for (const node of document.querySelectorAll('.sidebar,.shell main,.management-panel,.pet-studio,.room-controls,.unified-topbar,.state-preview-bar,.room-views,.room-section,.room-extra,.composer')){
        check(node,node.scrollWidth>node.clientWidth+1);
      }
      const items=atEnd ? '.state-preview-bar button,.save-appearance,.room-extra summary' :
        '.state-preview-bar button,.room-views button,.save-appearance';
      for(const node of document.querySelectorAll(items)) {
        const b=node.getBoundingClientRect();
        check(node,b.width<24 || b.height<24 || b.bottom>innerHeight || b.top<0 ||
          document.elementFromPoint(b.left+b.width/2,b.top+b.height/2)?.closest('button,summary')!==node);
      }
      return fail;
    },scrolled);
    assert.deepEqual(errors,[]);
  };
  try {
    const prefs=await read('config.ui.get');
    await button('桌宠与感官').click();
    await page.locator('.pet-studio [data-renderer="model"]').waitFor();
    await checkBrandAvatar(page);
    assert.deepEqual(await read('config.ui.get'),prefs);
    await bounds();
    await snap('room-paper');
    const size=page.getByRole('slider',{name:'桌宠大小'});
    const before=await read('companion.get');
    await size.press('ArrowRight');
    const edited=await size.inputValue();
    for (const [id,name] of [['golden','金羽 · 安生'],['mirror','倒影 · 幽镜'],['afterglow','晚霞 · 落晖'],['galaxy','星河 · 万象'],['snow','冬雪 · 孤途']]) {
      stage='view '+id;
      await button(name).click();
      await page.locator('html[data-atmosphere="'+id+'"] .pet-studio[aria-busy="false"]').waitFor();
      assert.equal((await read('config.ui.get')).atmosphere_id,id);
      assert.equal((await read('companion.get')).scale,before.scale);
      assert.equal(await size.inputValue(),edited);
      await bounds();
      await snap('room-'+id);
    }
    stage='scene brightness without saving size';
    const brightness=page.getByRole('slider',{name:'光晕强度'});
    for (const key of ['End','Home','End','ArrowLeft','ArrowLeft','ArrowLeft','ArrowLeft']) {
      await brightness.press(key);
    }
    await page.waitForFunction(()=>document.documentElement.style.getPropertyValue('--room-light')==='0.8');
    assert.equal((await read('config.ui.get')).intensity,0.8);
    assert.equal(await size.inputValue(),edited);
    stage='preview poses and levels';
    await size.press('ArrowLeft');
    await button('敲键盘').click();
    await page.getByRole('slider',{name:'键盘等级预览'}).press('End');
    await page.locator('.pet-studio .pet-kb-tier-4').waitFor();
    await snap('room-keyboard');
    assert.equal(await pet.locator('.pet-keyboard-prop').count(),0);
    const glass=page.locator('.appearance-preview');
    const rect=await glass.boundingBox();
    await page.mouse.move(rect.x+rect.width*.54,rect.y+rect.height*.67);
    await page.mouse.down(); await page.mouse.move(rect.x+rect.width*.635,rect.y+rect.height*.7,{steps:6});
    await page.mouse.up();
    await snap('room-keyboard-turn');
    await button('敲键盘').click();
    const angle=page.getByRole('slider',{name:'旋转桌宠'});
    assert.ok(Number(await angle.inputValue())>45);
    await glass.dblclick();
    assert.equal(await angle.inputValue(),'0');
    for (const label of ['fold','launch','read','drawing','writing','making','collecting']) {
      await button('预览小动作').click();
      await page.locator('.pet-studio [data-pastime="'+label+'"]').waitFor();
      if (label==='drawing') {await delay(980);await snap('room-drawing');}
    }
    await button('结束预览').click();
    assert.equal(await page.evaluate(()=>localStorage.getItem('lobuddy-pet-animation-v1')?.includes('drawing')??false),false);
    stage='smallest supported window';
    const win=await app.browserWindow(page);
    await win.evaluate(w=>w.setSize(900,620));
    await page.waitForFunction(()=>innerWidth===900 && innerHeight===620);
    await page.locator('.room').evaluate(node=>{node.scrollTop=0;});
    await delay(180);
    await bounds();
    await checkBrandAvatar(page);
    await snap('room-small');
    await button('放大预览').click();
    const gallery=page.getByRole('dialog',{name:'立体预览'});
    await gallery.locator('[data-renderer=model]').waitFor();
    await button('敲键盘').click();
    await button('键盘特写').click();
    await gallery.locator('[data-closeup=true]').waitFor();
    await snap('gallery-small');
    await button('收起预览').click();
    await gallery.waitFor({state:'detached'});
    await page.locator('.pet-studio [data-renderer=model]').waitFor();
    await button('敲键盘').click();
    assert.equal(await size.inputValue(),String(before.scale??1));
    await bounds();
    await page.locator('summary').filter({hasText:'头像与图标'}).click();
    await page.locator('summary').filter({hasText:'全局快捷键'}).click();
    await page.locator('.room').evaluate(node=>{node.scrollTop=node.scrollHeight;});
    await bounds(true);
    await snap('room-more');
    stage='visit controls, snow and return';
    await button('桌面联机').click();
    await page.locator('.visit-room').getByText(/未连接/).waitFor();
    await page.getByRole('button',{name:'邀请朋友'}).waitFor();
    await page.getByRole('button',{name:'加入',exact:true}).click();
    await page.getByRole('button',{name:'加入房间'}).waitFor();
    const home=await page.evaluate(()=>window.lobuddy.visit({op:'read'}));
    assert.equal(home.role,'home');
    assert.equal(home.invitationEnds,0);
    await page.getByRole('button',{name:'建房',exact:true}).click();
    await snap('room-visit');
    await button('陪伴记忆').click();
    await page.locator('.desk-corner [data-renderer=model]').waitFor();
    await bounds();
    await snap('room-memory-small');
    await win.evaluate(w=>w.setSize(1200,800));
    await page.reload();
    await page.locator('[data-atmosphere=snow] .daily-editorial-page').waitFor();
    await snap('room-journal');
    await button('桌宠与感官').click();
    await page.locator('.pet-studio [data-renderer=model]').waitFor();
    assert.equal(await size.inputValue(),String(before.scale??1));
    assert.equal((await read('config.ui.get')).intensity,0.8);
    await snap('room');
    assert.deepEqual(issues,[]);
  } catch(error) {
    console.error('Room test',stage,error.name,error.stack?.match(/room-checks\.cjs:\d+/u)?.[0],
      error.name==='AssertionError'?String(error.message).slice(0,230):'',issues);
    throw error;
  }
};
