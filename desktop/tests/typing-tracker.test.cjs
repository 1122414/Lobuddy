const test = require('node:test');
const assert = require('node:assert/strict');
const { mkdtempSync, readFileSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const {
  computeKeystrokeDelta,
  crossedMilestone,
  keySpecForCode,
  localDayKey,
  MAC_KEY_CATALOG,
  TypingTracker,
  typingIntensityFor,
  typingTierFor,
} = require('../dist-electron/desktop/electron/typing-tracker');

test('typing counter helpers handle wraparound, spike clamping, tiers, intensity, and milestones', () => {
  assert.equal(computeKeystrokeDelta(100, 100), 0);
  assert.equal(computeKeystrokeDelta(100, 107), 7);
  // uint32 wraparound
  assert.equal(computeKeystrokeDelta(0xfffffffd, 3), 6);
  // Huge jump (wake/reset) clamped safely to 0
  assert.equal(computeKeystrokeDelta(100, 9999), 0);
  assert.equal(computeKeystrokeDelta(9999, 100), 0);

  assert.equal(typingTierFor(0), 0);
  assert.equal(typingTierFor(199), 0);
  assert.equal(typingTierFor(200), 1);
  assert.equal(typingTierFor(1000), 2);
  assert.equal(typingTierFor(3000), 3);
  assert.equal(typingTierFor(7000), 4);

  assert.equal(typingIntensityFor(300, false), 'idle');
  assert.equal(typingIntensityFor(30, true), 'light');
  assert.equal(typingIntensityFor(120, true), 'steady');
  assert.equal(typingIntensityFor(240, true), 'fever');

  assert.equal(crossedMilestone(495, 502, []), 500);
  assert.equal(crossedMilestone(502, 510, [500]), undefined);
  assert.equal(crossedMilestone(990, 2005, [500]), 2000);
  assert.equal(crossedMilestone(495, 502, [500]), undefined);
});

test('an authorised first tap after idle and a fast space between letters both reach the display', t => {
  const dir = mkdtempSync(join(tmpdir(), 'lobuddy-typing-'));
  t.mock.timers.enable({apis:['setTimeout','Date'],now:Date.UTC(2026,11,20,12)});
  const states=[];
  let count=10, pressedKeys=[];
  const tracker=new TypingTracker({dataDir:dir,onState:s=>states.push(s),
    sampler:()=>({keyDownCount:count,keyDetailAccess:true,pressedKeys,secondsSinceLastKeyDown:0})});
  try {
    tracker.setEnabled(true);
    t.mock.timers.tick(121);
    for(const code of ['SPACE','A','SPACE','L']) {
      count++;
      pressedKeys=[code];
      t.mock.timers.tick(23);
      assert.equal(states.at(-1).lastKey?.code,code);
      assert.deepEqual(states.at(-1).pressedKeys,[code]);
      pressedKeys=[];
      t.mock.timers.tick(21);
      assert.equal(states.at(-1).lastKey?.code,code);
      assert.deepEqual(states.at(-1).pressedKeys,[]);
    }
    assert.equal(tracker.getState().todayCount,4);
    t.mock.timers.tick(600);
    assert.equal(tracker.getState().lastKey,undefined);
  } finally {tracker.stop();rmSync(dir,{recursive:true,force:true});}
});

test('space, held modifiers, unreadable taps and permission changes cannot replay the previous label', () => {
  const dir=mkdtempSync(join(tmpdir(), 'lobuddy-typing-'));
  let time=1_000_000,count=0,access=true,pressedKeys=[];
  const tracker=new TypingTracker({dataDir:dir,now:()=>time,onState:()=>{},
    sampler:()=>({keyDownCount:count,secondsSinceLastKeyDown:.01,keyDetailAccess:access,pressedKeys}),
    requestKeyDetailAccess:()=>access});
  const next=(keys,delta=1,ms=30)=>{
    time+=ms;count+=delta;pressedKeys=keys;
    return tracker.pollOnce();
  };
  try {
    assert.equal(MAC_KEY_CATALOG.find(k=>k.vk===49).code,'SPACE');
    tracker.setEnabled(true);
    assert.equal(next(['A']).lastKey.code,'A');
    assert.equal(next([],0).lastKey.code,'A');
    assert.equal(next([]).lastKey,undefined,'a new count alone must clear the old key');
    assert.equal(next(['A','CMD']).lastKey.code,'A');
    assert.equal(next(['CMD','SPACE']).lastKey.code,'SPACE');
    assert.equal(next(['CMD'],0,600).lastKey?.code,'CMD');
    assert.equal(next(['SPACE']).lastKey.code,'SPACE');
    assert.equal(next(['SPACE'],0,640).lastKey.code,'SPACE');
    access=false;
    assert.equal(tracker.requestKeyDetailAccess(),false);
    assert.deepEqual(tracker.getState().pressedKeys,[]);
    assert.equal(tracker.getState().lastKey,undefined);
    assert.deepEqual(next(['A']).pressedKeys,[]);
    access=true;
    assert.equal(next([],0).lastKey,undefined);
    assert.equal(next(['A']).lastKey.code,'A');
    access=false;
    assert.equal(next(['A'],0).lastKey,undefined);
    assert.deepEqual(tracker.getState().pressedKeys,[]);
    tracker.setEnabled(false);
    assert.equal(tracker.getState().isTyping,false);
  } finally {tracker.stop();rmSync(dir,{recursive:true,force:true});}
});

test('TypingTracker tracks daily counts, cadence, real-time pressed keys, milestones, persistence, and midnight rollover', () => {
  const dir = mkdtempSync(join(tmpdir(), 'lobuddy-typing-'));
  try {
    let now = new Date(2026, 11, 2, 10, 0, 0, 0).getTime();
    let rawCounter = 1000;
    let keyDetailAccess = false;
    let pressedKeys = [];
    const states = [];
    const tracker = new TypingTracker({
      dataDir: dir,
      now: () => now,
      idlePollMs: 120,
      activePollMs: 35,
      sampler: () => ({
        keyDownCount: rawCounter,
        secondsSinceLastKeyDown: 0.1,
        keyDetailAccess,
        pressedKeys,
      }),
      requestKeyDetailAccess: () => {
        keyDetailAccess = true;
        return true;
      },
      onState: state => states.push(state),
    });

    tracker.setEnabled(true);
    assert.equal(tracker.available, true);
    assert.equal(tracker.getState().keyDetailAccess, false);
    assert.equal(tracker.getState().todayCount, 0);
    assert.equal(tracker.getState().isTyping, false);

    // Grant Input Monitoring access and press real keys (D + SPACE)
    assert.equal(tracker.requestKeyDetailAccess(), true);
    assert.equal(tracker.getState().keyDetailAccess, true);
    assert.deepEqual(keySpecForCode('D'), { code: 'D', label: 'D', side: 'left' });

    // Burst of 12 keys within 1s -> steady/fever active typing with live pressed key
    now += 250;
    rawCounter += 12;
    pressedKeys = ['D'];
    let st = tracker.pollOnce();
    assert.equal(st.todayCount, 12);
    assert.equal(st.isTyping, true);
    assert.equal(st.pulseId, 1);
    assert.deepEqual(st.pressedKeys, ['D']);
    assert.deepEqual(st.lastKey, { code: 'D', label: 'D', side: 'left' });
    assert.ok(st.kpm >= 220);
    assert.equal(st.intensity, 'fever');
    assert.equal(tracker.isActivelyTyping(), true);

    // Key released -> lastKey briefly lingers, then clears after idle
    pressedKeys = [];
    now += 3000;
    st = tracker.pollOnce();
    assert.equal(st.isTyping, false);
    assert.equal(st.intensity, 'idle');
    assert.deepEqual(st.pressedKeys, []);
    assert.equal(st.lastKey, undefined);
    assert.equal(tracker.isActivelyTyping(), false);

    // Cross 500 milestone in steps of <= 200
    for (let i = 0; i < 4; i++) {
      now += 250;
      rawCounter += 130;
      st = tracker.pollOnce();
    }
    assert.equal(st.todayCount, 532);
    assert.equal(st.tier, 1);
    assert.equal(st.milestone, 500);

    // Next poll does not re-fire 500 milestone
    now += 250;
    rawCounter += 5;
    st = tracker.pollOnce();
    assert.equal(st.milestone, undefined);

    tracker.stop();

    // Persistence verified across restart on the same day, and NEVER stores key details on disk
    const saved = JSON.parse(readFileSync(join(dir, 'typing-stats.json'), 'utf8'));
    assert.equal(saved.day, localDayKey(now));
    assert.equal(saved.count, 537);
    assert.deepEqual(saved.milestones, [500]);
    assert.equal('pressedKeys' in saved, false);
    assert.equal('lastKey' in saved, false);

    const tracker2 = new TypingTracker({
      dataDir: dir,
      now: () => now,
      sampler: () => ({ keyDownCount: rawCounter, secondsSinceLastKeyDown: 0.1, keyDetailAccess: true, pressedKeys: [] }),
      onState: () => undefined,
    });
    assert.equal(tracker2.getState().todayCount, 537);
    assert.equal(tracker2.getState().tier, 1);

    // Next day midnight rollover resets today's count cleanly
    tracker2.setEnabled(true);
    now = new Date(2026, 11, 3, 0, 1, 0, 0).getTime();
    rawCounter += 3;
    const nextDayState = tracker2.pollOnce();
    assert.equal(nextDayState.todayCount, 3);
    assert.equal(nextDayState.tier, 0);
    tracker2.stop();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
