const test = require('node:test');
const assert = require('node:assert/strict');
const { mkdtempSync, readFileSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const {
  computeKeystrokeDelta,
  crossedMilestone,
  localDayKey,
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

test('TypingTracker tracks daily counts, cadence, milestones, persistence, and midnight rollover', () => {
  const dir = mkdtempSync(join(tmpdir(), 'lobuddy-typing-'));
  try {
    let now = new Date(2026, 11, 2, 10, 0, 0, 0).getTime();
    let rawCounter = 1000;
    const states = [];
    const tracker = new TypingTracker({
      dataDir: dir,
      now: () => now,
      pollMs: 250,
      sampler: () => ({ keyDownCount: rawCounter, secondsSinceLastKeyDown: 0.1 }),
      onState: state => states.push(state),
    });

    tracker.setEnabled(true);
    assert.equal(tracker.available, true);
    assert.equal(tracker.getState().todayCount, 0);
    assert.equal(tracker.getState().isTyping, false);

    // Burst of 12 keys within 1s -> steady/fever active typing
    now += 250;
    rawCounter += 12;
    let st = tracker.pollOnce();
    assert.equal(st.todayCount, 12);
    assert.equal(st.isTyping, true);
    assert.equal(st.pulseId, 1);
    assert.ok(st.kpm >= 220);
    assert.equal(st.intensity, 'fever');
    assert.equal(tracker.isActivelyTyping(), true);

    // After 3 seconds of inactivity -> returns to idle
    now += 3000;
    st = tracker.pollOnce();
    assert.equal(st.isTyping, false);
    assert.equal(st.intensity, 'idle');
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

    // Persistence verified across restart on the same day
    const saved = JSON.parse(readFileSync(join(dir, 'typing-stats.json'), 'utf8'));
    assert.equal(saved.day, localDayKey(now));
    assert.equal(saved.count, 537);
    assert.deepEqual(saved.milestones, [500]);

    const tracker2 = new TypingTracker({
      dataDir: dir,
      now: () => now,
      pollMs: 250,
      sampler: () => ({ keyDownCount: rawCounter, secondsSinceLastKeyDown: 0.1 }),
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
