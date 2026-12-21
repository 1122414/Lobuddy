const { test } = require('node:test');
const assert = require('node:assert/strict');
const { MAC_KEY_CATALOG,typingTierFor,keySpecForCode } = require('../dist-electron/desktop/electron/typing-tracker');

test('both keyboard renderers share the five rows, live key positions and colour progression', async () => {
  const { KEYBOARD_KEYS, keyboardPose, keyAccent }=await import('../src/petKeyboard.ts');
  assert.equal(new Set(KEYBOARD_KEYS.map(key=>key.y)).size,5);
  assert.equal(new Set(KEYBOARD_KEYS.map(key=>key.code)).size,50);
  for (const spec of MAC_KEY_CATALOG) {
    const pose=keyboardPose({active:true, keyDetailAccess:true, lastKey:spec, pulseId:3});
    assert.equal(pose.popKey.label,spec.label);
    if (spec.code==='ESC') continue; // Badge only, the original miniature has no escape key.
    const cap=KEYBOARD_KEYS.find(key=>key.code===spec.code);
    assert.ok(cap,spec.code);
    if (cap.side==='center') assert.equal(pose.spacePressed,true);
    else {
      assert.equal(pose[cap.side+'TargetKey'],cap);
      assert.equal(pose.hands[cap.side==='right'?0:1],cap);
    }
  }
  const both=keyboardPose({keyDetailAccess:true,pressedKeys:['1','SHIFT','ENTER','SPACE'],pulseId:5});
  assert.deepEqual([both.leftTargetKey.code,both.rightTargetKey.code,both.spacePressed],['SHIFT','ENTER',true]);
  const colors=[0,200,1000,3000,7000].map(n=>keyAccent(2,{tier:typingTierFor(n),intensity:'steady',pulseId:1}));
  assert.deepEqual(colors,['#38bdf8','#38bdf8','#38bdf8','#fbbf24','#fbbf24']);
  assert.notEqual(keyAccent(2,{tier:3,pulseId:2}),colors[3]);
  assert.equal(keyAccent(2,{tier:4,pulseId:2}),colors[4]);
  assert.equal(keyAccent(1,{tier:0,intensity:'fever',pulseId:0}),'#fb923c');
});

test('facing the typist puts her right glove on our left and leaves a hand free for Space', async () => {
  const {keyboardPose}=await import('../src/petKeyboard.ts');
  const hands=(pressedKeys,pulseId=1,last=pressedKeys.at(-1))=>keyboardPose({
    active:true,keyDetailAccess:true,pressedKeys,pulseId,lastKey:keySpecForCode(last),
  }).hands.map(k=>k?.code);
  assert.deepEqual(hands(['A','L']),['L','A']);
  assert.deepEqual(hands(['1','BACKSPACE']),['BACKSPACE','1']);
  assert.deepEqual(hands(['A','SHIFT'],1,'A'),[undefined,'A']);
  assert.deepEqual(hands(['L','A','SPACE'],1,'L'),['L','A']);
  assert.deepEqual(hands(['L','A','SPACE'],1,'SPACE'),['SPACE','A']);
  assert.deepEqual(hands(['SPACE']),['SPACE',undefined]);
  assert.deepEqual(hands(['SPACE'],2),[undefined,'SPACE']);
  for(const id of [1,2]) {
    assert.deepEqual(hands(['SPACE','L'],id),['L','SPACE']);
    assert.deepEqual(hands(['A','SPACE'],id),['SPACE','A']);
  }
});

test('a count, a revoked sample or an expired key never selects a made-up keycap', async () => {
  const {keyboardPose}=await import('../src/petKeyboard.ts');
  for(let pulseId=0;pulseId<20;pulseId++) {
    for(const sample of [{keyDetailAccess:false,pressedKeys:['1'],lastKey:keySpecForCode('ESC')},
      {keyDetailAccess:true,pressedKeys:[]}, {keyDetailAccess:true,pressedKeys:['OTHER']}, {}]) {
      const pose=keyboardPose({active:true,pulseId,...sample});
      assert.equal(pose.popKey,undefined);
      assert.deepEqual([...pose.activeKeySet],[]);
      assert.equal(pose.spacePressed,false);
      assert.equal(pose.leftTargetKey ?? pose.rightTargetKey,undefined);
      assert.deepEqual(pose.hands,[undefined,undefined]);
    }
    const space=keyboardPose({active:true,keyDetailAccess:true,pulseId,pressedKeys:['SPACE'],lastKey:keySpecForCode('SPACE')});
    assert.deepEqual([...space.activeKeySet],['SPACE']);
    assert.equal(space.popKey.label,'Space');
    assert.equal(space.spacePressed,true);
  }
});
