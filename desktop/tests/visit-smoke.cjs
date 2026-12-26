// Two real Electron applications, two profiles, two databases. Exercise
// identical user paths over loopback TCP and a local WebSocket relay.
const {_electron:electron}=require('playwright');
const assert=require('node:assert/strict');
const {mkdtempSync,mkdirSync,rmSync,writeFileSync,readFileSync,readdirSync}=require('node:fs');
const {tmpdir}=require('node:os');
const {join}=require('node:path');
const {setTimeout:delay}=require('node:timers/promises');
const {offlineOptions,isolatedDesktopArgs,surface,openHouse}=require('./isolated-desktop.cjs');
const {renderStats}=require('./pet-gl.cjs');
const {mockRelay}=require('./visit-relay.cjs');
const {DesktopVisit}=require('../dist-electron/desktop/electron/desktop-visit');
const preview=process.env.LOBUDDY_JOURNAL_PREVIEW_DIR;
const errors=[],apps=[];
let stage='launch';

async function until(check,timeout=8000) {
  const end=Date.now()+timeout;
  while (Date.now()<end) {if (await check()) return;await delay(65);}
  throw Error('Timed out waiting for '+stage);
}
const snap=async(page,name)=>{
  if (preview) await page.screenshot({path:join(preview,name+'.png'),omitBackground:true,
    scale:page.url().endsWith('surface=pet')?'device':'css'});
};
const button=(page,name)=>page.getByRole('button',{name,exact:true});
const click=(page,name)=>button(page,name).click();
const command=(page,cmd)=>page.evaluate(cmd=>window.lobuddy.visit(cmd),cmd);
const read=page=>command(page,{op:'read'});
const history=page=>page.evaluate(()=>window.lobuddy.visitHistory({op:'read'}));
function observe(page) {
  page.setDefaultTimeout(7500);
  page.on('pageerror',e=>errors.push(e.name));
  page.on('console',entry=>{if(entry.type()==='error') errors.push('console-error');});
}

async function launch(root,relay,side) {
  mkdirSync(join(root,'workspace'),{recursive:true});
  const options=await offlineOptions(root);
  const {createStorageService}=await import('../../packages/service/dist/storage-service.js');
  const {Preferences}=await import('../../packages/service/dist/storage/preferences.js');
  const data=join(root,'data');
  const storage=createStorageService({data,workspace:join(root,'workspace'),logs:join(root,'logs'),create:true,environment:{}});
  try {
    const settings=new Preferences(storage.store);
    settings.set('companion_profile',JSON.stringify({completed:true}));
    settings.set('companion_policy',JSON.stringify({enabled:false}));
    settings.set('desktop_companion',JSON.stringify({roam_enabled:false,media_rhythm:false,
      sprite:side?'skadi':'skadi-v2',dock_mode:'free',scale:1}));
    settings.set('learning_policy',JSON.stringify({enabled:true,idle_seconds:3600}));
  } finally {storage.close();}
  if (!side) writeFileSync(join(data,'window-state.json'),JSON.stringify({x:40,y:120}));
  writeFileSync(join(data,'presence-config.json'),JSON.stringify({config:{proactiveCareEnabled:false,clipboardAssistEnabled:false}}));
  options.args=[...isolatedDesktopArgs(root,join(root,'app/desktop'),require.resolve('./visit-fixture.cjs')),'--use-mock-keychain'];
  Object.assign(options.env,{VISIT_LOOPBACK_PORT:String(relay.port),LOBUDDY_DISABLE_ROAM:'1',
    LOBUDDY_VISIT_RELAY:'wss://relay.example'});
  const app=await electron.launch(options);
  apps.push(app);
  app.process().stderr.on('data',bytes=>{
    const type=/Business task failed: ([A-Za-z_:-]+)/.exec(String(bytes));
    if (type) errors.push(type[1]);
  });
  const pet=await surface(app,'pet');
  observe(pet);
  await pet.locator('[data-renderer=model]').waitFor();
  await pet.emulateMedia({reducedMotion:'no-preference'});
  assert.equal(app.windows().length,1);
  const native=()=>app.evaluate(({BrowserWindow,systemPreferences})=>{
    const win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('surface=pet'));
    const {focus,widths}=globalThis.visitFixture;
    return {focus:focus.filter(id=>id===win.id).length,focusable:win.isFocusable(),bounds:win.getBounds(),widths,
      reduced:systemPreferences.getAnimationSettings().prefersReducedMotion};
  });
  stage='house '+side;
  const house=await openHouse(app).catch(async error=>{
    await snap(await surface(app,'manage'),'failed-start');
    throw error;
  });
  observe(house);
  const nav=house.getByRole('navigation',{name:'主导航'});
  const navigate=name=>nav.getByText(name,{exact:true}).click();
  await navigate('桌面联机');
  await house.locator('.visit-entrance').waitFor();
  const {role,invitationEnds,relayReady}=await read(house);
  assert.equal(role,'home');
  assert.equal(invitationEnds,0);
  assert.equal(relayReady,true);
  assert.equal(await house.locator('canvas.pet-model').count(),0);
  assert.deepEqual((await history(house)).days,[]);
  const initial=(await native()).bounds;
  await pet.evaluate(()=>{
    window.startingGL=document.querySelector('canvas.pet-model').getContext('webgl2');
    window.received=[];
    window.lobuddy.onVisitGesture(e=>window.received.push(e));
  });
  const keys=(tier,id=0)=>app.evaluate((_,[tier,id])=>globalThis.visitFixture.typing(tier,id),[tier,id]);
  const power=name=>app.evaluate(({powerMonitor},name)=>{powerMonitor.emit(name);},name);
  const ticket=()=>app.evaluate(()=>globalThis.visitFixture.ticket);
  return {app,pet,house,navigate,native,initial,keys,power,ticket};
}

async function checkStage(user,count=1) {
  const {pet,native,initial}=user;
  const expected=initial.width+count*184;
  await until(async()=>(await native()).bounds.width===expected);
  const final=await native();
  assert.equal(final.focus,0);
  assert.equal(final.focusable,false);
  if (count && !final.reduced) assert.ok(final.widths.some(w=>w>initial.width && w<expected));
  if (!count) assert.deepEqual(final.bounds,initial);
  const info=await pet.evaluate(()=>{
    const surfaces=[...document.querySelectorAll('canvas.pet-model')];
    const rect=selector=>document.querySelector(selector)?.getBoundingClientRect();
    const owner=rect('.pet-touch'),guest=rect('.visit-touch');
    const hit=x=>document.elementFromPoint(x,owner.y+owner.height/2)?.closest('[data-pet-hit]')?.className ?? '';
    return {count:surfaces.length,gl:surfaces[0]?.getContext('webgl2')===window.startingGL &&
      !window.startingGL.isContextLost(),owner:hit(owner.x+owner.width/2),
      guest:guest && hit(guest.x+guest.width/2),gap:guest && hit((owner.x+guest.x+owner.width)/2)};
  });
  assert.equal(info.count,1);
  assert.ok(info.gl);
  assert.equal(info.owner,'pet-touch');
  if (count) {assert.equal(info.guest,'visit-touch');assert.equal(info.gap,'');}
  else assert.equal(info.guest,undefined);
}

async function connect(a,b,mode) {
  stage=mode+' host';
  const transport=mode==='relay'?'异地中继':'本机';
  await click(a.house,transport);
  await a.house.getByLabel('昵称',{exact:true}).fill('暖灯');
  const consent=a.house.getByRole('checkbox',{name:/本机记下/});
  await consent.check();
  assert.equal(await a.house.getByLabel('自动离开',{exact:true}).inputValue(),'120');
  await click(a.house,'邀请朋友');
  await button(a.house,'复制邀请码').waitFor();
  if (mode==='relay') {
    const room=(await read(a.house)).room;
    assert.match(room,/^\d{6}$/);
    assert.equal(await a.house.locator('.visit-invitation strong').innerText(),room);
  }
  await click(a.house,'复制邀请码');
  await button(a.house,'已复制').waitFor();
  const code=await a.ticket();
  assert.ok(typeof code==='string' && code.startsWith('LBV1.'));
  assert.ok(!JSON.stringify(await read(a.house)).includes(code));
  stage=mode+' join';
  await click(b.house,'加入');
  await click(b.house,transport);
  await b.house.getByLabel('昵称',{exact:true}).fill('莓果');
  await click(b.house,'经典');
  const invite=b.house.getByLabel('邀请码',{exact:true});
  assert.equal(await invite.getAttribute('type'),'password');
  await invite.fill(code);
  await click(b.house,'加入房间');
  await Promise.all([a,b].map(async u=>{
    await u.pet.locator('.visit-seat').waitFor();
    await checkStage(u);
    const s=await read(u.house);
    assert.equal(s.members.length,1);
    assert.equal(s.members[0].nickname,u===a?'莓果':'暖灯');
    assert.equal(s.members[0].preset,u===a?'classic':'tide');
    assert.equal(s.invitationEnds,0);
    assert.equal(s.room,'');
    await assert.rejects(command(u.house,{op:'copy'}));
  }));
  await until(async()=>(await history(a.house)).days.length===1);
  assert.deepEqual((await history(b.house)).days,[]);
  assert.equal((await history(a.house)).days[0].nickname,'莓果');
  return code;
}

async function motion(a,b,mode) {
  stage=mode+' anonymous typing';
  await Promise.all([a.keys(4,398163),b.keys(2,762453)]);
  await Promise.all([a,b].map(async u=>{
    const tier=u===a?2:4;
    await u.pet.locator('.visit-seat[data-activity=typing][data-tier="'+tier+'"]').waitFor();
    const m=(await read(u.house)).members[0];
    assert.deepEqual(Object.keys(m).sort(),['activity','keyPulse','nickname','preset','seatId','typingTier']);
    assert.equal(m.keyPulse,true);
    assert.equal(m.typingTier,tier);
  }));
  await Promise.all([a.keys(4,398164),b.keys(2,762454)]);
  await until(async()=>!(await read(a.house)).members[0].keyPulse && !(await read(b.house)).members[0].keyPulse);
  await delay(580);
  await snap(a.pet,'visitors-'+mode);
  await snap(a.house,'connected-'+mode);
  const stats=await Promise.all([a,b].map(u=>renderStats(u.pet,1200,true,2)));
  console.log(mode,'two keyboards',stats.map(s=>({fps:s.fps,calls:s.maxCalls,triangles:s.maxTriangles,ink:s.ink.perSeat})));
  await Promise.all([a.keys(0),b.keys(0)]);
  await until(async()=>(await read(a.house)).members[0].activity!=='typing' &&
    (await read(b.house)).members[0].activity!=='typing');
  await delay(620);
}

async function openRing(u,kind) {
  await u.pet.locator('.visit-touch').click();
  await u.pet.locator('.visit-ring').waitFor();
  assert.equal(await u.pet.locator('.visit-ring button').count(),4);
  if (kind==='戳一戳') {
    // The wide canvas ignores clicks, so Playwright could click through
    // an opaque model even when it painted over the action icons.
    const above=await u.pet.locator('.visit-ring').evaluate(async ring=>{
      await Promise.all(ring.getAnimations({subtree:true}).map(a=>a.finished));
      const canvas=document.querySelector('.pet-model');
      const previous=canvas.style.pointerEvents;
      canvas.style.pointerEvents='auto';
      try {
        return Array.from(ring.querySelectorAll('button'),button=>{
          const {x,y,width,height}=button.getBoundingClientRect();
          return document.elementFromPoint(x+width/2,y+height/2)?.closest('button')===button;
        });
      } finally {canvas.style.pointerEvents=previous;}
    });
    await snap(u.pet,(await read(u.house)).seatId?'interaction-ring-left':'interaction-ring');
    assert.deepEqual(above,[true,true,true,true]);
  }
  await click(u.pet,kind);
}
async function gestures(a,b,mode) {
  for (const [kind,label] of [['poke','戳一戳'],['paper_plane','扔纸飞机'],['offer_coffee','递咖啡']]) {
    stage=mode+' '+kind;
    await Promise.all([a,b].map(u=>openRing(u,label)));
    await Promise.all([a,b].map(async u=>{
      const me=(await read(u.house)).seatId;
      await u.pet.waitForFunction(([me,kind])=>window.received.some(e=>e.to===me && e.gesture.kind===kind),[me,kind]);
      await u.pet.locator('.visit-seat[data-effect="'+kind+'"]').waitFor();
      assert.equal(await u.pet.locator('.pet-quick-strip:visible').count(),0);
    }));
    await delay(kind==='paper_plane'?550:360);
    await snap(a.pet,kind+'-'+mode);
    await delay(970);
  }
  stage=mode+' short note';
  await a.navigate('桌宠与感官');
  await a.house.locator('.pet-studio .pet-sprite').waitFor();
  assert.equal(await a.house.locator('.pet-model').count(),0);
  await a.navigate('今日手账');
  for (const u of [a,b]) {
    await openRing(u,'飘短气泡');
    const field=u.house.getByLabel('短气泡',{exact:true});
    await field.waitFor();
    await until(()=>field.evaluate(e=>document.activeElement===e));
    if (u===a) {
      await field.fill('这是测试口令');
      await click(u.house,'发送气泡');
      await u.house.getByRole('alert').filter({hasText:'敏感信息'}).waitFor();
      assert.equal(await b.pet.locator('.visit-note').count(),0);
    }
    await field.fill(u===a?'今天的海风真好，一起来看月亮吧🌙多出的字':'窗外下雪了');
    await click(u.house,'发送气泡');
    await until(()=>field.evaluate(e=>e.value===''));
    const to=(await read(u.house)).members[0].seatId;
    await assert.rejects(command(u.house,{op:'send',to,gesture:{kind:'short_note',text:'再发一条'}}));
  }
  const started=Date.now();
  const note=b.pet.locator('.visit-note');
  await until(async()=>await note.count()===2 && await a.pet.locator('.visit-note').count()===2);
  const received=await b.pet.evaluate(()=>window.received.filter(e=>e.gesture.kind==='short_note' && e.from===0));
  assert.equal(received.length,1);
  assert.equal([...received[0].gesture.text].length,15);
  assert.equal(received[0].gesture.text,[...'今天的海风真好，一起来看月亮吧🌙多出的字'].slice(0,15).join(''));
  await snap(a.pet,'bubble-'+mode);
  await delay(4800);
  assert.equal(await note.count(),2);
  await until(async()=>await note.count()===0 && await a.pet.locator('.visit-note').count()===0,2300);
  assert.ok(Date.now()-started<6800);
  for (const u of [a,b]) {
    const events=await u.pet.evaluate(()=>window.received.splice(0));
    const me=(await read(u.house)).seatId;
    for (const fromHere of [true,false]) assert.deepEqual(events.filter(e=>(e.from===me)===fromHere)
      .map(e=>e.gesture.kind).sort(),['offer_coffee','paper_plane','poke','short_note']);
    assert.equal((await u.native()).focus,0);
  }
}

async function controls(a,b,mode) {
  stage=mode+' mute, stealth and return';
  await click(a.house,'静音互动');
  await until(async()=>(await read(a.house)).muted);
  await openRing(b,'戳一戳');
  await delay(280);
  assert.equal(await a.pet.evaluate(()=>window.received.length),0);
  await click(a.house,'恢复互动');
  await click(b.house,'隐身暂停');
  await Promise.all([a,b].map(u=>checkStage(u,0)));
  assert.ok((await read(a.house)).connected);
  await click(b.house,'恢复展示');
  await Promise.all([a,b].map(u=>checkStage(u)));
  stage=mode+' owner hit and capsule';
  await a.pet.locator('.pet-touch').click();
  const quick=await surface(a.app,'quick');
  observe(quick);
  await quick.locator('[data-layout=line]').waitFor();
  const capsule=await a.app.browserWindow(quick);
  const line=await capsule.evaluate(w=>w.getBounds());
  const guest=await a.pet.locator('.visit-touch').boundingBox();
  const panel=(await a.native()).bounds;
  const x=panel.x+guest.x,y=panel.y+guest.y;
  assert.ok(line.x+line.width<=x || line.x>=x+guest.width || line.y+line.height<=y || line.y>=y+guest.height);
  await assert.rejects(read(quick));
  await assert.rejects(history(quick));
  await quick.evaluate(()=>window.lobuddy.windowAction('hide'));
  await a.pet.mouse.move(2,2);
}

// The two native panels also see two extra anonymous protocol clients.
async function fullRoom(a,b) {
  stage='four seats';
  const extras=[];
  try {
    for (const nickname of ['落雪','远山']) {
      const guest=new DesktopVisit({observe:()=>({activity:'typing',typingTier:3,keyPulse:true}),
        changed(){},copy:assert.fail,gesture(){},remember:assert.fail});
      extras.push(guest);
      await click(a.house,'再邀请一位朋友');
      await click(a.house,'复制邀请码');
      await button(a.house,'已复制').waitFor();
      await guest.command({op:'join',code:await a.ticket(),mode:'device',nickname,preset:'tide'});
      await Promise.all([a,b].map(u=>checkStage(u,1+extras.length)));
      await delay(870);
    }
    assert.equal((await read(a.house)).canInvite,false);
    await assert.rejects(command(a.house,{op:'invite'}));
    await a.keys(4,589313);
    await b.keys(2,359124);
    await until(async()=>(await a.pet.locator('.visit-seat[data-activity=typing]').count())===3);
    await delay(530);
    await snap(a.pet,'four-seats');
    const stats=await renderStats(a.pet,1250,true,4);
    assert.ok(stats.fps<=18);
    console.log('Full room',stats.fps,'fps',stats.maxCalls,'draws',stats.maxTriangles,'triangles');
    const to=(await read(b.house)).seatId;
    await Promise.all(extras.map((u,i)=>u.command({op:'send',to,gesture:{kind:'short_note',text:i?'你好呀':'好久不见'}})));
    await until(async()=>await b.pet.locator('.visit-note').count()===2);
    assert.equal(await a.pet.locator('.visit-note').count(),0);
    await a.keys(0);
    await b.keys(0);
    for (const count of [2,1]) {
      extras.pop().stop();
      await Promise.all([a,b].map(u=>checkStage(u,count)));
    }
    await until(async()=>await b.pet.locator('.visit-note').count()===0);
    await until(async()=>(await history(a.house)).days.length===3);
    const list=a.house.locator('.visit-history');
    await list.locator('summary').click();
    for (const nickname of ['远山','落雪']) await list.getByTitle('遗忘与'+nickname+'的所有印记').click();
    await list.locator('summary').click();
    assert.deepEqual((await history(a.house)).days.map(d=>d.nickname),['莓果']);
  } finally {for (const u of extras) u.stop();}
}

async function closeRoom(a,b) {
  await Promise.all([a,b].map(async u=>{
    await u.house.locator('.visit-entrance').waitFor();
    await checkStage(u,0);
    assert.equal((await read(u.house)).role,'home');
    assert.equal(await u.pet.locator('.visit-note,.visit-ring').count(),0);
    await u.pet.evaluate(()=>{window.received=[];});
  }));
}

(async()=>{
  const root=mkdtempSync(join(tmpdir(),'lobuddy-visit-'));
  let relay,a,b;
  try {
    relay=await mockRelay();
    a=await launch(join(root,'a'),relay,0);
    b=await launch(join(root,'b'),relay,1);
    const tickets=[];
    stage='owner partitions';
    await snap(a.house,'visit-home');
    await assert.rejects(command(a.pet,{op:'host',mode:'device',nickname:'假名',preset:'classic'}));
    await assert.rejects(history(a.pet));
    await assert.rejects(a.house.evaluate(()=>window.lobuddy.visitHistory({op:'keep',nickname:'假名'})));
    await assert.rejects(a.house.evaluate(()=>window.lobuddy.request('visit.history',{op:'read'},crypto.randomUUID())));
    for (const mode of ['device','relay']) {
      const code=await connect(a,b,mode);
      tickets.push(code);
      await motion(a,b,mode);
      await gestures(a,b,mode);
      if (mode==='device') await fullRoom(a,b);
      await controls(a,b,mode);
      stage=mode+' lock or suspend';
      const user=mode==='device'?a:b;
      await user.power(mode==='device'?'lock-screen':'suspend');
      await closeRoom(a,b);
      assert.equal((await read(user.house)).notice,'locked');
      await assert.rejects(command(user.house,{op:'host',mode,nickname:'假名',preset:'tide'}));
      await user.power(mode==='device'?'unlock-screen':'resume');
      assert.equal((await read(user.house)).role,'home');
      if (mode==='relay') {
        await until(()=>relay.rooms.size===0);
        assert.ok(relay.frames.length>15);
        const bytes=Buffer.concat(relay.frames);
        for (const plaintext of [...tickets,'莓果','暖灯','窗外下雪了','海风真好','paper_plane','typingTier','keyPulse','398163'])
          assert.ok(!bytes.includes(plaintext),'Relay saw participant data');
      }
      console.log('PASS',mode,'both directions, four actions, six-second expiry, mute, stealth and exact restoration');
    }
    stage='forget';
    assert.equal((await history(a.house)).days.length,1);
    await a.house.locator('.visit-history summary').click();
    await click(a.house,'遗忘此人');
    await a.house.locator('.visit-history').waitFor({state:'detached'});
    assert.deepEqual((await history(a.house)).days,[]);
    assert.deepEqual(errors,[]);
    await Promise.all(apps.splice(0).map(app=>app.close()));
    for (const side of ['a','b']) {
      const data=join(root,side,'data');
      for (const item of readdirSync(data,{recursive:true,withFileTypes:true})) {
        if (!item.isFile()) continue;
        const bytes=readFileSync(join(item.parentPath,item.name));
        for (const value of [...tickets,'窗外下雪了','海风真好']) assert.ok(!bytes.includes(value),'Stored visit content');
      }
    }
    console.log('PASS two independent Electron profiles, encrypted Relay, IPC ownership, GL continuity and local-only history');
  } catch (e) {
    for(const [name,u] of [['a',a],['b',b]]) if (u) {
      await snap(u.pet,'failed-pet-'+name).catch(()=>{});
      await snap(u.house,'failed-room-'+name).catch(()=>{});
    }
    console.error('Failed at',stage,e.name,String(e.message).replace(/LBV1\.[\w.-]+/g,'[redacted]').slice(0,360),
      e.stack?.match(/visit-smoke\.cjs:\d+/)?.[0],errors.slice(0,4));
    process.exitCode=1;
  } finally {
    await Promise.allSettled(apps.map(app=>app.close()));
    await relay?.close();
    rmSync(root,{recursive:true,force:true});
  }
})();
