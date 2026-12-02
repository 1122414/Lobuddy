const test = require('node:test');
const assert = require('node:assert/strict');
const {
  buildDockTargets,
  detectDockEdge,
  parseDockPlistXml,
  parseExactDockItemsJson,
  parseForegroundAppsFromLsappinfo,
  parseFrontAppName,
  parseVisibleProcessList,
  PetRoamController,
  pickNextRoamDestination,
} = require('../dist-electron/desktop/electron/pet-roam');

test('macOS Dock XML plist and lsappinfo Foreground ASN parsing handle nested arrays, binary data, and launch order', () => {
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
  <key>tilesize</key><integer>53</integer>
  <key>show-recents</key><false/>
  <key>persistent-apps</key>
  <array>
    <dict><key>tile-data</key><dict><key>book</key><data>AAAA</data><key>nested</key><array><string>x</string></array><key>file-label</key><string>Safari浏览器</string></dict></dict>
    <dict><key>tile-data</key><dict><key>file-label</key><string>Cursor</string></dict></dict>
    <dict><key>tile-data</key><dict><key>file-label</key><string>Lobuddy</string></dict></dict>
    <dict><key>tile-data</key><dict><key>file-label</key><string>微信</string></dict></dict>
  </array>
  <key>persistent-others</key>
  <array>
    <dict><key>tile-type</key><string>directory-tile</string></dict>
  </array>
</dict></plist>`;

  const dock = parseDockPlistXml(xml);
  assert.deepEqual(dock, {
    persistentApps: ['Safari浏览器', 'Cursor', '微信'],
    recentApps: [],
    persistentOthersCount: 1,
    orientation: 'bottom',
    tileSize: 53,
    showRecents: false,
  });

  const lsapp = `
  1) "Lobuddy" ASN:0x0-0x999999:
      type="UIElement"
  2) "预览" ASN:0x0-0x882882:
      type="Foreground"
  3) "终端" ASN:0x0-0x24024:
      type="Foreground"
  4) "Helper" ASN:0x0-0x10010:
      type="BackgroundOnly"
`;
  const fg = parseForegroundAppsFromLsappinfo(lsapp);
  assert.deepEqual(fg.map(item => item.name), ['终端', '预览']);

  const visible = parseVisibleProcessList(
    'ASN:0x0-0x1-"Lobuddy": ASN:0x0-0x2-"Google_Chrome": ASN:0x0-0x3-"微信": ASN:0x0-0x4-"Electron":',
  );
  assert.deepEqual(visible, ['Google Chrome', '微信']);
  assert.equal(parseFrontAppName('"LSDisplayName"="Obsidian"\n'), 'Obsidian');
  assert.equal(parseFrontAppName('"LSDisplayName"="Lobuddy"\n'), undefined);
});

test('exact Accessibility Dock items and XML+ASN targets stay cleanly above Dock and clamped inside workArea', () => {
  const bounds = { x: 0, y: 0, width: 1512, height: 982 };
  const bottomWork = { x: 0, y: 38, width: 1512, height: 874 };
  assert.equal(detectDockEdge(bounds, bottomWork), 'bottom');

  const exact = parseExactDockItemsJson({
    jsonText: JSON.stringify([
      { name: '预览', subrole: 'AXApplicationDockItem', pos: [1100, 920], size: [54, 54] },
      { name: '废纸篓', subrole: 'AXTrashDockItem', pos: [1420, 920], size: [54, 54] },
    ]),
    runningApps: ['预览'],
    frontApp: '预览',
    bounds,
    workArea: bottomWork,
    petSize: { width: 300, height: 340 },
  });
  assert.equal(exact.length, 1);
  assert.equal(exact[0].name, '预览');
  assert.equal(exact[0].iconPoint.x, 1127);
  assert.equal(exact[0].petPoint.x, 1127 - 150);
  // Pet sits strictly above the Dock top edge (never sunken behind Dock glass).
  assert.ok(exact[0].petPoint.y + 340 < bottomWork.y + bottomWork.height);

  const bottomTargets = buildDockTargets({
    dockApps: ['Safari浏览器', 'Cursor', 'Google Chrome', '微信', 'Obsidian'],
    runningApps: ['访达', '终端', '预览'],
    persistentOthersCount: 0,
    showRecents: false,
    frontApp: 'Cursor',
    bounds,
    workArea: bottomWork,
    petSize: { width: 300, height: 340 },
    tileSize: 53,
  });
  assert.equal(bottomTargets[0].name, '访达');
  const chrome = bottomTargets.find(t => t.name === 'Google Chrome');
  const terminal = bottomTargets.find(t => t.name === '终端');
  const preview = bottomTargets.find(t => t.name === '预览');
  assert.ok(chrome && terminal && preview);
  assert.ok(chrome.iconPoint.x < terminal.iconPoint.x);
  assert.ok(terminal.iconPoint.x < preview.iconPoint.x);
  for (const target of bottomTargets) {
    assert.ok(target.petPoint.x >= bottomWork.x && target.petPoint.x + 300 <= bottomWork.x + bottomWork.width);
    assert.ok(target.petPoint.y >= bottomWork.y && target.petPoint.y + 340 < bottomWork.y + bottomWork.height);
  }
});

test('roam destination covers idle_musing, app_peek, and casual stroll modes', () => {
  const workArea = { x: 0, y: 38, width: 1512, height: 874 };
  const current = { x: 1180, y: 540, width: 300, height: 340 };
  const targets = buildDockTargets({
    dockApps: ['Safari浏览器', 'Cursor', '微信', 'Obsidian'],
    runningApps: ['Cursor', '预览'],
    frontApp: 'Cursor',
    bounds: { x: 0, y: 0, width: 1512, height: 982 },
    workArea,
    petSize: { width: 300, height: 340 },
  });

  const musing = pickNextRoamDestination({ targets, currentBounds: current, workArea, random: () => 0.1 });
  assert.equal(musing.kind, 'idle_musing');

  const appPeek = pickNextRoamDestination({ targets, currentBounds: current, workArea, lastAppName: 'Safari浏览器', random: () => 0.45 });
  assert.equal(appPeek.kind, 'app');
  assert.ok(appPeek.appName);

  const stroll = pickNextRoamDestination({ targets, currentBounds: current, workArea, random: () => 0.85 });
  assert.equal(stroll.kind, 'stroll');
  assert.ok(stroll.petPoint.x >= workArea.x && stroll.petPoint.x + current.width <= workArea.x + workArea.width);
  assert.ok(stroll.petPoint.y >= workArea.y && stroll.petPoint.y + current.height <= workArea.y + workArea.height);
});

test('PetRoamController stops cleanly when toggled off', () => {
  const states = [];
  const controller = new PetRoamController({
    getPetBounds: () => ({ x: 500, y: 500, width: 300, height: 340 }),
    setPetPosition: () => {},
    getActiveDisplay: () => ({
      bounds: { x: 0, y: 0, width: 1512, height: 982 },
      workArea: { x: 0, y: 38, width: 1512, height: 874 },
    }),
    isCursorOverPet: () => false,
    isBusyOrBlocked: () => false,
    onState: s => states.push(s),
    onSavePosition: () => {},
  });
  controller.setEnabled(true);
  controller.setEnabled(false);
  controller.stop();
  assert.equal(states.every(s => s.phase === 'idle'), true);
});
