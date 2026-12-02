import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import type { PetTypingIntensity, PetTypingState, PetTypingTier } from '../../shared/desktop-api';

export const TYPING_MILESTONES = [500, 1000, 2000, 3000, 5000, 8000, 10000] as const;

const K_CG_EVENT_SOURCE_COMBINED_SESSION_STATE = 0;
const K_CG_EVENT_KEY_DOWN = 10;
const MAX_PLAUSIBLE_POLL_DELTA = 200;
const ACTIVE_HOLD_MS = 2400;
const RATE_WINDOW_MS = 6000;
const SAVE_DEBOUNCE_MS = 3000;

interface KoffiLike {
  load(libPath: string): {
    func(name: string, ret: string, args: string[]): (...params: number[]) => number;
  };
}

export interface KeystrokeSample {
  keyDownCount: number;
  secondsSinceLastKeyDown: number;
}

export type KeystrokeSampler = () => KeystrokeSample | null;

interface PersistedTypingStats {
  day: string;
  count: number;
  milestones: number[];
}

export interface TypingTrackerOptions {
  dataDir: string;
  onState: (state: PetTypingState) => void;
  sampler?: KeystrokeSampler | null;
  now?: () => number;
  pollMs?: number;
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

let cachedSampler: KeystrokeSampler | null | undefined;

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

export function createMacKeystrokeSampler(): KeystrokeSampler | null {
  if (cachedSampler !== undefined) return cachedSampler;
  if (process.platform !== 'darwin') {
    cachedSampler = null;
    return null;
  }
  try {
    const koffi = loadKoffi();
    const cg = koffi.load('/System/Library/Frameworks/CoreGraphics.framework/CoreGraphics');
    const counterFn = cg.func('CGEventSourceCounterForEventType', 'uint32', ['int32', 'uint32']);
    const secondsFn = cg.func('CGEventSourceSecondsSinceLastEventType', 'double', ['int32', 'uint32']);
    // Probe once immediately to verify the symbols work in this environment.
    const initialCount = Number(counterFn(K_CG_EVENT_SOURCE_COMBINED_SESSION_STATE, K_CG_EVENT_KEY_DOWN));
    const initialSeconds = Number(secondsFn(K_CG_EVENT_SOURCE_COMBINED_SESSION_STATE, K_CG_EVENT_KEY_DOWN));
    if (!Number.isFinite(initialCount) || !Number.isFinite(initialSeconds)) {
      cachedSampler = null;
      return null;
    }
    cachedSampler = () => {
      try {
        return {
          keyDownCount: Number(counterFn(K_CG_EVENT_SOURCE_COMBINED_SESSION_STATE, K_CG_EVENT_KEY_DOWN)),
          secondsSinceLastKeyDown: Number(secondsFn(K_CG_EVENT_SOURCE_COMBINED_SESSION_STATE, K_CG_EVENT_KEY_DOWN)),
        };
      } catch {
        return null;
      }
    };
    return cachedSampler;
  } catch {
    cachedSampler = null;
    return null;
  }
}

export class TypingTracker {
  private readonly statsFile: string;
  private readonly now: () => number;
  private readonly pollMs: number;
  private readonly sampler: KeystrokeSampler | null;
  private enabled = false;
  private timer?: ReturnType<typeof setInterval>;
  private saveTimer?: ReturnType<typeof setTimeout>;
  private dirty = false;
  private day: string;
  private todayCount = 0;
  private celebratedMilestones: number[] = [];
  private lastRawCounter?: number;
  private lastKeyAt = 0;
  private pulseId = 0;
  private recentBuckets: Array<{ at: number; count: number }> = [];
  private lastEmittedSignature = '';
  private currentState: PetTypingState;

  constructor(private readonly options: TypingTrackerOptions) {
    this.statsFile = join(options.dataDir, 'typing-stats.json');
    this.now = options.now ?? (() => Date.now());
    this.pollMs = options.pollMs ?? 250;
    this.sampler = options.sampler !== undefined
      ? options.sampler
      : process.env.LOBUDDY_DISABLE_TYPING === '1'
        ? null
        : createMacKeystrokeSampler();
    this.day = localDayKey(this.now());
    this.loadPersisted();
    this.currentState = this.buildState(false, 0);
  }

  get available(): boolean {
    return this.sampler !== null;
  }

  getState(): PetTypingState {
    return { ...this.currentState };
  }

  isActivelyTyping(): boolean {
    return this.enabled && this.currentState.isTyping;
  }

  setEnabled(enabled: boolean): void {
    const next = Boolean(enabled);
    if (next === this.enabled) return;
    this.enabled = next;
    if (!this.enabled) {
      if (this.timer) {
        clearInterval(this.timer);
        this.timer = undefined;
      }
      this.recentBuckets = [];
      this.lastKeyAt = 0;
      this.lastRawCounter = undefined;
      this.flushPersist();
      this.emitState(this.buildState(false, 0), true);
      return;
    }
    this.rolloverDayIfNeeded(this.now());
    if (this.sampler) {
      const sample = this.sampler();
      if (sample) this.lastRawCounter = sample.keyDownCount;
      this.timer = setInterval(() => {
        this.pollOnce();
      }, this.pollMs);
    }
    this.emitState(this.buildState(false, 0), true);
  }

  pollOnce(): PetTypingState {
    if (!this.enabled) return this.getState();
    const nowMs = this.now();
    const rolledOver = this.rolloverDayIfNeeded(nowMs);
    let delta = 0;
    let milestoneHit: number | undefined;

    if (this.sampler) {
      const sample = this.sampler();
      if (sample) {
        if (this.lastRawCounter === undefined) {
          this.lastRawCounter = sample.keyDownCount;
        } else {
          delta = computeKeystrokeDelta(this.lastRawCounter, sample.keyDownCount);
          this.lastRawCounter = sample.keyDownCount;
        }
      }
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
    const nextState = this.buildState(isTyping, kpm, milestoneHit);
    this.emitState(nextState, rolledOver || milestoneHit !== undefined);
    return nextState;
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = undefined;
    }
    this.flushPersist();
  }

  private computeKpm(nowMs: number, isTyping: boolean): number {
    if (!isTyping || this.recentBuckets.length === 0) return 0;
    const total = this.recentBuckets.reduce((sum, item) => sum + item.count, 0);
    const spanMs = total >= 3
      ? Math.max(2000, Math.min(RATE_WINDOW_MS, nowMs - this.recentBuckets[0]!.at + this.pollMs))
      : RATE_WINDOW_MS;
    return Math.round((total * 60_000) / spanMs);
  }

  private buildState(isTyping: boolean, kpm: number, milestone?: number): PetTypingState {
    return {
      enabled: this.enabled,
      available: this.available,
      todayCount: this.todayCount,
      kpm,
      isTyping,
      intensity: typingIntensityFor(kpm, isTyping),
      tier: typingTierFor(this.todayCount),
      pulseId: this.pulseId,
      ...(milestone !== undefined ? { milestone } : {}),
    };
  }

  private emitState(state: PetTypingState, force = false): void {
    this.currentState = state;
    const signature = `${state.enabled}|${state.available}|${state.todayCount}|${state.isTyping}|${state.intensity}|${state.tier}|${state.pulseId}|${state.milestone ?? ''}`;
    if (!force && signature === this.lastEmittedSignature) return;
    this.lastEmittedSignature = signature;
    this.options.onState({ ...state });
  }

  private rolloverDayIfNeeded(nowMs: number): boolean {
    const today = localDayKey(nowMs);
    if (today === this.day) return false;
    this.day = today;
    this.todayCount = 0;
    this.celebratedMilestones = [];
    this.recentBuckets = [];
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
