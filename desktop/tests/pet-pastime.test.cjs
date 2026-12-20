const { test }=require('node:test');
const assert=require('node:assert/strict');
const load=()=>import('../src/pastime.ts');

test('only a bounded local animation cursor survives, never hidden time or paused work',async()=>{
  const {cycleMs,restoreCursor,advanceCursor,currentFrame}=await load();
  for (const raw of [null,'','0.2','Infinity','1e2','-1','{"phase":"read"}',String(cycleMs),'９']) assert.equal(restoreCursor(raw),0);
  let ms=restoreCursor('17000');
  const before=currentFrame(ms);
  assert.equal(before.scene,'fold');
  for (const delta of [NaN,Infinity,-1,1501,3_600_000]) assert.equal(advanceCursor(ms,delta,false),ms);
  for (let i=0;i<600;i++) ms=advanceCursor(ms,1000,true);
  assert.deepEqual(currentFrame(ms),before);
  ms=advanceCursor(ms,900,false);
  assert.equal(currentFrame(ms).scene,'fold');
  assert.ok(currentFrame(ms).progress>before.progress);
  assert.equal(advanceCursor(cycleMs-150,250,false),100);
});

test('the same paper becomes a boat before a book and a real pause',async()=>{
  const {currentFrame,cycleMs}=await load();
  const phases=[];
  for(let ms=0;ms<cycleMs;ms+=175){
    const {scene,progress}=currentFrame(ms);
    if (phases.at(-1)!==scene) phases.push(scene);
    assert.ok(progress>=0 && progress<1);
  }
  assert.deepEqual(phases,['settle','fold','launch','watch','rest','read','rest']);
});

test('manner changes timing without persisting any inference in the cursor',async()=>{
  const {advanceCursor,currentFrame}=await load();
  for (const [manner,ms] of [['craft',14000],['quiet',72000],['test',27000]]) {
    const slow=advanceCursor(ms,500,false,manner);
    assert.ok(ms<slow && slow<advanceCursor(ms,500,false));
    assert.equal(advanceCursor(ms,500,true,manner),ms);
    assert.deepEqual(Object.keys(currentFrame(slow)),['scene','progress']);
    assert.equal(advanceCursor(ms,500,false,null),ms+500);
  }
  assert.equal(advanceCursor(36000,500,false,'test'),36500);
  assert.equal(advanceCursor(14000,500,false,'explore'),14500);
});
