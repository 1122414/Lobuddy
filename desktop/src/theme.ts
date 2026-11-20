import type { CompanionPreferences } from '../../shared/desktop-protocol';

export type ColorMode = 'system' | 'light' | 'dark';

export interface ThemePreset {
  id: string;
  name: string;
  description: string;
  accent: string;
  side: string;
  darkAccent: string;
  darkSide: string;
}

export const THEME_PRESETS: ThemePreset[] = [
  {
    id: 'mist',
    name: '海雾青',
    description: '清润克制的默认青蓝调',
    accent: '#2f7673',
    side: '#e3eff0',
    darkAccent: '#4fb0aa',
    darkSide: '#182426',
  },
  {
    id: 'frost',
    name: '月白霜',
    description: '贴近 macOS 原生通透石墨感',
    accent: '#3468e8',
    side: '#eceff5',
    darkAccent: '#6390ff',
    darkSide: '#1b1f29',
  },
  {
    id: 'paper',
    name: '暖纸米',
    description: '柔和温暖的书页与松木色调',
    accent: '#a96236',
    side: '#f3ede5',
    darkAccent: '#df9566',
    darkSide: '#241f1a',
  },
  {
    id: 'pine',
    name: '松影绿',
    description: '安静专注的浅苔林间质感',
    accent: '#377659',
    side: '#e7f0eb',
    darkAccent: '#5dbb8d',
    darkSide: '#18241e',
  },
  {
    id: 'dusk',
    name: '雾紫灰',
    description: '轻盈雅致的暮色薰衣草',
    accent: '#6a5ad8',
    side: '#eeecf7',
    darkAccent: '#9a8cf5',
    darkSide: '#1e1c29',
  },
  {
    id: 'rose',
    name: '樱绯茶',
    description: '温润低饱和的绯茶中性色',
    accent: '#b3546b',
    side: '#f4eaed',
    darkAccent: '#e2859a',
    darkSide: '#261c20',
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
  colorMode: ColorMode;
  presetId: string;
}

const UI_PREFS_KEY = 'lobuddy-ui-prefs-v1';
const ATLAS_PREFS_KEY = 'lobuddy-pet-atlas-v1';
const CHANGE_EVENT = 'lobuddy-ui-prefs-changed';

export function readUiThemePrefs(): UiThemePrefs {
  try {
    const raw = JSON.parse(localStorage.getItem(UI_PREFS_KEY) || '{}') as Partial<UiThemePrefs>;
    const colorMode: ColorMode = raw.colorMode === 'light' || raw.colorMode === 'dark' || raw.colorMode === 'system' ? raw.colorMode : 'system';
    const presetId = typeof raw.presetId === 'string' && raw.presetId ? raw.presetId : 'mist';
    return { colorMode, presetId };
  } catch {
    return { colorMode: 'system', presetId: 'mist' };
  }
}

export function writeUiThemePrefs(next: Partial<UiThemePrefs>): UiThemePrefs {
  const merged = { ...readUiThemePrefs(), ...next };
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
    if (!event.key || event.key === UI_PREFS_KEY || event.key === ATLAS_PREFS_KEY) listener();
  };
  const onCustom = () => listener();
  const media = matchMedia('(prefers-color-scheme: dark)');
  media.addEventListener('change', onCustom);
  window.addEventListener('storage', onStorage);
  window.addEventListener(CHANGE_EVENT, onCustom);
  return () => {
    media.removeEventListener('change', onCustom);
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

let activePreview: CompanionPreferences | null = null;

export function setThemePreview(preview: CompanionPreferences | null) {
  activePreview = preview;
}

export function readableOn(hex: string): string {
  const [r, g, b] = parseHex(hex).map(c => {
    const v = c / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return r * 0.2126 + g * 0.7152 + b * 0.0722 > 0.36 ? '#142026' : '#ffffff';
}

export function resolveDarkMode(colorMode: ColorMode): boolean {
  if (colorMode === 'dark') return true;
  if (colorMode === 'light') return false;
  return matchMedia('(prefers-color-scheme: dark)').matches;
}

export function applyThemeTokens(preferences?: CompanionPreferences, uiPrefs?: UiThemePrefs): boolean {
  const effectivePrefs = activePreview || preferences;
  const ui = uiPrefs || readUiThemePrefs();
  const dark = resolveDarkMode(ui.colorMode);
  const preset = THEME_PRESETS.find(item => item.id === ui.presetId);
  const rawAccent = effectivePrefs?.accent && /^#[0-9a-f]{6}$/i.test(effectivePrefs.accent) ? effectivePrefs.accent : '#367572';
  const rawSide = effectivePrefs?.side && /^#[0-9a-f]{6}$/i.test(effectivePrefs.side) ? effectivePrefs.side : '#deebec';

  // If user saved a preset's light colors, pair them smoothly with dark tokens in dark mode;
  // otherwise adapt any arbitrary custom accent/side color gracefully for dark mode.
  const matchedPreset = THEME_PRESETS.find(item => item.accent.toLowerCase() === rawAccent.toLowerCase()) || preset;
  const accent = dark
    ? (matchedPreset && matchedPreset.accent.toLowerCase() === rawAccent.toLowerCase() ? matchedPreset.darkAccent : mixHex(rawAccent, '#ffffff', 0.2))
    : rawAccent;
  const side = dark
    ? (matchedPreset && matchedPreset.side.toLowerCase() === rawSide.toLowerCase() ? matchedPreset.darkSide : mixHex(rawSide, '#14191e', 0.86))
    : rawSide;

  const root = document.documentElement;
  root.dataset.theme = dark ? 'dark' : 'light';

  const tokens: Record<string, string> = dark
    ? {
        '--bg': '#13161b',
        '--bg-elevated': '#1a1f26',
        '--bg-subtle': '#212730',
        '--side': side,
        '--side-alpha': rgba(side, 0.86),
        '--line': 'rgba(255, 255, 255, 0.09)',
        '--line-strong': 'rgba(255, 255, 255, 0.16)',
        '--text': '#edf2f5',
        '--text-secondary': '#b6c2cc',
        '--muted': '#8b99a6',
        '--accent': accent,
        '--accent-hover': mixHex(accent, '#ffffff', 0.12),
        '--accent-soft': rgba(accent, 0.18),
        '--on-accent': readableOn(accent),
        '--on-side': readableOn(side),
        '--selected': rgba(accent, 0.22),
        '--hover': 'rgba(255, 255, 255, 0.07)',
        '--bubble-user': mixHex(accent, '#1a242b', 0.62),
        '--bubble-ai': '#1e242c',
        '--glass-bg': 'rgba(24, 29, 36, 0.88)',
        '--glass-border': 'rgba(255, 255, 255, 0.12)',
        '--shadow-sm': '0 1px 2px rgba(0, 0, 0, 0.35)',
        '--shadow-md': '0 10px 30px rgba(0, 0, 0, 0.42)',
        '--danger': '#f07474',
        '--danger-soft': 'rgba(240, 116, 116, 0.16)',
        '--success': '#4cc994',
        '--success-soft': 'rgba(76, 201, 148, 0.16)',
        '--warning': '#e5b357',
        '--warning-soft': 'rgba(229, 179, 87, 0.16)',
      }
    : {
        '--bg': '#f7f9fa',
        '--bg-elevated': '#ffffff',
        '--bg-subtle': '#eff3f5',
        '--side': side,
        '--side-alpha': rgba(side, 0.91),
        '--line': 'rgba(20, 44, 54, 0.10)',
        '--line-strong': 'rgba(20, 44, 54, 0.18)',
        '--text': '#14242c',
        '--text-secondary': '#405660',
        '--muted': '#6d7f89',
        '--accent': accent,
        '--accent-hover': mixHex(accent, '#000000', 0.12),
        '--accent-soft': rgba(accent, 0.12),
        '--on-accent': readableOn(accent),
        '--on-side': readableOn(side),
        '--selected': rgba(accent, 0.16),
        '--hover': 'rgba(20, 44, 54, 0.06)',
        '--bubble-user': mixHex(accent, '#ffffff', 0.82),
        '--bubble-ai': '#eff4f6',
        '--glass-bg': 'rgba(250, 252, 253, 0.90)',
        '--glass-border': 'rgba(20, 44, 54, 0.12)',
        '--shadow-sm': '0 1px 3px rgba(15, 35, 45, 0.06)',
        '--shadow-md': '0 12px 32px rgba(15, 35, 45, 0.12)',
        '--danger': '#c24141',
        '--danger-soft': 'rgba(194, 65, 65, 0.10)',
        '--success': '#238c63',
        '--success-soft': 'rgba(35, 140, 99, 0.12)',
        '--warning': '#b37416',
        '--warning-soft': 'rgba(179, 116, 22, 0.12)',
      };

  for (const [key, value] of Object.entries(tokens)) {
    root.style.setProperty(key, value);
  }
  return dark;
}
