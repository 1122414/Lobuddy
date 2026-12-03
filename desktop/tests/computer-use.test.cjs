const test = require('node:test');
const assert = require('node:assert/strict');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const {
  ComputerUseController,
  formatObservationText,
  isAppBlocked,
  isForbiddenHotkey,
  isSecureElement,
  isSensitiveWebsiteUrl,
  normalizeComputerUseConfig,
  parseHotkeyCombo,
  shouldTriggerKillSwitch,
} = require('../dist-electron/desktop/electron/computer-use');

test('Computer Use guardrails enforce hard blocklists, sensitive URLs, secure fields, hotkeys, and kill-switch thresholds', () => {
  // Hard blocked apps & user blocklist
  assert.equal(isAppBlocked('Keychain Access'), true);
  assert.equal(isAppBlocked('钥匙串访问'), true);
  assert.equal(isAppBlocked('1Password'), true);
  assert.equal(isAppBlocked('SecurityAgent'), true);
  assert.equal(isAppBlocked('Notes', ['微信']), false);
  assert.equal(isAppBlocked('微信', ['微信']), true);

  // Sensitive URLs
  assert.equal(isSensitiveWebsiteUrl('https://github.com/1122414/Lobuddy'), false);
  assert.equal(isSensitiveWebsiteUrl('https://login.example.com/oauth'), true);
  assert.equal(isSensitiveWebsiteUrl('https://my.icbc.com.cn/account'), true);
  assert.equal(isSensitiveWebsiteUrl('http://localhost:3000/'), true);

  // Secure fields
  assert.equal(isSecureElement({ role: 'AXSecureTextField', title: '' }), true);
  assert.equal(isSecureElement({ role: 'AXTextField', title: '请输入密码' }), true);
  assert.equal(isSecureElement({ role: 'AXButton', title: '新建备忘录' }), false);

  // Hotkeys
  assert.ok(parseHotkeyCombo(['cmd', 'c']));
  assert.equal(isForbiddenHotkey(['cmd', 'c']), false);
  assert.equal(isForbiddenHotkey(['cmd', 'ctrl', 'q']), true);
  assert.equal(isForbiddenHotkey(['cmd', 'opt', 'esc']), true);

  // Kill switch: moving physical mouse NEVER aborts (virtual cursor is independent); Esc stops immediately
  assert.equal(shouldTriggerKillSwitch({ expectedPos: { x: 100, y: 100 }, actualPos: { x: 800, y: 600 }, escPressed: false }), null);
  assert.equal(shouldTriggerKillSwitch({ escPressed: true }), 'esc');

  // Config normalization
  const cfg = normalizeComputerUseConfig({ enabled: true, approvalMode: 'step', visionMode: 'ax_only', maxActionsPerTurn: 999, blockedApps: ['WeChat', 'WeChat', ''] });
  assert.equal(cfg.approvalMode, 'step');
  assert.equal(cfg.visionMode, 'ax_only');
  assert.equal(cfg.maxActionsPerTurn, 45);
  assert.deepEqual(cfg.blockedApps, ['WeChat']);
});

test('ComputerUseController observes, clicks by element_id, pastes Chinese safely, blocks secure fields, and aborts on user takeover', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'lobuddy-cu-test-'));
  let frontApp = 'Notes';
  let browserUrl;
  let clip = 'original-clipboard-value';
  const clicks = [];
  const keysPressed = [];
  const clickEffects = [];
  const targetBadges = [];
  const virtualMoves = [];
  const openedUrls = [];
  const warpedPositions = [];
  let axPressedIds = [];
  let overlayShown = 0;
  let overlayHidden = 0;
  let badgeHidden = 0;
  const states = [];

  let cursor = { x: 500, y: 400 };
  let escDown = false;
  const mockNative = {
    preflightScreenCapture: () => true,
    isAccessibilityTrusted: () => true,
    isEscPressed: () => escDown,
    getMouseLocation: () => cursor,
    warpMouse: (x, y) => { cursor = { x, y }; warpedPositions.push({ x, y }); },
    pressAxElement: id => { axPressedIds.push(id); return id === 1; },
    moveMouse: (x, y) => { cursor = { x, y }; },
    clickMouse: (x, y, button, count) => clicks.push({ x, y, button, count }),
    dragMouse: async (_fx, _fy, tx, ty) => { cursor = { x: tx, y: ty }; },
    scrollWheel: () => undefined,
    pressKey: (vk, flags) => keysPressed.push({ vk, flags }),
  };

  const controller = new ComputerUseController({
    dataDir: dir,
    getPetIconDataUrl: async () => 'data:image/png;base64,AAAA',
    getScreenSize: () => ({ width: 1440, height: 900 }),
    native: mockNative,
    onStateChange: s => states.push(s.status),
    showOverlay: () => { overlayShown += 1; },
    hideOverlay: () => { overlayHidden += 1; },
    showTargetBadge: b => targetBadges.push(b),
    hideTargetBadge: () => { badgeHidden += 1; },
    moveVirtualCursor: pt => virtualMoves.push(pt),
    showClickEffect: e => clickEffects.push(e),
    openExternalUrl: async u => { openedUrls.push(u); },
    clipboardRead: () => clip,
    clipboardWrite: val => { clip = val; },
    probeFrontApp: async () => frontApp,
    probeBrowserUrl: async () => browserUrl,
    probeWindowBounds: async () => ({ x: 120, y: 80, width: 900, height: 640 }),
    probeAxElements: async () => [
      { id: 1, role: 'AXButton', title: '新建备忘录', x: 100, y: 200, w: 80, h: 30, cx: 140, cy: 215, secure: false },
      { id: 2, role: 'AXSecureTextField', title: '', x: 300, y: 300, w: 200, h: 30, cx: 400, cy: 315, secure: true },
    ],
    captureScreen: async () => ({
      dataBase64: Buffer.from('fake-jpeg-bytes').toString('base64'),
      mediaType: 'image/jpeg',
      width: 1280,
      height: 800,
      ocrLines: [
        { text: '今天 lobuddy 成功添加了 computer use 功能', cx: 520, cy: 180 },
        { text: 'should-be-filtered-inside-password-box', cx: 380, cy: 315 },
      ],
    }),
  });

  try {
    // 1. Observe returns AXTree + JPEG screenshot + OCR (with secure box filtered) + pins target badge
    const obs = await controller.execute({ action: 'observe', reason: '查看当前备忘录窗口' });
    assert.equal(obs.ok, true);
    assert.ok(obs.image);
    assert.match(obs.text, /#1 \[AXButton\] "新建备忘录" @ \(140, 215\)/);
    assert.match(obs.text, /REDACTED_SECURE_FIELD/);
    assert.match(obs.text, /今天 lobuddy 成功添加了 computer use 功能/);
    assert.doesNotMatch(obs.text, /should-be-filtered-inside-password-box/);
    assert.ok(overlayShown >= 1);
    assert.ok(targetBadges.length >= 1);
    assert.equal(targetBadges[0].appName, 'Notes');
    assert.equal(targetBadges[0].petIconDataUrl, 'data:image/png;base64,AAAA');

    // 2. Click by element_id glides independent virtual cursor & uses AXPress (0 physical mouse movement!)
    const clicked = await controller.execute({ action: 'click', element_id: 1, reason: '点击新建备忘录' });
    assert.equal(clicked.ok, true);
    assert.deepEqual(axPressedIds, [1]);
    assert.equal(clicks.length, 0); // AXPress handled it without touching physical mouse!
    assert.deepEqual(cursor, { x: 500, y: 400 }); // Physical cursor untouched
    assert.ok(virtualMoves.length > 0);
    assert.ok(clickEffects.some(e => e.x === 140 && e.y === 215 && e.kind === 'click' && e.petIconDataUrl === 'data:image/png;base64,AAAA'));

    // 2b. Coordinate click uses atomic event + instantly restores physical mouse back to (500, 400)
    const coordClick = await controller.execute({ action: 'click', x: 320, y: 260, reason: '点页面位置' });
    assert.equal(coordClick.ok, true);
    assert.equal(clicks.length, 1);
    assert.deepEqual(clicks[0], { x: 320, y: 260, button: 'left', count: 1 });
    assert.deepEqual(warpedPositions.at(-1), { x: 500, y: 400 });

    // 2c. open_url opens public Bilibili search directly, and blocks sensitive login URLs
    const opened = await controller.execute({ action: 'open_url', url: 'https://search.bilibili.com/all?keyword=明日方舟', reason: '打开 B 站搜索' });
    assert.equal(opened.ok, true);
    assert.deepEqual(openedUrls, ['https://search.bilibili.com/all?keyword=明日方舟']);
    const blockedOpen = await controller.execute({ action: 'open_url', url: 'https://login.bank.example.com/auth', reason: '打开登录页' });
    assert.equal(blockedOpen.ok, false);
    assert.equal(blockedOpen.blocked, true);

    // 3. Attempting to click secure field #2 is strictly blocked
    const secClick = await controller.execute({ action: 'click', element_id: 2, reason: '点密码框' });
    assert.equal(secClick.ok, false);
    assert.match(secClick.text, /禁止自动点击或输入/);

    // 4. Typing Chinese uses clipboard paste and restores user's original clipboard!
    const typed = await controller.execute({ action: 'type', text: '今天记得整理周报', reason: '输入待办内容' });
    assert.equal(typed.ok, true);
    assert.equal(clip, 'original-clipboard-value');
    assert.ok(keysPressed.some(k => k.vk === 9)); // Cmd+V

    // 5. Hard-blocked app refuses observation
    frontApp = '1Password';
    const blockedApp = await controller.execute({ action: 'observe', reason: '查看窗口' });
    assert.equal(blockedApp.ok, false);
    assert.equal(blockedApp.blocked, true);

    // 6. Sensitive browser page refuses observation
    frontApp = 'Safari';
    browserUrl = 'https://login.bank.example.com/auth';
    const blockedUrl = await controller.execute({ action: 'observe', reason: '查看网页' });
    assert.equal(blockedUrl.ok, false);
    assert.equal(blockedUrl.blocked, true);

    // 7. Moving physical mouse does NOT interrupt wait; pressing Esc triggers live Kill Switch -> USER_TAKEOVER
    frontApp = 'Notes';
    browserUrl = undefined;
    const waitOkPromise = controller.execute({ action: 'wait', wait_ms: 150, reason: '等待页面加载' });
    setTimeout(() => { cursor = { x: 980, y: 760 }; }, 40);
    const waitOk = await waitOkPromise;
    assert.equal(waitOk.ok, true);

    const waitEscPromise = controller.execute({ action: 'wait', wait_ms: 400, reason: '等待页面加载' });
    setTimeout(() => { escDown = true; }, 60);
    const taken = await waitEscPromise;
    escDown = false;
    assert.equal(taken.ok, false);
    assert.equal(taken.abortedByUser, true);
    assert.match(taken.text, /USER_TAKEOVER/);
    assert.ok(overlayHidden >= 1);
    assert.ok(badgeHidden >= 1);
    assert.ok(states.includes('stopped_by_user'));

    // Direct text formatter check
    const formatted = formatObservationText({
      frontApp: 'Notes',
      screenWidth: 1440,
      screenHeight: 900,
      imageWidth: 1280,
      imageHeight: 800,
      elements: [],
    });
    assert.match(formatted, /1440x900/);
  } finally {
    controller.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
