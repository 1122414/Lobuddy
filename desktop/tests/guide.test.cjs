const { test } = require('node:test');
const assert = require('node:assert/strict');
const { setTimeout:delay } = require('node:timers/promises');
const { randomUUID } = require('node:crypto');
const { Guide,resolveMark } = require('../dist-electron/desktop/electron/guide');
const { guideLayout } = require('../dist-electron/desktop/electron/guide-layout');

const button = (title='Export…',x=240) => ({id:1,title,x,y:112,w:96,h:30,cx:x+48,cy:127,role:'AXButton',secure:false});
const view = (...elements) => ({windowTitle:'Document A',windowBounds:{x:10,y:38,width:900,height:660},elements});
function fixture(extra={}) {
  const state = {front:{name:'Code',pid:73},window:view(button()),blocked:[],esc:false,permitted:true,
    visible:false,reads:0,marks:[],hides:0};
  const guide = new Guide({
    allowed:()=>state.permitted,esc:()=>state.esc,blockedApps:()=>state.blocked,tab:async()=>state.tab,
    front:async()=>state.front,inspect:async()=>{ state.reads++; return state.window; },pet:async()=>null,
    prepare:async visual=>{
      await state.duringLoad?.();
      return ()=>{state.visible=true;state.marks.push(visual);return true;};
    },
    hide:()=>{state.visible=false;state.hides++;}, ...extra,
  });
  const point = (targets=['导出'],id=randomUUID())=>guide.run({id,targets});
  return {guide,point,state};
}

test('a target is unique, visible, and semantically named, not a substring, static text or hidden control',()=>{
  assert.equal(resolveMark(view(button('导出到网络')),'导出'),'missing');
  assert.equal(resolveMark(view(button('导出',-400)),'导出'),'missing');
  assert.equal(resolveMark(view({...button(),secure:true}),'导出'),'missing');
  assert.equal(resolveMark(view({...button(),role:'AXStaticText'}),'导出'),'missing');
  assert.equal(resolveMark(view(button(),button('Export',460)),'导出'),'ambiguous');
  assert.equal(resolveMark(view(button(),button('导出',460)),'导出').bounds.x,460);
  assert.equal(resolveMark(view(button('Settings… ⌘,')),'设置').bounds.x,240);
});

test('the ring follows logical coordinates on negative displays, including all four edges and corners',()=>{
  for (const scale of [1,2]) for (const area of [{x:0,y:25,width:1300,height:720},{x:-1360,y:-480,width:1360,height:800}]) {
    for (const x of [area.x,area.x+320,area.x+area.width-100]) for (const y of [area.y,area.y+300,area.y+area.height-36]) {
      const target = {x,y,width:100,height:36};
      const {ring,pet,bounds} = guideLayout(target,area);
      assert.equal((bounds.x+ring.x+ring.width/2)*scale,(x+50)*scale);
      assert.equal((bounds.y+ring.y+ring.height/2)*scale,(y+18)*scale);
      assert.ok(bounds.x>=area.x && bounds.y>=area.y && bounds.x+bounds.width<=area.x+area.width && bounds.y+bounds.height<=area.y+area.height);
      assert.ok(pet.x+pet.size<ring.x || pet.x>ring.x+ring.width || pet.y+pet.size<ring.y || pet.y>ring.y+ring.height);
    }
  }
  for (const x of [NaN,Infinity,-1,600]) assert.equal(guideLayout({x,y:30,width:40,height:30},{x:0,y:0,width:600,height:600}),undefined);
});

test('a change of PID, document, role, visibility, position, browser tab or authority during overlay load invalidates the target',async()=>{
  for (const mutation of [
    state=>{state.front={...state.front,pid:90};},state=>{state.window={...state.window,windowTitle:'B'};},
    state=>{state.window=view({...button(),role:'AXCheckBox'});},state=>{state.window=view();},
    state=>{state.window=view(button('Export…',580));},state=>{state.tab={url:'https://github.com/b'};},
    state=>{state.permitted=false;},state=>{state.esc=true;},state=>{state.blocked=['safari'];},
  ]) {
    const {guide,state,point} = fixture();
    state.front.name='Safari';
    state.tab={url:'https://github.com/a'};
    state.duringLoad=()=>mutation(state);
    const result=await point();
    assert.ok(['stopped','changed'].includes(result));
    assert.equal(state.marks.length,0);
    assert.equal(state.visible,false);
    guide.stop();
  }
});

test('ambiguous or protected areas never draw and permission denial precedes any AX read',async()=>{
  const {guide,state,point} = fixture();
  state.front.name='Passwords';
  assert.equal(await point(),'blocked');
  state.front.name='Safari';
  assert.equal(await point(),'blocked');
  state.front.name='Code';
  state.blocked=['code'];
  assert.equal(await point(),'blocked');
  state.blocked=[];
  state.permitted=false;
  assert.equal(await point(),'unavailable');
  assert.equal(state.reads,0);
  state.permitted=true;
  state.window=view(button(),{...button('密码'),secure:true});
  assert.equal(await point(),'blocked');
  state.window=view(button(),button('Export…',440));
  assert.equal(await point(),'ambiguous');
  assert.equal(state.marks.length,0);
  guide.stop();
});

test('a stale abort cannot close a newer pointer, Esc and a removed target reliably retire it',async()=>{
  const {guide,state,point} = fixture();
  const stale = randomUUID();
  const pending = Promise.withResolvers(),started = Promise.withResolvers();
  state.duringLoad=()=>{started.resolve();return pending.promise;};
  const previous=point(['导出'],stale);
  await started.promise;
  state.duringLoad=undefined;
  assert.equal(await point(),'shown');
  pending.resolve();
  assert.equal(await previous,'stopped');
  guide.stop(stale);
  assert.equal(state.visible,true);
  state.esc=true;
  await delay(150);
  assert.equal(state.visible,false);
  state.esc=false;
  assert.equal(await point(),'shown');
  state.window=view();
  await delay(560);
  assert.equal(state.visible,false);
  assert.equal(state.marks.length,2);
  guide.stop();
});

test('two steps require a visible transition before advancing and never post input',async()=>{
  const {guide,state,point} = fixture();
  state.window=view(button('设置'),button('导出',410));
  const result = point(['设置','导出']);
  await delay(475);
  assert.equal(state.marks.length,1);
  state.window=view(button('导出',560));
  assert.equal(await result,'shown');
  assert.deepEqual(state.marks.map(mark=>mark.target.x),[240,560]);
  assert.ok(state.reads>=4);
  guide.stop();
});

test('moving an existing first control cannot count as a step toward a second, already-visible target',async()=>{
  const {guide,state,point} = fixture();
  state.window=view(button('设置'),button('导出',410));
  const result=point(['设置','导出']);
  await delay(100);
  state.window=view(button('设置',280),button('导出',410));
  assert.equal(await result,'changed');
  assert.equal(state.marks.length,1);
  assert.equal(state.visible,false);
  guide.stop();
});

test('guide adapts to the exact approved operation and records only a visible, revalidated pointer',async()=>{
  for (const mode of ['brief','step','normal','off','moved','revoked','unavailable']) {
    const calls=[],points=[];
    let allowed=mode!=='off';
    const {state,guide,point} = fixture({
      learn:()=>allowed,
      support:async (focus,id)=>{
        calls.push({focus,id});
        if (mode==='unavailable') throw Error('offline');
        if (mode==='revoked') allowed=false;
        return mode==='brief'?'brief':'step';
      },
      onPoint:(...details)=>points.push(details),
    });
    const title='voice.ts — project-278';
    state.front.name='Codex';
    state.window={...view(button(mode==='normal'?'Settings':'Run tests')),windowTitle:title};
    if (mode==='moved') state.duringLoad=()=>{state.window={...state.window,windowTitle:'B'};};
    const id=randomUUID(), focus={app:'Codex',kind:'测试',subject:'语音'};
    try {
      assert.equal(await point([mode==='normal'?'设置':'运行测试'],id),mode==='moved'?'changed':'shown');
      assert.deepEqual(calls,['normal','off'].includes(mode)?[]:[{focus,id}]);
      assert.deepEqual(points,['brief','step','unavailable'].includes(mode)?[[73,title,focus]]:[]);
      assert.equal(state.marks[0]?.support,mode==='moved'?undefined:['brief','step'].includes(mode)?mode:'normal');
    } finally { guide.stop(); }
  }
});

test('visible adjustment controls can be indicated without dragging, changing values or inferring achievement',async()=>{
  const {guide,state,point}=fixture({learn:()=>true,support:async()=>assert.fail('not an outcome')});
  const slider={...button('Alpha'),role:'AXSlider'};
  state.front.name='Blender';
  state.window=view(slider);
  try {
    assert.equal(await point(['透明度']),'shown');
    assert.deepEqual(state.marks[0].target,{x:240,y:112,width:96,height:30});
    assert.equal(state.marks[0].support,'normal');
    guide.stop();
    state.window=view(slider,{...slider,title:'Opacity',x:520,cx:568});
    assert.equal(await point(['透明度']),'ambiguous');
    assert.equal(state.marks.length,1);
    state.front.handlesWebUrls=true;
    assert.equal(await point(['透明度']),'blocked');
  } finally { guide.stop(); }
});

test('a guide honors blocked canonical names and web destinations before probing the control tree',async()=>{
  const {guide,state,point}=fixture();
  try {
    state.blocked=['VS Code'];
    assert.equal(await point(),'blocked');
    state.front.name='Safari';
    state.tab={url:'https://github.com/test',host:'github.com'};
    state.blocked=['GitHub'];
    assert.equal(await point(),'blocked');
    assert.equal(state.reads,0);
  } finally { guide.stop(); }
});
