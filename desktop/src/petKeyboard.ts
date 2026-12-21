import type { PetTypedKey, PetTypingIntensity, PetTypingTier } from '../../shared/desktop-api';

export interface KeyboardKeyDef {
  code: string;
  label: string;
  x: number;
  y: number;
  w: number;
  h: number;
  side: 'left' | 'right' | 'center';
}

// The catalogue and hand assignments use the typist's point of view.
export const KEYBOARD_CENTER = { x: 71, y: 135.5 } as const;
export const KEYBOARD_KEYS: readonly KeyboardKeyDef[] = [
  // Row 0: 1..0 + Backspace (y = 120.5)
  { code: '1', label: '1', x: 14, y: 120.5, w: 9.0, h: 5.2, side: 'left' },
  { code: '2', label: '2', x: 24.0, y: 120.5, w: 9.0, h: 5.2, side: 'left' },
  { code: '3', label: '3', x: 34.0, y: 120.5, w: 9.0, h: 5.2, side: 'left' },
  { code: '4', label: '4', x: 44.0, y: 120.5, w: 9.0, h: 5.2, side: 'left' },
  { code: '5', label: '5', x: 54.0, y: 120.5, w: 9.0, h: 5.2, side: 'left' },
  { code: '6', label: '6', x: 64.0, y: 120.5, w: 9.0, h: 5.2, side: 'right' },
  { code: '7', label: '7', x: 74.0, y: 120.5, w: 9.0, h: 5.2, side: 'right' },
  { code: '8', label: '8', x: 84.0, y: 120.5, w: 9.0, h: 5.2, side: 'right' },
  { code: '9', label: '9', x: 94.0, y: 120.5, w: 9.0, h: 5.2, side: 'right' },
  { code: '0', label: '0', x: 104.0, y: 120.5, w: 9.0, h: 5.2, side: 'right' },
  { code: 'BACKSPACE', label: '⌫', x: 114.0, y: 120.5, w: 14.0, h: 5.2, side: 'right' },
  // Row 1: Tab + Q..P (y = 126.7)
  { code: 'TAB', label: '⇥', x: 14, y: 126.7, w: 10.4, h: 5.2, side: 'left' },
  { code: 'Q', label: 'Q', x: 25.4, y: 126.7, w: 9.3, h: 5.2, side: 'left' },
  { code: 'W', label: 'W', x: 35.7, y: 126.7, w: 9.3, h: 5.2, side: 'left' },
  { code: 'E', label: 'E', x: 46.0, y: 126.7, w: 9.3, h: 5.2, side: 'left' },
  { code: 'R', label: 'R', x: 56.3, y: 126.7, w: 9.3, h: 5.2, side: 'left' },
  { code: 'T', label: 'T', x: 66.6, y: 126.7, w: 9.3, h: 5.2, side: 'left' },
  { code: 'Y', label: 'Y', x: 76.9, y: 126.7, w: 9.3, h: 5.2, side: 'right' },
  { code: 'U', label: 'U', x: 87.2, y: 126.7, w: 9.3, h: 5.2, side: 'right' },
  { code: 'I', label: 'I', x: 97.5, y: 126.7, w: 9.3, h: 5.2, side: 'right' },
  { code: 'O', label: 'O', x: 107.8, y: 126.7, w: 9.3, h: 5.2, side: 'right' },
  { code: 'P', label: 'P', x: 118.1, y: 126.7, w: 9.9, h: 5.2, side: 'right' },
  // Row 2: A..L + Enter (y = 132.9)
  { code: 'A', label: 'A', x: 17.5, y: 132.9, w: 9.4, h: 5.2, side: 'left' },
  { code: 'S', label: 'S', x: 27.9, y: 132.9, w: 9.4, h: 5.2, side: 'left' },
  { code: 'D', label: 'D', x: 38.3, y: 132.9, w: 9.4, h: 5.2, side: 'left' },
  { code: 'F', label: 'F', x: 48.7, y: 132.9, w: 9.4, h: 5.2, side: 'left' },
  { code: 'G', label: 'G', x: 59.1, y: 132.9, w: 9.4, h: 5.2, side: 'left' },
  { code: 'H', label: 'H', x: 69.5, y: 132.9, w: 9.4, h: 5.2, side: 'right' },
  { code: 'J', label: 'J', x: 79.9, y: 132.9, w: 9.4, h: 5.2, side: 'right' },
  { code: 'K', label: 'K', x: 90.3, y: 132.9, w: 9.4, h: 5.2, side: 'right' },
  { code: 'L', label: 'L', x: 100.7, y: 132.9, w: 9.4, h: 5.2, side: 'right' },
  { code: 'ENTER', label: '↵', x: 111.1, y: 132.9, w: 16.9, h: 5.2, side: 'right' },
  // Row 3: Shift + Z..M + , . (y = 139.1)
  { code: 'SHIFT', label: '⇧', x: 14, y: 139.1, w: 14.0, h: 5.2, side: 'left' },
  { code: 'Z', label: 'Z', x: 29.0, y: 139.1, w: 9.2, h: 5.2, side: 'left' },
  { code: 'X', label: 'X', x: 39.2, y: 139.1, w: 9.2, h: 5.2, side: 'left' },
  { code: 'C', label: 'C', x: 49.4, y: 139.1, w: 9.2, h: 5.2, side: 'left' },
  { code: 'V', label: 'V', x: 59.6, y: 139.1, w: 9.2, h: 5.2, side: 'left' },
  { code: 'B', label: 'B', x: 69.8, y: 139.1, w: 9.2, h: 5.2, side: 'left' },
  { code: 'N', label: 'N', x: 80.0, y: 139.1, w: 9.2, h: 5.2, side: 'right' },
  { code: 'M', label: 'M', x: 90.2, y: 139.1, w: 9.2, h: 5.2, side: 'right' },
  { code: 'COMMA', label: ',', x: 100.4, y: 139.1, w: 9.2, h: 5.2, side: 'right' },
  { code: 'DOT', label: '.', x: 110.6, y: 139.1, w: 17.4, h: 5.2, side: 'right' },
  // Row 4: Ctrl Opt Cmd Space Arrows (y = 145.3)
  { code: 'CTRL', label: '⌃', x: 14, y: 145.3, w: 10.2, h: 5.2, side: 'left' },
  { code: 'OPT', label: '⌥', x: 25.2, y: 145.3, w: 10.2, h: 5.2, side: 'left' },
  { code: 'CMD', label: '⌘', x: 36.4, y: 145.3, w: 11.2, h: 5.2, side: 'left' },
  { code: 'SPACE', label: 'Space', x: 48.6, y: 145.3, w: 45.4, h: 5.2, side: 'center' },
  { code: 'LEFT', label: '←', x: 95.0, y: 145.3, w: 7.5, h: 5.2, side: 'right' },
  { code: 'UP', label: '↑', x: 103.5, y: 145.3, w: 7.5, h: 5.2, side: 'right' },
  { code: 'DOWN', label: '↓', x: 112.0, y: 145.3, w: 7.5, h: 5.2, side: 'right' },
  { code: 'RIGHT', label: '→', x: 120.5, y: 145.3, w: 7.5, h: 5.2, side: 'right' },
];

const KEY_BY_CODE = new Map<string, KeyboardKeyDef>(KEYBOARD_KEYS.map(key => [key.code, key]));
export const RGB_COLORS = ['#60a5fa', '#a78bfa', '#f472b6', '#fbbf24', '#34d399', '#38bdf8', '#fb7185'];

export interface KeyboardInput {
  active: boolean;
  intensity: PetTypingIntensity;
  tier: PetTypingTier;
  pulseId: number;
  pressedKeys?: readonly string[];
  lastKey?: PetTypedKey;
  keyDetailAccess?: boolean;
}

// A count can animate the wrists, but only a confirmed key can light a cap.
export function keyboardPose({ active, keyDetailAccess, pressedKeys = [], lastKey, pulseId }: KeyboardInput) {
  const activeKeySet = new Set<string>();
  let popKey: PetTypedKey | undefined;
  if (active !== false && keyDetailAccess) {
    for (const code of pressedKeys) if (KEY_BY_CODE.has(code)) activeKeySet.add(code);
    popKey = lastKey ?? KEY_BY_CODE.get(pressedKeys[0] ?? '');
    // A short tap may already be up when the renderer draws its first frame.
    if (lastKey && !pressedKeys.length && KEY_BY_CODE.has(lastKey.code)) {
      activeKeySet.add(lastKey.code);
    }
  }

  // The sampler enumerates by key code. Let a fresh letter win over a
  // held modifier on the same hand regardless of enumeration order.
  const targets: Partial<Record<KeyboardKeyDef['side'], KeyboardKeyDef>> = {};
  for (const code of activeKeySet) {
    const def = KEY_BY_CODE.get(code);
    if (def && (!lastKey || targets[def.side]?.code !== lastKey.code)) targets[def.side] = def;
  }

  // Both rigs index the sleeves from our left to right. She faces us, so her
  // right hand is first. Use the free hand for Space, alternating when alone.
  const { left: leftTargetKey, right: rightTargetKey, center } = targets;
  const space = leftTargetKey && rightTargetKey && lastKey?.code !== 'SPACE' ? undefined : center;
  const leftThumb = !leftTargetKey && (!!rightTargetKey || pulseId % 2 === 0);
  const hands = [
    space && !leftThumb ? space : rightTargetKey,
    space && leftThumb ? space : leftTargetKey,
  ] as const;
  return { activeKeySet, leftTargetKey, rightTargetKey, spacePressed: !!center, popKey, hands };
}

export function keyAccent(idx: number, { tier, intensity, pulseId }: KeyboardInput) {
  if (tier >= 4) return '#fbbf24';
  if (tier >= 3) return RGB_COLORS[(idx + pulseId) % RGB_COLORS.length];
  return intensity === 'fever' ? '#fb923c' : '#38bdf8';
}
