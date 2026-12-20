import type { AtmosphereId } from '../../shared/desktop-protocol';

export interface AtmosphereGlow {
  at: string;
  size: string;
  color: string;
  alpha: number;
}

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
  glows: AtmosphereGlow[];
  band?: { angle: number; color: string; alpha: number };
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
    glows: [{ at:'62% 3%', size:'80% 66%', color:'#fff1d3', alpha:0.22 }],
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
    glows: [
      { at: '86% 0%', size: '34% 30%', color: '#ffe27a', alpha: 0.06 },
      { at: '92% -8%', size: '72% 66%', color: '#b8860b', alpha: 0.34 },
      { at: '-6% 106%', size: '60% 56%', color: '#8a4a14', alpha: 0.42 },
    ],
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
      bg: '#0a0e16',
      surface: '#151c29',
      surfaceAlpha: 0.88,
      subtle: '#1d2534',
      side: '#0f141e',
      text: '#eef3fb',
      textSecondary: '#c3cddd',
      muted: '#95a2b8',
      accent: '#7ea6ff',
      accentEnd: '#a8c6ff',
      danger: '#ff8f8f',
      success: '#7fd9b0',
      warning: '#f2c46b',
    },
    glows: [
      { at: '-8% 60%', size: '52% 56%', color: '#1f3dff', alpha: 0.4 },
      { at: '60% -12%', size: '82% 42%', color: '#c8d6ff', alpha: 0.08 },
      { at: '106% 106%', size: '56% 48%', color: '#2b5cff', alpha: 0.28 },
    ],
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
    glows: [
      { at: '50% -16%', size: '88% 54%', color: '#1f6fff', alpha: 0.42 },
      { at: '102% 102%', size: '62% 50%', color: '#00b8ff', alpha: 0.28 },
      { at: '-4% 90%', size: '48% 42%', color: '#123fa8', alpha: 0.42 },
    ],
    band: { angle: 180, color: '#7fdcff', alpha: 0.06 },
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
    glows: [
      { at: '96% -8%', size: '64% 56%', color: '#ffa25c', alpha: 0.38 },
      { at: '6% -10%', size: '60% 52%', color: '#a978f0', alpha: 0.34 },
      { at: '80% 110%', size: '70% 50%', color: '#ff7fb0', alpha: 0.3 },
    ],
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
    glows: [
      { at: '96% -6%', size: '66% 58%', color: '#6a33ff', alpha: 0.42 },
      { at: '-6% 34%', size: '50% 54%', color: '#1f63ff', alpha: 0.32 },
      { at: '6% 108%', size: '54% 44%', color: '#d89a2a', alpha: 0.24 },
      { at: '100% 104%', size: '52% 44%', color: '#e0408c', alpha: 0.24 },
    ],
    band: { angle: 118, color: '#cfc6ff', alpha: 0.09 },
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

export interface UiThemePrefs {
  atmosphereId: string;
  intensity: number;
}

export const DEFAULT_INTENSITY = 0.8;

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

export function readUiThemePrefs(): UiThemePrefs {
  try {
    const raw = JSON.parse(localStorage.getItem(UI_PREFS_KEY) || '{}') as Partial<UiThemePrefs>;
    const atmosphereId = ATMOSPHERE_THEMES.some(item => item.id === raw.atmosphereId) ? String(raw.atmosphereId) : 'paper';
    const intensity = typeof raw.intensity === 'number' && Number.isFinite(raw.intensity) ? Math.max(0, Math.min(1, raw.intensity)) : DEFAULT_INTENSITY;
    return { atmosphereId, intensity };
  } catch {
    return { atmosphereId: 'paper', intensity: DEFAULT_INTENSITY };
  }
}

export function writeUiThemePrefs(next: Partial<UiThemePrefs>): UiThemePrefs {
  const { atmosphereId, intensity } = { ...readUiThemePrefs(), ...next };
  const merged = { atmosphereId, intensity };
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

const TEXTURE_ALPHA = 0.05;

const GLOW_STOPS: Array<[number, number]> = [[0, 1], [0.38, 0.4], [0.72, 0]];

function stopAlpha(position: number): number {
  for (let index = 1; index < GLOW_STOPS.length; index += 1) {
    const [end, endAlpha] = GLOW_STOPS[index];
    const [start, startAlpha] = GLOW_STOPS[index - 1];
    if (position <= end) return startAlpha + (endAlpha - startAlpha) * ((position - start) / (end - start));
  }
  return 0;
}

function percentPair(value: string): [number, number] {
  const [a, b] = value.split(' ').map(part => parseFloat(part) / 100);
  return [a, b];
}

/** Backdrop color at a point of a representative main area, composited the same way CSS layers paint. */
function glowAlpha(alpha: number, boost: number): number {
  return Math.min(0.92, alpha * boost);
}

function backdropAt(theme: AtmosphereTheme, boost: number, x: number, y: number, width: number, height: number): string {
  let color = theme.palette.bg;
  if (theme.band) {
    const angle = (theme.band.angle * Math.PI) / 180;
    const length = Math.abs(width * Math.sin(angle)) + Math.abs(height * Math.cos(angle));
    const position = ((x - width / 2) * Math.sin(angle) - (y - height / 2) * Math.cos(angle)) / length + 0.5;
    const alpha = glowAlpha(theme.band.alpha, boost) * Math.max(0, 1 - Math.abs(position - 0.5) / 0.2);
    color = mixHex(color, theme.band.color, alpha);
  }
  for (const glow of [...theme.glows].reverse()) {
    const [cx, cy] = percentPair(glow.at);
    const [rx, ry] = percentPair(glow.size);
    const distance = Math.hypot((x - cx * width) / (rx * width), (y - cy * height) / (ry * height));
    color = mixHex(color, glow.color, glowAlpha(glow.alpha, boost) * stopAlpha(distance));
  }
  return mixHex(color, theme.scheme === 'dark' ? '#ffffff' : '#000000', TEXTURE_ALPHA);
}

/** Least readable flattened colors behind text, sampled across a representative window. */
export function atmosphereReadingSurfaces(theme: AtmosphereTheme, boost = 1) {
  const { palette } = theme;
  const width = 1000;
  const height = 720;
  let backdrop = palette.bg;
  for (let x = 0; x <= width; x += 25) {
    for (let y = 0; y <= height; y += 24) {
      const sample = backdropAt(theme, boost, x, y, width, height);
      if (contrastRatio(palette.text, sample) < contrastRatio(palette.text, backdrop)) backdrop = sample;
    }
  }
  const sideGlow = theme.glows[0];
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
  return mixHex(theme.palette.accent, theme.palette.surface, theme.scheme === 'dark' ? 0.72 : 0.84);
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

/** Full-window brush strokes (never tiled, so no seams) over a fine tiled grain; peak alpha stays within TEXTURE_ALPHA. */
function textureLayers(scheme: AtmosphereTheme['scheme']): [string, string] {
  const channel = scheme === 'dark' ? 1 : 0;
  const noise = (width: number, height: number, frequency: string, octaves: number, alpha: number, extra = '') =>
    `<svg xmlns='http://www.w3.org/2000/svg' width='${width}' height='${height}'${extra}><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='${frequency}' numOctaves='${octaves}' seed='7' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 ${channel} 0 0 0 0 ${channel} 0 0 0 0 ${channel} ${alpha} 0 0 0 0'/></filter><rect width='100%' height='100%' filter='url(#n)'/></svg>`;
  const brush = noise(1200, 800, '0.0022 0.016', 4, TEXTURE_ALPHA * 0.6, " viewBox='0 0 1200 800' preserveAspectRatio='none'");
  const grain = noise(160, 160, '0.85', 1, TEXTURE_ALPHA * 0.4);
  return [brush, grain].map(svg => `url("data:image/svg+xml,${encodeURIComponent(svg)}")`) as [string, string];
}

function glowLayers(theme: AtmosphereTheme, boost = 1): string[] {
  const layers = theme.glows.map(glow => {
    const alpha = glowAlpha(glow.alpha, boost);
    return `radial-gradient(ellipse ${glow.size} at ${glow.at}, ${rgba(glow.color, alpha)}, ${rgba(glow.color, alpha * 0.4)} 38%, transparent 72%)`;
  });
  if (theme.band) {
    const { angle, color, alpha } = theme.band;
    layers.push(`linear-gradient(${angle}deg, transparent 30%, ${rgba(color, glowAlpha(alpha, boost))} 50%, transparent 70%)`);
  }
  return layers;
}

/** Selection thumbnails carry no body text, so their light can be stronger than the reading window. */
export function atmospherePreviewBackground(theme: AtmosphereTheme): string {
  return [particleLayer(theme, 12, 1, 0), ...glowLayers(theme, 1.7)].join(', ');
}

export function atmosphereTokens(theme: AtmosphereTheme, boost = 1): Record<string, string> {
  const p = theme.palette;
  const dark = theme.scheme === 'dark';
  const glows = glowLayers(theme, boost);
  const sideGlow = theme.glows[0];
  return {
    '--bg': p.bg,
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
    '--atmo-image': [...textureLayers(theme.scheme), ...glows].join(', '),
    '--atmo-size': ['100% 100%', '160px 160px', ...glows.map(() => '100% 100%')].join(', '),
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

export function applyThemeTokens(uiPrefs?: UiThemePrefs): boolean {
  const ui = uiPrefs || readUiThemePrefs();
  const theme = activeAtmosphere(ui);
  const root = document.documentElement;
  root.dataset.theme = theme.scheme;
  root.dataset.atmosphere = theme.id;
  root.dataset.atmosphereMotion = theme.motion;
  for (const [key, value] of Object.entries(atmosphereTokens(theme, atmosphereBoost(theme, ui.intensity)))) {
    root.style.setProperty(key, value);
  }
  return theme.scheme === 'dark';
}
