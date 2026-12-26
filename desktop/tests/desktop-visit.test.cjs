const {test}=require('node:test');
const assert=require('node:assert/strict');
const {setTimeout:delay}=require('node:timers/promises');
const base='../dist-electron/desktop/electron/';
const {GuestFrameSchema,HostFrameSchema,VisitCommandSchema,MotionSchema,VisitViewSchema}=require('../dist-electron/shared/desktop-visit');
const {DesktopVisit}=require(base+'desktop-visit');
const {relayOrigin,relayTarget}=require(base+'visit-relay');
const {isSensitiveClipboardText}=require(base+'companion-presence');
const {join}=require(base+'courtyard-link');
const {mockRelay}=require('./visit-relay.cjs');

const idle={activity:'idle',typingTier:0,keyPulse:false};
const profile={nickname:'暖灯',preset:'tide'};
const member={seatId:0,...profile,...idle};
const motion={activity:'typing',typingTier:4,keyPulse:true};
const note=text=>({op:'send',to:0,gesture:{kind:'short_note',text}});
const valid=(schema,value)=>schema.safeParse(value).success;
const until=async predicate=>{
  for(let i=0;i<150;i++) {if(predicate()) return;await delay(20);}
  throw Error('visit condition timed out');
};
function resident(t,relay) {
  const trace={events:[],days:[],motion:idle};
  const visit=new DesktopVisit({
    relay:'wss://relay.example',dial:relay?.dial,
    copy:value=>trace.code=value,
    gesture:e=>trace.events.push(e),observe:()=>trace.motion,
    changed:s=>{assert.ok(valid(VisitViewSchema,s));assert.ok(!JSON.stringify(s).includes('LBV1.'));},
    remember:async nickname=>{trace.days.push(nickname);},
  });
  t.after(()=>visit.stop());
  return {command:input=>visit.command(input),get view(){return visit.view;},trace,visit};
}

test('visit frames have a finite vocabulary, anonymous pulses, one author and no ambient desktop fields',()=>{
  const validMotion={op:'motion',...motion};
  assert.ok(valid(GuestFrameSchema,validMotion));
  const roster={op:'roster',seatId:2,members:[member]};
  assert.ok(valid(HostFrameSchema,roster));
  for (const field of ['app','title','lastKey','key','pressedKeys','kpm','windowName','history','chat','memory',
    'image','url','deviceId','raw','clipboard','seatId','pulseId','project','model','__proto__']) {
    assert.ok(!valid(GuestFrameSchema,{...validMotion,[field]:'private'}));
    assert.ok(!valid(HostFrameSchema,{...roster,members:[{...member,[field]:'private'}]}));
  }
  for(const frame of [{...motion,activity:'thinking'},{...motion,activity:'idle'},{...motion,typingTier:5},
    {...motion,keyPulse:1},{...motion,typingTier:2.3},{...idle,typingTier:1}]) assert.ok(!valid(MotionSchema,frame));
  for(const bad of [{...roster,seatId:0},{...roster,members:[member,member]},{...roster,members:[{...member,seatId:2}]},
    {...roster,members:[{...member,preset:'custom'}]}, {...roster,members:[{...member,nickname:'海'.repeat(17)}]}])
    assert.ok(!valid(HostFrameSchema,bad));
  for(const frame of [roster,{...note('晚安'),from:2},{...note('晚安'),gesture:{kind:'poke',text:'x'}},
    {op:'exec'}, {op:'send',to:0,gesture:{kind:'file'}},{op:'hello',...profile,seatId:1}])
    assert.ok(!valid(GuestFrameSchema,frame));
  for(const cmd of [{op:'host',...profile,mode:'relay',endpoint:'ws://127.0.0.1'},
    {op:'host',...profile,mode:'lan',minutes:999},{op:'send',to:1,gesture:{kind:'poke',from:2}},validMotion])
    assert.ok(!valid(VisitCommandSchema,cmd));
});

test('notes truncate locally by Unicode code point, reject sensitive drafts before truncation and reject oversized wire data',()=>{
  assert.ok(valid(GuestFrameSchema,note('喝点热茶吧☕️')));
  assert.ok(!valid(GuestFrameSchema,note('s️k-abc')));
  const draft='晚安'+'🌙'.repeat(17);
  const parsed=VisitCommandSchema.parse(note(draft));
  assert.equal([...parsed.gesture.text].length,15);
  assert.ok(valid(GuestFrameSchema,parsed));
  assert.ok(!valid(GuestFrameSchema,note(draft)));
  for(const text of [' ','a\0b','密 码','私钥','验证码','123456','api_key', 's k-123','ｓｋ－abc','g h p_test',
    'Bearer 1234','请访问a.co','a@b','LBV1.hello','\u202eX','你\u200b好','Token','去死','<b>','晚安'.repeat(12)+'密码']) {
    assert.ok(!valid(VisitCommandSchema,note(text)));
    assert.ok(!valid(GuestFrameSchema,note(text)));
    assert.ok(!valid(GuestFrameSchema,{op:'hello',nickname:text,preset:'classic'}));
  }
  assert.ok(!valid(VisitCommandSchema,{op:'join',mode:'relay',...profile,code:'123456'}));
});

test('public relay endpoint is local configuration only, resolves all answers once and pins the selected peer',async()=>{
  for(const url of ['http://relay.test','ws://relay.test','wss://127.0.0.1','wss://u:p@relay.test','wss://localhost',
    'wss://x.local','wss://relay.test:444','wss://relay.test/public','wss://relay.test/?s=x','wss://[::1]','wss://2130706433'])
    assert.equal(relayOrigin(url),undefined);
  const config='wss://relay.example:443/';
  const good={family:4,address:'1.1.1.1'};
  for (const address of ['127.0.0.1','10.0.0.1','169.254.169.254','::1','::ffff:127.0.0.1','fc00::1'])
    await assert.rejects(relayTarget(config,async()=>[good,{family:address.includes(':')?6:4,address}]));
  let reads=0;
  const target=await relayTarget(config,async()=>{reads++;return [good];});
  target.lookup('relay.example',{},(err,address)=>{assert.equal(err,null);assert.equal(address,good.address);});
  target.lookup('relay.example',{all:true},(err,items)=>{assert.equal(err,null);assert.deepEqual(items,[good]);});
  target.lookup('other.example',{},error=>assert.ok(error));
  assert.equal(reads,1);
});

test('worker admits a single pair and forwards bounded binary records with a per-socket deadline and rate limit',async()=>{
  const {route,initial,admit,paired,forward}=await import('../../relay/room.mjs');
  assert.equal(route('https://relay.test/visit/123456/guest?credential=ignored'),null);
  assert.equal(route('https://relay.test/visit/1234567/host'),null);
  assert.ok(admit('host',[],0));
  assert.ok(!admit('guest',[],0));
  let state=initial(0),closed=0,sent=0;
  const host={readyState:1,serializeAttachment:value=>state=value,deserializeAttachment:()=>state,close:()=>closed++};
  const guest={readyState:1,send:data=>{assert.equal(data.byteLength,64);sent++;}};
  assert.ok(!admit('host',[host],0));
  assert.ok(!admit('guest',[host],300_000));
  assert.ok(admit('guest',[host],10));
  paired(host);
  assert.ok(!admit('guest',[host],10));
  const stream=data=>forward(host,data,[host,guest],100);
  stream('no');stream(new ArrayBuffer(771));stream(new ArrayBuffer(18));
  assert.equal(closed,3);
  for(let i=0;i<13;i++)stream(new ArrayBuffer(64));
  assert.equal(sent,12);assert.equal(closed,4);
  forward(host,new ArrayBuffer(64),[host,guest],7200_000);assert.equal(closed,5);
});

for (const mode of ['device','relay']) test(mode+' visits authenticate once, coalesce motion, respect privacy, expire and rejoin with a fresh capability', {timeout:14000},async t=>{
  const relay=mode==='relay'?await mockRelay():undefined;
  if (relay) t.after(()=>relay.close());
  const a=resident(t,relay),b=resident(t,relay),c=resident(t,relay);
  const open=async()=>{
    await a.command({op:'host',...profile,remember:true,mode});
    await a.command({op:'copy'});
    assert.ok(isSensitiveClipboardText(a.trace.code));
  };
  await open();
  assert.ok(a.view.ends-Date.now()>7195000);
  assert.ok(a.view.invitationEnds-Date.now()<=300000);
  const old=a.trace.code;
  const enter={op:'join',nickname:'莓果',preset:'classic',code:old,mode};
  await b.command(enter);
  assert.equal(a.view.invitationEnds,0);
  await assert.rejects(a.command({op:'copy'}));
  assert.deepEqual(a.trace.days,['莓果']);assert.deepEqual(b.trace.days,[]);
  assert.equal(a.view.members[0].nickname,'莓果');
  assert.equal(b.view.members[0].seatId,0);
  await assert.rejects(c.command(enter));
  assert.ok(a.view.connected && b.view.connected);
  b.trace.motion=motion; a.trace.motion={...idle,activity:'music'};
  await until(()=>a.view.members[0]?.keyPulse && b.view.members[0]?.activity==='music');
  await b.command(note('海风里的花'));
  await until(()=>a.trace.events.length===1);
  assert.equal(a.trace.events[0].gesture.text,'海风里的花');
  await assert.rejects(b.command(note('第二句')));
  await a.command({op:'send',to:b.view.seatId,gesture:{kind:'paper_plane'}});
  await until(()=>b.trace.events.length===2);
  await b.command({op:'stealth',enabled:true});
  await until(()=>!a.view.members.length && !b.view.members.length);
  await assert.rejects(b.command(note('隐藏')));
  await b.command({op:'stealth',enabled:false});
  await until(()=>a.view.members[0]?.typingTier===4 && b.view.members.length===1);
  assert.deepEqual(a.trace.days,['莓果']);
  if (relay) {
    assert.ok(relay.frames.length>=7 && relay.frames.every(b=>b.length<=770));
    const bytes=Buffer.concat(relay.frames);
    for(const text of ['莓果','暖灯','海风里的花','typing','classic','paper_plane','nickname','motion','activity',old])
      assert.ok(!bytes.includes(text));
    assert.ok(!bytes.includes(Buffer.from(old.split('.').at(-1),'base64url')));
    relay.disconnect();
  } else await b.command({op:'leave'});
  await until(()=>a.view.role==='home' && b.view.role==='home');
  await delay(1040);
  await open();
  assert.ok(a.trace.code!==old);
  await b.command({...enter,code:a.trace.code});
  assert.ok(a.view.connected && b.view.connected);
  t.mock.timers.enable({apis:['Date'],now:Date.now()});
  t.mock.timers.tick(7200_001);
  await until(()=>a.view.role==='home' && b.view.role==='home');
  assert.ok([a,b].some(p=>p.view.notice==='timeout'));
});

test('coordinator routes a directed gesture only to the chosen seat and disallows forged senders', {timeout:9000},async t=>{
  const a=resident(t),b=resident(t),c=resident(t);
  await a.command({op:'host',mode:'device',...profile});
  await a.command({op:'copy'});
  await b.command({op:'join',mode:'device',code:a.trace.code,...profile});
  await delay(1050);
  await a.command({op:'invite'});await a.command({op:'copy'});
  await c.command({op:'join',mode:'device',code:a.trace.code,...profile});
  await until(()=>b.view.members.length===2);
  const send={op:'send',to:b.view.seatId,gesture:{kind:'offer_coffee'}};
  await c.command(send);await until(()=>b.trace.events.length===1);
  assert.equal(b.trace.events[0].from,c.view.seatId);assert.equal(a.trace.events.length,0);
  await c.command({op:'mute',enabled:true});
  await b.command({...send,to:c.view.seatId});await delay(100);
  assert.equal(c.trace.events.length,1);
  await delay(1000);
  await a.command({op:'invite'});await a.command({op:'copy'});
  const ctrl=new AbortController();
  t.after(()=>ctrl.abort());
  let closed=false;
  await join('device',a.trace.code,ctrl.signal,link=>{
    link.send({op:'hello',...profile});
    return {message:()=>link.send({...send,from:0}),closed:()=>{closed=true;}};
  },'visit');
  await until(()=>closed && a.view.members.length===2);
  assert.equal(b.trace.events.length,2);
});

test('revocation, abort and expiry close an unused listener without background discovery',async t=>{
  const a=resident(t),b=resident(t);
  await a.command({op:'host',mode:'device',...profile});
  await a.command({op:'copy'});await a.command({op:'revoke'});
  assert.equal(a.view.role,'home');
  await assert.rejects(b.command({op:'join',mode:'device',code:a.trace.code,...profile}));
  const c=resident(t);
  await c.command({op:'host',mode:'device',...profile});
  t.mock.timers.enable({apis:['Date'],now:Date.now()});
  t.mock.timers.tick(300_001);
  await until(()=>c.view.role==='home');
  assert.equal(c.view.notice,'expired');
  const waiting=resident(t,{dial:async(_base,_room,_role,signal)=>{
    await delay(60);
    assert.ok(signal.aborted);
    throw Error('not connected');
  }});
  const pending=waiting.command({op:'host',mode:'relay',...profile});
  waiting.visit.stop('locked');
  await assert.rejects(pending);
  assert.equal(waiting.view.notice,'locked');
  assert.equal(waiting.view.role,'home');
});

test('stealth revokes an outstanding ticket, suppresses gestures and requires fresh consent',async t=>{
  const a=resident(t),b=resident(t);
  await a.command({op:'host',mode:'device',...profile,minutes:15});
  await a.command({op:'copy'});
  const ticket=a.trace.code;
  const {SECRETS,sanitizeMemory}=await import('@lobuddy/domain');
  for (const value of [ticket,'LBV1.123456.'+'a'.repeat(43)]) {
    assert.ok(isSensitiveClipboardText(value));
    assert.ok(SECRETS.test(value));
    assert.equal(sanitizeMemory(value),'[REDACTED]');
  }
  await a.command({op:'stealth',enabled:true});
  assert.equal(a.view.invitationEnds,0);
  await assert.rejects(a.command({op:'copy'}));
  await assert.rejects(a.command({op:'invite'}));
  await assert.rejects(b.command({op:'join',mode:'device',code:ticket,...profile}));
  await a.command({op:'stealth',enabled:false});
  assert.equal(a.view.canInvite,true);
  assert.ok(a.view.ends-Date.now()<=900_000);
  await assert.rejects(a.command({op:'send',to:1,gesture:{kind:'poke'}}));
});

test('a visible seat cannot inject ambient fields through an authenticated connection',async t=>{
  const a=resident(t);
  await a.command({op:'host',mode:'device',...profile});
  await a.command({op:'copy'});
  const control=new AbortController();
  t.after(()=>control.abort());
  await join('device',a.trace.code,control.signal,link=>{
    link.send({op:'hello',...profile});
    return {message:()=>link.send({op:'motion',...motion,windowTitle:'forbidden'}),closed(){}};
  },'visit');
  await until(()=>a.view.role==='home');
  assert.equal(a.view.notice,'lost');
  assert.deepEqual(a.trace.events,[]);
  assert.deepEqual(a.trace.days,[]);
});
