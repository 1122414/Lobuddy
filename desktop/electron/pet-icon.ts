import { constants, existsSync } from 'node:fs';
import { open, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import type { CompanionPreferences } from '../../shared/desktop-protocol';
import type { PetAtlasHint } from '../../shared/desktop-api';

type SharpFactory = typeof import('sharp');

let cachedSharp: SharpFactory | undefined;
function loadSharp(): SharpFactory {
  if (cachedSharp) return cachedSharp;
  const candidates: Array<() => SharpFactory> = [
    () => createRequire(require.resolve('@lobuddy/service'))('sharp') as SharpFactory,
    () => {
      const appRoot = resolve(__dirname, '../../../..');
      const pkgPath = join(appRoot, 'node_modules/@lobuddy/service/package.json');
      if (!existsSync(pkgPath)) throw Error('Missing @lobuddy/service');
      return createRequire(pkgPath)('sharp') as SharpFactory;
    },
    () => {
      const repoRoot = resolve(__dirname, '../../../../..');
      const pkgPath = join(repoRoot, 'packages/service/package.json');
      if (!existsSync(pkgPath)) throw Error('Missing workspace @lobuddy/service');
      return createRequire(pkgPath)('sharp') as SharpFactory;
    },
    () => require('sharp') as SharpFactory,
  ];
  let lastError: unknown;
  for (const attempt of candidates) {
    try {
      cachedSharp = attempt();
      return cachedSharp;
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError instanceof Error ? lastError : Error('Unable to load sharp');
}

export function isCodex8x11Atlas(width: number, height: number): boolean {
  if (width < 512 || height < 512) return false;
  const expected = (8 * 144) / (11 * 156);
  return Math.abs(width / height - expected) < 0.08;
}

export function sanitizeHex(value: string | undefined, fallback: string): string {
  return value && /^#[0-9a-fA-F]{6}$/.test(value) ? value : fallback;
}

function parseHex(hex: string): [number, number, number] {
  const clean = hex.slice(1);
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function mixHex(a: string, b: string, ratio: number): string {
  const [ar, ag, ab] = parseHex(a);
  const [br, bg, bb] = parseHex(b);
  const t = Math.max(0, Math.min(1, ratio));
  const mix = (x: number, y: number) => Math.round(x + (y - x) * t).toString(16).padStart(2, '0');
  return `#${mix(ar, br)}${mix(ag, bg)}${mix(ab, bb)}`;
}

export function petIconSignature(preferences: CompanionPreferences | undefined, atlasHint?: PetAtlasHint): string {
  const sprite = preferences?.sprite || 'skadi-v2';
  const imageId = sprite === 'custom' ? (preferences?.image_id || '') : '';
  const accent = sanitizeHex(preferences?.accent, '#367572');
  const side = sanitizeHex(preferences?.side, '#162338');
  const hint = imageId && atlasHint && atlasHint.imageId === imageId
    ? `${atlasHint.mode}:${atlasHint.cols ?? ''}:${atlasHint.rows ?? ''}`
    : 'auto';
  return `${sprite}|${imageId}|${accent}|${side}|${hint}`;
}

export function validatePetAtlasHint(raw: unknown): PetAtlasHint {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw Error('Invalid pet atlas hint');
  const record = raw as Record<string, unknown>;
  const imageId = typeof record.imageId === 'string' && /^[a-f0-9]{64}$/.test(record.imageId) ? record.imageId : '';
  if (!imageId) throw Error('Invalid pet atlas image id');
  const mode = record.mode;
  if (mode !== 'auto' && mode !== 'single' && mode !== 'atlas-8x11' && mode !== 'atlas-custom') {
    throw Error('Invalid pet atlas mode');
  }
  const cols = record.cols === undefined ? undefined : Math.max(1, Math.min(32, Math.round(Number(record.cols))));
  const rows = record.rows === undefined ? undefined : Math.max(1, Math.min(32, Math.round(Number(record.rows))));
  if ((cols !== undefined && !Number.isFinite(cols)) || (rows !== undefined && !Number.isFinite(rows))) {
    throw Error('Invalid pet atlas grid');
  }
  return { imageId, mode, ...(cols !== undefined ? { cols } : {}), ...(rows !== undefined ? { rows } : {}) };
}

async function readVerifiedCustomPet(data: string, imageId: string): Promise<Buffer> {
  if (!/^[a-f0-9]{64}$/.test(imageId)) throw Error('Invalid image id');
  const file = await open(join(data, 'pet-images', imageId), constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.size <= 0 || stat.size > 5 * 1024 * 1024) throw Error('Invalid pet asset');
    const bytes = await file.readFile();
    if (createHash('sha256').update(bytes).digest('hex') !== imageId) throw Error('Corrupted pet asset');
    return bytes;
  } finally {
    await file.close();
  }
}

async function extractPetPortrait(
  sourceBytes: Buffer,
  isBuiltin: boolean,
  atlasHint?: PetAtlasHint,
): Promise<{ png: Buffer; hasAlpha: boolean }> {
  const sharp = loadSharp();
  const base = sharp(sourceBytes, { animated: false, page: 0, limitInputPixels: 80_000_000 });
  const meta = await base.metadata();
  const width = meta.width ?? 0;
  const height = meta.height ?? 0;
  if (width <= 0 || height <= 0) throw Error('Unreadable pet image');

  let cols = 1;
  let rows = 1;
  if (isBuiltin) {
    cols = 8;
    rows = 11;
  } else if (atlasHint?.mode === 'atlas-8x11') {
    cols = 8;
    rows = 11;
  } else if (atlasHint?.mode === 'atlas-custom') {
    cols = Math.max(1, Math.min(32, atlasHint.cols || 8));
    rows = Math.max(1, Math.min(32, atlasHint.rows || 11));
  } else if (atlasHint?.mode !== 'single' && isCodex8x11Atlas(width, height)) {
    cols = 8;
    rows = 11;
  }

  let pipeline = base.clone();
  if (cols > 1 || rows > 1) {
    const cellW = Math.max(1, Math.floor(width / cols));
    const cellH = Math.max(1, Math.floor(height / rows));
    pipeline = pipeline.extract({ left: 0, top: 0, width: cellW, height: cellH });
  }

  const rawPng = await pipeline.ensureAlpha().png().toBuffer();
  const stats = await sharp(rawPng).stats();
  const alphaChannel = stats.channels[3];
  const hasTransparency = Boolean(alphaChannel && alphaChannel.min < 245);

  if (hasTransparency) {
    try {
      const trimmed = await sharp(rawPng).trim({ threshold: 10 }).png().toBuffer();
      const trimmedMeta = await sharp(trimmed).metadata();
      if ((trimmedMeta.width ?? 0) >= 16 && (trimmedMeta.height ?? 0) >= 16) {
        return { png: trimmed, hasAlpha: true };
      }
    } catch {
      // Fall back to untrimmed portrait when image has uniform pixels.
    }
  }
  return { png: rawPng, hasAlpha: hasTransparency };
}

function dockBackdropSvg(accent: string, side: string): Buffer {
  const topColor = mixHex(side, '#111827', 0.35);
  const bottomColor = mixHex(accent, '#0b1020', 0.45);
  const glowColor = mixHex(accent, '#ffffff', 0.35);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${topColor}"/>
      <stop offset="100%" stop-color="${bottomColor}"/>
    </linearGradient>
    <radialGradient id="glow" cx="50%" cy="38%" r="58%">
      <stop offset="0%" stop-color="${glowColor}" stop-opacity="0.42"/>
      <stop offset="65%" stop-color="${accent}" stop-opacity="0.14"/>
      <stop offset="100%" stop-color="${accent}" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="pedestal" cx="50%" cy="84%" r="36%">
      <stop offset="0%" stop-color="#000000" stop-opacity="0.32"/>
      <stop offset="100%" stop-color="#000000" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect x="44" y="44" width="424" height="424" rx="96" ry="96" fill="url(#bg)"/>
  <rect x="44" y="44" width="424" height="424" rx="96" ry="96" fill="url(#glow)"/>
  <ellipse cx="256" cy="404" rx="126" ry="26" fill="url(#pedestal)"/>
</svg>`;
  return Buffer.from(svg);
}

function dockMaskSvg(): Buffer {
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
      <rect x="44" y="44" width="424" height="424" rx="96" ry="96" fill="#ffffff"/>
    </svg>`,
  );
}

function dockRimSvg(): Buffer {
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
      <rect x="46" y="46" width="420" height="420" rx="94" ry="94" fill="none" stroke="#ffffff" stroke-opacity="0.24" stroke-width="4"/>
    </svg>`,
  );
}

function trayBackdropSvg(accent: string, side: string): Buffer {
  const fill = mixHex(accent, side, 0.35);
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="44" height="44" viewBox="0 0 44 44">
      <rect x="3" y="3" width="38" height="38" rx="12" ry="12" fill="${fill}" fill-opacity="0.92"/>
    </svg>`,
  );
}

function trayMaskSvg(): Buffer {
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="44" height="44" viewBox="0 0 44 44">
      <rect x="3" y="3" width="38" height="38" rx="12" ry="12" fill="#ffffff"/>
    </svg>`,
  );
}

function trayRimSvg(): Buffer {
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="44" height="44" viewBox="0 0 44 44">
      <rect x="3.5" y="3.5" width="37" height="37" rx="11.5" ry="11.5" fill="none" stroke="#ffffff" stroke-opacity="0.45" stroke-width="1.5"/>
    </svg>`,
  );
}

export interface RenderedPetIcons {
  dockPng: Buffer;
  trayPng: Buffer;
  signature: string;
}

export async function renderPetAppIcons(options: {
  preferences?: CompanionPreferences;
  bundle: string;
  data: string;
  atlasHint?: PetAtlasHint;
}): Promise<RenderedPetIcons> {
  const sharp = loadSharp();
  const preferences = options.preferences;
  const sprite = preferences?.sprite || 'skadi-v2';
  const accent = sanitizeHex(preferences?.accent, '#367572');
  const side = sanitizeHex(preferences?.side, '#162338');
  const activeHint =
    sprite === 'custom' && preferences?.image_id && options.atlasHint?.imageId === preferences.image_id
      ? options.atlasHint
      : undefined;

  let sourceBytes: Buffer | undefined;
  let isBuiltin = false;
  if (sprite === 'custom' && preferences?.image_id) {
    try {
      sourceBytes = await readVerifiedCustomPet(options.data, preferences.image_id);
    } catch {
      // Fallback to built-in pet sprite if custom image is missing or invalid.
    }
  }
  if (!sourceBytes) {
    isBuiltin = true;
    const builtinName = sprite === 'skadi' ? 'skadi.webp' : 'skadi-v2.webp';
    sourceBytes = await readFile(join(options.bundle, 'pets', builtinName));
  }

  const { png: portrait, hasAlpha } = await extractPetPortrait(sourceBytes, isBuiltin, activeHint);

  // Compose 512x512 macOS Dock squircle icon.
  let dockInner: Buffer;
  if (hasAlpha) {
    const fitted = await sharp(portrait)
      .resize(344, 344, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .png()
      .toBuffer();
    dockInner = await sharp(dockBackdropSvg(accent, side))
      .composite([
        { input: fitted, left: 84, top: 82 },
        { input: dockMaskSvg(), blend: 'dest-in' },
        { input: dockRimSvg(), blend: 'over' },
      ])
      .png()
      .toBuffer();
  } else {
    const covered = await sharp(portrait)
      .resize(424, 424, { fit: 'cover', position: 'attention' })
      .png()
      .toBuffer();
    dockInner = await sharp({
      create: { width: 512, height: 512, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
    })
      .composite([
        { input: covered, left: 44, top: 44 },
        { input: dockMaskSvg(), blend: 'dest-in' },
        { input: dockRimSvg(), blend: 'over' },
      ])
      .png()
      .toBuffer();
  }

  // Compose 44x44 (@2x = 22pt) macOS Menu Bar Tray icon.
  let trayInner: Buffer;
  if (hasAlpha) {
    const fitted = await sharp(portrait)
      .resize(34, 34, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .png()
      .toBuffer();
    trayInner = await sharp(trayBackdropSvg(accent, side))
      .composite([
        { input: fitted, left: 5, top: 5 },
        { input: trayMaskSvg(), blend: 'dest-in' },
        { input: trayRimSvg(), blend: 'over' },
      ])
      .png()
      .toBuffer();
  } else {
    const covered = await sharp(portrait)
      .resize(38, 38, { fit: 'cover', position: 'attention' })
      .png()
      .toBuffer();
    trayInner = await sharp({
      create: { width: 44, height: 44, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
    })
      .composite([
        { input: covered, left: 3, top: 3 },
        { input: trayMaskSvg(), blend: 'dest-in' },
        { input: trayRimSvg(), blend: 'over' },
      ])
      .png()
      .toBuffer();
  }

  return {
    dockPng: dockInner,
    trayPng: trayInner,
    signature: petIconSignature(preferences, activeHint),
  };
}
