const test = require('node:test');
const assert = require('node:assert/strict');
const {
  buildDockTargets,
  detectDockEdge,
  parseDockPlistJson,
  parseFrontAppName,
  parseVisibleProcessList,
  PetRoamController,
  pickNextRoamDestination,
} = require('../dist-electron/desktop/electron/pet-roam');

test('macOS app discovery parses visible processes and Dock plist while filtering self and system daemons', () => {
  const visible = parseVisibleProcessList(
    'ASN:0x0-0x1-"Lobuddy": ASN:0x0-0x2-"Google_Chrome": ASN:0x0-0x3-"微信": ASN:0x0-0x4-"Electron": ASN:0x0-0x5-"Cursor": ASN:0x0-0x6-"访达":',
  );
  assert.deepEqual(visible, ['Google Chrome', '微信', 'Cursor', '访达']);

  assert.equal(parseFrontAppName('"LSDisplayName"="Obsidian"\n'), 'Obsidian');
  assert.equal(parseFrontAppName('"LSDisplayName"="Lobuddy"\n'), undefined);

  const dock = parseDockPlistJson(
    JSON.stringify({
      orientation: 'left',
      tilesize: 56,
      'persistent-apps': [
        { 'tile-data': { 'file-label': 'Safari' } },
        { 'tile-data': { 'file-label': 'Lobuddy' } },
        { 'tile-data': { 'file-label': '网易云音乐' } },
      ],
    }),
  );
  assert.deepEqual(dock, { apps: ['Safari', '网易云音乐'], orientation: 'left', tileSize: 56 });
});

test('Dock targets align next to app icons and stay clamped within workArea for bottom, left, and right Docks', () => {
  const bounds = { x: 0, y: 0, width: 1512, height: 982 };
  const bottomWork = { x: 0, y: 38, width: 1512, height: 874 };
  assert.equal(detectDockEdge(bounds, bottomWork), 'bottom');

  const bottomTargets = buildDockTargets({
    dockApps: ['Safari', 'Cursor', '微信'],
    runningApps: ['访达', '微信', 'Obsidian'],
    frontApp: 'Cursor',
    bounds,
    workArea: bottomWork,
    petSize: { width: 300, height: 340 },
  });
  assert.equal(bottomTargets[0].name, '访达');
  assert.equal(bottomTargets.some(t => t.name === 'Cursor' && t.isFront), true);
  assert.equal(bottomTargets.some(t => t.name === 'Obsidian' && t.isRunning), true);
  for (const target of bottomTargets) {
    assert.ok(target.petPoint.x >= bottomWork.x && target.petPoint.x + 300 <= bottomWork.x + bottomWork.width);
    assert.ok(target.petPoint.y >= bottomWork.y && target.petPoint.y + 340 <= bottomWork.y + bottomWork.height);
  }

  const leftWork = { x: 74, y: 38, width: 1438, height: 944 };
  assert.equal(detectDockEdge(bounds, leftWork), 'left');
  const leftTargets = buildDockTargets({
    dockApps: ['Terminal', 'Notes'],
    runningApps: ['Terminal'],
    bounds,
    workArea: leftWork,
    petSize: { width: 300, height: 340 },
    orientation: 'left',
  });
  assert.equal(leftTargets[0].dockEdge, 'left');
  assert.equal(leftTargets[0].petPoint.x, leftWork.x);

  const rightWork = { x: 0, y: 38, width: 1438, height: 944 };
  assert.equal(detectDockEdge(bounds, rightWork), 'right');
  const rightTargets = buildDockTargets({
    dockApps: ['Slack'],
    runningApps: ['Slack'],
    bounds,
    workArea: rightWork,
    petSize: { width: 300, height: 340 },
    orientation: 'right',
  });
  assert.equal(rightTargets[0].dockEdge, 'right');
  assert.equal(rightTargets[0].petPoint.x, rightWork.x + rightWork.width - 300);
});

test('roam destination picks distinct app targets and falls back cleanly to desktop stroll', () => {
  const workArea = { x: 0, y: 38, width: 1512, height: 874 };
  const current = { x: 1180, y: 540, width: 300, height: 340 };
  const targets = buildDockTargets({
    dockApps: ['Safari', 'Cursor'],
    runningApps: ['Cursor'],
    frontApp: 'Cursor',
    bounds: { x: 0, y: 0, width: 1512, height: 982 },
    workArea,
    petSize: { width: 300, height: 340 },
  });

  const picked = pickNextRoamDestination({
    targets,
    currentBounds: current,
    workArea,
    lastAppName: 'Safari',
    random: () => 0.1,
  });
  assert.equal(picked.kind, 'app');
  assert.equal(picked.appName, 'Cursor');

  const stroll = pickNextRoamDestination({
    targets: [],
    currentBounds: current,
    workArea,
    random: () => 0.25,
  });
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
