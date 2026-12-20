const { test } = require('node:test');
const assert = require('node:assert/strict');
const { mkdtempSync, readFileSync, rmSync, statSync } = require('node:fs');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const { TaskOutcomes } = require('../dist-electron/desktop/electron/task-outcomes');
const { TaskObserver } = require('../dist-electron/desktop/electron/task-observer');
const { DailyJournalService } = require('../dist-electron/desktop/electron/daily-journal');

const start = new Date(2026,11,19,15).getTime();
const focus = {app:'Codex',kind:'测试',subject:'语音'};
const passed = {...focus,last:'passed',hadFailure:false,guided:false};
const probes = ['running','running','passed','passed'];
function sample(phase,i) {
  return {scope:'A',at:start+2500*i,signal:{...focus,source:'ax',web:false,phase}};
}
function feed(tracker,rows) { return rows.map(row=>tracker.observe(row)).filter(Boolean); }

test('only stable transitions on one uninterrupted desktop task can count, never a tool action or a pasted result',()=>{
  const good = probes.map(sample);
  for (const change of [
    rows=>rows.splice(0,2), rows=>rows.splice(0,1), rows=>rows.pop(),
    rows=>{rows[1].at=start+1199;},rows=>{rows[3].at=start+6000;},
    rows=>{rows[1].signal.phase='visible';},rows=>{rows[3].signal.phase='failed';},
    rows=>{rows[3].at=start+13_001;}, rows=>{rows[3].at=start;},
    rows=>{rows[2].scope='B';},rows=>{rows[2].signal.subject='性能';},
    rows=>{rows[1].signal.source='ocr';},rows=>{rows[3].signal.web=true;},
    rows=>{for (const row of rows) row.scope='';},
    rows=>{for (const row of rows) row.at+=9*3600_000-6000;},
  ]) {
    const rows = structuredClone(good); change(rows);
    assert.deepEqual(feed(new TaskOutcomes(),rows),[],String(change));
  }
  const tracker = new TaskOutcomes();
  tracker.automated(start);
  assert.deepEqual(feed(tracker,good),[]);
  assert.deepEqual(feed(tracker,good.map(row=>({...row,at:row.at+60_000}))),[passed]);
});

test('a guide is local to a short-lived task, a persistent last status cannot count twice or revive an old offer',()=>{
  for (const [scope,age,guided] of [['A',0,true],['A',120_001,false],['B',200,false]]) {
    const tracker = new TaskOutcomes();
    tracker.pointed(scope,focus,start-age);
    assert.deepEqual(feed(tracker,probes.map(sample)),[{...passed,guided}]);
    const recent = tracker.latest(start+7500);
    assert.deepEqual(recent,{focus,result:'passed',at:start+7500});
    assert.equal(tracker.latest(start+13_501),undefined);
    for (let i=4;i<42;i++) {
      const row = sample('passed',i);
      assert.equal(tracker.observe(row),undefined);
      assert.equal(tracker.latest(row.at),i<39 ? recent : undefined);
    }
    assert.deepEqual(feed(tracker,probes.map((p,i)=>sample(p,i+42))),[passed]);
    tracker.reset();
    assert.equal(tracker.latest(start+45*2500),undefined);
  }
});

test('automatic observations merge one daily result across restart, keeping raw titles and task history out of renderer snapshots',async t=>{
  const root = mkdtempSync(join(tmpdir(),'lobuddy-task-day-'));
  let now=start, phase='Running tests', title='voice.ts — private-project-742';
  const open = () => new DailyJournalService({now:()=>now,dataDir:root,workspaceDir:join(root,'workspace')});
  let journal = open();
  const state = new TaskObserver({
    allowed:()=>journal.observingTasks, now:()=>now, blockedApps:()=>[], tab:async()=>undefined,
    front:async()=>({name:'Codex',pid:73}),
    inspect:async()=>({windowTitle:title,windowBounds:{x:0,y:10,width:1000,height:700},
      elements:[{role:'AXStaticText',title:phase,id:1,cx:350,cy:80,secure:false}]}),
    onResult:(value,at)=>journal.recordTaskResult(value,at),
  });
  t.after(()=>{state.close();journal.stop();rmSync(root,{force:true,recursive:true});});
  const run = async result=>{
    for (phase of ['Running tests','Running tests',result,result,result]) {
      await state.sample(); now+=2500;
    }
  };
  const file = day=>join(root,'daily-journal',day+'.json');
  const read = (day='2026-12-19')=>JSON.parse(readFileSync(file(day),'utf8')).taskResults;
  assert.equal(journal.observingTasks,false);
  journal.configure({taskAwareness:true});
  state.pointed(73,title,focus);
  await run('Tests failed');
  assert.deepEqual(read(),[{...passed,hadFailure:true,guided:true,last:'failed'}]);
  assert.equal(statSync(file('2026-12-19')).mode & 0o077,0);
  journal.stop(); journal=open();
  await run('All tests passed');
  assert.deepEqual(read(),[{...passed,hadFailure:true,guided:true}]);
  assert.equal(state.recentResult().result,'passed');
  assert.doesNotMatch(JSON.stringify(journal.getSnapshot()),/taskResults|语音/);
  assert.doesNotMatch(readFileSync(file('2026-12-19'),'utf8'),/voice.ts|private-project|Running tests|All tests passed/);
  journal.recordTaskResult({...passed,raw:'private-project-742'},now);
  journal.recordTaskResult({...passed,last:'failed'},now);
  assert.deepEqual(read(),[{...passed,hadFailure:true,guided:true}]);
  title='layout.tsx — other-project'; await run('Tests failed');
  assert.equal(read().length,2);
  now+=86_400_000;
  journal.recordTaskResult(passed,now-86_400_000);
  await run('All tests passed');
  assert.deepEqual(read('2026-12-20'),[{...passed,subject:'界面布局'}]);
  journal.configure({learnFromActivity:false});
  assert.equal(state.recentResult(),undefined);
  await run('Tests failed');
  journal.recordTaskResult(passed,now);
  assert.deepEqual(read('2026-12-20'),[{...passed,subject:'界面布局'}]);
});
