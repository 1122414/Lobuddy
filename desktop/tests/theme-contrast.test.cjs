const test = require('node:test');
const assert = require('node:assert/strict');

test('atmosphere themes keep WCAG AA text contrast across the whole glow intensity slider', async () => {
  const { ATMOSPHERE_THEMES, atmosphereBoost, atmosphereContrastFailures, atmosphereMaxBoost } = await import('../src/theme.ts');
  assert.equal(new Set(ATMOSPHERE_THEMES.map(theme => theme.id)).size, ATMOSPHERE_THEMES.length);

  for (const theme of ATMOSPHERE_THEMES) {
    const max = atmosphereMaxBoost(theme);
    assert.ok(max >= 1, `${theme.name} cannot reach its designed glow: max ${max.toFixed(2)}`);
    for (const intensity of [0, 0.25, 0.5, 0.8, 1]) {
      assert.deepEqual(atmosphereContrastFailures(theme, atmosphereBoost(theme, intensity)), [], `${theme.name} at ${intensity * 100}%`);
    }
  }
});
