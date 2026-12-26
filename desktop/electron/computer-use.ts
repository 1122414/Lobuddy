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

const BROWSER_TAB_SCRIPTS: Record<string, string> = {
  Safari: 'tell application "Safari" to if (count of windows) > 0 then return (URL of current tab of front window) & linefeed & (name of current tab of front window)',
  'Google Chrome': 'tell application "Google Chrome" to if (count of windows) > 0 then return (URL of active tab of front window) & linefeed & (title of active tab of front window)',
  Arc: 'tell application "Arc" to if (count of windows) > 0 then return (URL of active tab of front window) & linefeed & (title of active tab of front window)',
  'Microsoft Edge': 'tell application "Microsoft Edge" to if (count of windows) > 0 then return (URL of active tab of front window) & linefeed & (title of active tab of front window)',
  'Brave Browser': 'tell application "Brave Browser" to if (count of windows) > 0 then return (URL of active tab of front window) & linefeed & (title of active tab of front window)',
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

export interface ObservedOcrLine {
  text: string;
  cx: number;
  cy: number;
}

export interface WindowBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type AxGeometry = {bounds:WindowBounds; fullScreen:boolean} | {fullScreen:true};

export interface ComputerObservation {
  frontApp: string;
  windowTitle?: string;
  browserUrl?: string;
  browserTitle?: string;
  windowBounds?: WindowBounds;
  screenWidth: number;
  screenHeight: number;
  imageWidth: number;
  imageHeight: number;
  elements: ObservedUiElement[];
  ocrLines?: ObservedOcrLine[];
  image?: { dataBase64: string; mediaType: 'image/jpeg' | 'image/png' };
  note?: string;
}

export interface ComputerUseActionInput {
  action: 'observe' | 'focus_app' | 'open_url' | 'click' | 'double_click' | 'right_click' | 'move' | 'drag' | 'scroll' | 'type' | 'hotkey' | 'wait';
  target?: 'screen' | 'front_window';
  app_name?: string;
  url?: string;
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

/**
 * Physical mouse movement never aborts automation because Maki operates via an
 * independent virtual cursor (AXPress / atomic cursor-restored events).
 * Only an intentional Esc key press (or clicking the Stop button) aborts.
 */
export function shouldTriggerKillSwitch(params: {
  expectedPos?: { x: number; y: number } | null;
  actualPos?: { x: number; y: number } | null;
  escPressed: boolean;
  thresholdPx?: number;
}): 'esc' | null {
  if (params.escPressed) return 'esc';
  return null;
}

export function formatObservationText(obs: ComputerObservation): string {
  const lines: string[] = [
    `当前前台应用：${obs.frontApp || '未知'}`,
    `屏幕逻辑坐标尺寸：${obs.screenWidth}x${obs.screenHeight}（点击坐标 x/y 请直接使用此逻辑坐标系，或直接传 element_id）`,
  ];
  if (obs.windowBounds) {
    lines.push(`当前活动窗口位置：(${obs.windowBounds.x}, ${obs.windowBounds.y}) ${obs.windowBounds.width}x${obs.windowBounds.height}`);
  }
  if (obs.browserTitle || obs.browserUrl) {
    const cleanUrl = obs.browserUrl ? obs.browserUrl.split('?')[0] : '';
    lines.push(`当前已打开的公开网页：${obs.browserTitle ? `「${obs.browserTitle}」 ` : ''}${cleanUrl}（以页面实际内容与下方 OCR/元素为准，切勿仅凭 URL 参数猜测页面未加载或未登录）`);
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
    lines.push('未读取到前台无障碍元素列表（请参考下方屏幕 OCR 文字坐标或检查辅助功能权限）。');
  }
  if (obs.ocrLines && obs.ocrLines.length > 0) {
    lines.push('屏幕识别文字（Apple Vision 本地 OCR，含逻辑中心坐标，可直接用 x/y 点击或核验内容）：');
    for (const line of obs.ocrLines) {
      lines.push(`- "${line.text}" @ (${line.cx}, ${line.cy})`);
    }
  }
  return lines.join('\n');
}

export interface AxWindow {
  windowTitle?: string;
  windowBounds?: WindowBounds;
  elements: ObservedUiElement[];
}

interface NativeMacBridge {
  preflightScreenCapture: () => boolean;
  isAccessibilityTrusted: () => boolean;
  isEscPressed: () => boolean;
  getMouseLocation: () => { x: number; y: number } | null;
  warpMouse?: (x: number, y: number) => void;
  inspectGeometry?: (pid:number) => AxGeometry | undefined;
  inspectAxWindow?: (pid: number, readOnly?: boolean) => AxWindow;
  pressAxElement?: (elementId: number) => boolean;
  setAxElementValue?: (elementId: number, value: string) => boolean;
  releaseAxCache?: () => void;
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
    let CGSize: unknown;
    try {
      CGSize = koffi.struct('LobuddyCU_CGSize', { width: 'double', height: 'double' });
    } catch {
      CGSize = koffi.resolve('LobuddyCU_CGSize');
    }

    const CGPreflightScreenCaptureAccess = cg.func('CGPreflightScreenCaptureAccess', 'bool', []);
    const AXIsProcessTrusted = as.func('AXIsProcessTrusted', 'bool', []);
    const AXUIElementCreateApplication = as.func('AXUIElementCreateApplication', 'void *', ['int32']);
    const AXUIElementCopyAttributeValue = as.func('AXUIElementCopyAttributeValue', 'int32', ['void *', 'void *', '_Out_ void **']);
    const AXUIElementGetPid = as.func('AXUIElementGetPid','int32',['void *','_Out_ int32 *']);
    const AXUIElementSetMessagingTimeout = as.func('AXUIElementSetMessagingTimeout', 'int32', ['void *', 'float']);
    const AXUIElementPerformAction = as.func('AXUIElementPerformAction', 'int32', ['void *', 'void *']);
    const AXUIElementSetAttributeValue = as.func('AXUIElementSetAttributeValue', 'int32', ['void *', 'void *', 'void *']);
    const AXValueGetPoint = as.func('AXValueGetValue', 'bool', ['void *', 'int32', koffi.out(koffi.pointer(CGPoint))]);
    const AXValueGetSize = as.func('AXValueGetValue', 'bool', ['void *', 'int32', koffi.out(koffi.pointer(CGSize))]);
    const CFStringCreateWithCString = cf.func('CFStringCreateWithCString', 'void *', ['void *', 'str', 'uint32']);
    const CFStringGetCString = cf.func('CFStringGetCString', 'bool', ['void *', 'uint8 *', 'long', 'uint32']);
    const CFGetTypeID = cf.func('CFGetTypeID', 'uint64', ['void *']);
    const CFStringGetTypeID = cf.func('CFStringGetTypeID', 'uint64', []);
    const CFArrayGetTypeID = cf.func('CFArrayGetTypeID', 'uint64', []);
    const CFArrayGetCount = cf.func('CFArrayGetCount', 'long', ['void *']);
    const CFArrayGetValueAtIndex = cf.func('CFArrayGetValueAtIndex', 'void *', ['void *', 'long']);
    const CFRetain = cf.func('CFRetain', 'void *', ['void *']);
    const CGEventSourceKeyState = cg.func('CGEventSourceKeyState', 'bool', ['int', 'uint16']);
    const CGWarpMouseCursorPosition = cg.func('CGWarpMouseCursorPosition', 'int32', [CGPoint]);
    const CGAssociateMouseAndMouseCursorPosition = cg.func('CGAssociateMouseAndMouseCursorPosition', 'int32', ['bool']);
    const CGEventCreate = cg.func('CGEventCreate', 'void *', ['void *']);
    const CGEventGetLocation = cg.func('CGEventGetLocation', CGPoint, ['void *']);
    const CGEventCreateMouseEvent = cg.func('CGEventCreateMouseEvent', 'void *', ['void *', 'uint32', CGPoint, 'uint32']);
    const CGEventSetIntegerValueField = cg.func('CGEventSetIntegerValueField', 'void', ['void *', 'uint32', 'int64']);
    const CGEventCreateScrollWheelEvent = cg.func('CGEventCreateScrollWheelEvent', 'void *', ['void *', 'uint32', 'uint32', 'int32', 'int32']);
    const CGEventCreateKeyboardEvent = cg.func('CGEventCreateKeyboardEvent', 'void *', ['void *', 'uint16', 'bool']);
    const CGEventSetFlags = cg.func('CGEventSetFlags', 'void', ['void *', 'uint64']);
    const CGEventPost = cg.func('CGEventPost', 'void', ['uint32', 'void *']);
    const CFRelease = cf.func('CFRelease', 'void', ['void *']);

    const kCFStringEncodingUTF8 = 0x08000100;
    const elementTypeId = as.func('AXUIElementGetTypeID', 'uint64', [])();
    const valueTypeId = as.func('AXValueGetTypeID', 'uint64', [])();
    const cfStringTypeId = CFStringGetTypeID();
    const cfArrayTypeId = CFArrayGetTypeID();
    const wantedRoles = new Set([
      'AXButton', 'AXTextField', 'AXTextArea', 'AXSecureTextField', 'AXLink',
      'AXCheckBox', 'AXSwitch', 'AXRadioButton', 'AXPopUpButton', 'AXMenuButton', 'AXTab',
      'AXComboBox', 'AXMenuItem', 'AXOutlineRow', 'AXRow', 'AXCell', 'AXStaticText',
    ]);

    const makeCfStr = (s: string) => CFStringCreateWithCString(null, s, kCFStringEncodingUTF8);
    const readCfStr = (ref: unknown): string => {
      if (!ref || CFGetTypeID(ref) !== cfStringTypeId) return '';
      const buf = Buffer.alloc(1024);
      if (!CFStringGetCString(ref, buf, 1024, kCFStringEncodingUTF8)) return '';
      const end = buf.indexOf(0);
      return buf.subarray(0, end >= 0 ? end : buf.length).toString('utf8');
    };
    const copyAxAttr = (el: unknown, name: string): unknown | null => {
      const key = makeCfStr(name);
      if (!key) return null;
      const out = [null as unknown];
      const err = AXUIElementCopyAttributeValue(el, key, out);
      CFRelease(key);
      return err === 0 ? out[0] : null;
    };
    const readAxString = (el: unknown, name: string): string => {
      const ref = copyAxAttr(el, name);
      if (!ref) return '';
      try {
        return readCfStr(ref);
      } finally {
        CFRelease(ref);
      }
    };
    const readAxBounds = (el: unknown): WindowBounds | null => {
      const posRef = copyAxAttr(el, 'AXPosition');
      const szRef = copyAxAttr(el, 'AXSize');
      if (!posRef || !szRef) {
        if (posRef) CFRelease(posRef);
        if (szRef) CFRelease(szRef);
        return null;
      }
      const pt = { x: 0, y: 0 };
      const sz = { width: 0, height: 0 };
      let ok = false;
      try {
        ok = CFGetTypeID(posRef) === valueTypeId && CFGetTypeID(szRef) === valueTypeId &&
          Boolean(AXValueGetPoint(posRef, 1, pt)) && Boolean(AXValueGetSize(szRef, 2, sz));
      } finally {
        CFRelease(posRef);
        CFRelease(szRef);
      }
      if (!ok || sz.width <= 4 || sz.height <= 4) return null;
      return {
        x: Math.round(pt.x),
        y: Math.round(pt.y),
        width: Math.round(sz.width),
        height: Math.round(sz.height),
      };
    };

    // Perching has a separate allowlist. No titles, descendants, actions,
    // screen capture, AXManualAccessibility or permission prompts.
    const booleanType=cf.func('CFBooleanGetTypeID','uint64',[])();
    const booleanValue=cf.func('CFBooleanGetValue','bool',['void *']);
    const flag=(el:unknown,name:string)=>{
      const ref=copyAxAttr(el,name);
      if (!ref) return false;
      try { return CFGetTypeID(ref)===booleanType && Boolean(booleanValue(ref)); }
      finally { CFRelease(ref); }
    };
    const inspectGeometry=(pid:number):AxGeometry | undefined=>{
      const app=AXUIElementCreateApplication(pid);
      if (!app) return;
      try {
        AXUIElementSetMessagingTimeout(app,0.08);
        const window=copyAxAttr(app,'AXFocusedWindow');
        if (!window) return;
        try {
          // A successful copy can return the AXApplication itself during
          // activation. Do not treat that sentinel or sheets as windows.
          const owner=[0];
          if (CFGetTypeID(window)!==elementTypeId || AXUIElementGetPid(window,owner)!==0 || owner[0]!==pid) return;
          AXUIElementSetMessagingTimeout(window,0.08);
          if (readAxString(window,'AXRole')!=='AXWindow') return;
          const fullScreen=flag(window,'AXFullScreen');
          const subrole=readAxString(window,'AXSubrole');
          if ((subrole && subrole!=='AXStandardWindow') || flag(window,'AXMinimized'))
            return fullScreen ? {fullScreen} : undefined;
          const bounds=readAxBounds(window);
          if (bounds) return {bounds,fullScreen};
          if (fullScreen) return {fullScreen};
        } finally { CFRelease(window); }
      } finally { CFRelease(app); }
    };

    const retainedAxElements = new Map<number, unknown>();
    const releaseAxCache = () => {
      for (const ref of retainedAxElements.values()) {
        try { CFRelease(ref); } catch { /* ignore */ }
      }
      retainedAxElements.clear();
    };

    const pressAxElement = (elementId: number): boolean => {
      const ref = retainedAxElements.get(elementId);
      if (!ref) return false;
      const actionKey = makeCfStr('AXPress');
      if (!actionKey) return false;
      try {
        return AXUIElementPerformAction(ref, actionKey) === 0;
      } catch {
        return false;
      } finally {
        CFRelease(actionKey);
      }
    };

    const setAxElementValue = (elementId: number, value: string): boolean => {
      const ref = retainedAxElements.get(elementId);
      if (!ref) return false;
      const attrKey = makeCfStr('AXValue');
      const valRef = makeCfStr(value);
      if (!attrKey || !valRef) {
        if (attrKey) CFRelease(attrKey);
        if (valRef) CFRelease(valRef);
        return false;
      }
      try {
        return AXUIElementSetAttributeValue(ref, attrKey, valRef) === 0;
      } catch {
        return false;
      } finally {
        CFRelease(attrKey);
        CFRelease(valRef);
      }
    };

    const inspectAxWindow = (pid: number, readOnly = false): AxWindow => {
      if (!readOnly) releaseAxCache();
      if (!pid || pid <= 0) return { elements: [] };
      const appEl = AXUIElementCreateApplication(pid);
      if (!appEl) return { elements: [] };
      try {
        if (readOnly) {
          AXUIElementSetMessagingTimeout(appEl, 0.10);
        } else {
          // Enable Chromium/Electron accessibility tree (Chrome, Arc, Edge, Cursor, VS Code)
          const manualKey = makeCfStr('AXManualAccessibility');
          const enhancedKey = makeCfStr('AXEnhancedUserInterface');
          try {
            const cfTruePtr = cf.symbol('kCFBooleanTrue', 'void *');
            const cfTrue = cfTruePtr ? koffi.decode(cfTruePtr, 'void *') : null;
            if (cfTrue) {
              if (manualKey) AXUIElementSetAttributeValue(appEl, manualKey, cfTrue);
              if (enhancedKey) AXUIElementSetAttributeValue(appEl, enhancedKey, cfTrue);
            }
          } catch {
            // Ignore on native apps that don't support AXManualAccessibility
          } finally {
            if (manualKey) CFRelease(manualKey);
            if (enhancedKey) CFRelease(enhancedKey);
          }
        }
        let winRef = copyAxAttr(appEl, 'AXFocusedWindow');
        if (!winRef && !readOnly) {
          const winsRef = copyAxAttr(appEl, 'AXWindows');
          if (winsRef) {
            try {
              if (CFGetTypeID(winsRef) === cfArrayTypeId && CFArrayGetCount(winsRef) > 0) {
                const first = CFArrayGetValueAtIndex(winsRef, 0);
                if (first) winRef = CFRetain(first);
              }
            } finally {
              CFRelease(winsRef);
            }
          }
        }
        if (!winRef) return { elements: [] };

        const windowTitle = readAxString(winRef,'AXTitle').slice(0,256);
        const windowBounds = readAxBounds(winRef) ?? undefined;
        const deadline = readOnly ? performance.now() + 180 : Infinity;
        const elements: ObservedUiElement[] = [];
        const queue: Array<{ el: unknown; depth: number }> = [{ el: winRef, depth: 0 }];
        let visited = 0;

        while (queue.length > 0 && visited < 450 && elements.length < 70 && performance.now() < deadline) {
          const item = queue.shift()!;
          visited += 1;
          try {
            const role = readAxString(item.el, 'AXRole');
            if (wantedRoles.has(role) || (readOnly && (role === 'AXSlider' || role === 'AXIncrementor'))) {
              const bounds = readAxBounds(item.el);
              if (bounds) {
                const isSecRole = role === 'AXSecureTextField' ||
                  (role === 'AXTextField' && readAxString(item.el,'AXSubrole') === 'AXSecureTextField');
                let title = '';
                if (!isSecRole) {
                  title = readAxString(item.el, 'AXTitle')
                    || readAxString(item.el, 'AXDescription')
                    || readAxString(item.el, 'AXHelp')
                    || (role === 'AXStaticText' || (!readOnly && (role === 'AXTextField' || role === 'AXTextArea')) ? readAxString(item.el, 'AXValue') : '');
                }
                const cleanTitle = title.replace(/\s+/g, ' ').trim().slice(0, 80);
                const secure = isSecureElement({ role, title: cleanTitle, secure: isSecRole });
                // Skip unlabeled static text or layout cells to keep prompt signal crisp
                const useful = secure || role !== 'AXStaticText' || cleanTitle.length > 0;
                if (useful) {
                  const nextId = elements.length + 1;
                  if (!readOnly && !secure) {
                    retainedAxElements.set(nextId, CFRetain(item.el));
                  }
                  elements.push({
                    id: nextId,
                    role,
                    title: secure ? '' : cleanTitle,
                    x: bounds.x,
                    y: bounds.y,
                    w: bounds.width,
                    h: bounds.height,
                    cx: Math.round(bounds.x + bounds.width / 2),
                    cy: Math.round(bounds.y + bounds.height / 2),
                    secure,
                  });
                }
              }
            }
            if (item.depth < 10) {
              const chRef = copyAxAttr(item.el, 'AXChildren');
              if (chRef) {
                try {
                  if (CFGetTypeID(chRef) === cfArrayTypeId) {
                    const count = Math.min(Number(CFArrayGetCount(chRef)), 45);
                    for (let i = 0; i < count; i++) {
                      const child = CFArrayGetValueAtIndex(chRef, i);
                      if (child) queue.push({ el: CFRetain(child), depth: item.depth + 1 });
                    }
                  }
                } finally {
                  CFRelease(chRef);
                }
              }
            }
          } finally {
            CFRelease(item.el);
          }
        }
        // Release any unvisited retained queue entries
        while (queue.length > 0) {
          const leftover = queue.shift()!;
          CFRelease(leftover.el);
        }
        return { windowBounds, elements, windowTitle };
      } catch {
        return { elements: [] };
      } finally {
        CFRelease(appEl);
      }
    };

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
      warpMouse: (x, y) => {
        try {
          CGWarpMouseCursorPosition({ x, y });
          CGAssociateMouseAndMouseCursorPosition(true);
        } catch { /* ignore */ }
      },
      inspectGeometry,
      inspectAxWindow,
      pressAxElement,
      setAxElementValue,
      releaseAxCache,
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

export function readOnlyAxGeometry(pid:number):AxGeometry | undefined {
  if (!Number.isSafeInteger(pid) || pid<=0 || pid===process.pid) return;
  const native=loadNativeMacBridge();
  if (!native?.isAccessibilityTrusted()) return;
  return native.inspectGeometry?.(pid);
}

export function readOnlyAxWindow(pid:number):AxWindow | undefined {
  const native = loadNativeMacBridge();
  if (!native?.isAccessibilityTrusted()) return;
  return native.inspectAxWindow?.(pid,true);
}

export async function queryFrontAppInfo(): Promise<{ name: string; pid: number }> {
  if (process.platform !== 'darwin') return { name: '', pid: 0 };
  try {
    const { stdout: asnRaw } = await execFileAsync('/usr/bin/lsappinfo', ['front'], { timeout: 1500 });
    const asn = asnRaw.trim();
    if (!asn) return { name: '', pid: 0 };
    const { stdout: infoRaw } = await execFileAsync('/usr/bin/lsappinfo', ['info', '-only', 'name,pid', asn], { timeout: 1500 });
    const mName = /"LSDisplayName"="([^"]+)"/.exec(infoRaw) || /"CFBundleName"="([^"]+)"/.exec(infoRaw);
    const mPid = /"pid"=(\d+)/.exec(infoRaw);
    return {
      name: mName?.[1]?.trim() ?? '',
      pid: mPid ? Number(mPid[1]) : 0,
    };
  } catch {
    return { name: '', pid: 0 };
  }
}

async function queryBrowserTabInfo(appName: string): Promise<{ url: string; title: string } | undefined> {
  const script = BROWSER_TAB_SCRIPTS[appName];
  if (!script || process.platform !== 'darwin') return undefined;
  try {
    const { stdout } = await execFileAsync('/usr/bin/osascript', ['-e', script], { timeout: 1500 });
    const [rawUrl = '', rawTitle = ''] = stdout.trim().split('\n');
    const url = rawUrl.trim();
    if (!url) return undefined;
    return { url, title: rawTitle.trim().slice(0, 120) };
  } catch {
    return undefined;
  }
}

async function queryBrowserUrl(appName: string): Promise<string | undefined> {
  return (await queryBrowserTabInfo(appName))?.url;
}

const VISION_OCR_JXA = `
function run(argv) {
  ObjC.import('Vision');
  ObjC.import('Foundation');
  const filePath = argv[0];
  const screenW = Number(argv[1] || 1440);
  const screenH = Number(argv[2] || 900);
  const url = $.NSURL.fileURLWithPath(filePath);
  const handler = $.VNImageRequestHandler.alloc.initWithURLOptions(url, $({}));
  const req = $.VNRecognizeTextRequest.alloc.init;
  req.recognitionLevel = 0;
  req.recognitionLanguages = $(['zh-Hans', 'en-US']);
  req.usesLanguageCorrection = true;
  const err = Ref();
  const ok = handler.performRequestsError($([req]), err);
  const obs = req.results;
  const out = [];
  if (ok && obs) {
    const n = Math.min(Number(obs.count), 55);
    for (let i = 0; i < n; i++) {
      const item = obs.objectAtIndex(i);
      const cands = item.topCandidates(1);
      if (cands && Number(cands.count) > 0) {
        const txt = String(ObjC.unwrap(cands.objectAtIndex(0).string) || '').replace(/\\s+/g, ' ').trim();
        if (!txt) continue;
        const box = item.boundingBox;
        const cx = Math.round((box.origin.x + box.size.width / 2) * screenW);
        const cy = Math.round((1 - (box.origin.y + box.size.height / 2)) * screenH);
        out.push({ text: txt.slice(0, 80), cx, cy });
      }
    }
  }
  return JSON.stringify(out);
}
`;

async function recognizeScreenText(
  filePath: string,
  regionWidth: number,
  regionHeight: number,
  offsetX = 0,
  offsetY = 0,
): Promise<ObservedOcrLine[]> {
  if (process.platform !== 'darwin') return [];
  try {
    const { stdout } = await execFileAsync(
      '/usr/bin/osascript',
      ['-l', 'JavaScript', '-e', VISION_OCR_JXA, filePath, String(regionWidth), String(regionHeight)],
      { timeout: 4500, maxBuffer: 512 * 1024 },
    );
    const parsed = JSON.parse(stdout.trim() || '[]') as ObservedOcrLine[];
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(item => item && typeof item.text === 'string' && item.text.trim())
      .map(item => ({
        text: item.text,
        cx: Math.round(item.cx + offsetX),
        cy: Math.round(item.cy + offsetY),
      }));
  } catch {
    return [];
  }
}

async function captureScreenJpeg(
  screenWidth: number,
  screenHeight: number,
  maxWidth = 1280,
  region?: WindowBounds,
): Promise<{ dataBase64: string; mediaType: 'image/jpeg'; width: number; height: number; ocrLines: ObservedOcrLine[] } | null> {
  if (process.platform !== 'darwin') return null;
  const tempPath = join(tmpdir(), `lobuddy-cu-${randomUUID()}.jpg`);
  const useRegion = Boolean(region && region.width >= 120 && region.height >= 100);
  const captureW = useRegion ? region!.width : screenWidth;
  const captureH = useRegion ? region!.height : screenHeight;
  const offsetX = useRegion ? region!.x : 0;
  const offsetY = useRegion ? region!.y : 0;
  const captureArgs = useRegion
    ? ['-x', '-t', 'jpg', '-R', `${offsetX},${offsetY},${captureW},${captureH}`, tempPath]
    : ['-x', '-t', 'jpg', tempPath];
  try {
    await execFileAsync('/usr/sbin/screencapture', captureArgs, { timeout: 5000 });
    await execFileAsync('/usr/bin/sips', ['-Z', String(maxWidth), '-s', 'formatOptions', '72', tempPath], { timeout: 5000 }).catch(() => undefined);
    const [{ stdout: dims }, ocrLines] = await Promise.all([
      execFileAsync('/usr/bin/sips', ['-g', 'pixelWidth', '-g', 'pixelHeight', tempPath], { timeout: 3000 }).catch(() => ({ stdout: '' })),
      recognizeScreenText(tempPath, captureW, captureH, offsetX, offsetY),
    ]);
    const wMatch = /pixelWidth:\s*(\d+)/.exec(dims);
    const hMatch = /pixelHeight:\s*(\d+)/.exec(dims);
    const buf = readFileSync(tempPath);
    if (buf.length === 0 || buf.length > 1_800_000) return null;
    return {
      dataBase64: buf.toString('base64'),
      mediaType: 'image/jpeg',
      width: Number(wMatch?.[1] || maxWidth),
      height: Number(hMatch?.[1] || Math.round((maxWidth * 9) / 16)),
      ocrLines,
    };
  } catch {
    return null;
  } finally {
    try { unlinkSync(tempPath); } catch { /* ignore */ }
  }
}

export interface ComputerUseControllerOptions {
  dataDir: string;
  currentTask?: () => Promise<unknown>;
  guide?: (request:unknown) => Promise<string>;
  stopGuide?: (id?:string) => void;
  onObserved?: (obs:ComputerObservation,pid:number) => Promise<void>;
  getCompanionName?: () => string;
  getPetIconDataUrl?: () => Promise<string | null>;
  getScreenSize?: () => { width: number; height: number };
  onStateChange?: (state: ComputerUseLiveState) => void;
  showOverlay?: (params: { companionName?: string; appName?: string; reason?: string; petIconDataUrl?: string | null }) => void;
  hideOverlay?: () => void;
  showTargetBadge?: (params: { appName: string; bounds: WindowBounds; petIconDataUrl?: string | null }) => void;
  hideTargetBadge?: () => void;
  moveVirtualCursor?: (params: { x: number; y: number; petIconDataUrl?: string | null }) => void;
  hideVirtualCursor?: () => void;
  showClickEffect?: (params: {
    x: number;
    y: number;
    kind: 'click' | 'double_click' | 'right_click' | 'drag' | 'type';
    label?: string;
    petIconDataUrl?: string | null;
  }) => void;
  clipboardRead?: () => string | Promise<string>;
  clipboardWrite?: (text: string) => void | Promise<void>;
  openExternalUrl?: (url: string) => Promise<void>;
  native?: NativeMacBridge | null;
  probeFrontApp?: () => Promise<string>;
  probeFrontAppInfo?: () => Promise<{ name: string; pid: number }>;
  probeBrowserUrl?: (appName: string) => Promise<string | undefined>;
  probeAxElements?: () => Promise<ObservedUiElement[]>;
  probeWindowBounds?: () => Promise<WindowBounds | undefined>;
  captureScreen?: () => Promise<{ dataBase64: string; mediaType: 'image/jpeg'; width: number; height: number; ocrLines?: ObservedOcrLine[] } | null>;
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
  private cachedPetIcon: { url: string | null; at: number } | null = null;
  private virtualCursorPos: { x: number; y: number } | null = null;
  private killSwitchTimer: ReturnType<typeof setInterval> | null = null;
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

  get canGuide() { return !this.live.active && this.canReadControls; }
  get escPressed() { return Boolean(this.native?.isEscPressed()); }
  get blockedApps() { return this.config.blockedApps; }
  get canReadControls() { return this.config.enabled && Boolean(this.native?.isAccessibilityTrusted()); }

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
    this.options.stopGuide?.();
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
    this.killSwitchTimer = setInterval(() => {
      if (!this.live.active || this.takeoverReason) return;
      const escPressed = Boolean(native?.isEscPressed());
      const trigger = shouldTriggerKillSwitch({ escPressed });
      if (trigger) {
        this.stopByUser('用户按下 Esc 停止了虚拟鼠标操作');
      }
    }, KILL_SWITCH_POLL_MS);
    this.killSwitchTimer.unref?.();
  }

  private stopKillSwitch(): void {
    if (this.killSwitchTimer) {
      clearInterval(this.killSwitchTimer);
      this.killSwitchTimer = null;
    }
  }

  stopByUser(reason = '用户手动停止了桌面操作'): void {
    this.options.stopGuide?.();
    this.takeoverReason = reason;
    this.stopKillSwitch();
    this.options.hideOverlay?.();
    this.options.hideTargetBadge?.();
    this.options.hideVirtualCursor?.();
    this.virtualCursorPos = null;
    this.emitLive({
      active: false,
      status: 'stopped_by_user',
      reason,
    });
  }

  endSession(): void {
    this.stopKillSwitch();
    this.options.hideOverlay?.();
    this.options.hideTargetBadge?.();
    this.options.hideVirtualCursor?.();
    this.native?.releaseAxCache?.();
    this.virtualCursorPos = null;
    this.takeoverReason = null;
    this.lastElements = [];
    if (this.live.active || this.live.status !== 'idle') {
      this.emitLive({ active: false, status: 'idle', appName: undefined, action: undefined, reason: undefined });
    }
  }

  private async resolvePetIcon(): Promise<string | null> {
    if (!this.options.getPetIconDataUrl) return null;
    if (this.cachedPetIcon && Date.now() - this.cachedPetIcon.at < 30_000) {
      return this.cachedPetIcon.url;
    }
    try {
      const url = await this.options.getPetIconDataUrl();
      this.cachedPetIcon = { url, at: Date.now() };
      return url;
    } catch {
      return this.cachedPetIcon?.url ?? null;
    }
  }

  private async beginActiveSession(appName: string, action: string, reason: string): Promise<void> {
    this.takeoverReason = null;
    const petIconDataUrl = await this.resolvePetIcon();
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
      petIconDataUrl,
    });
    this.startKillSwitch();
  }

  private async readFrontAppWithPid(): Promise<{ name: string; pid: number }> {
    if (this.options.probeFrontAppInfo) return this.options.probeFrontAppInfo();
    if (this.options.probeFrontApp) return { name: await this.options.probeFrontApp(), pid: 0 };
    return queryFrontAppInfo();
  }

  private async observeCurrent(includeImage: boolean): Promise<{ ok: true; obs: ComputerObservation; pid:number } | { ok: false; blocked: boolean; text: string; frontApp: string }> {
    const front = await this.readFrontAppWithPid();
    const frontApp = front.name;
    if (isAppBlocked(frontApp, this.config.blockedApps)) {
      this.options.hideTargetBadge?.();
      return {
        ok: false,
        blocked: true,
        frontApp,
        text: `已自动拦截：当前前台应用「${frontApp}」位于安全保护名单中，不允许读取画面或执行操作。请提示用户自行处理后再继续。`,
      };
    }

    const browserTab = this.options.probeBrowserUrl
      ? await this.options.probeBrowserUrl(frontApp).then(u => (u ? { url: u, title: '' } : undefined))
      : await queryBrowserTabInfo(frontApp);
    const browserUrl = browserTab?.url;
    const browserTitle = browserTab?.title;
    if (browserUrl && isSensitiveWebsiteUrl(browserUrl)) {
      this.options.hideTargetBadge?.();
      return {
        ok: false,
        blocked: true,
        frontApp,
        text: `已自动拦截：当前浏览器正位于隐私/登录/支付相关页面，出于安全保护不会截屏或操作该页面。请让用户自行完成后再告知继续。`,
      };
    }

    const screenSize = this.options.getScreenSize?.() ?? { width: 1440, height: 900 };

    // Extract AXUIElement tree + active window bounds directly in-process via koffi (no System Events Automation needed!)
    let elements: ObservedUiElement[] = [];
    let windowBounds: WindowBounds | undefined;
    let windowTitle: string | undefined;
    if (this.options.probeAxElements) {
      elements = await this.options.probeAxElements();
      windowBounds = await this.options.probeWindowBounds?.();
    } else if (this.native?.inspectAxWindow && front.pid > 0) {
      const inspected = this.native.inspectAxWindow(front.pid);
      elements = inspected.elements;
      windowBounds = inspected.windowBounds;
      windowTitle = inspected.windowTitle;
    }
    this.lastElements = elements;

    // Pin mini-pet badge onto the controlled app's top-left corner whenever we know its window bounds
    if (windowBounds && frontApp && this.live.active) {
      const petIconDataUrl = await this.resolvePetIcon();
      this.options.showTargetBadge?.({ appName: frontApp, bounds: windowBounds, petIconDataUrl });
    }

    let image: { dataBase64: string; mediaType: 'image/jpeg'; width: number; height: number; ocrLines?: ObservedOcrLine[] } | null = null;
    let note: string | undefined;
    if (includeImage && this.config.visionMode !== 'ax_only') {
      image = await (this.options.captureScreen ?? (() => captureScreenJpeg(screenSize.width, screenSize.height, 1280, windowBounds)))();
      if (!image) {
        note = '当前未能获取屏幕截图（可能尚未授予「屏幕录制」权限），已退化为无障碍元素树结构模式。';
      }
    }

    // Filter out any OCR text overlapping redacted secure password fields
    const secureBoxes = elements.filter(el => el.secure);
    const ocrLines = (image?.ocrLines ?? []).filter(line => {
      if (SECURE_TEXT_PATTERN.test(line.text)) return false;
      return !secureBoxes.some(box => (
        line.cx >= box.x - 8 && line.cx <= box.x + box.w + 8
        && line.cy >= box.y - 8 && line.cy <= box.y + box.h + 8
      ));
    });

    const obs: ComputerObservation = {
      frontApp, windowTitle,
      ...(browserUrl ? { browserUrl } : {}),
      ...(browserTitle ? { browserTitle } : {}),
      ...(windowBounds ? { windowBounds } : {}),
      screenWidth: screenSize.width,
      screenHeight: screenSize.height,
      imageWidth: image?.width ?? screenSize.width,
      imageHeight: image?.height ?? screenSize.height,
      elements,
      ...(ocrLines.length > 0 ? { ocrLines } : {}),
      ...(image ? { image: { dataBase64: image.dataBase64, mediaType: image.mediaType } } : {}),
      ...(note ? { note } : {}),
    };
    return { ok: true, obs, pid:front.pid };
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

    this.options.stopGuide?.();
    const reason = input.reason?.trim() || input.action;
    const preApp = (await this.readFrontAppWithPid()).name;
    await this.beginActiveSession(input.app_name || preApp, input.action, reason);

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
        await this.options.onObserved?.(res.obs,res.pid).catch(() => undefined);
        const interrupted = checkTakeover();
        if (interrupted) return interrupted;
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
      if (input.action !== 'open_url' && isAppBlocked(currentApp, this.config.blockedApps)) {
        return {
          ok: false,
          blocked: true,
          frontApp: currentApp,
          text: `已拒绝操作：应用「${currentApp}」位于安全保护名单中，禁止自动化接管。`,
        };
      }
      if (input.action !== 'focus_app' && input.action !== 'open_url') {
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
      if (!native && input.action !== 'focus_app' && input.action !== 'open_url') {
        return { ok: false, blocked: true, text: 'macOS 原生输入引擎暂不可用。' };
      }

      let targetElementTitle: string | undefined;
      let targetElementId: number | undefined;
      const resolvePoint = (): { x: number; y: number } | { error: string } => {
        if (input.element_id !== undefined) {
          const el = this.lastElements.find(item => item.id === input.element_id);
          if (!el) return { error: `未找到编号 #${input.element_id} 的界面元素，请先调用 observe 刷新屏幕。` };
          if (isSecureElement(el)) {
            return { error: `元素 #${el.id} 为密码/安全输入框，系统禁止自动点击或输入。` };
          }
          targetElementId = el.id;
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

      const petIconDataUrl = await this.resolvePetIcon();

      // Glides Maki's independent virtual mini-pet cursor across the screen WITHOUT touching the user's physical mouse!
      const glideVirtualCursor = async (targetX: number, targetY: number): Promise<boolean> => {
        const screenSize = this.options.getScreenSize?.() ?? { width: 1440, height: 900 };
        const start = this.virtualCursorPos ?? { x: Math.round(screenSize.width / 2), y: Math.round(screenSize.height / 2) };
        const steps = 8;
        for (let i = 1; i <= steps; i++) {
          if (this.takeoverReason) return false;
          const t = i / steps;
          const ease = 1 - (1 - t) * (1 - t);
          const nx = Math.round(start.x + (targetX - start.x) * ease);
          const ny = Math.round(start.y + (targetY - start.y) * ease);
          this.virtualCursorPos = { x: nx, y: ny };
          this.options.moveVirtualCursor?.({ x: nx, y: ny, petIconDataUrl });
          await sleep(14);
        }
        this.virtualCursorPos = { x: targetX, y: targetY };
        this.options.moveVirtualCursor?.({ x: targetX, y: targetY, petIconDataUrl });
        return !this.takeoverReason;
      };

      // Executes an atomic synthetic coordinate event and instantly restores the user's physical cursor so it is never hijacked.
      const withPreservedPhysicalCursor = async (work: () => void | Promise<void>): Promise<void> => {
        const savedPhysical = native?.getMouseLocation() ?? null;
        try {
          await work();
        } finally {
          if (savedPhysical && native?.warpMouse) {
            native.warpMouse(savedPhysical.x, savedPhysical.y);
          }
        }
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
        case 'open_url': {
          const rawUrl = input.url?.trim() ?? '';
          if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) {
            return { ok: false, text: 'open_url 需要提供合法的 http:// 或 https:// 公开网址。' };
          }
          if (isSensitiveWebsiteUrl(rawUrl)) {
            return { ok: false, blocked: true, text: '已拒绝打开：该网址属于隐私/登录/支付或本机受保护地址，请由用户自行打开。' };
          }
          if (this.options.openExternalUrl) {
            await this.options.openExternalUrl(rawUrl);
          } else {
            await execFileAsync('/usr/bin/open', [rawUrl], { timeout: 4000 });
          }
          await sleep(450);
          actionSummary = `已在浏览器中打开 ${rawUrl}`;
          break;
        }
        case 'move': {
          const pt = resolvePoint();
          if ('error' in pt) return { ok: false, text: pt.error };
          if (!await glideVirtualCursor(pt.x, pt.y)) return checkTakeover()!;
          actionSummary = `已将虚拟光标移动至 (${pt.x}, ${pt.y})`;
          break;
        }
        case 'click':
        case 'double_click':
        case 'right_click': {
          const pt = resolvePoint();
          if ('error' in pt) return { ok: false, text: pt.error };
          if (!await glideVirtualCursor(pt.x, pt.y)) return checkTakeover()!;
          this.options.showClickEffect?.({
            x: pt.x,
            y: pt.y,
            kind: input.action,
            label: targetElementTitle ? targetElementTitle.slice(0, 10) : undefined,
            petIconDataUrl,
          });
          // Prefer native AXPress for single left-click on an element_id (0ms physical mouse touch!)
          const axPressed = input.action === 'click'
            && targetElementId !== undefined
            && Boolean(native?.pressAxElement?.(targetElementId));
          if (!axPressed) {
            await withPreservedPhysicalCursor(() => {
              native!.clickMouse(
                pt.x,
                pt.y,
                input.action === 'right_click' ? 'right' : 'left',
                input.action === 'double_click' ? 2 : 1,
              );
            });
          }
          actionSummary = `已通过虚拟光标执行 ${input.action} (${pt.x}, ${pt.y})${targetElementTitle ? ` [${targetElementTitle}]` : ''}${axPressed ? '（无扰动 AXPress）' : ''}`;
          break;
        }
        case 'drag': {
          const pt = resolvePoint();
          if ('error' in pt) return { ok: false, text: pt.error };
          if (typeof input.to_x !== 'number' || typeof input.to_y !== 'number') {
            return { ok: false, text: 'drag 需要提供终点坐标 to_x 和 to_y。' };
          }
          const toX = Math.round(input.to_x);
          const toY = Math.round(input.to_y);
          if (!await glideVirtualCursor(pt.x, pt.y)) return checkTakeover()!;
          this.options.showClickEffect?.({ x: pt.x, y: pt.y, kind: 'drag', petIconDataUrl });
          await withPreservedPhysicalCursor(async () => {
            await native!.dragMouse(pt.x, pt.y, toX, toY);
          });
          this.virtualCursorPos = { x: toX, y: toY };
          this.options.moveVirtualCursor?.({ x: toX, y: toY, petIconDataUrl });
          this.options.showClickEffect?.({ x: toX, y: toY, kind: 'drag', label: '松开', petIconDataUrl });
          actionSummary = `已从 (${pt.x}, ${pt.y}) 拖拽至 (${toX}, ${toY})`;
          break;
        }
        case 'scroll': {
          const dx = Math.round(input.delta_x ?? 0);
          const dy = Math.round(input.delta_y ?? -240);
          if (input.x !== undefined && input.y !== undefined) {
            if (!await glideVirtualCursor(Math.round(input.x), Math.round(input.y))) return checkTakeover()!;
          }
          await withPreservedPhysicalCursor(() => {
            if (input.x !== undefined && input.y !== undefined) {
              native!.moveMouse(Math.round(input.x), Math.round(input.y));
            }
            native!.scrollWheel(dx, dy);
          });
          actionSummary = `已滚动页面 (dx=${dx}, dy=${dy})`;
          break;
        }
        case 'type': {
          const text = input.text ?? '';
          if (!text) return { ok: false, text: 'type 需要提供非空文本 text。' };
          let effectPoint: { x: number; y: number } | null = null;
          let axValueSet = false;
          if (input.element_id !== undefined || (input.x !== undefined && input.y !== undefined)) {
            const pt = resolvePoint();
            if ('error' in pt) return { ok: false, text: pt.error };
            if (!await glideVirtualCursor(pt.x, pt.y)) return checkTakeover()!;
            effectPoint = pt;
            // Try direct AXValue first when targeting a text element by id (0ms mouse & clipboard touch!)
            if (targetElementId !== undefined && native?.setAxElementValue?.(targetElementId, text)) {
              axValueSet = true;
            } else {
              await withPreservedPhysicalCursor(() => {
                native!.clickMouse(pt.x, pt.y, 'left', 1);
              });
              await sleep(90);
            }
          } else {
            effectPoint = this.virtualCursorPos ?? native!.getMouseLocation();
          }
          const tookOver = checkTakeover();
          if (tookOver) return tookOver;
          if (effectPoint) {
            this.options.showClickEffect?.({ x: effectPoint.x, y: effectPoint.y, kind: 'type', label: '输入', petIconDataUrl });
          }
          if (!axValueSet) {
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
          }
          actionSummary = `已输入 ${[...text].length} 个字符${axValueSet ? '（无扰动直写）' : ''}`;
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
    this.options.stopGuide?.();
    this.port = port;
    port.on('close',()=>{ if (this.port === port) this.options.stopGuide?.(); });
    port.on('message', event => {
      if (this.port !== port) return;
      const msg = event.data as { id?: string; method?: string; params?: unknown } | undefined;
      if (!msg?.id || !msg?.method) return;
      const id = msg.id;
      void (async () => {
        try {
          if (msg.method === 'status') {
            port.postMessage({ id, ok: true, result: this.getSnapshot() });
          } else if (msg.method === 'guide') {
            const result = this.live.active ? 'busy' : await this.options.guide?.(msg.params);
            port.postMessage({ id, ok: true, result: result ?? 'unavailable' });
          } else if (msg.method === 'stopGuide') {
            if (typeof msg.params === 'string' && msg.params) this.options.stopGuide?.(msg.params);
          } else if (msg.method === 'currentTask') {
            port.postMessage({ id, ok: true, result: await this.options.currentTask?.() });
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
    this.options.stopGuide?.();
    this.endSession();
    try { this.port?.close(); } catch { /* ignore */ }
    this.port = undefined;
  }
}
