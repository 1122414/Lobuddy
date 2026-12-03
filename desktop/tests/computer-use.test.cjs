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

  // Kill switch
  assert.equal(shouldTriggerKillSwitch({ expectedPos: { x: 100, y: 100 }, actualPos: { x: 110, y: 105 }, escPressed: false }), null);
  assert.equal(shouldTriggerKillSwitch({ expectedPos: { x: 100, y: 100 }, actualPos: { x: 140, y: 100 }, escPressed: false }), 'mouse_moved');
  assert.equal(shouldTriggerKillSwitch({ expectedPos: { x: 100, y: 100 }, actualPos: { x: 100, y: 100 }, escPressed: true }), 'esc');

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
  let overlayShown = 0;
  let overlayHidden = 0;
  const states = [];

  let cursor = { x: 500, y: 400 };
  let escDown = false;
  const mockNative = {
    preflightScreenCapture: () => true,
    isAccessibilityTrusted: () => true,
    isEscPressed: () => escDown,
    getMouseLocation: () => cursor,
    moveMouse: (x, y) => { cursor = { x, y }; },
    clickMouse: (x, y, button, count) => clicks.push({ x, y, button, count }),
    dragMouse: async (_fx, _fy, tx, ty) => { cursor = { x: tx, y: ty }; },
    scrollWheel: () => undefined,
    pressKey: (vk, flags) => keysPressed.push({ vk, flags }),
  };

  const controller = new ComputerUseController({
    dataDir: dir,
    getScreenSize: () => ({ width: 1440, height: 900 }),
    native: mockNative,
    onStateChange: s => states.push(s.status),
    showOverlay: () => { overlayShown += 1; },
    hideOverlay: () => { overlayHidden += 1; },
    clipboardRead: () => clip,
    clipboardWrite: val => { clip = val; },
    probeFrontApp: async () => frontApp,
    probeBrowserUrl: async () => browserUrl,
    probeAxElements: async () => [
      { id: 1, role: 'AXButton', title: '新建备忘录', x: 100, y: 200, w: 80, h: 30, cx: 140, cy: 215, secure: false },
      { id: 2, role: 'AXSecureTextField', title: '', x: 300, y: 300, w: 200, h: 30, cx: 400, cy: 315, secure: true },
    ],
    captureScreen: async () => ({
      dataBase64: Buffer.from('fake-jpeg-bytes').toString('base64'),
      mediaType: 'image/jpeg',
      width: 1280,
      height: 800,
    }),
  });

  try {
    // 1. Observe returns AXTree + JPEG screenshot
    const obs = await controller.execute({ action: 'observe', reason: '查看当前备忘录窗口' });
    assert.equal(obs.ok, true);
    assert.ok(obs.image);
    assert.match(obs.text, /#1 \[AXButton\] "新建备忘录" @ \(140, 215\)/);
    assert.match(obs.text, /REDACTED_SECURE_FIELD/);
    assert.ok(overlayShown >= 1);

    // 2. Click by element_id hits exact center (140, 215)
    const clicked = await controller.execute({ action: 'click', element_id: 1, reason: '点击新建备忘录' });
    assert.equal(clicked.ok, true);
    assert.equal(clicks.length, 1);
    assert.deepEqual(clicks[0], { x: 140, y: 215, button: 'left', count: 1 });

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

    // 7. Physical mouse move during wait triggers live Kill Switch -> USER_TAKEOVER
    frontApp = 'Notes';
    browserUrl = undefined;
    const waitPromise = controller.execute({ action: 'wait', wait_ms: 400, reason: '等待页面加载' });
    setTimeout(() => { cursor = { x: 980, y: 760 }; }, 60);
    const taken = await waitPromise;
    assert.equal(taken.ok, false);
    assert.equal(taken.abortedByUser, true);
    assert.match(taken.text, /USER_TAKEOVER/);
    assert.ok(overlayHidden >= 1);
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
