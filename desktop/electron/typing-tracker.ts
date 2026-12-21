import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import type { PetTypedKey, PetTypingIntensity, PetTypingState, PetTypingTier } from '../../shared/desktop-api';

export const TYPING_MILESTONES = [500, 1000, 2000, 3000, 5000, 8000, 10000] as const;

const K_CG_EVENT_SOURCE_COMBINED_SESSION_STATE = 0;
const K_CG_EVENT_KEY_DOWN = 10;
const K_CG_ANY_INPUT_EVENT_TYPE = 0xffffffff;
const MAX_PLAUSIBLE_POLL_DELTA = 200;
const ACTIVE_HOLD_MS = 2400;
const LAST_KEY_HOLD_MS = 520;
const RATE_WINDOW_MS = 6000;
const SAVE_DEBOUNCE_MS = 3000;
const ACCESS_RECHECK_MS = 3000;
const MODIFIER_CODES = new Set(['CTRL', 'CMD', 'SHIFT', 'OPT']);

export interface MacKeySpec extends PetTypedKey {
  vk: number;
}

export const MAC_KEY_CATALOG: readonly MacKeySpec[] = [
  // Row 0: Numbers + Backspace
  { vk: 18, code: '1', label: '1', side: 'left' },
  { vk: 19, code: '2', label: '2', side: 'left' },
  { vk: 20, code: '3', label: '3', side: 'left' },
  { vk: 21, code: '4', label: '4', side: 'left' },
  { vk: 23, code: '5', label: '5', side: 'left' },
  { vk: 22, code: '6', label: '6', side: 'right' },
  { vk: 26, code: '7', label: '7', side: 'right' },
  { vk: 28, code: '8', label: '8', side: 'right' },
  { vk: 25, code: '9', label: '9', side: 'right' },
  { vk: 29, code: '0', label: '0', side: 'right' },
  { vk: 51, code: 'BACKSPACE', label: '⌫', side: 'right' },
  // Row 1: QWERTY
  { vk: 12, code: 'Q', label: 'Q', side: 'left' },
  { vk: 13, code: 'W', label: 'W', side: 'left' },
  { vk: 14, code: 'E', label: 'E', side: 'left' },
  { vk: 15, code: 'R', label: 'R', side: 'left' },
  { vk: 17, code: 'T', label: 'T', side: 'left' },
  { vk: 16, code: 'Y', label: 'Y', side: 'right' },
  { vk: 32, code: 'U', label: 'U', side: 'right' },
  { vk: 34, code: 'I', label: 'I', side: 'right' },
  { vk: 31, code: 'O', label: 'O', side: 'right' },
  { vk: 35, code: 'P', label: 'P', side: 'right' },
  // Row 2: ASDF + Enter
  { vk: 0, code: 'A', label: 'A', side: 'left' },
  { vk: 1, code: 'S', label: 'S', side: 'left' },
  { vk: 2, code: 'D', label: 'D', side: 'left' },
  { vk: 3, code: 'F', label: 'F', side: 'left' },
  { vk: 5, code: 'G', label: 'G', side: 'left' },
  { vk: 4, code: 'H', label: 'H', side: 'right' },
  { vk: 38, code: 'J', label: 'J', side: 'right' },
  { vk: 40, code: 'K', label: 'K', side: 'right' },
  { vk: 37, code: 'L', label: 'L', side: 'right' },
  { vk: 36, code: 'ENTER', label: '↵', side: 'right' },
  // Row 3: Shift + ZXCV + Cmd
  { vk: 56, code: 'SHIFT', label: '⇧', side: 'left' },
  { vk: 60, code: 'SHIFT', label: '⇧', side: 'right' },
  { vk: 6, code: 'Z', label: 'Z', side: 'left' },
  { vk: 7, code: 'X', label: 'X', side: 'left' },
  { vk: 8, code: 'C', label: 'C', side: 'left' },
  { vk: 9, code: 'V', label: 'V', side: 'left' },
  { vk: 11, code: 'B', label: 'B', side: 'left' },
  { vk: 45, code: 'N', label: 'N', side: 'right' },
  { vk: 46, code: 'M', label: 'M', side: 'right' },
  { vk: 43, code: 'COMMA', label: ',', side: 'right' },
  { vk: 47, code: 'DOT', label: '.', side: 'right' },
  // Row 4: Modifiers, Space & Arrows
  { vk: 48, code: 'TAB', label: '⇥', side: 'left' },
  { vk: 53, code: 'ESC', label: 'Esc', side: 'left' },
  { vk: 59, code: 'CTRL', label: '⌃', side: 'left' },
  { vk: 58, code: 'OPT', label: '⌥', side: 'left' },
  { vk: 55, code: 'CMD', label: '⌘', side: 'left' },
  { vk: 49, code: 'SPACE', label: 'Space', side: 'center' },
  { vk: 123, code: 'LEFT', label: '←', side: 'right' },
  { vk: 126, code: 'UP', label: '↑', side: 'right' },
  { vk: 125, code: 'DOWN', label: '↓', side: 'right' },
  { vk: 124, code: 'RIGHT', label: '→', side: 'right' },
];

const KEY_SPEC_BY_CODE = new Map<string, PetTypedKey>(
  MAC_KEY_CATALOG.map(spec => [spec.code, { code: spec.code, label: spec.label, side: spec.side }]),
);

export function keySpecForCode(code: string): PetTypedKey | undefined {
  return KEY_SPEC_BY_CODE.get(code);
}

interface KoffiLike {
  load(libPath: string): {
    func(name: string, ret: string, args: string[]): (...params: number[]) => number | boolean;
  };
}

export interface KeystrokeSample {
  keyDownCount: number;
  secondsSinceLastKeyDown: number;
  secondsSinceAnyInput?: number;
  keyDetailAccess?: boolean;
  pressedKeys?: string[];
}

export type KeystrokeSampler = (includeKeys?: boolean) => KeystrokeSample | null;

interface MacKeystrokeBackend {
  sample: KeystrokeSampler;
  requestKeyDetailAccess: () => boolean;
}

interface PersistedTypingStats {
  day: string;
  count: number;
  milestones: number[];
}

export interface TypingTrackerOptions {
  dataDir: string;
  onState: (state: PetTypingState) => void;
  onKeystrokeDelta?: (delta: number, kpm: number) => void;
  sampler?: KeystrokeSampler | null;
  requestKeyDetailAccess?: () => boolean;
  now?: () => number;
  idlePollMs?: number;
  activePollMs?: number;
}

export function localDayKey(nowMs: number = Date.now()): string {
  const date = new Date(nowMs);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function computeKeystrokeDelta(previous: number, current: number): number {
  if (!Number.isFinite(previous) || !Number.isFinite(current)) return 0;
  const delta = (Math.trunc(current) - Math.trunc(previous)) >>> 0;
  if (delta === 0 || delta > MAX_PLAUSIBLE_POLL_DELTA) return 0;
  return delta;
}

export function typingTierFor(todayCount: number): PetTypingTier {
  if (todayCount >= 7000) return 4;
  if (todayCount >= 3000) return 3;
  if (todayCount >= 1000) return 2;
  if (todayCount >= 200) return 1;
  return 0;
}

export function typingIntensityFor(kpm: number, isTyping: boolean): PetTypingIntensity {
  if (!isTyping) return 'idle';
  if (kpm >= 220) return 'fever';
  if (kpm >= 80) return 'steady';
  return 'light';
}

export function crossedMilestone(
  previousCount: number,
  nextCount: number,
  celebrated: readonly number[],
): number | undefined {
  let hit: number | undefined;
  for (const milestone of TYPING_MILESTONES) {
    if (previousCount < milestone && nextCount >= milestone && !celebrated.includes(milestone)) {
      hit = milestone;
    }
  }
  return hit;
}

let cachedBackend: MacKeystrokeBackend | null | undefined;

function loadKoffi(): KoffiLike {
  const candidates: Array<() => KoffiLike> = [
    () => createRequire(require.resolve('@lobuddy/service'))('koffi') as KoffiLike,
    () => {
      const appRoot = resolve(__dirname, '../../../..');
      const pkgPath = join(appRoot, 'node_modules/@lobuddy/service/package.json');
      if (!existsSync(pkgPath)) throw Error('Missing @lobuddy/service');
      return createRequire(pkgPath)('koffi') as KoffiLike;
    },
    () => {
      const repoRoot = resolve(__dirname, '../../../../..');
      const pkgPath = join(repoRoot, 'packages/service/package.json');
      if (!existsSync(pkgPath)) throw Error('Missing workspace @lobuddy/service');
      return createRequire(pkgPath)('koffi') as KoffiLike;
    },
    () => require('koffi') as KoffiLike,
  ];
  let lastError: unknown;
  for (const attempt of candidates) {
    try {
      return attempt();
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError instanceof Error ? lastError : Error('Unable to load koffi');
}

function getMacKeystrokeBackend(): MacKeystrokeBackend | null {
  if (cachedBackend !== undefined) return cachedBackend;
  if (process.platform !== 'darwin') {
    cachedBackend = null;
    return null;
  }
  try {
    const koffi = loadKoffi();
    const cg = koffi.load('/System/Library/Frameworks/CoreGraphics.framework/CoreGraphics');
    const counterFn = cg.func('CGEventSourceCounterForEventType', 'uint32', ['int32', 'uint32']);
    const secondsFn = cg.func('CGEventSourceSecondsSinceLastEventType', 'double', ['int32', 'uint32']);
    const keyStateFn = cg.func('CGEventSourceKeyState', 'bool', ['int32', 'uint16']);
    const preflightFn = cg.func('CGPreflightListenEventAccess', 'bool', []);
    const requestFn = cg.func('CGRequestListenEventAccess', 'bool', []);

    const initialCount = Number(counterFn(K_CG_EVENT_SOURCE_COMBINED_SESSION_STATE, K_CG_EVENT_KEY_DOWN));
    const initialSeconds = Number(secondsFn(K_CG_EVENT_SOURCE_COMBINED_SESSION_STATE, K_CG_EVENT_KEY_DOWN));
    if (!Number.isFinite(initialCount) || !Number.isFinite(initialSeconds)) {
      cachedBackend = null;
      return null;
    }

    let cachedAccess = Boolean(preflightFn());
    let lastAccessCheckAt = Date.now();

    const sample: KeystrokeSampler = (includeKeys = true) => {
      try {
        const nowMs = Date.now();
        if (nowMs - lastAccessCheckAt >= ACCESS_RECHECK_MS) {
          cachedAccess = Boolean(preflightFn());
          lastAccessCheckAt = nowMs;
        }
        const keyDownCount = Number(counterFn(K_CG_EVENT_SOURCE_COMBINED_SESSION_STATE, K_CG_EVENT_KEY_DOWN));
        const secondsSinceLastKeyDown = Number(secondsFn(K_CG_EVENT_SOURCE_COMBINED_SESSION_STATE, K_CG_EVENT_KEY_DOWN));
        const secondsSinceAnyInput = Number(secondsFn(K_CG_EVENT_SOURCE_COMBINED_SESSION_STATE, K_CG_ANY_INPUT_EVENT_TYPE));
        let pressedKeys: string[] = [];
        if (includeKeys && cachedAccess && secondsSinceLastKeyDown < 3.0) {
          const unique = new Set<string>();
          for (const spec of MAC_KEY_CATALOG) {
            if (keyStateFn(K_CG_EVENT_SOURCE_COMBINED_SESSION_STATE, spec.vk)) {
              unique.add(spec.code);
            }
          }
          pressedKeys = Array.from(unique);
        }
        return {
          keyDownCount,
          secondsSinceLastKeyDown,
          secondsSinceAnyInput: Number.isFinite(secondsSinceAnyInput) ? secondsSinceAnyInput : secondsSinceLastKeyDown,
          keyDetailAccess: cachedAccess,
          pressedKeys,
        };
      } catch {
        return null;
      }
    };

    const requestKeyDetailAccess = () => {
      try {
        const granted = Boolean(requestFn());
        cachedAccess = granted || Boolean(preflightFn());
        lastAccessCheckAt = Date.now();
        return cachedAccess;
      } catch {
        return false;
      }
    };

    cachedBackend = { sample, requestKeyDetailAccess };
    return cachedBackend;
  } catch {
    cachedBackend = null;
    return null;
  }
}

export function createMacKeystrokeSampler(): KeystrokeSampler | null {
  return getMacKeystrokeBackend()?.sample ?? null;
}

export class TypingTracker {
  private readonly statsFile: string;
  private readonly now: () => number;
  private readonly idlePollMs: number;
  private readonly activePollMs: number;
  private readonly sampler: KeystrokeSampler | null;
  private readonly requestAccessFn?: () => boolean;
  private enabled = false;
  private timer?: ReturnType<typeof setTimeout>;
  private saveTimer?: ReturnType<typeof setTimeout>;
  private dirty = false;
  private day: string;
  private todayCount = 0;
  private celebratedMilestones: number[] = [];
  private lastRawCounter?: number;
  private lastKeyAt = 0;
  private pulseId = 0;
  private keyDetailAccess = false;
  private prevPressedKeys = new Set<string>();
  private lastKey?: PetTypedKey;
  private lastKeyShownAt = 0;
  private recentBuckets: Array<{ at: number; count: number }> = [];
  private lastEmittedSignature = '';
  private currentState: PetTypingState;

  constructor(private readonly options: TypingTrackerOptions) {
    this.statsFile = join(options.dataDir, 'typing-stats.json');
    this.now = options.now ?? (() => Date.now());
    this.idlePollMs = options.idlePollMs ?? 120;
    this.activePollMs = options.activePollMs ?? 35;
    if (options.sampler !== undefined) {
      this.sampler = options.sampler;
      this.requestAccessFn = options.requestKeyDetailAccess;
    } else if (process.env.LOBUDDY_DISABLE_TYPING === '1') {
      this.sampler = null;
    } else {
      const backend = getMacKeystrokeBackend();
      this.sampler = backend?.sample ?? null;
      this.requestAccessFn = backend?.requestKeyDetailAccess;
    }
    this.day = localDayKey(this.now());
    this.loadPersisted();
    if (this.sampler) {
      const probe = this.sampler(false);
      if (probe && typeof probe.keyDetailAccess === 'boolean') {
        this.keyDetailAccess = probe.keyDetailAccess;
      }
    }
    this.currentState = this.buildState(false, 0, []);
  }

  get available(): boolean {
    return this.sampler !== null;
  }

  getIdleSeconds(): number {
    if (!this.sampler) return 0;
    const sample = this.sampler(false);
    if (!sample) return 0;
    const idle = sample.secondsSinceAnyInput ?? sample.secondsSinceLastKeyDown;
    return Number.isFinite(idle) && idle >= 0 ? idle : 0;
  }

  getState(): PetTypingState {
    return { ...this.currentState, pressedKeys: [...this.currentState.pressedKeys] };
  }

  isActivelyTyping(): boolean {
    return this.enabled && this.currentState.isTyping;
  }

  requestKeyDetailAccess(): boolean {
    if (!this.requestAccessFn) return this.keyDetailAccess;
    this.keyDetailAccess = Boolean(this.requestAccessFn());
    this.prevPressedKeys.clear();
    this.lastKey = undefined;
    this.emitState(this.buildState(this.currentState.isTyping, this.currentState.kpm, []), true);
    this.scheduleNextPoll(this.currentState.isTyping);
    return this.keyDetailAccess;
  }

  setEnabled(enabled: boolean): void {
    const next = Boolean(enabled);
    if (next === this.enabled) return;
    this.enabled = next;
    if (!this.enabled) {
      if (this.timer) {
        clearTimeout(this.timer);
        this.timer = undefined;
      }
      this.recentBuckets = [];
      this.prevPressedKeys.clear();
      this.lastKey = undefined;
      this.lastKeyAt = 0;
      this.lastRawCounter = undefined;
      this.flushPersist();
      this.emitState(this.buildState(false, 0, []), true);
      return;
    }
    this.rolloverDayIfNeeded(this.now());
    if (this.sampler) {
      const sample = this.sampler(false);
      if (sample) {
        this.lastRawCounter = sample.keyDownCount;
        if (typeof sample.keyDetailAccess === 'boolean') {
          this.keyDetailAccess = sample.keyDetailAccess;
        }
      }
      this.scheduleNextPoll(false);
    }
    this.emitState(this.buildState(false, 0, []), true);
  }

  pollOnce(): PetTypingState {
    if (!this.enabled) return this.getState();
    const nowMs = this.now();
    const rolledOver = this.rolloverDayIfNeeded(nowMs);
    let delta = 0;
    let milestoneHit: number | undefined;
    let pressedKeys: string[] = [];

    if (this.sampler) {
      const sample = this.sampler();
      if (sample) {
        if (typeof sample.keyDetailAccess === 'boolean') {
          this.keyDetailAccess = sample.keyDetailAccess;
        }
        if (this.lastRawCounter === undefined) {
          this.lastRawCounter = sample.keyDownCount;
        } else {
          delta = computeKeystrokeDelta(this.lastRawCounter, sample.keyDownCount);
          this.lastRawCounter = sample.keyDownCount;
        }
        if (this.keyDetailAccess && Array.isArray(sample.pressedKeys)) {
          pressedKeys = sample.pressedKeys.filter(code => KEY_SPEC_BY_CODE.has(code));
        }
      } else this.lastKey = undefined;
    }

    let newlyPressed: PetTypedKey | undefined;
    for (const code of pressedKeys) {
      if (!this.prevPressedKeys.has(code)) {
        const spec = keySpecForCode(code);
        if (spec && (!newlyPressed || !MODIFIER_CODES.has(code))) newlyPressed = spec;
      }
    }
    this.prevPressedKeys = new Set(pressedKeys);

    if (!this.keyDetailAccess) {
      this.lastKey = undefined;
    } else if (newlyPressed) {
      this.lastKey = newlyPressed;
      this.lastKeyShownAt = nowMs;
      this.lastKeyAt = nowMs;
      if (delta === 0) this.pulseId += 1;
    } else if (pressedKeys.length > 0) {
      this.lastKeyAt = nowMs;
      if (!this.lastKey || !this.prevPressedKeys.has(this.lastKey.code)) {
        this.lastKey = keySpecForCode(pressedKeys.find(code => !MODIFIER_CODES.has(code)) ?? pressedKeys[0]!);
      }
      this.lastKeyShownAt = nowMs;
    } else if (delta > 0 || nowMs - this.lastKeyShownAt > LAST_KEY_HOLD_MS) {
      // A different tap may have started and ended between two samples.
      // Never replay the previous letter to explain the new count.
      this.lastKey = undefined;
    }

    if (delta > 0) {
      const prevCount = this.todayCount;
      this.todayCount += delta;
      this.lastKeyAt = nowMs;
      this.pulseId += 1;
      this.recentBuckets.push({ at: nowMs, count: delta });
      milestoneHit = crossedMilestone(prevCount, this.todayCount, this.celebratedMilestones);
      if (milestoneHit !== undefined) {
        for (const m of TYPING_MILESTONES) {
          if (m <= milestoneHit && !this.celebratedMilestones.includes(m)) {
            this.celebratedMilestones.push(m);
          }
        }
      }
      this.dirty = true;
      if (milestoneHit !== undefined) {
        this.flushPersist();
      } else {
        this.schedulePersist();
      }
    }

    const cutoff = nowMs - RATE_WINDOW_MS;
    while (this.recentBuckets.length > 0 && this.recentBuckets[0]!.at < cutoff) {
      this.recentBuckets.shift();
    }

    const isTyping = this.lastKeyAt > 0 && nowMs - this.lastKeyAt <= ACTIVE_HOLD_MS;
    const kpm = this.computeKpm(nowMs, isTyping);
    if (delta > 0) {
      this.options.onKeystrokeDelta?.(delta, kpm);
    }
    const nextState = this.buildState(isTyping, kpm, isTyping ? pressedKeys : [], milestoneHit);
    this.emitState(nextState, rolledOver || milestoneHit !== undefined);
    return nextState;
  }

  stop(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = undefined;
    }
    this.flushPersist();
  }

  private scheduleNextPoll(fast: boolean): void {
    if (!this.enabled || !this.sampler) return;
    if (this.timer) clearTimeout(this.timer);
    // A 120 ms idle poll loses the entire first tap. Keep count-only mode
    // inexpensive and sample authorised key state within a display frame.
    const interval = fast ? this.activePollMs : this.idlePollMs;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      const state = this.pollOnce();
      this.scheduleNextPoll(state.isTyping);
    }, this.keyDetailAccess ? Math.min(interval, fast ? 12 : 16) : interval);
  }

  private computeKpm(nowMs: number, isTyping: boolean): number {
    if (!isTyping || this.recentBuckets.length === 0) return 0;
    const total = this.recentBuckets.reduce((sum, item) => sum + item.count, 0);
    const spanMs = total >= 3
      ? Math.max(2000, Math.min(RATE_WINDOW_MS, nowMs - this.recentBuckets[0]!.at + this.activePollMs))
      : RATE_WINDOW_MS;
    return Math.round((total * 60_000) / spanMs);
  }

  private buildState(
    isTyping: boolean,
    kpm: number,
    pressedKeys: string[],
    milestone?: number,
  ): PetTypingState {
    const activeLastKey = isTyping && this.keyDetailAccess ? this.lastKey : undefined;
    return {
      enabled: this.enabled,
      available: this.available,
      keyDetailAccess: this.keyDetailAccess,
      todayCount: this.todayCount,
      kpm,
      isTyping,
      intensity: typingIntensityFor(kpm, isTyping),
      tier: typingTierFor(this.todayCount),
      pulseId: this.pulseId,
      pressedKeys,
      ...(activeLastKey ? { lastKey: activeLastKey } : {}),
      ...(milestone !== undefined ? { milestone } : {}),
    };
  }

  private emitState(state: PetTypingState, force = false): void {
    this.currentState = state;
    const signature = `${state.enabled}|${state.available}|${state.keyDetailAccess}|${state.todayCount}|${state.isTyping}|${state.intensity}|${state.tier}|${state.pulseId}|${state.pressedKeys.join(',')}|${state.lastKey?.code ?? ''}|${state.milestone ?? ''}`;
    if (!force && signature === this.lastEmittedSignature) return;
    this.lastEmittedSignature = signature;
    this.options.onState({ ...state, pressedKeys: [...state.pressedKeys] });
  }

  private rolloverDayIfNeeded(nowMs: number): boolean {
    const today = localDayKey(nowMs);
    if (today === this.day) return false;
    this.day = today;
    this.todayCount = 0;
    this.celebratedMilestones = [];
    this.recentBuckets = [];
    this.prevPressedKeys.clear();
    this.lastKey = undefined;
    this.lastKeyAt = 0;
    this.dirty = true;
    this.flushPersist();
    return true;
  }

  private loadPersisted(): void {
    try {
      const raw: unknown = JSON.parse(readFileSync(this.statsFile, 'utf8'));
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return;
      const record = raw as Partial<PersistedTypingStats>;
      if (record.day !== this.day) return;
      if (typeof record.count === 'number' && Number.isInteger(record.count) && record.count >= 0 && record.count <= 1_000_000) {
        this.todayCount = record.count;
      }
      if (Array.isArray(record.milestones)) {
        this.celebratedMilestones = record.milestones.filter(
          (item): item is number => typeof item === 'number' && Number.isInteger(item) && item > 0,
        );
      }
    } catch {
      /* Missing or unreadable stats file: start fresh for today. */
    }
  }

  private schedulePersist(): void {
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = undefined;
      this.flushPersist();
    }, SAVE_DEBOUNCE_MS);
  }

  private flushPersist(): void {
    if (!this.dirty) return;
    this.dirty = false;
    try {
      mkdirSync(dirname(this.statsFile), { recursive: true });
      const payload: PersistedTypingStats = {
        day: this.day,
        count: this.todayCount,
        milestones: this.celebratedMilestones,
      };
      const tmp = `${this.statsFile}.tmp`;
      writeFileSync(tmp, JSON.stringify(payload), { mode: 0o600 });
      renameSync(tmp, this.statsFile);
    } catch {
      /* Non-fatal: keep counting in memory even if disk write fails transiently. */
    }
  }
}
