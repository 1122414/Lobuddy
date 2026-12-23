import type { AtmosphereId } from '../../shared/desktop-protocol';

export interface AtmosphereTheme {
  id: AtmosphereId;
  name: string;
  motto: string;
  description: string;
  scheme: 'light' | 'dark';
  motion: 'still' | 'twinkle';
  palette: {
    bg: string;
    surface: string;
    surfaceAlpha: number;
    subtle: string;
    side: string;
    text: string;
    textSecondary: string;
    muted: string;
    accent: string;
    accentEnd: string;
    danger: string;
    success: string;
    warning: string;
  };
  sideGlow: { color: string; alpha: number };
  particles: { colors: string[]; alpha: number; count: number; maxSize: number; seed: number };
}

export const ATMOSPHERE_THEMES: AtmosphereTheme[] = [
  {
    id: 'paper',
    name: '纸庭',
    motto: '窗边小坐',
    description: '纸白与松绿',
    scheme: 'light',
    motion: 'still',
    palette: {
      bg: '#fbfaf6',
      surface: '#ffffff',
      surfaceAlpha: 0.98,
      subtle: '#eeefe9',
      side: '#f0f0e9',
      text: '#202d28',
      textSecondary: '#42564e',
      muted: '#576960',
      accent: '#246452',
      accentEnd: '#246452',
      danger: '#aa3929',
      success: '#2a694d',
      warning: '#8c510b',
    },
    sideGlow: { color: '#fff1d3', alpha: 0.22 },
    particles: { colors:['#f8f4dc'], alpha:0, count:0, maxSize:1, seed:17 },
  },
  {
    id: 'golden',
    name: '金羽 · 安生',
    motto: '我安于生活',
    description: '暗褐画布上一束金色羽光，温暖安定',
    scheme: 'dark',
    motion: 'still',
    palette: {
      bg: '#14100a',
      surface: '#221a10',
      surfaceAlpha: 0.88,
      subtle: '#2c2216',
      side: '#1a140c',
      text: '#f7eed9',
      textSecondary: '#dccaa6',
      muted: '#d2bf9c',
      accent: '#f0c340',
      accentEnd: '#e59a2f',
      danger: '#ff8a70',
      success: '#8fd694',
      warning: '#ffb066',
    },
    sideGlow: { color: '#ffe27a', alpha: 0.06 },
    particles: { colors: ['#ffe08a', '#fff4cf', '#f0b54a'], alpha: 0.7, count: 22, maxSize: 1.6, seed: 11 },
  },
  {
    id: 'snow',
    name: '冬雪 · 孤途',
    motto: '我等候冬雪',
    description: '蓝黑雪夜与一盏冷蓝灯火，清冽专注',
    scheme: 'dark',
    motion: 'still',
    palette: {
      bg: '#181f32',
      surface: '#222b40',
      surfaceAlpha: 0.88,
      subtle: '#293249',
      side: '#202940',
      text: '#eef3fb',
      textSecondary: '#c3cddd',
      muted: '#b8c5da',
      accent: '#9ccfff',
      accentEnd: '#9ccfff',
      danger: '#ff8f8f',
      success: '#7fd9b0',
      warning: '#f2c46b',
    },
    sideGlow: { color: '#4265b2', alpha: 0.12 },
    particles: { colors: ['#ffffff', '#e4ecff', '#c9d8ff'], alpha: 0.6, count: 34, maxSize: 2.2, seed: 23 },
  },
  {
    id: 'mirror',
    name: '倒影 · 幽镜',
    motto: '我喜欢倒影',
    description: '深海蓝与水面粼光，澄澈安静',
    scheme: 'dark',
    motion: 'still',
    palette: {
      bg: '#06142a',
      surface: '#0e2240',
      surfaceAlpha: 0.88,
      subtle: '#142b4d',
      side: '#081a33',
      text: '#e9f5ff',
      textSecondary: '#b6d0ea',
      muted: '#9cbad8',
      accent: '#52d4ff',
      accentEnd: '#3b8dff',
      danger: '#ff8f9a',
      success: '#6fe0b4',
      warning: '#f5c66e',
    },
    sideGlow: { color: '#1f6fff', alpha: 0.42 },
    particles: { colors: ['#ffffff', '#bff1ff', '#8fd8ff'], alpha: 0.55, count: 16, maxSize: 1.4, seed: 37 },
  },
  {
    id: 'afterglow',
    name: '晚霞 · 落晖',
    motto: '我偏爱晚霞',
    description: '紫粉暮色的浅色主题，白天使用也舒适',
    scheme: 'light',
    motion: 'still',
    palette: {
      bg: '#f8eff6',
      surface: '#fffafd',
      surfaceAlpha: 0.9,
      subtle: '#f1e4f0',
      side: '#efe1f1',
      text: '#271533',
      textSecondary: '#4c3560',
      muted: '#614f78',
      accent: '#6a2db4',
      accentEnd: '#b03c8c',
      danger: '#b42c46',
      success: '#1f7a55',
      warning: '#93560c',
    },
    sideGlow: { color: '#ffa25c', alpha: 0.38 },
    particles: { colors: ['#ffd27a', '#c48cff', '#ff9fc6'], alpha: 0.55, count: 18, maxSize: 1.6, seed: 41 },
  },
  {
    id: 'galaxy',
    name: '星河 · 万象',
    motto: '我仰望星河',
    description: '金羽、冬雪、幽镜与晚霞汇成一条星河',
    scheme: 'dark',
    motion: 'twinkle',
    palette: {
      bg: '#070a1c',
      surface: '#12163a',
      surfaceAlpha: 0.88,
      subtle: '#1a1f48',
      side: '#0a0e26',
      text: '#f2f0ff',
      textSecondary: '#c9c9ec',
      muted: '#9a9cc8',
      accent: '#a996ff',
      accentEnd: '#f3c76a',
      danger: '#ff8fa8',
      success: '#7fe0bd',
      warning: '#ffc56e',
    },
    sideGlow: { color: '#6a33ff', alpha: 0.42 },
    particles: { colors: ['#ffffff', '#ffe7a8', '#bcd4ff', '#e3c8ff', '#9ff0ff'], alpha: 0.85, count: 40, maxSize: 1.9, seed: 59 },
  },
];

export type PetAtlasMode = 'auto' | 'atlas-8x11' | 'single' | 'atlas-custom';

export interface PetAtlasConfig {
  mode: PetAtlasMode;
  cols: number;
  rows: number;
  fps: number;
}

export const DEFAULT_ATLAS_CONFIG: PetAtlasConfig = {
  mode: 'auto',
  cols: 8,
  rows: 11,
  fps: 7,
};

export type SkadiMode = 'auto' | 'tide' | 'crimson' | 'abyss' | 'classic';
export type SkadiSpacetime = 'tide' | 'crimson' | 'abyss';

export interface UiThemePrefs {
  atmosphereId: string;
  intensity: number;
  /** Personal OS three-spacetime skin; classic keeps ATMOSPHERE_THEMES solid colors. */
  skadiMode: SkadiMode;
  /** Glass transparency 0.35–0.95; drives --ui-alpha. */
  skadiAlpha: number;
  /** Background wallpaper visibility 0–1; drives --skadi-bg-opacity. */
  skadiBgOpacity: number;
}

export const DEFAULT_INTENSITY = 0.8;
export const DEFAULT_SKADI_MODE: SkadiMode = 'auto';
export const DEFAULT_SKADI_ALPHA = 0.62;
export const DEFAULT_SKADI_BG_OPACITY = 0.72;

export const SKADI_SPACETIMES: Record<SkadiSpacetime, {
  name: string;
  hours: string;
  scheme: 'light' | 'dark';
  shortHint: string;
}> = {
  tide: { name: '潮汐圣域', hours: '06:00–14:00', scheme: 'light', shortHint: '晨潮浅色' },
  crimson: { name: '赤色剧场', hours: '14:00–20:00', scheme: 'dark', shortHint: '午后绯影' },
  abyss: { name: '深海渊潮', hours: '20:00–06:00', scheme: 'dark', shortHint: '夜渊深青' },
};

const UI_PREFS_KEY = 'lobuddy-ui-prefs-v1';
const ATLAS_PREFS_KEY = 'lobuddy-pet-atlas-v1';
const PASTIME_PREF_KEY = 'lobuddy-pet-pastime';
export function readPastimePreference() {
  try { return localStorage.getItem(PASTIME_PREF_KEY) !== 'off'; }
  catch { return true; }
}
export function setPastimePreference(enabled:boolean) {
  localStorage.setItem(PASTIME_PREF_KEY,enabled?'on':'off');
  window.dispatchEvent(new CustomEvent(CHANGE_EVENT));
}
const BODY_PREF_KEY = 'lobuddy-pet-body-v1';
export function readModelPreference() {
  try { return localStorage.getItem(BODY_PREF_KEY) !== 'atlas'; }
  catch { return true; }
}

export function setModelPreference(enabled: boolean) {
  localStorage.setItem(BODY_PREF_KEY, enabled ? 'model' : 'atlas');
  window.dispatchEvent(new CustomEvent(CHANGE_EVENT));
}

const CHANGE_EVENT = 'lobuddy-ui-prefs-changed';

function clampSkadiAlpha(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return DEFAULT_SKADI_ALPHA;
  return Math.max(0.35, Math.min(0.95, value));
}

function clampSkadiBgOpacity(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return DEFAULT_SKADI_BG_OPACITY;
  return Math.max(0, Math.min(1, value));
}

function parseSkadiMode(value: unknown): SkadiMode {
  return value === 'auto' || value === 'tide' || value === 'crimson' || value === 'abyss' || value === 'classic'
    ? value
    : DEFAULT_SKADI_MODE;
}

export function skadiByHour(hour = new Date().getHours()): SkadiSpacetime {
  if (hour >= 6 && hour < 14) return 'tide';
  if (hour >= 14 && hour < 20) return 'crimson';
  return 'abyss';
}

/** Resolved spacetime art + tokens; null means classic atmosphere themes. */
export function resolveSkadiSpacetime(prefs: UiThemePrefs = readUiThemePrefs()): SkadiSpacetime | null {
  if (prefs.skadiMode === 'classic') return null;
  if (prefs.skadiMode === 'auto') return skadiByHour();
  return prefs.skadiMode;
}

export function readUiThemePrefs(): UiThemePrefs {
  try {
    const raw = JSON.parse(localStorage.getItem(UI_PREFS_KEY) || '{}') as Partial<UiThemePrefs>;
    const atmosphereId = ATMOSPHERE_THEMES.some(item => item.id === raw.atmosphereId) ? String(raw.atmosphereId) : 'paper';
    const intensity = typeof raw.intensity === 'number' && Number.isFinite(raw.intensity) ? Math.max(0, Math.min(1, raw.intensity)) : DEFAULT_INTENSITY;
    return {
      atmosphereId,
      intensity,
      skadiMode: parseSkadiMode(raw.skadiMode),
      skadiAlpha: clampSkadiAlpha(raw.skadiAlpha),
      skadiBgOpacity: clampSkadiBgOpacity(raw.skadiBgOpacity),
    };
  } catch {
    return {
      atmosphereId: 'paper',
      intensity: DEFAULT_INTENSITY,
      skadiMode: DEFAULT_SKADI_MODE,
      skadiAlpha: DEFAULT_SKADI_ALPHA,
      skadiBgOpacity: DEFAULT_SKADI_BG_OPACITY,
    };
  }
}

export function writeUiThemePrefs(next: Partial<UiThemePrefs>): UiThemePrefs {
  const current = readUiThemePrefs();
  const merged: UiThemePrefs = {
    atmosphereId: next.atmosphereId ?? current.atmosphereId,
    intensity: next.intensity ?? current.intensity,
    skadiMode: next.skadiMode !== undefined ? parseSkadiMode(next.skadiMode) : current.skadiMode,
    skadiAlpha: next.skadiAlpha !== undefined ? clampSkadiAlpha(next.skadiAlpha) : current.skadiAlpha,
    skadiBgOpacity: next.skadiBgOpacity !== undefined ? clampSkadiBgOpacity(next.skadiBgOpacity) : current.skadiBgOpacity,
  };
  try {
    localStorage.setItem(UI_PREFS_KEY, JSON.stringify(merged));
    window.dispatchEvent(new CustomEvent(CHANGE_EVENT));
  } catch {
    // Ignore storage quota / private mode failures.
  }
  return merged;
}

export function readPetAtlasConfig(imageId?: string | null): PetAtlasConfig {
  if (!imageId) return DEFAULT_ATLAS_CONFIG;
  try {
    const map = JSON.parse(localStorage.getItem(ATLAS_PREFS_KEY) || '{}') as Record<string, Partial<PetAtlasConfig>>;
    const entry = map[imageId];
    if (!entry) return DEFAULT_ATLAS_CONFIG;
    const mode: PetAtlasMode = entry.mode === 'atlas-8x11' || entry.mode === 'single' || entry.mode === 'atlas-custom' || entry.mode === 'auto' ? entry.mode : 'auto';
    const cols = Math.max(1, Math.min(32, Math.round(Number(entry.cols) || 8)));
    const rows = Math.max(1, Math.min(32, Math.round(Number(entry.rows) || 11)));
    const fps = Math.max(1, Math.min(30, Math.round(Number(entry.fps) || 7)));
    return { mode, cols, rows, fps };
  } catch {
    return DEFAULT_ATLAS_CONFIG;
  }
}

export function writePetAtlasConfig(imageId: string, config: Partial<PetAtlasConfig>): PetAtlasConfig {
  const next = { ...readPetAtlasConfig(imageId), ...config };
  try {
    const map = JSON.parse(localStorage.getItem(ATLAS_PREFS_KEY) || '{}') as Record<string, PetAtlasConfig>;
    map[imageId] = next;
    localStorage.setItem(ATLAS_PREFS_KEY, JSON.stringify(map));
    window.dispatchEvent(new CustomEvent(CHANGE_EVENT));
  } catch {
    // Ignore storage failures.
  }
  return next;
}

export function subscribeUiPrefs(listener: () => void): () => void {
  const onStorage = (event: StorageEvent) => {
    if (!event.key || event.key === UI_PREFS_KEY || event.key === ATLAS_PREFS_KEY || event.key === BODY_PREF_KEY || event.key === PASTIME_PREF_KEY) listener();
  };
  const onCustom = () => listener();
  window.addEventListener('storage', onStorage);
  window.addEventListener(CHANGE_EVENT, onCustom);
  return () => {
    window.removeEventListener('storage', onStorage);
    window.removeEventListener(CHANGE_EVENT, onCustom);
  };
}

export function isCodex8x11Atlas(naturalWidth: number, naturalHeight: number): boolean {
  if (naturalWidth < 512 || naturalHeight < 700) return false;
  if (naturalWidth === 1536 && naturalHeight === 2288) return true;
  const cellRatio = (naturalWidth / 8) / (naturalHeight / 11);
  // 192 / 208 = 0.9231; also support square-ish 8x11 cells (0.82 .. 1.08)
  return cellRatio >= 0.82 && cellRatio <= 1.08;
}

function parseHex(hex: string): [number, number, number] {
  const cleaned = /^#[0-9a-f]{6}$/i.test(hex) ? hex : '#2f7673';
  return [
    parseInt(cleaned.slice(1, 3), 16),
    parseInt(cleaned.slice(3, 5), 16),
    parseInt(cleaned.slice(5, 7), 16),
  ];
}

function toHex(r: number, g: number, b: number): string {
  return '#' + [r, g, b].map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
}

function mixHex(a: string, b: string, weightB: number): string {
  const [r1, g1, b1] = parseHex(a);
  const [r2, g2, b2] = parseHex(b);
  const w = Math.max(0, Math.min(1, weightB));
  return toHex(r1 * (1 - w) + r2 * w, g1 * (1 - w) + g2 * w, b1 * (1 - w) + b2 * w);
}

function rgba(hex: string, alpha: number): string {
  const [r, g, b] = parseHex(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function relativeLuminance(hex: string): number {
  const [r, g, b] = parseHex(hex).map(c => {
    const v = c / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return r * 0.2126 + g * 0.7152 + b * 0.0722;
}

export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

function roomTint(boost:number) {
  return Math.min(.035,boost*.015);
}

function glowAlpha(alpha: number, boost: number): number {
  return Math.min(0.92, alpha * boost);
}

/** The window now has a single linear tint. Detailed scenery stays inside previews. */
export function atmosphereReadingSurfaces(theme: AtmosphereTheme, boost = 1) {
  const { palette } = theme;
  const tinted = mixHex(palette.bg, palette.accent, roomTint(boost));
  const backdrop = contrastRatio(palette.text,tinted)<contrastRatio(palette.text,palette.bg) ? tinted : palette.bg;
  const sideGlow = theme.sideGlow;
  return {
    backdrop,
    surface: mixHex(backdrop, palette.surface, palette.surfaceAlpha),
    sidebar: mixHex(mixHex(palette.side, sideGlow.color, glowAlpha(sideGlow.alpha, boost) * 0.5), '#808080', 0.05),
    bubbleUser: atmosphereBubbleUser(theme),
  };
}

/** Every text/background pair the UI paints, at the least readable point; returns the pairs below WCAG thresholds. */
export function atmosphereContrastFailures(theme: AtmosphereTheme, boost: number): string[] {
  const p = theme.palette;
  const surfaces = atmosphereReadingSurfaces(theme, boost);
  const onAccent = readableOn(p.accent);
  const pairs: Array<[string, string, string, number]> = [
    ['text on backdrop', p.text, surfaces.backdrop, 7],
    ['text on surface', p.text, surfaces.surface, 7],
    ['text on user bubble', p.text, surfaces.bubbleUser, 7],
    ['text on sidebar', p.text, surfaces.sidebar, 7],
    ['secondary on sidebar', p.textSecondary, surfaces.sidebar, 4.5],
    ['muted on sidebar', p.muted, surfaces.sidebar, 4.5],
    ['secondary on backdrop', p.textSecondary, surfaces.backdrop, 4.5],
    ['secondary on surface', p.textSecondary, surfaces.surface, 4.5],
    ['muted on backdrop', p.muted, surfaces.backdrop, 4.5],
    ['muted on surface', p.muted, surfaces.surface, 4.5],
    ['muted on subtle', p.muted, p.subtle, 4.5],
    ['accent text on surface', p.accent, surfaces.surface, 4.5],
    ['accent text on backdrop', p.accent, surfaces.backdrop, 4.5],
    ['button label on accent', onAccent, p.accent, 4.5],
    ['button label on gradient end', onAccent, p.accentEnd, 4.5],
    ['danger on surface', p.danger, surfaces.surface, 4.5],
    ['success on surface', p.success, surfaces.surface, 4.5],
    ['warning on surface', p.warning, surfaces.surface, 4.5],
  ];
  return pairs
    .filter(([, foreground, background, minimum]) => contrastRatio(foreground, background) < minimum)
    .map(([label, foreground, background, minimum]) => `${label}: ${contrastRatio(foreground, background).toFixed(2)} < ${minimum}`);
}

const MAX_BOOST_CEILING = 2.5;
const maxBoostCache = new Map<string, number>();

export function atmosphereMaxBoost(theme: AtmosphereTheme): number {
  const cached = maxBoostCache.get(theme.id);
  if (cached !== undefined) return cached;
  let low = 0;
  let high = MAX_BOOST_CEILING;
  if (atmosphereContrastFailures(theme, high).length) {
    for (let step = 0; step < 12; step += 1) {
      const middle = (low + high) / 2;
      if (atmosphereContrastFailures(theme, middle).length) high = middle;
      else low = middle;
    }
    high = low;
  }
  maxBoostCache.set(theme.id, high);
  return high;
}

function atmosphereBubbleUser(theme: AtmosphereTheme): string {
  return mixHex(theme.palette.accent, theme.palette.surface, theme.scheme === 'dark' ? 0.8 : 0.86);
}

function seededRandom(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t = (t + 0x6d2b79f5) >>> 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

function particleLayer(theme: AtmosphereTheme, count: number, sizeScale: number, seedOffset: number, boost = 1): string {
  const { colors, maxSize, seed } = theme.particles;
  const alpha = theme.particles.alpha * Math.min(1, boost);
  const random = seededRandom(seed + seedOffset);
  const dots: string[] = [];
  for (let index = 0; index < count; index += 1) {
    const x = (random() * 100).toFixed(1);
    const y = (random() * 100).toFixed(1);
    const radius = ((0.5 + random() * (maxSize - 0.5)) * sizeScale).toFixed(2);
    const color = colors[Math.floor(random() * colors.length)];
    const a = alpha * (0.4 + random() * 0.6);
    dots.push(`radial-gradient(circle at ${x}% ${y}%, ${rgba(color, a)} 0, ${rgba(color, a * 0.3)} ${radius}px, transparent ${(Number(radius) * 2.4).toFixed(2)}px)`);
  }
  return dots.join(', ') || 'none';
}

export function atmosphereTokens(theme: AtmosphereTheme, boost = 1): Record<string, string> {
  const p = theme.palette;
  const dark = theme.scheme === 'dark';
  const sideGlow = theme.sideGlow;
  return {
    '--bg': p.bg,
    '--room-tint': rgba(p.accent,roomTint(boost)),
    '--bg-elevated': rgba(p.surface, p.surfaceAlpha),
    '--bg-subtle': p.subtle,
    '--side': p.side,
    '--side-alpha': rgba(p.side, 0.95),
    '--line': rgba(p.text, dark ? 0.1 : 0.12),
    '--line-strong': rgba(p.text, dark ? 0.18 : 0.22),
    '--text': p.text,
    '--text-secondary': p.textSecondary,
    '--muted': p.muted,
    '--accent': p.accent,
    '--accent-hover': mixHex(p.accent, dark ? '#ffffff' : '#000000', 0.12),
    '--accent-soft': rgba(p.accent, dark ? 0.18 : 0.12),
    '--accent-gradient': `linear-gradient(135deg, ${p.accent}, ${p.accentEnd})`,
    '--on-accent': readableOn(p.accent),
    '--on-side': p.text,
    '--selected': rgba(p.accent, dark ? 0.22 : 0.16),
    '--hover': rgba(p.text, dark ? 0.07 : 0.06),
    '--bubble-user': atmosphereBubbleUser(theme),
    '--bubble-ai': rgba(p.surface, 0.92),
    '--glass-bg': rgba(p.surface, 0.93),
    '--glass-border': rgba(p.accent, dark ? 0.26 : 0.22),
    '--shadow-sm': dark ? '0 1px 2px rgba(0, 0, 0, 0.4)' : `0 1px 3px ${rgba(p.text, 0.08)}`,
    '--shadow-md': dark
      ? `0 12px 34px rgba(0, 0, 0, 0.46), 0 0 24px ${rgba(p.accent, 0.08)}`
      : `0 12px 32px ${rgba(p.text, 0.14)}`,
    '--danger': p.danger,
    '--danger-soft': rgba(p.danger, dark ? 0.16 : 0.1),
    '--success': p.success,
    '--success-soft': rgba(p.success, dark ? 0.16 : 0.12),
    '--warning': p.warning,
    '--warning-soft': rgba(p.warning, dark ? 0.16 : 0.12),
    '--atmo-particles-a': particleLayer(theme, theme.particles.count, 1, 0, boost),
    '--atmo-particles-b': particleLayer(theme, Math.ceil(theme.particles.count / 3), 1.5, 1000, boost),
    '--atmo-side': `radial-gradient(ellipse 140% 42% at 0% 0%, ${rgba(sideGlow.color, glowAlpha(sideGlow.alpha, boost) * 0.5)}, transparent 72%), ${rgba(p.side, 0.95)}`,
  };
}

export function readableOn(hex: string): string {
  return relativeLuminance(hex) > 0.36 ? '#142026' : '#ffffff';
}

export function activeAtmosphere(prefs: UiThemePrefs = readUiThemePrefs()): AtmosphereTheme {
  return ATMOSPHERE_THEMES.find(item => item.id === prefs.atmosphereId) || ATMOSPHERE_THEMES[0];
}

/** Slider position (0..1) mapped onto the strongest glow this theme can carry while every reading pair passes. */
export function atmosphereBoost(theme: AtmosphereTheme, intensity: number): number {
  return Math.max(0, Math.min(1, intensity)) * atmosphereMaxBoost(theme);
}

/** Skadi Personal OS token map — aligns with plan/ui-preview-skadi.html; maps onto existing --* names. */
function skadiTokens(spacetime: SkadiSpacetime, alpha: number): Record<string, string> {
  const scale = alpha / 0.62;
  if (spacetime === 'tide') {
    return {
      '--bg': '#E8F2F6',
      '--bg-elevated': `rgba(255, 255, 255, ${0.72 * scale})`,
      '--bg-subtle': '#e4eef3',
      '--side': '#E8F2F6',
      '--side-alpha': `rgba(246, 251, 253, ${0.66 * scale})`,
      '--line': 'rgba(18, 43, 53, 0.08)',
      '--line-strong': 'rgba(197, 160, 89, 0.45)',
      '--text': '#122B35',
      '--text-secondary': '#2A4A55',
      '--muted': '#5A7A86',
      '--accent': '#1E8E99',
      '--accent-hover': '#187a84',
      '--accent-soft': 'rgba(30, 142, 153, 0.12)',
      '--accent-gradient': 'linear-gradient(135deg, #1E8E99, #45C7BE)',
      '--on-accent': '#f7fcfd',
      '--on-side': '#122B35',
      '--selected': 'rgba(30, 142, 153, 0.16)',
      '--hover': 'rgba(18, 43, 53, 0.06)',
      '--bubble-user': 'rgba(24, 134, 145, 0.88)',
      '--bubble-ai': 'rgba(255, 255, 255, 0.86)',
      '--glass-bg': `rgba(255, 255, 255, ${0.72 * scale})`,
      '--glass-border': 'rgba(197, 160, 89, 0.35)',
      '--shadow-sm': '0 1px 2px rgba(0, 0, 0, 0.04), 0 4px 16px rgba(0, 0, 0, 0.04)',
      '--shadow-md': '0 8px 28px rgba(0, 0, 0, 0.10)',
      '--danger': '#C0392B',
      '--danger-soft': 'rgba(192, 57, 43, 0.12)',
      '--success': '#1F8A6A',
      '--success-soft': 'rgba(31, 138, 106, 0.12)',
      '--warning': '#C5A059',
      '--warning-soft': 'rgba(197, 160, 89, 0.14)',
      '--room-tint': 'transparent',
      '--atmo-side': `rgba(246, 251, 253, ${0.66 * scale})`,
      '--atmo-particles-a': 'none',
      '--atmo-particles-b': 'none',
      '--skadi-void': '#E8F2F6',
      '--skadi-gold': '#C5A059',
      '--skadi-glass': `rgba(246, 251, 253, ${0.66 * scale})`,
      '--skadi-glass-raise': `rgba(255, 255, 255, ${0.72 * scale})`,
      '--skadi-composer': 'rgba(255, 255, 255, 0.80)',
      '--skadi-fade': `linear-gradient(90deg, rgba(232,242,246,${0.72 * scale}) 0%, rgba(232,242,246,${0.52 * scale}) 22%, rgba(232,242,246,${0.28 * scale}) 40%, rgba(232,242,246,${0.08 * scale}) 50%, transparent 56%)`,
      '--skadi-manage-fog': `rgba(232, 244, 249, ${0.56 * scale})`,
      '--skadi-hilite': 'inset 0 1px 0 rgba(255, 255, 255, 0.65)',
      '--skadi-bubble-shadow': '0 8px 24px rgba(0, 0, 0, 0.12)',
      '--skadi-title-glow': '0 1px 12px rgba(255, 255, 255, 0.55), 0 0 1px rgba(255, 255, 255, 0.8)',
      '--skadi-art-pos': '72% 42%',
    };
  }
  if (spacetime === 'crimson') {
    return {
      '--bg': '#120B10',
      '--bg-elevated': `rgba(26, 14, 21, ${0.64 * scale})`,
      '--bg-subtle': '#1a0e15',
      '--side': '#120B10',
      '--side-alpha': `rgba(18, 11, 16, ${0.58 * scale})`,
      '--line': 'rgba(223, 177, 130, 0.12)',
      '--line-strong': 'rgba(223, 177, 130, 0.40)',
      '--text': '#F5F1EE',
      '--text-secondary': '#E4D9D2',
      '--muted': '#B9A79C',
      '--accent': '#D63352',
      '--accent-hover': '#e04a66',
      '--accent-soft': 'rgba(214, 51, 82, 0.18)',
      '--accent-gradient': 'linear-gradient(135deg, #D63352, #DFB182)',
      '--on-accent': '#ffffff',
      '--on-side': '#F5F1EE',
      '--selected': 'rgba(214, 51, 82, 0.22)',
      '--hover': 'rgba(245, 241, 238, 0.07)',
      '--bubble-user': 'rgba(176, 38, 66, 0.84)',
      '--bubble-ai': 'rgba(24, 13, 20, 0.84)',
      '--glass-bg': `rgba(26, 14, 21, ${0.64 * scale})`,
      '--glass-border': 'rgba(223, 177, 130, 0.28)',
      '--shadow-sm': '0 1px 2px rgba(0, 0, 0, 0.35)',
      '--shadow-md': '0 8px 28px rgba(0, 0, 0, 0.40)',
      '--danger': '#FF6B81',
      '--danger-soft': 'rgba(255, 107, 129, 0.16)',
      '--success': '#7FBF9A',
      '--success-soft': 'rgba(127, 191, 154, 0.16)',
      '--warning': '#DFB182',
      '--warning-soft': 'rgba(223, 177, 130, 0.16)',
      '--room-tint': 'transparent',
      '--atmo-side': `rgba(18, 11, 16, ${0.58 * scale})`,
      '--atmo-particles-a': 'none',
      '--atmo-particles-b': 'none',
      '--skadi-void': '#120B10',
      '--skadi-gold': '#DFB182',
      '--skadi-glass': `rgba(18, 11, 16, ${0.58 * scale})`,
      '--skadi-glass-raise': `rgba(26, 14, 21, ${0.64 * scale})`,
      '--skadi-composer': 'rgba(26, 14, 21, 0.74)',
      '--skadi-fade': `linear-gradient(90deg, rgba(18,11,16,${0.70 * scale}) 0%, rgba(18,11,16,${0.48 * scale}) 24%, rgba(18,11,16,${0.24 * scale}) 42%, rgba(18,11,16,${0.06 * scale}) 50%, transparent 56%)`,
      '--skadi-manage-fog': `rgba(18, 10, 15, ${0.62 * scale})`,
      '--skadi-hilite': 'inset 0 1px 0 rgba(255, 255, 255, 0.08)',
      '--skadi-bubble-shadow': '0 8px 24px rgba(0, 0, 0, 0.32)',
      '--skadi-title-glow': '0 1px 10px rgba(0, 0, 0, 0.65)',
      '--skadi-art-pos': '74% 40%',
    };
  }
  return {
    '--bg': '#08111B',
    '--bg-elevated': `rgba(11, 22, 34, ${0.64 * scale})`,
    '--bg-subtle': '#0b1622',
    '--side': '#08111B',
    '--side-alpha': `rgba(9, 18, 29, ${0.58 * scale})`,
    '--line': 'rgba(69, 199, 190, 0.12)',
    '--line-strong': 'rgba(155, 180, 196, 0.35)',
    '--text': '#E2ECF4',
    '--text-secondary': '#C2D2DE',
    '--muted': '#8FA6B6',
    '--accent': '#45C7BE',
    '--accent-hover': '#5ad4cb',
    '--accent-soft': 'rgba(69, 199, 190, 0.16)',
    '--accent-gradient': 'linear-gradient(135deg, #45C7BE, #9BB4C4)',
    '--on-accent': '#08111B',
    '--on-side': '#E2ECF4',
    '--selected': 'rgba(69, 199, 190, 0.22)',
    '--hover': 'rgba(226, 236, 244, 0.07)',
    '--bubble-user': 'rgba(24, 96, 108, 0.84)',
    '--bubble-ai': 'rgba(10, 21, 33, 0.84)',
    '--glass-bg': `rgba(11, 22, 34, ${0.64 * scale})`,
    '--glass-border': 'rgba(69, 199, 190, 0.28)',
    '--shadow-sm': '0 1px 2px rgba(0, 0, 0, 0.35)',
    '--shadow-md': '0 8px 28px rgba(0, 0, 0, 0.40)',
    '--danger': '#D9465A',
    '--danger-soft': 'rgba(217, 70, 90, 0.16)',
    '--success': '#45C7BE',
    '--success-soft': 'rgba(69, 199, 190, 0.16)',
    '--warning': '#9BB4C4',
    '--warning-soft': 'rgba(155, 180, 196, 0.16)',
    '--room-tint': 'transparent',
    '--atmo-side': `rgba(9, 18, 29, ${0.58 * scale})`,
    '--atmo-particles-a': 'none',
    '--atmo-particles-b': 'none',
    '--skadi-void': '#08111B',
    '--skadi-gold': '#9BB4C4',
    '--skadi-glass': `rgba(9, 18, 29, ${0.58 * scale})`,
    '--skadi-glass-raise': `rgba(11, 22, 34, ${0.64 * scale})`,
    '--skadi-composer': 'rgba(11, 22, 34, 0.74)',
    '--skadi-fade': `linear-gradient(90deg, rgba(8,17,27,${0.70 * scale}) 0%, rgba(8,17,27,${0.48 * scale}) 24%, rgba(8,17,27,${0.24 * scale}) 42%, rgba(8,17,27,${0.06 * scale}) 50%, transparent 56%)`,
    '--skadi-manage-fog': `rgba(7, 15, 25, ${0.62 * scale})`,
    '--skadi-hilite': 'inset 0 1px 0 rgba(255, 255, 255, 0.08)',
    '--skadi-bubble-shadow': '0 8px 24px rgba(0, 0, 0, 0.32)',
    '--skadi-title-glow': '0 1px 10px rgba(0, 0, 0, 0.65)',
    '--skadi-art-pos': '72% 46%',
  };
}

export function applyThemeTokens(uiPrefs?: UiThemePrefs): boolean {
  const ui = uiPrefs || readUiThemePrefs();
  const theme = activeAtmosphere(ui);
  const spacetime = resolveSkadiSpacetime(ui);
  const root = document.documentElement;
  root.style.setProperty('--ui-alpha', String(ui.skadiAlpha));
  root.style.setProperty('--ui-scale', String(ui.skadiAlpha / 0.62));
  root.style.setProperty('--skadi-bg-opacity', String(ui.skadiBgOpacity));
  root.style.setProperty('--room-light', String(ui.intensity));

  if (spacetime) {
    const meta = SKADI_SPACETIMES[spacetime];
    root.dataset.theme = meta.scheme;
    root.dataset.skadi = spacetime;
    root.dataset.skadiMode = ui.skadiMode;
    delete root.dataset.atmosphere;
    delete root.dataset.atmosphereMotion;
    for (const [key, value] of Object.entries(skadiTokens(spacetime, ui.skadiAlpha))) {
      root.style.setProperty(key, value);
    }
    return meta.scheme === 'dark';
  }

  delete root.dataset.skadi;
  root.dataset.skadiMode = 'classic';
  root.dataset.theme = theme.scheme;
  root.dataset.atmosphere = theme.id;
  root.dataset.atmosphereMotion = theme.motion;
  for (const [key, value] of Object.entries(atmosphereTokens(theme, atmosphereBoost(theme, ui.intensity)))) {
    root.style.setProperty(key, value);
  }
  return theme.scheme === 'dark';
}
