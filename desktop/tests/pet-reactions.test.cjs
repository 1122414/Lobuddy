const test = require('node:test');
const assert = require('node:assert/strict');

test('pet transient reactions cover all personas and avoid immediate repetition', async () => {
  const { pickReaction, isLateNight } = await import('../src/petReactions.ts');
  for (const persona of ['banter', 'buddy', 'calm']) {
    for (const kind of ['poke', 'shake', 'focus_done', 'late_night']) {
      const first = pickReaction(kind, persona, [], () => 0);
      assert.ok(first.length > 0, `${persona}:${kind} empty`);
      const second = pickReaction(kind, persona, [first], () => 0);
      assert.notEqual(second, first, `${persona}:${kind} repeated immediately`);
    }
  }
  assert.equal(isLateNight(22, 'early'), true);
  assert.equal(isLateNight(22, 'regular'), false);
  assert.equal(isLateNight(23, 'regular'), true);
  assert.equal(isLateNight(23, 'night_owl'), false);
  assert.equal(isLateNight(2, 'night_owl'), true);
});

test('app curiosity lines reference the target app and avoid immediate repetition', async () => {
  const { pickAppCuriosityLine } = await import('../src/petReactions.ts');
  for (const persona of ['banter', 'buddy', 'calm']) {
    for (const appName of ['Google Chrome', 'Cursor', '微信', '网易云音乐', 'Obsidian', '访达', 'Calculator']) {
      const first = pickAppCuriosityLine(appName, persona, [], () => 0);
      assert.ok(first.includes(appName), `${persona}:${appName} missing app name: ${first}`);
      const second = pickAppCuriosityLine(appName, persona, [first], () => 0);
      assert.notEqual(second, first, `${persona}:${appName} repeated immediately`);
    }
  }
});
