import { execFile } from 'node:child_process';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import type { PetRoamState } from '../../shared/desktop-api';
import { clampWindow, type Rect } from './geometry';

const execFileAsync = promisify(execFile);

export type DockEdge = 'bottom' | 'left' | 'right';

export interface DockAppTarget {
  name: string;
  iconPoint: { x: number; y: number };
  petPoint: { x: number; y: number };
  dockEdge: DockEdge;
  isRunning: boolean;
  isFront: boolean;
}

export interface RoamDestination {
  kind: 'app' | 'stroll';
  petPoint: { x: number; y: number };
  appName?: string;
  dockEdge?: DockEdge;
}

const IGNORED_APPS = new Set([
  'lobuddy',
  'electron',
  'dock',
  'loginwindow',
  'windowmanager',
  'controlcenter',
  'notificationcenter',
  'spotlight',
  'coreservicesuiagent',
  'systemuiserver',
  'universalaccessd',
  'usernotificationcenter',
  'wallpaperagent',
  'screensaverengine',
  'talagent',
]);

function normalizeAppKey(name: string): string {
  return name.trim().toLowerCase().replace(/[\s_-]+/g, '');
}

export function cleanAppName(raw: string): string {
  return raw.replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
}

export function isInspectableApp(name: string): boolean {
  const cleaned = cleanAppName(name);
  if (!cleaned || cleaned.length > 60) return false;
  return !IGNORED_APPS.has(normalizeAppKey(cleaned));
}

export function parseVisibleProcessList(output: string): string[] {
  const names: string[] = [];
  const seen = new Set<string>();
  const regex = /ASN:[0-9a-fA-Fx-]+-"([^"]+)"/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(output)) !== null) {
    const cleaned = cleanAppName(match[1] || '');
    if (!isInspectableApp(cleaned)) continue;
    const key = normalizeAppKey(cleaned);
    if (seen.has(key)) continue;
    seen.add(key);
    names.push(cleaned);
  }
  return names;
}

export function parseFrontAppName(output: string): string | undefined {
  const match = /"LSDisplayName"\s*=\s*"([^"]+)"/.exec(output);
  if (!match?.[1]) return undefined;
  const cleaned = cleanAppName(match[1]);
  return isInspectableApp(cleaned) ? cleaned : undefined;
}

export function parseDockPlistJson(jsonText: string): {
  apps: string[];
  orientation: DockEdge;
  tileSize: number;
} {
  try {
    const parsed = JSON.parse(jsonText) as Record<string, unknown>;
    const rawOrientation = parsed.orientation;
    const orientation: DockEdge =
      rawOrientation === 'left' || rawOrientation === 'right' || rawOrientation === 'bottom'
        ? rawOrientation
        : 'bottom';
    const rawTile = Number(parsed.tilesize);
    const tileSize = Number.isFinite(rawTile) && rawTile >= 24 && rawTile <= 128 ? rawTile : 52;
    const persistent = Array.isArray(parsed['persistent-apps']) ? parsed['persistent-apps'] : [];
    const apps: string[] = [];
    const seen = new Set<string>();
    for (const entry of persistent) {
      if (!entry || typeof entry !== 'object') continue;
      const tileData = (entry as Record<string, unknown>)['tile-data'];
      if (!tileData || typeof tileData !== 'object') continue;
      const label = (tileData as Record<string, unknown>)['file-label'];
      if (typeof label !== 'string') continue;
      const cleaned = cleanAppName(label);
      if (!isInspectableApp(cleaned)) continue;
      const key = normalizeAppKey(cleaned);
      if (seen.has(key)) continue;
      seen.add(key);
      apps.push(cleaned);
    }
    return { apps, orientation, tileSize };
  } catch {
    return { apps: [], orientation: 'bottom', tileSize: 52 };
  }
}

export function detectDockEdge(bounds: Rect, workArea: Rect, fallback: DockEdge = 'bottom'): DockEdge {
  const bottomInset = bounds.y + bounds.height - (workArea.y + workArea.height);
  const leftInset = workArea.x - bounds.x;
  const rightInset = bounds.x + bounds.width - (workArea.x + workArea.width);
  if (leftInset > 24 && leftInset >= rightInset && leftInset >= bottomInset) return 'left';
  if (rightInset > 24 && rightInset > leftInset && rightInset >= bottomInset) return 'right';
  if (bottomInset > 24) return 'bottom';
  return fallback;
}

export function buildDockTargets(options: {
  dockApps: string[];
  runningApps: string[];
  frontApp?: string;
  bounds: Rect;
  workArea: Rect;
  petSize: { width: number; height: number };
  orientation?: DockEdge;
  tileSize?: number;
}): DockAppTarget[] {
  const runningKeys = new Set(options.runningApps.map(normalizeAppKey));
  const frontKey = options.frontApp ? normalizeAppKey(options.frontApp) : '';

  const ordered: string[] = [];
  const seen = new Set<string>();
  const add = (name: string) => {
    const cleaned = cleanAppName(name);
    if (!isInspectableApp(cleaned)) return;
    const key = normalizeAppKey(cleaned);
    if (seen.has(key)) return;
    seen.add(key);
    ordered.push(cleaned);
  };

  // Finder is always the first slot on macOS Dock when present.
  const finderName =
    options.runningApps.find(app => ['finder', '访达'].includes(normalizeAppKey(app))) ||
    options.dockApps.find(app => ['finder', '访达'].includes(normalizeAppKey(app)));
  if (finderName) add(finderName);
  for (const app of options.dockApps) add(app);
  for (const app of options.runningApps) add(app);
  if (options.frontApp) add(options.frontApp);

  if (ordered.length === 0) return [];

  const dockEdge = detectDockEdge(options.bounds, options.workArea, options.orientation ?? 'bottom');
  const tileSize = options.tileSize ?? 52;
  const count = ordered.length;
  const { bounds, workArea, petSize } = options;

  const isHorizontal = dockEdge === 'bottom';
  const spanLimit = (isHorizontal ? workArea.width : workArea.height) * 0.86;
  const pitch = Math.min(tileSize + 10, Math.max(28, spanLimit / Math.max(1, count)));
  const totalSpan = pitch * count;
  const startCoord = isHorizontal
    ? bounds.x + (bounds.width - totalSpan) / 2 + pitch / 2
    : bounds.y + (bounds.height - totalSpan) / 2 + pitch / 2;

  return ordered.map((name, index) => {
    const key = normalizeAppKey(name);
    const slotCenter = startCoord + index * pitch;
    let iconPoint: { x: number; y: number };
    let rawPet: Rect;

    if (dockEdge === 'bottom') {
      const iconY = Math.min(bounds.y + bounds.height - 26, workArea.y + workArea.height + 24);
      iconPoint = { x: Math.round(slotCenter), y: Math.round(iconY) };
      rawPet = {
        x: Math.round(slotCenter - petSize.width / 2),
        y: Math.round(workArea.y + workArea.height - petSize.height + 4),
        width: petSize.width,
        height: petSize.height,
      };
    } else if (dockEdge === 'left') {
      const iconX = Math.max(bounds.x + 26, workArea.x - 24);
      iconPoint = { x: Math.round(iconX), y: Math.round(slotCenter) };
      rawPet = {
        x: workArea.x,
        y: Math.round(slotCenter - petSize.height / 2),
        width: petSize.width,
        height: petSize.height,
      };
    } else {
      const iconX = Math.min(bounds.x + bounds.width - 26, workArea.x + workArea.width + 24);
      iconPoint = { x: Math.round(iconX), y: Math.round(slotCenter) };
      rawPet = {
        x: workArea.x + workArea.width - petSize.width,
        y: Math.round(slotCenter - petSize.height / 2),
        width: petSize.width,
        height: petSize.height,
      };
    }

    const clamped = clampWindow(rawPet, [workArea]);
    return {
      name,
      iconPoint,
      petPoint: { x: clamped.x, y: clamped.y },
      dockEdge,
      isRunning: runningKeys.has(key),
      isFront: Boolean(frontKey) && key === frontKey,
    };
  });
}

export function pickNextRoamDestination(options: {
  targets: DockAppTarget[];
  currentBounds: Rect;
  workArea: Rect;
  lastAppName?: string;
  random?: () => number;
}): RoamDestination {
  const rand = options.random ?? Math.random;
  const { targets, currentBounds, workArea, lastAppName } = options;

  const farEnough = (point: { x: number; y: number }) =>
    Math.hypot(point.x - currentBounds.x, point.y - currentBounds.y) >= 84;

  // Prefer visiting a real macOS app icon ~75% of the time when targets exist.
  if (targets.length > 0 && rand() < 0.75) {
    const distinct = targets.filter(t => t.name !== lastAppName);
    const pool = distinct.length > 0 ? distinct : targets;
    const distant = pool.filter(t => farEnough(t.petPoint));
    const candidates = distant.length > 0 ? distant : pool;

    const weighted: DockAppTarget[] = [];
    for (const item of candidates) {
      const weight = item.isFront ? 4 : item.isRunning ? 3 : 1;
      for (let i = 0; i < weight; i++) weighted.push(item);
    }
    const chosen = weighted[Math.min(weighted.length - 1, Math.floor(rand() * weighted.length))] ?? candidates[0]!;
    return {
      kind: 'app',
      petPoint: chosen.petPoint,
      appName: chosen.name,
      dockEdge: chosen.dockEdge,
    };
  }

  // Casual stroll around the cozy lower/side zone of the desktop.
  const maxX = Math.max(workArea.x, workArea.x + workArea.width - currentBounds.width);
  const minY = Math.round(workArea.y + Math.max(0, (workArea.height - currentBounds.height) * 0.48));
  const maxY = Math.max(minY, workArea.y + workArea.height - currentBounds.height);

  let best = { x: currentBounds.x, y: currentBounds.y };
  for (let attempt = 0; attempt < 6; attempt++) {
    const candidate = {
      x: Math.round(workArea.x + rand() * Math.max(0, maxX - workArea.x)),
      y: Math.round(minY + rand() * Math.max(0, maxY - minY)),
    };
    best = candidate;
    if (farEnough(candidate)) break;
  }
  const clamped = clampWindow({ ...currentBounds, x: best.x, y: best.y }, [workArea]);
  return { kind: 'stroll', petPoint: { x: clamped.x, y: clamped.y } };
}

export async function discoverDesktopApps(options: {
  bounds: Rect;
  workArea: Rect;
  petSize: { width: number; height: number };
}): Promise<DockAppTarget[]> {
  if (process.platform !== 'darwin') return [];

  let dockApps: string[] = [];
  let orientation: DockEdge = 'bottom';
  let tileSize = 52;
  let runningApps: string[] = [];
  let frontApp: string | undefined;

  const plistPath = join(homedir(), 'Library', 'Preferences', 'com.apple.dock.plist');
  const [dockResult, visibleResult, frontAsnResult] = await Promise.allSettled([
    execFileAsync('/usr/bin/plutil', ['-convert', 'json', '-o', '-', plistPath], { timeout: 1500, maxBuffer: 512 * 1024 }),
    execFileAsync('/usr/bin/lsappinfo', ['visibleProcessList'], { timeout: 1500, maxBuffer: 256 * 1024 }),
    execFileAsync('/usr/bin/lsappinfo', ['front'], { timeout: 1500, maxBuffer: 32 * 1024 }),
  ]);

  if (dockResult.status === 'fulfilled') {
    const parsed = parseDockPlistJson(dockResult.value.stdout);
    dockApps = parsed.apps;
    orientation = parsed.orientation;
    tileSize = parsed.tileSize;
  }
  if (visibleResult.status === 'fulfilled') {
    runningApps = parseVisibleProcessList(visibleResult.value.stdout);
  }
  if (frontAsnResult.status === 'fulfilled') {
    const asn = frontAsnResult.value.stdout.trim();
    if (asn) {
      try {
        const info = await execFileAsync('/usr/bin/lsappinfo', ['info', '-only', 'name', '-app', asn], { timeout: 1200 });
        frontApp = parseFrontAppName(info.stdout);
      } catch {
        // Ignore transient front app query errors.
      }
    }
  }

  return buildDockTargets({
    dockApps,
    runningApps,
    frontApp,
    bounds: options.bounds,
    workArea: options.workArea,
    petSize: options.petSize,
    orientation,
    tileSize,
  });
}

export interface PetRoamHost {
  getPetBounds(): Rect | null;
  setPetPosition(x: number, y: number): void;
  getActiveDisplay(): { bounds: Rect; workArea: Rect };
  isCursorOverPet(): boolean;
  isBusyOrBlocked(): boolean;
  onState(state: PetRoamState): void;
  onSavePosition(): void;
}

export class PetRoamController {
  private enabled = false;
  private stopped = false;
  private phase: PetRoamState['phase'] = 'idle';
  private facing: PetRoamState['facing'] = 'right';
  private eventId = 0;
  private lastAppName?: string;
  private cooldownUntil = 0;
  private idleTimer?: ReturnType<typeof setTimeout>;
  private walkTimer?: ReturnType<typeof setInterval>;
  private peekTimer?: ReturnType<typeof setTimeout>;
  private planning = false;
  private hasStartedOnce = false;

  constructor(private readonly host: PetRoamHost) {}

  setEnabled(enabled: boolean): void {
    const effective = enabled && process.env.LOBUDDY_DISABLE_ROAM !== '1';
    if (this.enabled === effective) return;
    this.enabled = effective;
    if (!effective) {
      this.cancelActiveMotion(true);
    } else if (!this.stopped) {
      this.scheduleNextOuting(this.hasStartedOnce ? 6000 : 4500);
    }
  }

  notifyUserInteraction(cooldownMs = 16_000): void {
    this.cooldownUntil = Math.max(this.cooldownUntil, Date.now() + cooldownMs);
    this.cancelActiveMotion(true);
    if (this.enabled && !this.stopped) {
      this.scheduleNextOuting(cooldownMs + 2000);
    }
  }

  stop(): void {
    this.stopped = true;
    this.enabled = false;
    this.cancelActiveMotion(false);
  }

  private emit(state: Omit<PetRoamState, 'eventId'>): void {
    this.phase = state.phase;
    this.facing = state.facing;
    this.eventId += 1;
    this.host.onState({ ...state, eventId: this.eventId });
  }

  private cancelActiveMotion(emitIdle: boolean): void {
    if (this.idleTimer) { clearTimeout(this.idleTimer); this.idleTimer = undefined; }
    if (this.walkTimer) { clearInterval(this.walkTimer); this.walkTimer = undefined; }
    if (this.peekTimer) { clearTimeout(this.peekTimer); this.peekTimer = undefined; }
    if (emitIdle && this.phase !== 'idle') {
      this.emit({ phase: 'idle', facing: this.facing });
    } else {
      this.phase = 'idle';
    }
  }

  private scheduleNextOuting(delayMs?: number): void {
    if (!this.enabled || this.stopped) return;
    if (this.idleTimer) clearTimeout(this.idleTimer);
    const wait = delayMs ?? (10_000 + Math.round(Math.random() * 12_000));
    this.idleTimer = setTimeout(() => {
      this.idleTimer = undefined;
      void this.beginOuting();
    }, wait);
  }

  private async beginOuting(): Promise<void> {
    if (!this.enabled || this.stopped || this.planning || this.phase !== 'idle') return;
    if (Date.now() < this.cooldownUntil || this.host.isBusyOrBlocked() || this.host.isCursorOverPet()) {
      this.scheduleNextOuting(4000);
      return;
    }

    const current = this.host.getPetBounds();
    if (!current) {
      this.scheduleNextOuting(5000);
      return;
    }

    this.planning = true;
    this.hasStartedOnce = true;
    try {
      const display = this.host.getActiveDisplay();
      const targets = await discoverDesktopApps({
        bounds: display.bounds,
        workArea: display.workArea,
        petSize: { width: current.width, height: current.height },
      });
      if (!this.enabled || this.stopped || this.host.isBusyOrBlocked() || this.host.isCursorOverPet()) {
        this.scheduleNextOuting(4000);
        return;
      }

      const freshBounds = this.host.getPetBounds();
      if (!freshBounds) {
        this.scheduleNextOuting(5000);
        return;
      }

      const destination = pickNextRoamDestination({
        targets,
        currentBounds: freshBounds,
        workArea: display.workArea,
        lastAppName: this.lastAppName,
      });

      this.walkTo(freshBounds, destination, display.workArea);
    } catch {
      this.scheduleNextOuting(10_000);
    } finally {
      this.planning = false;
    }
  }

  private walkTo(start: Rect, destination: RoamDestination, workArea: Rect): void {
    const dx = destination.petPoint.x - start.x;
    const dy = destination.petPoint.y - start.y;
    const distance = Math.hypot(dx, dy);
    if (distance < 12) {
      this.arrive(destination);
      return;
    }

    const facing: 'left' | 'right' = dx < -4 ? 'left' : dx > 4 ? 'right' : this.facing;
    this.emit({
      phase: 'walking',
      facing,
      targetApp: destination.appName,
      dockEdge: destination.dockEdge,
    });

    const speedPxPerSec = 128;
    const durationMs = Math.max(700, Math.min(9000, Math.round((distance / speedPxPerSec) * 1000)));
    const startAt = Date.now();
    let pausedAt: number | null = null;
    let totalPausedMs = 0;

    if (this.walkTimer) clearInterval(this.walkTimer);
    this.walkTimer = setInterval(() => {
      if (!this.enabled || this.stopped) {
        this.cancelActiveMotion(true);
        return;
      }
      if (this.host.isBusyOrBlocked()) {
        this.cancelActiveMotion(true);
        this.scheduleNextOuting(6000);
        return;
      }
      // Pause smoothly while cursor hovers the pet so the user can click easily without chasing.
      if (this.host.isCursorOverPet()) {
        if (pausedAt === null) pausedAt = Date.now();
        return;
      }
      if (pausedAt !== null) {
        totalPausedMs += Date.now() - pausedAt;
        pausedAt = null;
      }

      const elapsed = Date.now() - startAt - totalPausedMs;
      const rawT = Math.max(0, Math.min(1, elapsed / durationMs));
      // Smooth sine ease-in-out for natural footsteps.
      const eased = rawT < 0.5 ? 2 * rawT * rawT : 1 - Math.pow(-2 * rawT + 2, 2) / 2;
      const next = clampWindow(
        {
          x: Math.round(start.x + dx * eased),
          y: Math.round(start.y + dy * eased),
          width: start.width,
          height: start.height,
        },
        [workArea],
      );
      this.host.setPetPosition(next.x, next.y);

      if (rawT >= 1) {
        if (this.walkTimer) { clearInterval(this.walkTimer); this.walkTimer = undefined; }
        this.host.onSavePosition();
        this.arrive(destination);
      }
    }, 33);
  }

  private arrive(destination: RoamDestination): void {
    if (!this.enabled || this.stopped) {
      this.cancelActiveMotion(true);
      return;
    }

    if (destination.kind === 'app' && destination.appName) {
      this.lastAppName = destination.appName;
      const peekFacing: 'left' | 'right' =
        destination.dockEdge === 'left' ? 'left' : destination.dockEdge === 'right' ? 'right' : this.facing;
      this.emit({
        phase: 'peeking',
        facing: peekFacing,
        targetApp: destination.appName,
        dockEdge: destination.dockEdge,
      });
      const dwellMs = 5000 + Math.round(Math.random() * 2500);
      this.peekTimer = setTimeout(() => {
        this.peekTimer = undefined;
        if (this.phase === 'peeking') {
          this.emit({ phase: 'idle', facing: this.facing });
        }
        this.scheduleNextOuting();
      }, dwellMs);
      return;
    }

    this.emit({ phase: 'idle', facing: this.facing });
    this.scheduleNextOuting();
  }
}
