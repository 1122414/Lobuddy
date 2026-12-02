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
  isPinned: boolean;
  isRunning: boolean;
  isFront: boolean;
  exact?: boolean;
}

export interface DockPlistLayout {
  persistentApps: string[];
  recentApps: string[];
  persistentOthersCount: number;
  orientation: DockEdge;
  tileSize: number;
  showRecents: boolean;
}

export interface ForegroundAppInfo {
  name: string;
  asn: number;
}

export interface RoamDestination {
  kind: 'app' | 'stroll' | 'idle_musing';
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
  'launchpad',
  '废纸篓',
  'trash',
]);

function normalizeAppKey(name: string): string {
  return name.trim().toLowerCase().replace(/[\s_-]+/g, '');
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

export function cleanAppName(raw: string): string {
  return decodeXmlEntities(raw).replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
}

export function isInspectableApp(name: string): boolean {
  const cleaned = cleanAppName(name);
  if (!cleaned || cleaned.length > 60) return false;
  return !IGNORED_APPS.has(normalizeAppKey(cleaned));
}

function extractTopLevelArray(xml: string, key: string): string {
  const marker = `<key>${key}</key>`;
  const idx = xml.indexOf(marker);
  if (idx < 0) return '';
  const start = xml.indexOf('<array>', idx + marker.length);
  if (start < 0 || start - (idx + marker.length) > 64) return '';
  let depth = 0;
  let pos = start;
  while (pos < xml.length) {
    const nextOpen = xml.indexOf('<array>', pos);
    const nextClose = xml.indexOf('</array>', pos);
    if (nextClose < 0) break;
    if (nextOpen >= 0 && nextOpen < nextClose) {
      depth += 1;
      pos = nextOpen + 7;
    } else {
      depth -= 1;
      pos = nextClose + 8;
      if (depth === 0) return xml.slice(start, pos);
    }
  }
  return '';
}

function extractFileLabels(block: string): string[] {
  const results: string[] = [];
  const seen = new Set<string>();
  for (const match of block.matchAll(/<key>file-label<\/key>\s*<string>([^<]+)<\/string>/g)) {
    const cleaned = cleanAppName(match[1] || '');
    if (!isInspectableApp(cleaned)) continue;
    const key = normalizeAppKey(cleaned);
    if (seen.has(key)) continue;
    seen.add(key);
    results.push(cleaned);
  }
  return results;
}

export function parseDockPlistXml(xml: string): DockPlistLayout {
  const orientationRaw = /<key>orientation<\/key>\s*<string>([^<]+)<\/string>/.exec(xml)?.[1];
  const orientation: DockEdge =
    orientationRaw === 'left' || orientationRaw === 'right' || orientationRaw === 'bottom'
      ? orientationRaw
      : 'bottom';
  const tileRaw = Number(/<key>tilesize<\/key>\s*<(?:integer|real)>([^<]+)<\//.exec(xml)?.[1]);
  const tileSize = Number.isFinite(tileRaw) && tileRaw >= 24 && tileRaw <= 128 ? tileRaw : 52;
  const showRecentsMatch = /<key>show-recents<\/key>\s*<(true|false)\/>/.exec(xml);
  const showRecents = showRecentsMatch ? showRecentsMatch[1] === 'true' : true;

  const persistentApps = extractFileLabels(extractTopLevelArray(xml, 'persistent-apps'));
  const recentApps = extractFileLabels(extractTopLevelArray(xml, 'recent-apps'));
  const othersBlock = extractTopLevelArray(xml, 'persistent-others');
  const persistentOthersCount = [...othersBlock.matchAll(/<key>tile-type<\/key>/g)].length;

  return {
    persistentApps,
    recentApps,
    persistentOthersCount,
    orientation,
    tileSize,
    showRecents,
  };
}

export function parseForegroundAppsFromLsappinfo(output: string): ForegroundAppInfo[] {
  const blocks = output.split(/\n(?=\s*\d+\)\s+")/);
  const apps: ForegroundAppInfo[] = [];
  const seen = new Set<string>();

  for (const block of blocks) {
    if (!/type="Foreground"/.test(block)) continue;
    const nameMatch = /^\s*\d+\)\s+"([^"]+)"/.exec(block);
    if (!nameMatch?.[1]) continue;
    const cleaned = cleanAppName(nameMatch[1]);
    if (!isInspectableApp(cleaned)) continue;
    const key = normalizeAppKey(cleaned);
    if (seen.has(key)) continue;
    seen.add(key);
    const asnMatch = /ASN:0x[0-9a-fA-F]+-0x([0-9a-fA-F]+)/.exec(block);
    const asn = asnMatch?.[1] ? parseInt(asnMatch[1], 16) : Number.MAX_SAFE_INTEGER;
    apps.push({ name: cleaned, asn });
  }

  apps.sort((a, b) => a.asn - b.asn);
  return apps;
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

export function detectDockEdge(bounds: Rect, workArea: Rect, fallback: DockEdge = 'bottom'): DockEdge {
  const bottomInset = bounds.y + bounds.height - (workArea.y + workArea.height);
  const leftInset = workArea.x - bounds.x;
  const rightInset = bounds.x + bounds.width - (workArea.x + workArea.width);
  if (leftInset > 24 && leftInset >= rightInset && leftInset >= bottomInset) return 'left';
  if (rightInset > 24 && rightInset > leftInset && rightInset >= bottomInset) return 'right';
  if (bottomInset > 24) return 'bottom';
  return fallback;
}

function petPositionForDockIcon(
  iconPoint: { x: number; y: number },
  dockEdge: DockEdge,
  workArea: Rect,
  petSize: { width: number; height: number },
): { x: number; y: number } {
  let rawPet: Rect;
  if (dockEdge === 'bottom') {
    // Sit cleanly above the macOS Dock glass so feet and label are never hidden behind the Dock.
    rawPet = {
      x: Math.round(iconPoint.x - petSize.width / 2),
      y: Math.round(workArea.y + workArea.height - petSize.height - 6),
      width: petSize.width,
      height: petSize.height,
    };
  } else if (dockEdge === 'left') {
    rawPet = {
      x: workArea.x + 6,
      y: Math.round(iconPoint.y - petSize.height / 2),
      width: petSize.width,
      height: petSize.height,
    };
  } else {
    rawPet = {
      x: workArea.x + workArea.width - petSize.width - 6,
      y: Math.round(iconPoint.y - petSize.height / 2),
      width: petSize.width,
      height: petSize.height,
    };
  }
  const clamped = clampWindow(rawPet, [workArea]);
  return { x: clamped.x, y: clamped.y };
}

export function parseExactDockItemsJson(options: {
  jsonText: string;
  runningApps: string[];
  frontApp?: string;
  bounds: Rect;
  workArea: Rect;
  petSize: { width: number; height: number };
  orientation?: DockEdge;
}): DockAppTarget[] {
  const parsed = JSON.parse(options.jsonText) as Array<{
    name?: string;
    subrole?: string;
    pos?: [number, number];
    size?: [number, number];
  }>;
  if (!Array.isArray(parsed)) return [];
  const runningKeys = new Set(options.runningApps.map(normalizeAppKey));
  const frontKey = options.frontApp ? normalizeAppKey(options.frontApp) : '';
  const dockEdge = detectDockEdge(options.bounds, options.workArea, options.orientation ?? 'bottom');

  const targets: DockAppTarget[] = [];
  const seen = new Set<string>();
  for (const item of parsed) {
    if (item.subrole && item.subrole !== 'AXApplicationDockItem') continue;
    if (!item.name || !Array.isArray(item.pos) || !Array.isArray(item.size)) continue;
    const cleaned = cleanAppName(item.name);
    if (!isInspectableApp(cleaned)) continue;
    const key = normalizeAppKey(cleaned);
    if (seen.has(key)) continue;
    const [x, y] = item.pos;
    const [w, h] = item.size;
    if (![x, y, w, h].every(n => typeof n === 'number' && Number.isFinite(n)) || w <= 0 || h <= 0) continue;
    seen.add(key);
    const iconPoint = { x: Math.round(x + w / 2), y: Math.round(y + h / 2) };
    targets.push({
      name: cleaned,
      iconPoint,
      petPoint: petPositionForDockIcon(iconPoint, dockEdge, options.workArea, options.petSize),
      dockEdge,
      isPinned: true,
      isRunning: runningKeys.has(key),
      isFront: Boolean(frontKey) && key === frontKey,
      exact: true,
    });
  }
  return targets;
}

export function buildDockTargets(options: {
  dockApps: string[];
  recentApps?: string[];
  persistentOthersCount?: number;
  showRecents?: boolean;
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
  const pinnedKeys = new Set(options.dockApps.map(normalizeAppKey));

  const slots: Array<{ name: string; unitOffset: number; isPinned: boolean }> = [];
  const seen = new Set<string>();
  let cursor = 0;

  const pushApp = (name: string, isPinned: boolean) => {
    const cleaned = cleanAppName(name);
    if (!isInspectableApp(cleaned)) return false;
    const key = normalizeAppKey(cleaned);
    if (seen.has(key)) return false;
    seen.add(key);
    slots.push({ name: cleaned, unitOffset: cursor, isPinned });
    cursor += 1;
    return true;
  };

  // Slot 0 on macOS Dock is always Finder.
  const finderName =
    options.runningApps.find(app => ['finder', '访达'].includes(normalizeAppKey(app))) ||
    options.dockApps.find(app => ['finder', '访达'].includes(normalizeAppKey(app))) ||
    '访达';
  pushApp(finderName, true);

  // Pinned persistent apps in exact Dock order.
  for (const app of options.dockApps) pushApp(app, true);

  // Optional macOS Recents section separator + recent apps.
  const recents = options.showRecents ? (options.recentApps ?? []).filter(a => !seen.has(normalizeAppKey(a))) : [];
  if (recents.length > 0) {
    cursor += 0.45;
    for (const app of recents) pushApp(app, false);
  }

  // Non-persistent running Foreground apps (already sorted in ASN launch order).
  for (const app of options.runningApps) {
    const key = normalizeAppKey(app);
    pushApp(app, pinnedKeys.has(key));
  }
  if (options.frontApp) {
    const key = normalizeAppKey(options.frontApp);
    pushApp(options.frontApp, pinnedKeys.has(key));
  }

  if (slots.length === 0) return [];

  // Account for right-side divider + persistent-others + Trash icon so horizontal centering matches real macOS Dock.
  const rightSectionUnits = 0.45 + Math.max(0, options.persistentOthersCount ?? 0) + 1;
  const totalUnits = cursor + rightSectionUnits;

  const dockEdge = detectDockEdge(options.bounds, options.workArea, options.orientation ?? 'bottom');
  const tileSize = options.tileSize ?? 52;
  const { bounds, workArea, petSize } = options;

  const isHorizontal = dockEdge === 'bottom';
  const maxBarSpan = (isHorizontal ? bounds.width : bounds.height) - 28;
  const pitch = Math.min(tileSize + 8, Math.max(26, maxBarSpan / Math.max(1, totalUnits)));
  const totalSpan = totalUnits * pitch;
  const startCoord = isHorizontal
    ? bounds.x + (bounds.width - totalSpan) / 2
    : bounds.y + (bounds.height - totalSpan) / 2;

  return slots.map(({ name, unitOffset, isPinned }) => {
    const key = normalizeAppKey(name);
    const slotCenter = startCoord + (unitOffset + 0.5) * pitch;
    const iconPoint =
      dockEdge === 'bottom'
        ? { x: Math.round(slotCenter), y: Math.min(bounds.y + bounds.height - 26, workArea.y + workArea.height + 24) }
        : dockEdge === 'left'
          ? { x: Math.max(bounds.x + 26, workArea.x - 24), y: Math.round(slotCenter) }
          : { x: Math.min(bounds.x + bounds.width - 26, workArea.x + workArea.width + 24), y: Math.round(slotCenter) };

    return {
      name,
      iconPoint,
      petPoint: petPositionForDockIcon(iconPoint, dockEdge, workArea, petSize),
      dockEdge,
      isPinned,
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

  const roll = rand();

  // ~25% chance: stay perched right here and share a random thought / musing without walking.
  if (roll < 0.25) {
    return {
      kind: 'idle_musing',
      petPoint: { x: currentBounds.x, y: currentBounds.y },
    };
  }

  // ~45% chance (when Dock targets exist): walk right above a real macOS app icon.
  if (targets.length > 0 && roll < 0.72) {
    // Prefer icons where the pet window can actually center directly over the icon without hitting screen edges.
    const wellAligned = targets.filter(t =>
      t.dockEdge === 'bottom'
        ? Math.abs(t.petPoint.x + currentBounds.width / 2 - t.iconPoint.x) <= 64
        : Math.abs(t.petPoint.y + currentBounds.height / 2 - t.iconPoint.y) <= 64,
    );
    const alignedPool = wellAligned.length > 0 ? wellAligned : targets;
    const distinct = alignedPool.filter(t => t.name !== lastAppName);
    const pool = distinct.length > 0 ? distinct : alignedPool;
    const distant = pool.filter(t => farEnough(t.petPoint));
    const candidates = distant.length > 0 ? distant : pool;

    const weighted: DockAppTarget[] = [];
    for (const item of candidates) {
      // Exact or pinned icons have deterministic Dock positions; boost running/front apps too.
      const weight =
        (item.exact ? 3 : item.isPinned ? 3 : 1) +
        (item.isFront ? 2 : item.isRunning ? 1 : 0);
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

  // ~30% chance: casual stroll around the cozy middle/lower area of the desktop.
  const maxX = Math.max(workArea.x, workArea.x + workArea.width - currentBounds.width);
  const minY = Math.round(workArea.y + Math.max(0, (workArea.height - currentBounds.height) * 0.42));
  const maxY = Math.max(minY, workArea.y + workArea.height - currentBounds.height - 10);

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

let axUnavailableUntil = 0;

async function tryExactDockItems(): Promise<string | null> {
  if (Date.now() < axUnavailableUntil) return null;
  const script =
    'const se=Application("System Events");const items=se.processes.byName("Dock").lists[0].uiElements();' +
    'JSON.stringify(items.map(e=>({name:e.name(),subrole:e.subrole(),pos:e.position(),size:e.size()})));';
  try {
    const { stdout } = await execFileAsync('/usr/bin/osascript', ['-l', 'JavaScript', '-e', script], {
      timeout: 1200,
      maxBuffer: 512 * 1024,
    });
    return stdout.trim() || null;
  } catch {
    axUnavailableUntil = Date.now() + 5 * 60_000;
    return null;
  }
}

export async function discoverDesktopApps(options: {
  bounds: Rect;
  workArea: Rect;
  petSize: { width: number; height: number };
}): Promise<DockAppTarget[]> {
  if (process.platform !== 'darwin') return [];

  let dockLayout: DockPlistLayout = {
    persistentApps: [],
    recentApps: [],
    persistentOthersCount: 0,
    orientation: 'bottom',
    tileSize: 52,
    showRecents: true,
  };
  let runningApps: string[] = [];
  let frontApp: string | undefined;

  const plistPath = join(homedir(), 'Library', 'Preferences', 'com.apple.dock.plist');
  const [exactResult, dockResult, lsappResult, frontAsnResult] = await Promise.allSettled([
    tryExactDockItems(),
    execFileAsync('/usr/bin/plutil', ['-convert', 'xml1', '-o', '-', plistPath], { timeout: 1800, maxBuffer: 4 * 1024 * 1024 }),
    execFileAsync('/usr/bin/lsappinfo', ['list'], { timeout: 1800, maxBuffer: 4 * 1024 * 1024 }),
    execFileAsync('/usr/bin/lsappinfo', ['front'], { timeout: 1200, maxBuffer: 32 * 1024 }),
  ]);

  if (dockResult.status === 'fulfilled') {
    dockLayout = parseDockPlistXml(dockResult.value.stdout);
  }
  if (lsappResult.status === 'fulfilled') {
    runningApps = parseForegroundAppsFromLsappinfo(lsappResult.value.stdout).map(item => item.name);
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

  if (exactResult.status === 'fulfilled' && exactResult.value) {
    try {
      const exactTargets = parseExactDockItemsJson({
        jsonText: exactResult.value,
        runningApps,
        frontApp,
        bounds: options.bounds,
        workArea: options.workArea,
        petSize: options.petSize,
        orientation: dockLayout.orientation,
      });
      if (exactTargets.length > 0) return exactTargets;
    } catch {
      // Fall back to XML plist + Foreground ASN layout.
    }
  }

  return buildDockTargets({
    dockApps: dockLayout.persistentApps,
    recentApps: dockLayout.recentApps,
    persistentOthersCount: dockLayout.persistentOthersCount,
    showRecents: dockLayout.showRecents,
    runningApps,
    frontApp,
    bounds: options.bounds,
    workArea: options.workArea,
    petSize: options.petSize,
    orientation: dockLayout.orientation,
    tileSize: dockLayout.tileSize,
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
  private dwellTimer?: ReturnType<typeof setTimeout>;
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
    if (this.dwellTimer) { clearTimeout(this.dwellTimer); this.dwellTimer = undefined; }
    if (emitIdle && this.phase !== 'idle') {
      this.emit({ phase: 'idle', facing: this.facing });
    } else {
      this.phase = 'idle';
    }
  }

  private scheduleNextOuting(delayMs?: number): void {
    if (!this.enabled || this.stopped) return;
    if (this.idleTimer) clearTimeout(this.idleTimer);
    const wait = delayMs ?? (11_000 + Math.round(Math.random() * 13_000));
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

      if (destination.kind === 'idle_musing') {
        this.arrive(destination);
        return;
      }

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
      momentKind: destination.kind === 'app' ? 'app_peek' : 'stroll',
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
        momentKind: 'app_peek',
        targetApp: destination.appName,
        dockEdge: destination.dockEdge,
      });
      const dwellMs = 5200 + Math.round(Math.random() * 2400);
      this.dwellTimer = setTimeout(() => {
        this.dwellTimer = undefined;
        if (this.phase === 'peeking') this.emit({ phase: 'idle', facing: this.facing });
        this.scheduleNextOuting();
      }, dwellMs);
      return;
    }

    // Both casual stroll arrival and in-place idle_musing emit 'musing' so the pet drops a lively AI/local remark.
    this.emit({
      phase: 'musing',
      facing: this.facing,
      momentKind: destination.kind === 'stroll' ? 'stroll' : 'idle_musing',
    });
    const dwellMs = 4600 + Math.round(Math.random() * 1800);
    this.dwellTimer = setTimeout(() => {
      this.dwellTimer = undefined;
      if (this.phase === 'musing') this.emit({ phase: 'idle', facing: this.facing });
      this.scheduleNextOuting();
    }, dwellMs);
  }
}
