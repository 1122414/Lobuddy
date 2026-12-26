const {test}=require('node:test');
const assert=require('node:assert/strict');
const {WindowPerch,canPerchOn,windowLanding,edgeLanding,seatInset}=require('../dist-electron/desktop/electron/window-perch');
const {petWindowSize}=require('../dist-electron/desktop/electron/geometry');
const {AxReader}=require('../dist-electron/desktop/electron/ax-reader');

const display=(x,y,width,height)=>({bounds:{x,y,width,height},workArea:{x,y:y+28,width,height:height-64}});
const main=display(0,0,1440,900), left=display(-1600,-280,1600,1000), above=display(0,-960,1600,960);
const pet={x:1050,y:360,...petWindowSize()};
const geo=(x=130,y=240,width=900,height=440)=>({bounds:{x,y,width,height},fullScreen:false});
const front={name:'Finder',bundleId:'com.apple.finder',pid:1234567};

test('seat aligns the hip in DIP, respects controls, seams and monitors above and left',()=>{
  for (const scale of [.5,1,1.5,2]) for (const d of [left,main,above]) {
    const {x,y}=d.workArea;
    const a=geo(x+140,y+300,880);
    const l=windowLanding(a,{...pet,...petWindowSize(scale)},[main,left,above],scale);
    assert.ok(l.perched && !l.concealed && !l.edge);
    assert.equal(l.bounds.y+seatInset(scale),a.bounds.y);
    assert.equal(l.bounds.x+l.bounds.width/2,a.bounds.x+a.bounds.width-72*scale);
    assert.ok(l.bounds.x>=x && l.bounds.y>=y && l.bounds.x+l.bounds.width<=x+d.workArea.width);
  }
  const seam=windowLanding(geo(-850,210,972),pet,[main,left]);
  assert.ok(seam.perched && seam.bounds.x+seam.bounds.width<=0);
  const other=windowLanding(geo(-220,210,900),pet,[left,main]);
  assert.ok(other.perched && other.bounds.x>=0);
  const inactive=windowLanding(geo(-1200,155),pet,[main]);
  assert.equal(inactive.perched,false);
  const edge=edgeLanding({...pet,x:-1500},[main.workArea,left.workArea]);
  assert.equal(edge.edge,'left');
  assert.equal(edge.bounds.x,-1600);
});

test('invalid, denied, minimized-size or menu-obstructed targets return to a corner, fullscreen stays clear',()=>{
  const d=main.workArea;
  for (const g of [undefined,geo(42,32),geo(20,150,120),geo(40,250,100),geo(90,250,510,45),
    geo(300,840),geo(100,NaN),geo(-8000,-20),{...geo(),title:'unexpected'}]) {
    const l=windowLanding(g,pet,[main]);
    assert.equal(l.edge,'right');
    assert.equal(l.bounds.y,d.y+d.height-pet.height);
    assert.ok(!l.concealed && !l.perched);
  }
  assert.equal(windowLanding({fullScreen:true},pet,[main,left]).concealed,true);
  assert.equal(windowLanding({...geo(-5500,20),fullScreen:true},pet,[main,left]).concealed,true);
  for (const g of [{...geo(),fullScreen:true},geo(0,0,1440,900)]) {
    assert.equal(windowLanding(g,pet,[main]).concealed,true);
    const l=windowLanding(g,pet,[main,left]);
    assert.ok(!l.perched && !l.concealed && l.bounds.x<0);
  }
});

test('same-process AppKit reads never enter the accessibility worker',async()=>{
  const reader=new AxReader();
  for (const pid of [process.pid,0,-7,NaN,1.5]) {
    assert.equal(await reader.geometry(pid),undefined);
    assert.equal(await reader.read(pid),undefined);
  }
  assert.equal(reader.worker,undefined);
});

test('protected aliases, custom exclusions and self never initiate geometry probes',async()=>{
  for (const app of [{...front,name:'密码'},{...front,bundleId:'com.apple.Passwords'},{...front,name:'SecurityAgent'},
    {...front,bundleId:'com.apple.CoreServicesUIAgent'},{...front,pid:process.pid},{...front,pid:2.5},{...front,bundleId:''},front]) {
    const blocked=app===front ? ['Finder'] : [];
    assert.equal(canPerchOn(app,blocked),false);
    let reads=0;
    const updates=[];
    const perch=new WindowPerch({blocked:()=>blocked,front:async()=>app,
      reader:{geometry:async()=>{reads++;},close(){}},update:g=>updates.push(g)});
    await perch.sample();
    assert.equal(reads,0);
    assert.deepEqual(updates,[undefined]);
  }
});

test('changing an exclusion during an AX read withdraws the result, a failed read falls back quietly',async()=>{
  const blocked=[],updates=[];
  let reads=0;
  const reader={geometry:async()=>{
    if (++reads===1) { blocked.push('Finder'); return geo(); }
    throw Error('unavailable');
  },close(){}};
  const perch=new WindowPerch({blocked:()=>blocked,front:async()=>front,reader,update:g=>updates.push(g)});
  await perch.sample(0);
  await perch.sample(330);
  assert.equal(reads,1);
  blocked.pop();
  await perch.sample(440);
  assert.equal(reads,2);
  assert.deepEqual(updates,[undefined,undefined,undefined]);
});

test('foreground switches preempt polling, stale AX results cannot move a hidden or detached pet',async()=>{
  let current=front,reads=0;
  const updates=[];
  const reader={geometry:async()=>{reads++;return geo();},close(){}};
  const perch=new WindowPerch({blocked:()=>[],front:async()=>current,reader,update:g=>updates.push(g)});
  await perch.sample(0);
  await perch.sample(110);
  assert.equal(reads,1);
  current={...front,pid:front.pid+1};
  await perch.sample(220);
  assert.equal(reads,2);
  reader.geometry=async()=>{current=front;return geo();};
  await perch.sample(550);
  assert.deepEqual(updates,[geo(),geo(),undefined]);
  const {promise,resolve}=Promise.withResolvers();
  reader.geometry=()=>promise;
  const pending=perch.sample(660);
  await Promise.resolve();
  perch.stop();
  resolve(geo());
  await pending;
  assert.equal(updates.length,3);
});
