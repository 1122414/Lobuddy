const test = require('node:test');
const assert = require('node:assert/strict');
const { mkdtempSync, mkdirSync, writeFileSync, rmSync } = require('node:fs');
const { createHash } = require('node:crypto');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');
const sharp = require('sharp');
const {
  isCodex8x11Atlas,
  petIconSignature,
  renderPetAppIcons,
  validatePetAtlasHint,
} = require('../dist-electron/desktop/electron/pet-icon');

test('pet-linked app icons render distinct Dock and Tray PNGs for built-in and custom pets', async () => {
  const bundle = resolve(__dirname, '../dist');
  const temp = mkdtempSync(join(tmpdir(), 'lobuddy-pet-icon-'));
  try {
    const v2 = await renderPetAppIcons({
      preferences: { sprite: 'skadi-v2', accent: '#367572', side: '#162338' },
      bundle,
      data: temp,
    });
    const classic = await renderPetAppIcons({
      preferences: { sprite: 'skadi', accent: '#f0c340', side: '#1a140c' },
      bundle,
      data: temp,
    });

    const v2DockMeta = await sharp(v2.dockPng).metadata();
    const v2TrayMeta = await sharp(v2.trayPng).metadata();
    assert.equal(v2DockMeta.format, 'png');
    assert.equal(v2DockMeta.width, 512);
    assert.equal(v2DockMeta.height, 512);
    assert.equal(v2TrayMeta.format, 'png');
    assert.equal(v2TrayMeta.width, 44);
    assert.equal(v2TrayMeta.height, 44);
    assert.notEqual(v2.signature, classic.signature);
    assert.equal(Buffer.compare(v2.dockPng, classic.dockPng) !== 0, true);

    // Custom single pet image stored under data/pet-images/<sha256>
    const customBytes = await sharp({
      create: { width: 256, height: 256, channels: 4, background: { r: 245, g: 130, b: 90, alpha: 1 } },
    }).png().toBuffer();
    const imageId = createHash('sha256').update(customBytes).digest('hex');
    mkdirSync(join(temp, 'pet-images'), { recursive: true });
    writeFileSync(join(temp, 'pet-images', imageId), customBytes);

    const custom = await renderPetAppIcons({
      preferences: { sprite: 'custom', image_id: imageId, accent: '#7ea6ff', side: '#0f141e' },
      bundle,
      data: temp,
    });
    const customMeta = await sharp(custom.dockPng).metadata();
    assert.equal(customMeta.width, 512);
    assert.equal(customMeta.height, 512);
    assert.equal(Buffer.compare(custom.dockPng, v2.dockPng) !== 0, true);
    assert.equal(Buffer.compare(custom.trayPng, v2.trayPng) !== 0, true);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test('atlas detection and hint validation enforce safe bounds', () => {
  assert.equal(isCodex8x11Atlas(1536, 2288), true);
  assert.equal(isCodex8x11Atlas(512, 512), false);
  const validId = 'a'.repeat(64);
  assert.deepEqual(validatePetAtlasHint({ imageId: validId, mode: 'atlas-custom', cols: 6, rows: 4 }), {
    imageId: validId,
    mode: 'atlas-custom',
    cols: 6,
    rows: 4,
  });
  assert.notEqual(
    petIconSignature({ sprite: 'custom', image_id: validId }, { imageId: validId, mode: 'single' }),
    petIconSignature({ sprite: 'custom', image_id: validId }, { imageId: validId, mode: 'atlas-8x11' }),
  );
  for (const bad of [null, {}, { imageId: 'bad', mode: 'single' }, { imageId: validId, mode: 'evil' }]) {
    assert.throws(() => validatePetAtlasHint(bad));
  }
});
