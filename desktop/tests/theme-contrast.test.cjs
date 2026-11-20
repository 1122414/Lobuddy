const test = require('node:test');
const assert = require('node:assert/strict');

test('atmosphere themes keep WCAG AA text contrast at the brightest backdrop point', async () => {
  const { ATMOSPHERE_THEMES, atmosphereReadingSurfaces, atmosphereTokens, contrastRatio } = await import('../src/theme.ts');
  assert.equal(new Set(ATMOSPHERE_THEMES.map(theme => theme.id)).size, ATMOSPHERE_THEMES.length);

  for (const theme of ATMOSPHERE_THEMES) {
    const p = theme.palette;
    const surfaces = atmosphereReadingSurfaces(theme);
    const onAccent = atmosphereTokens(theme)['--on-accent'];
    const pairs = [
      ['text on backdrop', p.text, surfaces.backdrop, 7],
      ['text on surface', p.text, surfaces.surface, 7],
      ['text on user bubble', p.text, surfaces.bubbleUser, 7],
      ['text on sidebar', p.text, surfaces.sidebar, 7],
      ['secondary on backdrop', p.textSecondary, surfaces.backdrop, 4.5],
      ['secondary on surface', p.textSecondary, surfaces.surface, 4.5],
      ['muted on backdrop', p.muted, surfaces.backdrop, 4.5],
      ['muted on surface', p.muted, surfaces.surface, 4.5],
      ['muted on subtle', p.muted, p.subtle, 4.5],
      ['accent text on surface', p.accent, surfaces.surface, 4.5],
      ['accent text on backdrop', p.accent, surfaces.backdrop, 4.5],
      ['button label on accent', onAccent, p.accent, 4.5],
      ['button label on gradient end', onAccent, p.accentEnd, 4.5],
      ['danger on surface', p.danger, surfaces.surface, 4.5],
      ['success on surface', p.success, surfaces.surface, 4.5],
      ['warning on surface', p.warning, surfaces.surface, 4.5],
    ];
    for (const [label, foreground, background, minimum] of pairs) {
      const ratio = contrastRatio(foreground, background);
      assert.ok(ratio >= minimum, `${theme.name} ${label}: ${ratio.toFixed(2)} < ${minimum}`);
    }
  }
});
