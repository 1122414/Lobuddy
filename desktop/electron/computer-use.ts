import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { promisify } from 'node:util';
import type {
  ComputerUseApprovalMode,
  ComputerUseConfig,
  ComputerUseLiveState,
  ComputerUsePermissions,
  ComputerUseSnapshot,
  ComputerUseVisionMode,
} from '../../shared/desktop-api';

const execFileAsync = promisify(execFile);

export const HARD_BLOCKED_APPS: readonly string[] = [
  'Keychain Access',
  '钥匙串访问',
  'Passwords',
  '密码',
  '1Password',
  'Bitwarden',
  'KeePassXC',
  'Dashlane',
  'LastPass',
  'SecurityAgent',
  'CoreServicesUIAgent',
];

const HARD_BLOCKED_PATTERNS: readonly RegExp[] = [
  /keychain|钥匙串/i,
  /^passwords$|^密码$/i,
  /1password|bitwarden|keepass|dashlane|lastpass|enpass|roboform/i,
  /securityagent|authengine/i,
];

const SENSITIVE_URL_PATTERNS: readonly RegExp[] = [
  /(?:^|\.)(?:bank|icbc|ccb|abchina|boc|cmbchina|commbank|chase|wellsfargo|bankofamerica|citibank|hsbc|paypal|alipay|tenpay|stripe|coinbase|binance|okx)\./i,
  /(?:^|[./-])(?:login|signin|sign-in|oauth|sso|auth|account|billing|checkout|payment|wallet|vault|2fa|mfa|password|passwd)(?:$|[./?-])/i,
];

const SECURE_TEXT_PATTERN = /password|passwd|passcode|pin\b|otp|验证码|密码|口令|密保|私钥|secret/i;

const BROWSER_URL_SCRIPTS: Record<string, string> = {
  Safari: 'tell application "Safari" to if (count of windows) > 0 then return URL of current tab of front window',
  'Google Chrome': 'tell application "Google Chrome" to if (count of windows) > 0 then return URL of active tab of front window',
  Arc: 'tell application "Arc" to if (count of windows) > 0 then return URL of active tab of front window',
  'Microsoft Edge': 'tell application "Microsoft Edge" to if (count of windows) > 0 then return URL of active tab of front window',
  'Brave Browser': 'tell application "Brave Browser" to if (count of windows) > 0 then return URL of active tab of front window',
};

// macOS virtual keycodes (Carbon HIToolbox Events.h)
const KEY_CODES: Record<string, number> = {
  a: 0, s: 1, d: 2, f: 3, h: 4, g: 5, z: 6, x: 7, c: 8, v: 9, b: 11, q: 12, w: 13, e: 14, r: 15,
  y: 16, t: 17, '1': 18, '2': 19, '3': 20, '4': 21, '6': 22, '5': 23, '=': 24, '9': 25, '7': 26,
  '-': 27, '8': 28, '0': 29, ']': 30, o: 31, u: 32, '[': 33, i: 34, p: 35,
  enter: 36, return: 36, l: 37, j: 38, "'": 39, k: 40, ';': 41, '\\': 42, ',': 43, '/': 44,
  n: 45, m: 46, '.': 47, tab: 48, space: 49, '`': 50, backspace: 51, delete: 51,
  esc: 53, escape: 53, forwarddelete: 117,
  f1: 122, f2: 120, f3: 99, f4: 118, f5: 96, f6: 97, f7: 98, f8: 100, f9: 101, f10: 109, f11: 103, f12: 111,
  left: 123, right: 124, down: 125, up: 126, home: 115, end: 119, pageup: 116, pagedown: 121,
};

const MODIFIER_FLAGS: Record<string, number> = {
  shift: 0x00020000,
  ctrl: 0x00040000,
  control: 0x00040000,
  opt: 0x00080000,
  option: 0x00080000,
  alt: 0x00080000,
  cmd: 0x00100000,
  command: 0x00100000,
  meta: 0x00100000,
};

const K_CG_EVENT_LEFT_MOUSE_DOWN = 1;
const K_CG_EVENT_LEFT_MOUSE_UP = 2;
const K_CG_EVENT_RIGHT_MOUSE_DOWN = 3;
const K_CG_EVENT_RIGHT_MOUSE_UP = 4;
const K_CG_EVENT_MOUSE_MOVED = 5;
const K_CG_EVENT_LEFT_MOUSE_DRAGGED = 6;
const K_CG_MOUSE_EVENT_CLICK_STATE = 1;
const K_CG_HID_EVENT_TAP = 0;
const K_CG_SCROLL_EVENT_UNIT_PIXEL = 0;
const K_CG_ESC_VK = 53;
const KILL_SWITCH_POLL_MS = 40;
const KILL_SWITCH_MOVE_THRESHOLD_PX = 24;

export const DEFAULT_COMPUTER_USE_CONFIG: ComputerUseConfig = {
  enabled: true,
  approvalMode: 'task',
  visionMode: 'auto',
  blockedApps: [],
  maxActionsPerTurn: 25,
};

export interface ObservedUiElement {
  id: number;
  role: string;
  title: string;
  x: number;
  y: number;
  w: number;
  h: number;
  cx: number;
  cy: number;
  secure: boolean;
}

export interface ComputerObservation {
  frontApp: string;
  browserUrl?: string;
  screenWidth: number;
  screenHeight: number;
  imageWidth: number;
  imageHeight: number;
  elements: ObservedUiElement[];
  image?: { dataBase64: string; mediaType: 'image/jpeg' | 'image/png' };
  note?: string;
}

export interface ComputerUseActionInput {
  action: 'observe' | 'focus_app' | 'click' | 'double_click' | 'right_click' | 'move' | 'drag' | 'scroll' | 'type' | 'hotkey' | 'wait';
  target?: 'screen' | 'front_window';
  app_name?: string;
  element_id?: number;
  x?: number;
  y?: number;
  to_x?: number;
  to_y?: number;
  delta_x?: number;
  delta_y?: number;
  text?: string;
  keys?: string[];
  wait_ms?: number;
  reason?: string;
}

export interface ComputerUseExecuteResponse {
  ok: boolean;
  abortedByUser?: boolean;
  blocked?: boolean;
  text: string;
  image?: { dataBase64: string; mediaType: 'image/jpeg' | 'image/png' };
  frontApp?: string;
  targetElementTitle?: string;
}

export function normalizeComputerUseConfig(raw: unknown): ComputerUseConfig {
  const input = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const approvalMode: ComputerUseApprovalMode = input.approvalMode === 'step' ? 'step' : 'task';
  const visionMode: ComputerUseVisionMode =
    input.visionMode === 'vision' || input.visionMode === 'ax_only' ? input.visionMode : 'auto';
  const blockedApps = Array.isArray(input.blockedApps)
    ? [...new Set(input.blockedApps.map(v => String(v ?? '').trim()).filter(Boolean))].slice(0, 40)
    : [];
  const rawMax = typeof input.maxActionsPerTurn === 'number' ? Math.round(input.maxActionsPerTurn) : 25;
  const maxActionsPerTurn = Math.max(5, Math.min(45, Number.isFinite(rawMax) ? rawMax : 25));
  return {
    enabled: typeof input.enabled === 'boolean' ? input.enabled : true,
    approvalMode,
    visionMode,
    blockedApps,
    maxActionsPerTurn,
  };
}

export function isAppBlocked(appName: string, userBlockedApps: readonly string[] = []): boolean {
  const trimmed = appName.trim();
  if (!trimmed) return false;
  if (HARD_BLOCKED_PATTERNS.some(re => re.test(trimmed))) return true;
  const lower = trimmed.toLowerCase();
  return userBlockedApps.some(item => {
    const candidate = item.trim().toLowerCase();
    return Boolean(candidate) && (lower === candidate || lower.includes(candidate));
  });
}

export function isSensitiveWebsiteUrl(rawUrl?: string): boolean {
  if (!rawUrl || !rawUrl.trim()) return false;
  try {
    const parsed = new URL(rawUrl);
    if (!['http:', 'https:'].includes(parsed.protocol)) return true;
    const host = parsed.hostname.toLowerCase();
    if (host === 'localhost' || host === '127.0.0.1' || host === '::1' || host.endsWith('.local')) return true;
    return SENSITIVE_URL_PATTERNS.some(re => re.test(`${host}${parsed.pathname}`));
  } catch {
    return false;
  }
}

export function isSecureElement(el: { role?: string; title?: string; secure?: boolean }): boolean {
  if (el.secure) return true;
  if ((el.role ?? '').toLowerCase().includes('secure')) return true;
  return SECURE_TEXT_PATTERN.test(el.title ?? '');
}

export function parseHotkeyCombo(keys: readonly string[]): { vk: number; flags: number; normalized: string[] } | null {
  if (!keys.length || keys.length > 5) return null;
  let flags = 0;
  let vk: number | null = null;
  const normalized: string[] = [];

  for (const raw of keys) {
    const k = raw.trim().toLowerCase();
    if (!k) continue;
    if (k in MODIFIER_FLAGS) {
      flags |= MODIFIER_FLAGS[k]!;
      normalized.push(k === 'command' || k === 'meta' ? 'cmd' : k === 'option' || k === 'alt' ? 'opt' : k === 'control' ? 'ctrl' : k);
    } else if (k in KEY_CODES) {
      if (vk !== null) return null; // Only one non-modifier key per hotkey combo
      vk = KEY_CODES[k]!;
      normalized.push(k);
    } else {
      return null;
    }
  }
  if (vk === null) return null;
  return { vk, flags, normalized };
}

export function isForbiddenHotkey(keys: readonly string[]): boolean {
  const parsed = parseHotkeyCombo(keys);
  if (!parsed) return true;
  const set = new Set(parsed.normalized);
  // Block lock screen (ctrl+cmd+q), force quit (cmd+opt+esc), sleep/shutdown combos
  if (set.has('cmd') && set.has('ctrl') && set.has('q')) return true;
  if (set.has('cmd') && set.has('opt') && (set.has('esc') || set.has('escape'))) return true;
  if (set.has('cmd') && set.has('opt') && set.has('ctrl') && set.has('power')) return true;
  return false;
}

export function shouldTriggerKillSwitch(params: {
  expectedPos: { x: number; y: number } | null;
  actualPos: { x: number; y: number } | null;
  escPressed: boolean;
  thresholdPx?: number;
}): 'esc' | 'mouse_moved' | null {
  if (params.escPressed) return 'esc';
  if (!params.expectedPos || !params.actualPos) return null;
  const dx = params.actualPos.x - params.expectedPos.x;
  const dy = params.actualPos.y - params.expectedPos.y;
  const dist = Math.hypot(dx, dy);
  if (dist > (params.thresholdPx ?? KILL_SWITCH_MOVE_THRESHOLD_PX)) {
    return 'mouse_moved';
  }
  return null;
}

export function formatObservationText(obs: ComputerObservation): string {
  const lines: string[] = [
    `当前前台应用：${obs.frontApp || '未知'}`,
    `屏幕逻辑坐标尺寸：${obs.screenWidth}x${obs.screenHeight}（点击坐标 x/y 请直接使用此逻辑坐标系，或直接传 element_id）`,
  ];
  if (obs.browserUrl) {
    lines.push(`当前公开页面：${obs.browserUrl}`);
  }
  if (obs.note) {
    lines.push(`提示：${obs.note}`);
  }
  if (obs.elements.length > 0) {
    lines.push('可交互无障碍元素（优先使用 element_id 精准点击）：');
    for (const el of obs.elements) {
      const label = el.secure ? '[REDACTED_SECURE_FIELD 禁止操作]' : (el.title || '(无标题)');
      lines.push(`#${el.id} [${el.role}] "${label}" @ (${el.cx}, ${el.cy}) [${el.w}x${el.h}]`);
    }
  } else {
    lines.push('未读取到前台无障碍元素列表（请参考截图坐标或检查辅助功能权限）。');
  }
  return lines.join('\n');
}

interface NativeMacBridge {
  preflightScreenCapture: () => boolean;
  isAccessibilityTrusted: () => boolean;
  isEscPressed: () => boolean;
  getMouseLocation: () => { x: number; y: number } | null;
  moveMouse: (x: number, y: number) => void;
  clickMouse: (x: number, y: number, button: 'left' | 'right', clicks: 1 | 2) => void;
  dragMouse: (fromX: number, fromY: number, toX: number, toY: number) => Promise<void>;
  scrollWheel: (dx: number, dy: number) => void;
  pressKey: (vk: number, flags: number) => void;
}

let cachedNative: NativeMacBridge | null | undefined;

function loadNativeMacBridge(): NativeMacBridge | null {
  if (cachedNative !== undefined) return cachedNative;
  if (process.platform !== 'darwin') {
    cachedNative = null;
    return null;
  }
  try {
    const req = createRequire(__filename);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const koffi: any = req('koffi');
    const cg = koffi.load('/System/Library/Frameworks/CoreGraphics.framework/CoreGraphics');
    const as = koffi.load('/System/Library/Frameworks/ApplicationServices.framework/ApplicationServices');
    const cf = koffi.load('/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation');

    let CGPoint: unknown;
    try {
      CGPoint = koffi.struct('LobuddyCU_CGPoint', { x: 'double', y: 'double' });
    } catch {
      CGPoint = koffi.resolve('LobuddyCU_CGPoint');
    }

    const CGPreflightScreenCaptureAccess = cg.func('CGPreflightScreenCaptureAccess', 'bool', []);
    const AXIsProcessTrusted = as.func('AXIsProcessTrusted', 'bool', []);
    const CGEventSourceKeyState = cg.func('CGEventSourceKeyState', 'bool', ['int', 'uint16']);
    const CGEventCreate = cg.func('CGEventCreate', 'void *', ['void *']);
    const CGEventGetLocation = cg.func('CGEventGetLocation', CGPoint, ['void *']);
    const CGEventCreateMouseEvent = cg.func('CGEventCreateMouseEvent', 'void *', ['void *', 'uint32', CGPoint, 'uint32']);
    const CGEventSetIntegerValueField = cg.func('CGEventSetIntegerValueField', 'void', ['void *', 'uint32', 'int64']);
    const CGEventCreateScrollWheelEvent = cg.func('CGEventCreateScrollWheelEvent', 'void *', ['void *', 'uint32', 'uint32', 'int32', 'int32']);
    const CGEventCreateKeyboardEvent = cg.func('CGEventCreateKeyboardEvent', 'void *', ['void *', 'uint16', 'bool']);
    const CGEventSetFlags = cg.func('CGEventSetFlags', 'void', ['void *', 'uint64']);
    const CGEventPost = cg.func('CGEventPost', 'void', ['uint32', 'void *']);
    const CFRelease = cf.func('CFRelease', 'void', ['void *']);

    const postEvent = (ev: unknown) => {
      if (!ev) return;
      try {
        CGEventPost(K_CG_HID_EVENT_TAP, ev);
      } finally {
        CFRelease(ev);
      }
    };

    cachedNative = {
      preflightScreenCapture: () => {
        try { return Boolean(CGPreflightScreenCaptureAccess()); } catch { return false; }
      },
      isAccessibilityTrusted: () => {
        try { return Boolean(AXIsProcessTrusted()); } catch { return false; }
      },
      isEscPressed: () => {
        try { return Boolean(CGEventSourceKeyState(0, K_CG_ESC_VK)); } catch { return false; }
      },
      getMouseLocation: () => {
        try {
          const ev = CGEventCreate(null);
          if (!ev) return null;
          try {
            const pt = CGEventGetLocation(ev) as { x: number; y: number };
            if (typeof pt?.x === 'number' && typeof pt?.y === 'number') return { x: pt.x, y: pt.y };
            return null;
          } finally {
            CFRelease(ev);
          }
        } catch {
          return null;
        }
      },
      moveMouse: (x, y) => {
        const ev = CGEventCreateMouseEvent(null, K_CG_EVENT_MOUSE_MOVED, { x, y }, 0);
        postEvent(ev);
      },
      clickMouse: (x, y, button, clicks) => {
        const downType = button === 'right' ? K_CG_EVENT_RIGHT_MOUSE_DOWN : K_CG_EVENT_LEFT_MOUSE_DOWN;
        const upType = button === 'right' ? K_CG_EVENT_RIGHT_MOUSE_UP : K_CG_EVENT_LEFT_MOUSE_UP;
        const btnCode = button === 'right' ? 1 : 0;
        for (let i = 1; i <= clicks; i++) {
          const down = CGEventCreateMouseEvent(null, downType, { x, y }, btnCode);
          if (down) {
            if (i > 1) CGEventSetIntegerValueField(down, K_CG_MOUSE_EVENT_CLICK_STATE, i);
            postEvent(down);
          }
          const up = CGEventCreateMouseEvent(null, upType, { x, y }, btnCode);
          if (up) {
            if (i > 1) CGEventSetIntegerValueField(up, K_CG_MOUSE_EVENT_CLICK_STATE, i);
            postEvent(up);
          }
        }
      },
      dragMouse: async (fromX, fromY, toX, toY) => {
        postEvent(CGEventCreateMouseEvent(null, K_CG_EVENT_LEFT_MOUSE_DOWN, { x: fromX, y: fromY }, 0));
        const steps = 10;
        for (let i = 1; i <= steps; i++) {
          const t = i / steps;
          const nx = fromX + (toX - fromX) * t;
          const ny = fromY + (toY - fromY) * t;
          postEvent(CGEventCreateMouseEvent(null, K_CG_EVENT_LEFT_MOUSE_DRAGGED, { x: nx, y: ny }, 0));
          await sleep(16);
        }
        postEvent(CGEventCreateMouseEvent(null, K_CG_EVENT_LEFT_MOUSE_UP, { x: toX, y: toY }, 0));
      },
      scrollWheel: (dx, dy) => {
        const ev = CGEventCreateScrollWheelEvent(
          null,
          K_CG_SCROLL_EVENT_UNIT_PIXEL,
          2,
          Math.round(dy),
          Math.round(dx),
        );
        postEvent(ev);
      },
      pressKey: (vk, flags) => {
        const down = CGEventCreateKeyboardEvent(null, vk, true);
        if (down) {
          if (flags) CGEventSetFlags(down, flags);
          postEvent(down);
        }
        const up = CGEventCreateKeyboardEvent(null, vk, false);
        if (up) {
          if (flags) CGEventSetFlags(up, flags);
          postEvent(up);
        }
      },
    };
    return cachedNative;
  } catch {
    cachedNative = null;
    return null;
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function queryFrontAppName(): Promise<string> {
  if (process.platform !== 'darwin') return '';
  try {
    const { stdout: asnRaw } = await execFileAsync('/usr/bin/lsappinfo', ['front'], { timeout: 1500 });
    const asn = asnRaw.trim();
    if (!asn) return '';
    const { stdout: infoRaw } = await execFileAsync('/usr/bin/lsappinfo', ['info', '-only', 'name', asn], { timeout: 1500 });
    const m = /"LSDisplayName"="([^"]+)"/.exec(infoRaw) || /"CFBundleName"="([^"]+)"/.exec(infoRaw);
    return m?.[1]?.trim() ?? '';
  } catch {
    return '';
  }
}

async function queryBrowserUrl(appName: string): Promise<string | undefined> {
  const script = BROWSER_URL_SCRIPTS[appName];
  if (!script || process.platform !== 'darwin') return undefined;
  try {
    const { stdout } = await execFileAsync('/usr/bin/osascript', ['-e', script], { timeout: 1500 });
    const url = stdout.trim();
    return url || undefined;
  } catch {
    return undefined;
  }
}

const AX_TREE_JXA = `
const se = Application('System Events');
const procs = se.applicationProcesses.whose({ frontmost: true })();
const out = [];
if (procs.length > 0) {
  const proc = procs[0];
  let wins = [];
  try { wins = proc.windows(); } catch (e) {}
  if (wins.length > 0) {
    const wanted = new Set(['AXButton','AXTextField','AXTextArea','AXSecureTextField','AXLink','AXCheckBox','AXRadioButton','AXPopUpButton','AXMenuButton','AXTab','AXComboBox','AXMenuItem']);
    const queue = [{ el: wins[0], depth: 0 }];
    while (queue.length > 0 && out.length < 60) {
      const item = queue.shift();
      let role = '';
      try { role = String(item.el.role() || ''); } catch (e) {}
      if (wanted.has(role)) {
        try {
          const pos = item.el.position();
          const sz = item.el.size();
          if (pos && sz && sz[0] > 4 && sz[1] > 4) {
            const isSecure = role === 'AXSecureTextField';
            let title = '';
            if (!isSecure) {
              try { title = String(item.el.title() || ''); } catch (e) {}
              if (!title) { try { title = String(item.el.description() || ''); } catch (e) {} }
              if (!title) { try { title = String(item.el.name() || ''); } catch (e) {} }
              if (!title) {
                try {
                  const v = item.el.value();
                  if (typeof v === 'string') title = v;
                } catch (e) {}
              }
            }
            out.push({
              role,
              title: title.replace(/\\s+/g, ' ').trim().slice(0, 60),
              x: Math.round(pos[0]),
              y: Math.round(pos[1]),
              w: Math.round(sz[0]),
              h: Math.round(sz[1]),
              secure: isSecure
            });
          }
        } catch (e) {}
      }
      if (item.depth < 6) {
        let children = [];
        try { children = item.el.uiElements(); } catch (e) {}
        for (let i = 0; i < Math.min(children.length, 40); i++) {
          queue.push({ el: children[i], depth: item.depth + 1 });
        }
      }
    }
  }
}
JSON.stringify(out);
`;

async function queryAxElements(): Promise<ObservedUiElement[]> {
  if (process.platform !== 'darwin') return [];
  try {
    const { stdout } = await execFileAsync('/usr/bin/osascript', ['-l', 'JavaScript', '-e', AX_TREE_JXA], {
      timeout: 3000,
      maxBuffer: 512 * 1024,
    });
    const parsed = JSON.parse(stdout.trim() || '[]') as Array<{
      role: string; title: string; x: number; y: number; w: number; h: number; secure: boolean;
    }>;
    if (!Array.isArray(parsed)) return [];
    return parsed.slice(0, 60).map((item, index) => {
      const secure = isSecureElement(item);
      return {
        id: index + 1,
        role: String(item.role || 'AXElement'),
        title: secure ? '' : String(item.title || '').slice(0, 60),
        x: Math.round(item.x || 0),
        y: Math.round(item.y || 0),
        w: Math.round(item.w || 0),
        h: Math.round(item.h || 0),
        cx: Math.round((item.x || 0) + (item.w || 0) / 2),
        cy: Math.round((item.y || 0) + (item.h || 0) / 2),
        secure,
      };
    });
  } catch {
    return [];
  }
}

async function captureScreenJpeg(maxWidth = 1280): Promise<{ dataBase64: string; mediaType: 'image/jpeg'; width: number; height: number } | null> {
  if (process.platform !== 'darwin') return null;
  const tempPath = join(tmpdir(), `lobuddy-cu-${randomUUID()}.jpg`);
  try {
    await execFileAsync('/usr/sbin/screencapture', ['-x', '-t', 'jpg', tempPath], { timeout: 5000 });
    await execFileAsync('/usr/bin/sips', ['-Z', String(maxWidth), '-s', 'formatOptions', '72', tempPath], { timeout: 5000 }).catch(() => undefined);
    const { stdout: dims } = await execFileAsync('/usr/bin/sips', ['-g', 'pixelWidth', '-g', 'pixelHeight', tempPath], { timeout: 3000 }).catch(() => ({ stdout: '' }));
    const wMatch = /pixelWidth:\s*(\d+)/.exec(dims);
    const hMatch = /pixelHeight:\s*(\d+)/.exec(dims);
    const buf = readFileSync(tempPath);
    if (buf.length === 0 || buf.length > 1_800_000) return null;
    return {
      dataBase64: buf.toString('base64'),
      mediaType: 'image/jpeg',
      width: Number(wMatch?.[1] || maxWidth),
      height: Number(hMatch?.[1] || Math.round((maxWidth * 9) / 16)),
    };
  } catch {
    return null;
  } finally {
    try { unlinkSync(tempPath); } catch { /* ignore */ }
  }
}

export interface ComputerUseControllerOptions {
  dataDir: string;
  getCompanionName?: () => string;
  getScreenSize?: () => { width: number; height: number };
  onStateChange?: (state: ComputerUseLiveState) => void;
  showOverlay?: (params: { companionName?: string; appName?: string; reason?: string }) => void;
  hideOverlay?: () => void;
  clipboardRead?: () => string | Promise<string>;
  clipboardWrite?: (text: string) => void | Promise<void>;
  openExternalUrl?: (url: string) => Promise<void>;
  native?: NativeMacBridge | null;
  probeFrontApp?: () => Promise<string>;
  probeBrowserUrl?: (appName: string) => Promise<string | undefined>;
  probeAxElements?: () => Promise<ObservedUiElement[]>;
  captureScreen?: () => Promise<{ dataBase64: string; mediaType: 'image/jpeg'; width: number; height: number } | null>;
  activateApp?: (appName: string) => Promise<boolean>;
}

export class ComputerUseController {
  private readonly configFile: string;
  private config: ComputerUseConfig;
  private live: ComputerUseLiveState = {
    active: false,
    status: 'idle',
    updatedAt: new Date().toISOString(),
  };
  private lastElements: ObservedUiElement[] = [];
  private killSwitchTimer: ReturnType<typeof setInterval> | null = null;
  private expectedMousePos: { x: number; y: number } | null = null;
  private takeoverReason: string | null = null;
  private port?: Electron.MessagePortMain;

  constructor(private readonly options: ComputerUseControllerOptions) {
    this.configFile = join(options.dataDir, 'computer-use.json');
    this.config = this.loadConfig();
  }

  private get native(): NativeMacBridge | null {
    return this.options.native !== undefined ? this.options.native : loadNativeMacBridge();
  }

  private loadConfig(): ComputerUseConfig {
    try {
      if (existsSync(this.configFile)) {
        return normalizeComputerUseConfig(JSON.parse(readFileSync(this.configFile, 'utf8')));
      }
    } catch {
      // Fall back to safe defaults
    }
    return { ...DEFAULT_COMPUTER_USE_CONFIG };
  }

  private saveConfig(): void {
    mkdirSync(dirname(this.configFile), { recursive: true, mode: 0o700 });
    const tmp = `${this.configFile}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.config, null, 2), { mode: 0o600 });
    renameSync(tmp, this.configFile);
  }

  getPermissions(): ComputerUsePermissions {
    const platformSupported = process.platform === 'darwin';
    const native = this.native;
    return {
      platformSupported,
      screenRecording: platformSupported && Boolean(native?.preflightScreenCapture()),
      accessibility: platformSupported && Boolean(native?.isAccessibilityTrusted()),
    };
  }

  getSnapshot(): ComputerUseSnapshot {
    return {
      config: { ...this.config, blockedApps: [...this.config.blockedApps] },
      permissions: this.getPermissions(),
      live: { ...this.live },
      hardBlockedApps: [...HARD_BLOCKED_APPS],
    };
  }

  configure(patch: Partial<ComputerUseConfig>): ComputerUseSnapshot {
    this.config = normalizeComputerUseConfig({ ...this.config, ...patch });
    this.saveConfig();
    if (!this.config.enabled && this.live.active) {
      this.stopByUser('已在设置中关闭桌面操作');
    }
    return this.getSnapshot();
  }

  async openPermissionSettings(kind: 'screen' | 'accessibility'): Promise<void> {
    if (process.platform !== 'darwin') return;
    const url = kind === 'screen'
      ? 'x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture'
      : 'x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility';
    if (this.options.openExternalUrl) {
      await this.options.openExternalUrl(url);
      return;
    }
    await execFileAsync('/usr/bin/open', [url], { timeout: 3000 }).catch(() => undefined);
  }

  private emitLive(next: Partial<ComputerUseLiveState>): void {
    this.live = {
      ...this.live,
      ...next,
      updatedAt: new Date().toISOString(),
    };
    this.options.onStateChange?.({ ...this.live });
  }

  private startKillSwitch(): void {
    if (this.killSwitchTimer) return;
    const native = this.native;
    this.expectedMousePos = native?.getMouseLocation() ?? null;
    this.killSwitchTimer = setInterval(() => {
      if (!this.live.active || this.takeoverReason) return;
      const actualPos = native?.getMouseLocation() ?? null;
      const escPressed = Boolean(native?.isEscPressed());
      const trigger = shouldTriggerKillSwitch({
        expectedPos: this.expectedMousePos,
        actualPos,
        escPressed,
        thresholdPx: KILL_SWITCH_MOVE_THRESHOLD_PX,
      });
      if (trigger) {
        this.stopByUser(trigger === 'esc' ? '用户按下 Esc 接管桌面' : '检测到用户移动鼠标，立即交还控制权');
      }
    }, KILL_SWITCH_POLL_MS);
    this.killSwitchTimer.unref?.();
  }

  private stopKillSwitch(): void {
    if (this.killSwitchTimer) {
      clearInterval(this.killSwitchTimer);
      this.killSwitchTimer = null;
    }
    this.expectedMousePos = null;
  }

  stopByUser(reason = '用户手动停止了桌面操作'): void {
    this.takeoverReason = reason;
    this.stopKillSwitch();
    this.options.hideOverlay?.();
    this.emitLive({
      active: false,
      status: 'stopped_by_user',
      reason,
    });
  }

  endSession(): void {
    this.stopKillSwitch();
    this.options.hideOverlay?.();
    this.takeoverReason = null;
    this.lastElements = [];
    if (this.live.active || this.live.status !== 'idle') {
      this.emitLive({ active: false, status: 'idle', appName: undefined, action: undefined, reason: undefined });
    }
  }

  private beginActiveSession(appName: string, action: string, reason: string): void {
    this.takeoverReason = null;
    this.emitLive({
      active: true,
      status: action === 'observe' ? 'observing' : 'acting',
      appName,
      action,
      reason,
    });
    this.options.showOverlay?.({
      companionName: this.options.getCompanionName?.() || 'Lobuddy',
      appName,
      reason: reason || action,
    });
    this.startKillSwitch();
  }

  private async observeCurrent(includeImage: boolean): Promise<{ ok: true; obs: ComputerObservation } | { ok: false; blocked: boolean; text: string; frontApp: string }> {
    const frontApp = await (this.options.probeFrontApp ?? queryFrontAppName)();
    if (isAppBlocked(frontApp, this.config.blockedApps)) {
      return {
        ok: false,
        blocked: true,
        frontApp,
        text: `已自动拦截：当前前台应用「${frontApp}」位于安全保护名单中，不允许读取画面或执行操作。请提示用户自行处理后再继续。`,
      };
    }

    const browserUrl = await (this.options.probeBrowserUrl ?? queryBrowserUrl)(frontApp);
    if (browserUrl && isSensitiveWebsiteUrl(browserUrl)) {
      return {
        ok: false,
        blocked: true,
        frontApp,
        text: `已自动拦截：当前浏览器正位于隐私/登录/支付相关页面，出于安全保护不会截屏或操作该页面。请让用户自行完成后再告知继续。`,
      };
    }

    const screenSize = this.options.getScreenSize?.() ?? { width: 1440, height: 900 };
    const elements = await (this.options.probeAxElements ?? queryAxElements)();
    this.lastElements = elements;

    let image: { dataBase64: string; mediaType: 'image/jpeg'; width: number; height: number } | null = null;
    let note: string | undefined;
    if (includeImage && this.config.visionMode !== 'ax_only') {
      image = await (this.options.captureScreen ?? (() => captureScreenJpeg(1280)))();
      if (!image) {
        note = '当前未能获取屏幕截图（可能尚未授予「屏幕录制」权限），已退化为无障碍元素树结构模式。';
      }
    }

    const obs: ComputerObservation = {
      frontApp,
      ...(browserUrl ? { browserUrl } : {}),
      screenWidth: screenSize.width,
      screenHeight: screenSize.height,
      imageWidth: image?.width ?? screenSize.width,
      imageHeight: image?.height ?? screenSize.height,
      elements,
      ...(image ? { image: { dataBase64: image.dataBase64, mediaType: image.mediaType } } : {}),
      ...(note ? { note } : {}),
    };
    return { ok: true, obs };
  }

  async execute(input: ComputerUseActionInput): Promise<ComputerUseExecuteResponse> {
    if (!this.config.enabled) {
      return { ok: false, blocked: true, text: '桌面操作能力（Computer Use）当前未启用，用户可在「设置 → 桌面操作」中开启。' };
    }
    const perms = this.getPermissions();
    if (!perms.platformSupported) {
      return { ok: false, blocked: true, text: '当前平台暂不支持 macOS 桌面操作能力。' };
    }
    if (input.action !== 'observe' && input.action !== 'wait' && !perms.accessibility) {
      return {
        ok: false,
        blocked: true,
        text: '尚未授予 macOS「辅助功能」权限，无法模拟键鼠操作。请引导用户在「设置 → 桌面操作」点击授权按钮开启辅助功能权限。',
      };
    }

    const reason = input.reason?.trim() || input.action;
    const preApp = await (this.options.probeFrontApp ?? queryFrontAppName)();
    this.beginActiveSession(input.app_name || preApp, input.action, reason);

    const checkTakeover = (): ComputerUseExecuteResponse | null => {
      if (!this.takeoverReason) return null;
      return {
        ok: false,
        abortedByUser: true,
        text: `USER_TAKEOVER：${this.takeoverReason}。请立即停止桌面操作并向用户汇报当前进度，不要自动重试。`,
      };
    };

    try {
      const includeImage = this.config.visionMode !== 'ax_only';

      if (input.action === 'observe') {
        const res = await this.observeCurrent(includeImage);
        if (!res.ok) return { ok: false, blocked: res.blocked, frontApp: res.frontApp, text: res.text };
        const tookOver = checkTakeover();
        if (tookOver) return tookOver;
        return {
          ok: true,
          frontApp: res.obs.frontApp,
          text: formatObservationText(res.obs),
          ...(res.obs.image ? { image: res.obs.image } : {}),
        };
      }

      if (input.action === 'wait') {
        const ms = Math.max(100, Math.min(5000, input.wait_ms ?? 800));
        const end = Date.now() + ms;
        while (Date.now() < end) {
          const tookOver = checkTakeover();
          if (tookOver) return tookOver;
          await sleep(60);
        }
        const res = await this.observeCurrent(includeImage);
        if (!res.ok) return { ok: false, blocked: res.blocked, frontApp: res.frontApp, text: res.text };
        return {
          ok: true,
          frontApp: res.obs.frontApp,
          text: `已等待 ${ms}ms。\n${formatObservationText(res.obs)}`,
          ...(res.obs.image ? { image: res.obs.image } : {}),
        };
      }

      // Guard target app/page before any mutating input
      const currentApp = input.action === 'focus_app' && input.app_name ? input.app_name : preApp;
      if (isAppBlocked(currentApp, this.config.blockedApps)) {
        return {
          ok: false,
          blocked: true,
          frontApp: currentApp,
          text: `已拒绝操作：应用「${currentApp}」位于安全保护名单中，禁止自动化接管。`,
        };
      }
      if (input.action !== 'focus_app') {
        const url = await (this.options.probeBrowserUrl ?? queryBrowserUrl)(preApp);
        if (url && isSensitiveWebsiteUrl(url)) {
          return {
            ok: false,
            blocked: true,
            frontApp: preApp,
            text: '已拒绝操作：当前页面为隐私/登录/支付敏感页面，请由用户本人操作。',
          };
        }
      }

      const native = this.native;
      if (!native && input.action !== 'focus_app') {
        return { ok: false, blocked: true, text: 'macOS 原生输入引擎暂不可用。' };
      }

      let targetElementTitle: string | undefined;
      const resolvePoint = (): { x: number; y: number } | { error: string } => {
        if (input.element_id !== undefined) {
          const el = this.lastElements.find(item => item.id === input.element_id);
          if (!el) return { error: `未找到编号 #${input.element_id} 的界面元素，请先调用 observe 刷新屏幕。` };
          if (isSecureElement(el)) {
            return { error: `元素 #${el.id} 为密码/安全输入框，系统禁止自动点击或输入。` };
          }
          targetElementTitle = el.title || el.role;
          return { x: el.cx, y: el.cy };
        }
        if (typeof input.x === 'number' && typeof input.y === 'number') {
          const size = this.options.getScreenSize?.() ?? { width: 1440, height: 900 };
          return {
            x: Math.max(0, Math.min(size.width - 1, Math.round(input.x))),
            y: Math.max(0, Math.min(size.height - 1, Math.round(input.y))),
          };
        }
        return { error: '缺少目标坐标 (x, y) 或 element_id。' };
      };

      const smoothMove = async (targetX: number, targetY: number): Promise<boolean> => {
        if (!native) return false;
        const start = native.getMouseLocation() ?? { x: targetX, y: targetY };
        const steps = 6;
        for (let i = 1; i <= steps; i++) {
          if (this.takeoverReason) return false;
          const t = i / steps;
          const nx = Math.round(start.x + (targetX - start.x) * t);
          const ny = Math.round(start.y + (targetY - start.y) * t);
          this.expectedMousePos = { x: nx, y: ny };
          native.moveMouse(nx, ny);
          await sleep(14);
        }
        this.expectedMousePos = { x: targetX, y: targetY };
        return !this.takeoverReason;
      };

      let actionSummary = '';

      switch (input.action) {
        case 'focus_app': {
          const name = input.app_name?.trim();
          if (!name) return { ok: false, text: 'focus_app 需要提供 app_name。' };
          const ok = this.options.activateApp
            ? await this.options.activateApp(name)
            : await execFileAsync('/usr/bin/open', ['-a', name], { timeout: 4000 }).then(() => true, () => false);
          if (!ok) return { ok: false, text: `未能切换到应用「${name}」，请确认该应用已安装。` };
          actionSummary = `已切换至应用「${name}」`;
          break;
        }
        case 'move': {
          const pt = resolvePoint();
          if ('error' in pt) return { ok: false, text: pt.error };
          if (!await smoothMove(pt.x, pt.y)) return checkTakeover()!;
          actionSummary = `已将鼠标移动至 (${pt.x}, ${pt.y})`;
          break;
        }
        case 'click':
        case 'double_click':
        case 'right_click': {
          const pt = resolvePoint();
          if ('error' in pt) return { ok: false, text: pt.error };
          if (!await smoothMove(pt.x, pt.y)) return checkTakeover()!;
          native!.clickMouse(
            pt.x,
            pt.y,
            input.action === 'right_click' ? 'right' : 'left',
            input.action === 'double_click' ? 2 : 1,
          );
          actionSummary = `已执行 ${input.action} (${pt.x}, ${pt.y})${targetElementTitle ? ` [${targetElementTitle}]` : ''}`;
          break;
        }
        case 'drag': {
          const pt = resolvePoint();
          if ('error' in pt) return { ok: false, text: pt.error };
          if (typeof input.to_x !== 'number' || typeof input.to_y !== 'number') {
            return { ok: false, text: 'drag 需要提供终点坐标 to_x 和 to_y。' };
          }
          if (!await smoothMove(pt.x, pt.y)) return checkTakeover()!;
          this.expectedMousePos = { x: Math.round(input.to_x), y: Math.round(input.to_y) };
          await native!.dragMouse(pt.x, pt.y, Math.round(input.to_x), Math.round(input.to_y));
          actionSummary = `已从 (${pt.x}, ${pt.y}) 拖拽至 (${Math.round(input.to_x)}, ${Math.round(input.to_y)})`;
          break;
        }
        case 'scroll': {
          const dx = Math.round(input.delta_x ?? 0);
          const dy = Math.round(input.delta_y ?? -240);
          if (input.x !== undefined && input.y !== undefined) {
            if (!await smoothMove(Math.round(input.x), Math.round(input.y))) return checkTakeover()!;
          }
          native!.scrollWheel(dx, dy);
          actionSummary = `已滚动页面 (dx=${dx}, dy=${dy})`;
          break;
        }
        case 'type': {
          const text = input.text ?? '';
          if (!text) return { ok: false, text: 'type 需要提供非空文本 text。' };
          // If coordinates or element_id were supplied, focus that field first
          if (input.element_id !== undefined || (input.x !== undefined && input.y !== undefined)) {
            const pt = resolvePoint();
            if ('error' in pt) return { ok: false, text: pt.error };
            if (!await smoothMove(pt.x, pt.y)) return checkTakeover()!;
            native!.clickMouse(pt.x, pt.y, 'left', 1);
            await sleep(90);
          }
          const tookOver = checkTakeover();
          if (tookOver) return tookOver;
          // Clipboard-backed paste avoids Chinese IME composition conflicts, then restores user clipboard.
          const prevClip = this.options.clipboardRead ? await this.options.clipboardRead() : null;
          if (this.options.clipboardWrite) {
            await this.options.clipboardWrite(text);
            await sleep(40);
            native!.pressKey(KEY_CODES.v!, MODIFIER_FLAGS.cmd!);
            await sleep(130);
            if (prevClip !== null) {
              try { await this.options.clipboardWrite(prevClip); } catch { /* ignore */ }
            }
          } else {
            return { ok: false, text: '剪贴板输入通道不可用。' };
          }
          actionSummary = `已输入 ${[...text].length} 个字符`;
          break;
        }
        case 'hotkey': {
          const keys = input.keys ?? [];
          if (isForbiddenHotkey(keys)) {
            return { ok: false, blocked: true, text: `已拦截不允许的快捷键组合：${keys.join('+')}` };
          }
          const parsed = parseHotkeyCombo(keys);
          if (!parsed) return { ok: false, text: `无法识别快捷键组合：${keys.join('+')}` };
          native!.pressKey(parsed.vk, parsed.flags);
          actionSummary = `已发送快捷键 ${parsed.normalized.join('+')}`;
          break;
        }
      }

      const tookOverAfter = checkTakeover();
      if (tookOverAfter) return tookOverAfter;

      // Auto-observe after mutating action so the model sees fresh UI state immediately
      await sleep(320);
      const tookOverWait = checkTakeover();
      if (tookOverWait) return tookOverWait;

      const fresh = await this.observeCurrent(includeImage);
      if (!fresh.ok) {
        return {
          ok: true,
          frontApp: fresh.frontApp,
          targetElementTitle,
          text: `${actionSummary}。\n${fresh.text}`,
        };
      }
      return {
        ok: true,
        frontApp: fresh.obs.frontApp,
        targetElementTitle,
        text: `${actionSummary}。\n\n${formatObservationText(fresh.obs)}`,
        ...(fresh.obs.image ? { image: fresh.obs.image } : {}),
      };
    } catch (error) {
      return {
        ok: false,
        text: `桌面操作未能完成：${error instanceof Error ? error.message : '未知错误'}`,
      };
    }
  }

  attachPort(port: Electron.MessagePortMain): void {
    this.port = port;
    port.on('message', event => {
      const msg = event.data as { id?: string; method?: string; params?: unknown } | undefined;
      if (!msg?.id || !msg?.method) return;
      const id = msg.id;
      void (async () => {
        try {
          if (msg.method === 'status') {
            port.postMessage({ id, ok: true, result: this.getSnapshot() });
          } else if (msg.method === 'execute') {
            const result = await this.execute(msg.params as ComputerUseActionInput);
            port.postMessage({ id, ok: true, result });
          } else if (msg.method === 'endSession') {
            this.endSession();
            port.postMessage({ id, ok: true, result: { ended: true } });
          } else {
            port.postMessage({ id, ok: false, error: 'Unknown computer-use method' });
          }
        } catch (error) {
          port.postMessage({ id, ok: false, error: error instanceof Error ? error.message : 'Computer use failed' });
        }
      })();
    });
    port.start();
  }

  close(): void {
    this.endSession();
    try { this.port?.close(); } catch { /* ignore */ }
    this.port = undefined;
  }
}
