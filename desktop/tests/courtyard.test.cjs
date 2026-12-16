const {test} = require('node:test');
const assert = require('node:assert/strict');
const {setImmediate:flush,setTimeout:delay} = require('node:timers/promises');
const {Courtyard} = require('../dist-electron/desktop/electron/courtyard');
const {decide,nextPair,Participation} = require('../dist-electron/desktop/electron/courtyard-life');
const {join} = require('../dist-electron/desktop/electron/courtyard-link');

const thought = {kind:'think',lead:0,friend:1};
const offer = {...thought,kind:'offer',piece:'painting'};
const answer = {...offer,kind:'answer',countered:false,detail:'moon'};
const making = {...answer,kind:'make'}, finish = {...answer,kind:'finish'};
const item = {piece:'painting',detail:'moon',with:'visitor'};
const portrait = {interest:'drawing',manner:'quiet'};
const stamp = {...item,first:'2022-04-03',latest:'2026-05-01',days:3};

test('courtyard choices come from the acting companion and recent encounters change later choices',()=>{
  assert.deepEqual(decide(thought,portrait,[],0),{op:'offer',piece:'painting'});
  assert.deepEqual(decide(thought,{interest:'making',manner:null},[],0),{op:'offer',piece:'kite'});
  assert.deepEqual(decide(offer,portrait,[],2),{op:'answer',detail:'moon'});
  assert.deepEqual(decide(offer,{interest:null,manner:'craft'},[],2),{op:'answer',detail:'petal'});
  assert.notEqual(decide(thought,portrait,[stamp],1).piece,'painting');
  assert.notEqual(decide(offer,portrait,[stamp],1).detail,'moon');
  const complete = ['petal','sun','star','moon'].map(detail=>({...stamp,detail}));
  assert.equal(decide(offer,portrait,complete,1).detail,'moon');
});

test('an independent alternative hands authorship of the detail back to the proposer, exactly once',()=>{
  const maker = {interest:'making',manner:'explore'};
  const counter = {kind:'counter',lead:0,friend:1,piece:'kite'};
  const gesture = decide(offer,maker,[],0);
  assert.deepEqual(gesture,{op:'counter',piece:'kite'});
  const agree = decide(counter,{...portrait,manner:'explore'},[],0);
  assert.deepEqual(agree,{op:'answer',detail:'star'});
  assert.deepEqual(decide(offer,{...maker,manner:'craft'},[stamp],2),gesture);
  const a = new Participation(), b = new Participation();
  a.choose(thought,{op:'offer',piece:'painting'});
  a.observe(0,offer,'visitor');
  b.choose(offer,gesture);
  a.observe(0,counter,'visitor');
  b.observe(1,counter,'visitor');
  a.choose(counter,agree);
  const steps=['answer','make','finish'].map(kind=>({...counter,kind,detail:'star',countered:true}));
  for (const [id,p] of [a,b].entries()) assert.deepEqual(steps.map(m=>p.observe(id,m,'visitor')).filter(Boolean),
    [{piece:'kite',detail:'star',with:'visitor'}]);
});

test('every active pair gets a turn and a paused companion sits out',()=>{
  for (const paused of [[],[1],[0,2]]) {
    const scene = {members:[0,1,2,3],paused,moment:{kind:'rest'}};
    const pairs = new Set(),n = 4-paused.length;
    let last;
    for (let round=0;round<n*(n-1);round++) {
      const {lead,friend} = nextPair(scene,last,round);
      assert.ok(lead!==friend && !paused.includes(lead) && !paused.includes(friend));
      pairs.add(lead+':'+friend);
      last = lead;
    }
    assert.equal(pairs.size,n*(n-1));
  }
  assert.equal(nextPair({members:[0,1],paused:[0]}).kind,'rest');
});

test('no keepsake for spectators, a substituted design, an incomplete action or a repeated finish',()=>{
  const p = new Participation();
  assert.equal(p.observe(0,finish,'visitor'),undefined);
  const attempt = (steps,me=0)=>{
    p.choose(thought,{op:'offer',piece:'painting'});
    return steps.map(m=>p.observe(me,m,'visitor')).filter(Boolean);
  };
  assert.deepEqual(attempt([offer,answer,making,finish,finish]),[item]);
  assert.deepEqual(attempt([offer,answer,making,finish],2),[]);
  assert.deepEqual(attempt([answer,making,finish]),[]);
  assert.deepEqual(attempt([offer,answer,finish]),[]);
  assert.deepEqual(attempt([offer,answer,{...making,detail:'sun'},finish]),[]);
  p.choose(offer,{op:'answer',detail:'moon'});
  assert.deepEqual([answer,making,finish].map(m=>p.observe(1,m,'neighbor')).filter(Boolean),[{...item,with:'neighbor'}]);
});

function resident(t,character=async()=>portrait) {
  const history = [], saved = [];
  let code;
  const room = new Courtyard({
    character,changed:state=>history.push(state),copy:value=>{code=value;},
    album:async request=>{
      if(request.op==='keep') saved.push(request.item);
      if(request.op==='forget') saved.length = 0;
      return {learning:true,items:saved.map(item=>({...stamp,...item}))};
    },
  });
  const send = (op,fields={})=>room.command({op,...fields});
  t.after(()=>room.stop());
  return {room,send,history,saved,view:()=>history.at(-1),ticket:async()=>{
    await send('invite',{scope:'device'});await send('copy');return code;
  },join:value=>send('join',{scope:'device',code:value})};
}

async function until(test,timeout=2500) {
  const start = performance.now();
  while(!test()) { if(performance.now()-start>timeout) throw Error('timed out waiting for courtyard'); await delay(10); }
}

test('autonomous neighbor is local, honors a pause, and cannot save after a cancelled choice',async t=>{
  t.mock.timers.enable({apis:['setTimeout','Date'],now:1_800_000_000_000});
  const tick = async n=>{t.mock.timers.tick(n);await flush();};
  const a = resident(t);
  await a.send('neighbor');
  assert.equal(a.view().role,'neighbor');
  await tick(1800);await tick(680);
  assert.equal(a.view().scene.moment.piece,'painting');
  await a.send('pause',{paused:true});
  await tick(60_000);
  assert.deepEqual(a.saved,[]);
  await a.send('pause',{paused:false});
  for(const n of [1800,680,2000,2020,2600]) await tick(n);
  assert.deepEqual(a.saved,[{...item,detail:'petal',with:'neighbor'}]);
  await a.send('forget',{item:a.saved[0]});
  assert.equal(a.view().album.items.length,0);
  await a.send('wave');
  await tick(1800);
  assert.equal(a.view().scene.moment.lead,1);
  await tick(3600000);
  assert.equal(a.view().role,'home');
  assert.equal(a.view().notice,'closed');
  const pending = Promise.withResolvers(), b=resident(t,()=>pending.promise);
  await b.send('neighbor');
  await tick(1800);await tick(680);
  b.room.stop();
  pending.resolve(portrait);
  await tick(20_000);
  assert.equal(b.view().role,'home');
  assert.deepEqual(b.saved,[]);
});

test('invitation expires or can be withdrawn without any persisted capability',async t=>{
  t.mock.timers.enable({apis:['setTimeout','Date'],now:1_800_000_000_000});
  const a = resident(t), code=await a.ticket();
  assert.equal(JSON.stringify(a.view()).includes(code),false);
  t.mock.timers.tick(300_000);
  assert.equal(a.view().role,'home');
  assert.equal(a.view().notice,'expired');
  await assert.rejects(a.send('copy'));
  await a.ticket();await a.send('revoke');
  assert.equal(a.view().role,'home');
  const open = a.ticket();
  a.room.stop();
  await assert.rejects(open);
  assert.equal(a.view().invitationEnds,0);
});

test('independent local residents cooperate without any user prompt; pause, leave and disconnect are immediate', {timeout:22_000},async t=>{
  const a = resident(t,async()=>({...portrait,manner:'explore'})), b = resident(t,async()=>({...portrait,interest:'collecting'}));
  await b.join(await a.ticket());
  await until(()=>b.view()?.seat===1);
  assert.equal(a.view().invitationEnds,0);
  assert.deepEqual(a.view().scene,b.view().scene);
  await until(()=>a.view().scene.moment.kind==='offer',7000);
  const c = resident(t);
  await c.join(await a.ticket());
  await until(()=>c.view()?.seat===2);
  assert.equal(c.view().scene.moment.kind,'offer');
  await c.send('pause',{paused:true});
  await until(()=>a.view().scene.paused.includes(2));
  await c.send('leave');
  await until(()=>a.view().scene.members.length===2);
  await until(()=>b.saved.length>=1,12_000);
  assert.deepEqual(c.saved,[]);
  assert.deepEqual(a.saved,[item]);assert.deepEqual(b.saved,[item]);
  assert.deepEqual([...new Set(b.history.map(v=>v.scene.moment.kind))],['wave','think','offer','answer','make','finish']);
  await b.send('pause',{paused:true});
  await until(()=>a.view().scene.paused.includes(1));
  assert.equal(a.view().scene.moment.kind,'rest');
  await b.send('leave');
  await until(()=>a.view().scene.members.length===1);
  assert.equal(b.view().role,'home');
  await b.join(await a.ticket());
  await until(()=>b.view()?.seat===1);
  await a.send('leave');
  await until(()=>b.view().notice==='lost');
});

test('four seats are independent, the host can revoke a new ticket and invalid guest events never run',async t=>{
  const a=resident(t),b=resident(t),c=resident(t),d=resident(t);
  await b.join(await a.ticket());
  await until(()=>a.view().scene.members.length===2);
  await a.ticket();await a.send('revoke');
  assert.equal(a.view().scene.members.length,2);
  await c.join(await a.ticket());
  await until(()=>a.view().scene.members.length===3);
  await d.join(await a.ticket());
  await until(()=>b.view().scene.members.length===4);
  await assert.rejects(a.ticket());
  await c.send('leave');
  await until(()=>b.view().scene.members.length===3);
  const controller = new AbortController();
  t.after(()=>controller.abort());
  const dropped = Promise.withResolvers();
  await join('device',await a.ticket(),controller.signal,link=>({
    message:()=>link.send({op:'wave',seat:0,extra:'injected'}),
    closed:()=>dropped.resolve(),
  }));
  await dropped.promise;
  assert.deepEqual(a.view().scene.members,[0,1,3]);
  assert.equal(a.saved.length,0);
  assert.ok(!JSON.stringify(b.history).includes('injected'));
});

test('a simulated hour with four independent sockets rotates every pair and leaves no active invitation or late receipt', {timeout:12_000},async t=>{
  t.mock.timers.enable({apis:['setTimeout','Date'],now:1_800_000_000_000});
  const [a,b,c,d] = Array.from({length:4},()=>resident(t));
  for (const peer of [b,c,d]) {
    await peer.join(await a.ticket());
    await until(()=>peer.view()?.seat);
  }
  await until(()=>[b,c,d].every(p=>p.view()?.scene.members.length===4));
  for (let i=0;i<14_400;i++) {
    t.mock.timers.tick(250);
    await flush();
  }
  // Saving the host's copy emits the same finished scene a second time.
  const finishes = a.history.map(v=>v.scene.moment)
    .filter((m,i,steps)=>m.kind==='finish' && steps[i-1]?.kind!=='finish');
  const pairs = new Set(finishes.map(m=>m.lead+':'+m.friend));
  assert.equal(pairs.size,12);
  const residents = [a,b,c,d];
  for(const [seat,p] of residents.entries()) {
    assert.equal(p.view().role,'home');
    assert.equal(p.view().invitationEnds,0);
    assert.ok(p.saved.length>=6);
    const expected = finishes.filter(m=>m.lead===seat || m.friend===seat)
      .map(({piece,detail})=>({piece,detail,with:'visitor'}));
    assert.deepEqual(p.saved,expected);
  }
  const receipts = ()=>residents.reduce((n,p)=>n+p.saved.length,0);
  for(const p of residents) assert.equal(p.view().scene.members.length,1);
  const count=receipts();
  assert.equal(count,finishes.length*2);
  t.mock.timers.tick(30_000);await flush();
  assert.equal(receipts(),count);
});
