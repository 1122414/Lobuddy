import { useEffect, useRef, useState } from 'react';
import type { ActivityReview, BriefingCard, CompanionNotice, CompanionPreferences, DelegationView, NotificationView, OnboardingView, ResultsByMethod, TurnState } from '../../shared/desktop-protocol';
import type { DailyReportEntry, Focus, PetDockEdge, PetRoamState, PetTypedKey, PetTypingIntensity, PetTypingState, PetTypingTier } from '../../shared/desktop-api';
import { errorText, request } from './api';
import { ApprovalDialog } from './components/ApprovalDialog';
import { Composer, composerDraftKey } from './components/Composer';
import { Conversation } from './components/Conversation';
import { Icon } from './components/Icon';
import { ProjectSelector } from './components/ProjectsPanel';
import { VoiceControls } from './components/VoiceControls';
import {
  applyThemeTokens,
  isCodex8x11Atlas,
  readPetAtlasConfig,
  readUiThemePrefs,
  subscribeUiPrefs,
  writeUiThemePrefs,
  type PetAtlasConfig,
} from './theme';
import { isLateNight, pickAppCuriosityLine, pickReaction, type ReactionKind } from './petReactions';
import { useDesktop } from './useDesktop';
import { usePetPresence } from './usePetPresence';
import { useEngagement } from './useEngagement';
import { useNotificationBubble } from './useNotificationBubble';

export type PetActivity = 'quiet' | 'listening' | 'thinking' | 'speaking' | 'executing' | 'approval' | 'error';

export const PET_ACTIVITY_LABELS: Record<PetActivity, string> = {
  quiet: '安静',
  listening: '倾听',
  thinking: '思考',
  speaking: '说话',
  executing: '执行',
  approval: '待审批',
  error: '异常',
};

const rows: Record<PetActivity, [number, number[]]> = {
  quiet: [0, [280, 110, 110, 140, 140, 320]],
  listening: [6, [150, 150, 150, 150, 150, 260]],
  thinking: [7, [120, 120, 120, 120, 120, 220]],
  executing: [7, [120, 120, 120, 120, 120, 220]],
  speaking: [3, [140, 140, 140, 280]],
  approval: [8, [150, 150, 150, 150, 150, 280]],
  error: [5, [140, 140, 140, 140, 140, 140, 140, 240]],
};

export function useCompanion() {
  const [ready, setReady] = useState(false);
  const [preferences, setPreferences] = useState<CompanionPreferences>({});
  const [name, setName] = useState('Lobuddy');
  const [activity, setActivity] = useState<PetActivity>('quiet');
  const [focus, setFocus] = useState<Focus>({ state: 'idle', seconds_remaining: 0 });
  const [notice, setNotice] = useState<CompanionNotice | null>(null);
  const [onboarding, setOnboarding] = useState<OnboardingView | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    applyThemeTokens();
    return subscribeUiPrefs(() => applyThemeTokens());
  }, []);

  useEffect(() => {
    let alive = true, loading = false;

    const refresh = async () => {
      if (loading) return;
      loading = true;
      try {
        const [config, uiTheme, pet, tasks, approvals, timer, invitation, voice, profileView] = await Promise.all([
          request('companion.get', {}),
          request('config.ui.get', {}).catch(() => null),
          request('pet.get', {}),
          request('task.list', {}),
          request('approval.list', {}),
          request('focus.get', {}),
          document.documentElement.dataset.surface === 'pet' ? request('companionship.poll', {}) : Promise.resolve(null),
          request('voice.get', {}),
          request('profile.onboarding.get', {}).catch(() => null),
        ]);
        if (!alive) return;
        if (profileView) setOnboarding(profileView);
        if (uiTheme) {
          const current = readUiThemePrefs();
          if (current.atmosphereId !== uiTheme.atmosphere_id || Math.abs(current.intensity - uiTheme.intensity) > 0.001) {
            const synced = writeUiThemePrefs({ atmosphereId: uiTheme.atmosphere_id, intensity: uiTheme.intensity });
            applyThemeTokens(synced);
          }
        }
        setReady(true);
        setPreferences(config);
        setName(pet.name || 'Lobuddy');
        setFocus(timer);
        setError('');
        setActivity(
          approvals.length
            ? 'approval'
            : voice.voice_id && voice.state === 'speaking'
              ? 'speaking'
              : voice.voice_id && voice.state === 'listening'
                ? 'listening'
                : tasks.some(task => task.status === 'running' && task.lane === 'foreground')
                  ? 'thinking'
                  : tasks.some(task => ['running', 'queued'].includes(task.status))
                    ? 'executing'
                    : 'quiet',
        );
        setNotice(invitation);
      } catch (failure) {
        if (alive) {
          setError(errorText(failure));
          setActivity('error');
        }
      } finally {
        loading = false;
      }
    };
    void refresh();
    const stopEvents = window.lobuddy?.subscribe(event => {
      if (event.kind === 'config.changed') void refresh();
    });
    const timer = setInterval(() => { void refresh(); }, 1000);
    return () => { alive = false; clearInterval(timer); stopEvents?.(); };
  }, []);

  return {
    ready,
    preferences,
    name,
    activity,
    focus,
    error,
    notice,
    onboarding,
    setOnboarding,
    feedback: (action: 'opened' | 'ignored' | 'later' | 'never') => {
      if (notice) {
        setNotice(null);
        void request('companionship.feedback', { notice_id: notice.notice_id, action }).catch(() => undefined);
      }
    },
  };
}

export const TYPING_TIER_LABELS: Record<PetTypingTier, string> = {
  0: '热身中',
  1: '手感正好',
  2: '咖啡续航',
  3: 'RGB 火力',
  4: '键盘大师',
};

const DEFAULT_TYPING_STATE: PetTypingState = {
  enabled: true,
  available: true,
  keyDetailAccess: false,
  todayCount: 0,
  kpm: 0,
  isTyping: false,
  intensity: 'idle',
  tier: 0,
  pulseId: 0,
  pressedKeys: [],
};

interface KeyboardKeyDef {
  code: string;
  label: string;
  x: number;
  y: number;
  w: number;
  h: number;
  side: 'left' | 'right' | 'center';
}

const KEYBOARD_KEYS: readonly KeyboardKeyDef[] = [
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
const FALLBACK_LEFT_KEYS = ['A', 'S', 'D', 'F', 'W', 'E', 'R', 'C', 'V'];
const FALLBACK_RIGHT_KEYS = ['J', 'K', 'L', 'U', 'I', 'O', 'H', 'N', 'M'];
const RGB_COLORS = ['#60a5fa', '#a78bfa', '#f472b6', '#fbbf24', '#34d399', '#38bdf8', '#fb7185'];

function clampArmPoint(x: number, y: number, minX: number, maxX: number, minY: number, maxY: number) {
  return {
    x: Math.max(minX, Math.min(maxX, x)),
    y: Math.max(minY, Math.min(maxY, y)),
  };
}

export function PetDeskKeyboard({
  active,
  intensity,
  tier,
  pulseId,
  pressedKeys = [],
  lastKey,
  keyDetailAccess = false,
  isCustom = false,
  accentColor,
  scale = 1,
}: {
  active: boolean;
  intensity: PetTypingIntensity;
  tier: PetTypingTier;
  pulseId: number;
  pressedKeys?: readonly string[];
  lastKey?: PetTypedKey;
  keyDetailAccess?: boolean;
  isCustom?: boolean;
  accentColor?: string;
  scale?: number;
}) {
  if (!active) return null;

  // Build active key set: prefer real-time macOS key state when available, otherwise lively fallback cadence.
  const activeKeySet = new Set<string>();
  const hasRealKeyData = pressedKeys.length > 0 || Boolean(lastKey);
  if (hasRealKeyData) {
    for (const code of pressedKeys) activeKeySet.add(code);
    if (lastKey) activeKeySet.add(lastKey.code);
  } else {
    const leftFallback = FALLBACK_LEFT_KEYS[pulseId % FALLBACK_LEFT_KEYS.length]!;
    const rightFallback = FALLBACK_RIGHT_KEYS[(pulseId * 3 + 1) % FALLBACK_RIGHT_KEYS.length]!;
    if (pulseId % 5 === 0) {
      activeKeySet.add('SPACE');
    } else if (pulseId % 2 === 0) {
      activeKeySet.add(leftFallback);
    } else {
      activeKeySet.add(rightFallback);
    }
  }

  // Locate target key coordinates for her left and right hands.
  let leftTargetKey: KeyboardKeyDef | undefined;
  let rightTargetKey: KeyboardKeyDef | undefined;
  let spacePressed = false;
  for (const code of activeKeySet) {
    const def = KEY_BY_CODE.get(code);
    if (!def) continue;
    if (def.side === 'left') leftTargetKey = def;
    else if (def.side === 'right') rightTargetKey = def;
    else if (def.side === 'center') spacePressed = true;
  }

  // Short chibi forearms emerging naturally from her real white sleeves right at the desk edge (49, 117.5) & (88, 117.5).
  const leftOrigin = { x: 49, y: 117.5 };
  const rightOrigin = { x: 88, y: 117.5 };
  const leftRest = { x: 46, y: 124.5 };
  const rightRest = { x: 91, y: 124.5 };

  let leftHand = leftRest;
  let leftPressing = false;
  let rightHand = rightRest;
  let rightPressing = false;

  // Map pressed key direction gently into a natural short chibi reach box (~11-15px max arm length).
  if (leftTargetKey) {
    const cx = leftTargetKey.x + leftTargetKey.w / 2;
    const cy = leftTargetKey.y + leftTargetKey.h / 2;
    leftHand = clampArmPoint(46 + (cx - 46) * 0.42, 125.5 + (cy - 122) * 0.24, 36, 62, 124.5, 131);
    leftPressing = true;
  }
  if (rightTargetKey) {
    const cx = rightTargetKey.x + rightTargetKey.w / 2;
    const cy = rightTargetKey.y + rightTargetKey.h / 2;
    rightHand = clampArmPoint(91 + (cx - 91) * 0.42, 125.5 + (cy - 122) * 0.24, 76, 104, 124.5, 131);
    rightPressing = true;
  }
  if (spacePressed) {
    if (!leftPressing && (!rightPressing ? pulseId % 2 === 0 : true)) {
      leftHand = { x: 60, y: 130 };
      leftPressing = true;
    } else {
      rightHand = { x: 78, y: 130 };
      rightPressing = true;
    }
  }

  const keyAccent = (idx: number) =>
    tier >= 4
      ? '#fbbf24'
      : tier >= 3
        ? RGB_COLORS[(idx + pulseId) % RGB_COLORS.length]
        : intensity === 'fever'
          ? '#fb923c'
          : '#38bdf8';

  const sleeveColor = isCustom
    ? (accentColor && /^#[0-9a-fA-F]{6}$/.test(accentColor) ? '#f1f5f9' : '#f1f5f9')
    : '#f7f4f8';
  const cuffAccent = isCustom && accentColor && /^#[0-9a-fA-F]{6}$/.test(accentColor) ? accentColor : '#1e1b24';
  const handColor = '#fdeae0';
  const outlineColor = '#1e1b24';

  const leftTip = { x: leftHand.x, y: leftHand.y + (leftPressing ? 0.5 : -2.2) };
  const rightTip = { x: rightHand.x, y: rightHand.y + (rightPressing ? 0.5 : -2.2) };
  const leftElbow = {
    x: leftOrigin.x + (leftTip.x - leftOrigin.x) * 0.45,
    y: leftOrigin.y + (leftTip.y - leftOrigin.y) * 0.55 - (leftPressing ? 0 : 1.2),
  };
  const rightElbow = {
    x: rightOrigin.x + (rightTip.x - rightOrigin.x) * 0.45,
    y: rightOrigin.y + (rightTip.y - rightOrigin.y) * 0.55 - (rightPressing ? 0 : 1.2),
  };

  // Floating live keycap badge when real key info is active (shows exact pressed key without covering her face)
  const popKey = hasRealKeyData ? (lastKey ?? (pressedKeys[0] ? KEY_BY_CODE.get(pressedKeys[0]) : undefined)) : undefined;
  const popX = popKey?.side === 'right' ? 124 : 18;

  return (
    <div
      className={`pet-keyboard-prop pet-kb-tier-${tier} pet-kb-${intensity}`}
      aria-hidden="true"
      style={{
        width: Math.round(164 * scale),
        height: Math.round(62 * scale),
        bottom: Math.round(-4 * scale),
      }}
    >
      <svg viewBox="-10 96 164 62" width="100%" height="100%" fill="none">
        <defs>
          <linearGradient id="petKbRgb" x1="10" y1="118" x2="132" y2="154" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#60a5fa" />
            <stop offset="33%" stopColor="#c084fc" />
            <stop offset="66%" stopColor="#f472b6" />
            <stop offset="100%" stopColor="#34d399" />
          </linearGradient>
          <linearGradient id="petKbGold" x1="10" y1="116" x2="134" y2="154" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#fde68a" />
            <stop offset="50%" stopColor="#f59e0b" />
            <stop offset="100%" stopColor="#fef08a" />
          </linearGradient>
          <linearGradient id="petDeskTop" x1="72" y1="117" x2="72" y2="156" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#334155" />
            <stop offset="100%" stopColor="#1e293b" />
          </linearGradient>
          <clipPath id="petArmClip">
            <rect x="-10" y="116.5" width="164" height="42" />
          </clipPath>
        </defs>

        {/* Tier 4 Golden Aura behind desk */}
        {tier >= 4 && (
          <ellipse cx="72" cy="136" rx="70" ry="20" fill="rgba(251, 191, 36, 0.2)" className="pet-kb-halo" />
        )}

        {/* Opaque chibi desk surface covering lower body/idle hands so she sits right behind her desk */}
        <path
          d="M 4 118.5 Q 72 116 140 118.5 L 145 151 Q 145 155 138 155 L 6 155 Q -1 155 -1 151 Z"
          fill="url(#petDeskTop)"
          stroke={outlineColor}
          strokeWidth="2"
        />

        {/* Tier 1+: Desk mat surface */}
        {tier >= 1 && (
          <rect
            x="6"
            y="118.5"
            width="132"
            height="35"
            rx="6"
            fill="rgba(15, 23, 42, 0.55)"
            stroke={tier >= 4 ? 'rgba(251, 191, 36, 0.45)' : tier >= 3 ? 'rgba(167, 139, 250, 0.45)' : 'rgba(148, 163, 184, 0.22)'}
            strokeWidth="1"
          />
        )}

        {/* Keyboard chassis */}
        <rect
          x="11"
          y="118.5"
          width="120"
          height="34.5"
          rx="5"
          fill={tier >= 3 ? '#1a2033' : '#232c3d'}
          stroke={tier >= 4 ? 'url(#petKbGold)' : tier >= 3 ? 'url(#petKbRgb)' : '#64748b'}
          strokeWidth={tier >= 3 ? '1.8' : '1.3'}
        />

        {/* Real 5-row compact QWERTY keycaps */}
        {KEYBOARD_KEYS.map((key, idx) => {
          const pressed = activeKeySet.has(key.code);
          const accent = keyAccent(idx);
          const fontSize = key.code === 'SPACE' ? 4.0 : key.label.length > 1 ? 3.8 : 4.2;
          return (
            <g key={key.code}>
              {pressed && (
                <rect
                  x={key.x - 1.2}
                  y={key.y - 1.2}
                  width={key.w + 2.4}
                  height={key.h + 2.4}
                  rx="2.1"
                  fill={accent}
                  opacity="0.45"
                />
              )}
              <rect
                x={key.x}
                y={pressed ? key.y + 0.8 : key.y}
                width={key.w}
                height={key.h}
                rx="1.2"
                fill={pressed ? accent : tier >= 3 ? '#334155' : '#cbd5e1'}
                stroke={pressed ? '#ffffff' : 'rgba(15, 23, 42, 0.45)'}
                strokeWidth={pressed ? '0.85' : '0.48'}
              />
              <text
                x={key.x + key.w / 2}
                y={(pressed ? key.y + 0.8 : key.y) + key.h / 2 + 1.25}
                textAnchor="middle"
                fontSize={fontSize}
                fontWeight="700"
                fontFamily="ui-monospace, SFMono-Regular, Menlo, sans-serif"
                fill={pressed ? '#0f172a' : tier >= 3 ? '#e2e8f0' : '#1e293b'}
              >
                {key.label}
              </text>
            </g>
          );
        })}

        {/* Her LEFT short chibi forearm emerging seamlessly from her real white sleeve at the desk edge */}
        <g className="pet-kb-arm" clipPath="url(#petArmClip)">
          <path
            d={`M ${leftOrigin.x} ${leftOrigin.y - 1.5} Q ${leftElbow.x} ${leftElbow.y} ${leftTip.x} ${leftTip.y}`}
            stroke={outlineColor}
            strokeWidth="7.4"
            strokeLinecap="round"
            fill="none"
          />
          <path
            d={`M ${leftOrigin.x} ${leftOrigin.y - 1.5} Q ${leftElbow.x} ${leftElbow.y} ${leftTip.x} ${leftTip.y}`}
            stroke={sleeveColor}
            strokeWidth="4.6"
            strokeLinecap="round"
            fill="none"
          />
          <path
            d={`M ${leftOrigin.x + (leftTip.x - leftOrigin.x) * 0.56 - 1.7} ${leftOrigin.y + (leftTip.y - leftOrigin.y) * 0.56} L ${leftOrigin.x + (leftTip.x - leftOrigin.x) * 0.56 + 1.7} ${leftOrigin.y + (leftTip.y - leftOrigin.y) * 0.56}`}
            stroke={cuffAccent}
            strokeWidth="1.1"
            strokeLinecap="round"
          />
          <ellipse
            cx={leftTip.x}
            cy={leftTip.y + 0.8}
            rx="4.3"
            ry="3.1"
            fill={handColor}
            stroke={outlineColor}
            strokeWidth="1.5"
          />
        </g>

        {/* Her RIGHT short chibi forearm emerging seamlessly from her real white sleeve at the desk edge */}
        <g className="pet-kb-arm" clipPath="url(#petArmClip)">
          <path
            d={`M ${rightOrigin.x} ${rightOrigin.y - 1.5} Q ${rightElbow.x} ${rightElbow.y} ${rightTip.x} ${rightTip.y}`}
            stroke={outlineColor}
            strokeWidth="7.4"
            strokeLinecap="round"
            fill="none"
          />
          <path
            d={`M ${rightOrigin.x} ${rightOrigin.y - 1.5} Q ${rightElbow.x} ${rightElbow.y} ${rightTip.x} ${rightTip.y}`}
            stroke={sleeveColor}
            strokeWidth="4.6"
            strokeLinecap="round"
            fill="none"
          />
          <path
            d={`M ${rightOrigin.x + (rightTip.x - rightOrigin.x) * 0.56 - 1.7} ${rightOrigin.y + (rightTip.y - rightOrigin.y) * 0.56} L ${rightOrigin.x + (rightTip.x - rightOrigin.x) * 0.56 + 1.7} ${rightOrigin.y + (rightTip.y - rightOrigin.y) * 0.56}`}
            stroke={cuffAccent}
            strokeWidth="1.1"
            strokeLinecap="round"
          />
          <ellipse
            cx={rightTip.x}
            cy={rightTip.y + 0.8}
            rx="4.3"
            ry="3.1"
            fill={handColor}
            stroke={outlineColor}
            strokeWidth="1.5"
          />
        </g>

        {/* Tier 2+: Steaming mini coffee mug on the right side of the desk */}
        {tier >= 2 && (
          <g className="pet-kb-mug">
            <path d="M138.5 123 C137.5 120.5 140 119 139 116.5" stroke="#e2e8f0" strokeWidth="1.2" strokeLinecap="round" className="pet-kb-steam-1" />
            <path d="M143.5 122.5 C142.5 120 145 118.5 144 116" stroke="#cbd5e1" strokeWidth="1.1" strokeLinecap="round" className="pet-kb-steam-2" />
            <path d="M146.5 129.5 C150 129.5 150 135 146.5 135" stroke="#f8fafc" strokeWidth="1.6" fill="none" />
            <rect x="134" y="126" width="12.5" height="13.5" rx="3" fill="#fef3c7" stroke={outlineColor} strokeWidth="1.4" />
            <ellipse cx="140.25" cy="127.6" rx="4.7" ry="1.4" fill="#78350f" />
          </g>
        )}

        {/* Live floating keycap pop badge showing exact pressed key in real time */}
        {popKey && (
          <g key={`pop-${popKey.code}-${pulseId}`} className="pet-kb-keypop">
            <rect
              x={popX - (popKey.label.length > 2 ? 15 : 10)}
              y="100"
              width={popKey.label.length > 2 ? 30 : 20}
              height="14"
              rx="4"
              fill="#0f172a"
              stroke={tier >= 4 ? '#fbbf24' : '#38bdf8'}
              strokeWidth="1.3"
            />
            <text
              x={popX}
              y="109.6"
              textAnchor="middle"
              fontSize={popKey.label.length > 2 ? '6.6' : '8'}
              fontWeight="700"
              fontFamily="ui-monospace, SFMono-Regular, Menlo, sans-serif"
              fill="#f8fafc"
            >
              {popKey.label}
            </text>
          </g>
        )}

        {!keyDetailAccess && hasRealKeyData === false && null}

        {/* Tier 3+ or Fever: Spark particles */}
        {(tier >= 3 || intensity === 'fever') && (
          <g className="pet-kb-sparks">
            <path d="M4 111 L5.3 108 L6.6 111 L9.6 112.3 L6.6 113.6 L5.3 116.6 L4 113.6 L1 112.3 Z" fill={tier >= 4 ? '#fbbf24' : '#c084fc'} className="pet-kb-spark-1" />
            <path d="M135 109 L136 106.8 L137 109 L139.2 110 L137 111 L136 113.2 L135 111 L132.8 110 Z" fill={tier >= 4 ? '#fde047' : '#38bdf8'} className="pet-kb-spark-2" />
            <circle cx="72" cy="101" r="1.7" fill={intensity === 'fever' ? '#fb923c' : '#f472b6'} className="pet-kb-spark-3" />
          </g>
        )}
      </svg>
    </div>
  );
}

export function PetSprite({
  preferences,
  activity,
  atlasOverride,
  roaming = 'idle',
  facing = 'right',
  typingIntensity = 'idle',
}: {
  preferences: CompanionPreferences;
  activity: PetActivity;
  atlasOverride?: PetAtlasConfig;
  roaming?: PetRoamState['phase'];
  facing?: PetRoamState['facing'];
  typingIntensity?: PetTypingIntensity;
}) {
  const [frame, setFrame] = useState(0);
  const [failedImage, setFailedImage] = useState('');
  const [detectedSize, setDetectedSize] = useState<{ id: string; width: number; height: number } | null>(null);
  const [storedAtlas, setStoredAtlas] = useState<PetAtlasConfig>(() => readPetAtlasConfig(preferences.image_id));

  const atlas = atlasOverride || storedAtlas;
  const isCustom = preferences.sprite === 'custom' && Boolean(preferences.image_id) && failedImage !== preferences.image_id;
  const customSrc = isCustom ? `lobuddy://pet-asset/${preferences.image_id}` : '';

  useEffect(() => {
    setStoredAtlas(readPetAtlasConfig(preferences.image_id));
    return subscribeUiPrefs(() => setStoredAtlas(readPetAtlasConfig(preferences.image_id)));
  }, [preferences.image_id]);

  // Probe natural dimensions of custom uploaded image so Codex/GPT 8x11 sprite sheets animate automatically.
  useEffect(() => {
    if (!isCustom || !preferences.image_id) return;
    let alive = true;
    const probe = new window.Image();
    probe.onload = () => {
      if (alive) setDetectedSize({ id: preferences.image_id!, width: probe.naturalWidth, height: probe.naturalHeight });
    };
    probe.onerror = () => {
      if (alive) setFailedImage(preferences.image_id || '');
    };
    probe.src = customSrc;
    return () => { alive = false; };
  }, [isCustom, preferences.image_id, customSrc]);

  const effectiveAtlasMode = (() => {
    if (!isCustom) return 'builtin' as const;
    if (atlas.mode === 'atlas-8x11') return 'atlas-8x11' as const;
    if (atlas.mode === 'atlas-custom') return 'atlas-custom' as const;
    if (atlas.mode === 'single') return 'single' as const;
    if (detectedSize && detectedSize.id === preferences.image_id && isCodex8x11Atlas(detectedSize.width, detectedSize.height)) {
      return 'atlas-8x11' as const;
    }
    return 'single' as const;
  })();

  // Use Row 0 (front-facing blinking with arms cleanly tucked behind desk) while typing so her connected arms never double up.
  const [row8x11, durations8x11] =
    activity === 'quiet' && typingIntensity !== 'idle'
      ? ([
          0,
          typingIntensity === 'fever'
            ? [180, 90, 90, 110, 110, 200]
            : [260, 110, 110, 140, 140, 280],
        ] as [number, number[]])
      : activity === 'quiet' && roaming === 'walking'
        ? ([1, [110, 110, 110, 110, 110, 110]] as [number, number[]])
        : activity === 'quiet' && roaming === 'peeking'
          ? rows.listening
          : activity === 'quiet' && roaming === 'musing'
            ? rows.speaking
            : rows[activity];
  const roamWrapClass = `pet-roam-wrap${facing === 'left' && typingIntensity === 'idle' ? ' pet-facing-left' : ''}${typingIntensity !== 'idle' && activity === 'quiet' ? ` pet-typing-${typingIntensity}` : roaming === 'walking' ? ' pet-roam-walking' : roaming === 'peeking' ? ' pet-roam-peeking' : ''}`;
  const scale = preferences.scale ?? 1;
  const customCols = Math.max(1, atlas.cols || 8);
  const customRows = Math.max(1, atlas.rows || 11);
  const customFrameMs = Math.max(33, Math.round(1000 / Math.max(1, atlas.fps || 7)));

  useEffect(() => {
    if (effectiveAtlasMode === 'single') {
      setFrame(0);
      return;
    }
    let timer: ReturnType<typeof setTimeout>;
    let index = 0;
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    const durations = effectiveAtlasMode === 'atlas-custom'
      ? Array.from({ length: customCols }, () => customFrameMs)
      : durations8x11;

    const tick = () => {
      setFrame(index);
      timer = setTimeout(() => {
        index = (index + 1) % durations.length;
        tick();
      }, durations[index]);
    };
    const update = () => {
      clearTimeout(timer);
      index = 0;
      setFrame(0);
      if (!motion.matches && !document.hidden) tick();
    };
    update();
    motion.addEventListener('change', update);
    document.addEventListener('visibilitychange', update);
    return () => {
      clearTimeout(timer);
      motion.removeEventListener('change', update);
      document.removeEventListener('visibilitychange', update);
    };
  }, [effectiveAtlasMode, durations8x11, customCols, customFrameMs]);

  if (effectiveAtlasMode === 'single') {
    return (
      <span className={roamWrapClass}>
        <img
          className="pet-custom"
          onError={() => setFailedImage(preferences.image_id || '')}
          draggable={false}
          alt="自定义伙伴"
          src={customSrc}
          style={{ width: 144 * scale, height: 156 * scale, opacity: preferences.opacity }}
        />
      </span>
    );
  }

  if (effectiveAtlasMode === 'atlas-8x11') {
    return (
      <span className={roamWrapClass}>
        <div
          role="img"
          aria-label="自定义伙伴"
          className="pet-sprite pet-custom-atlas"
          style={{
            width: 144 * scale,
            height: 156 * scale,
            opacity: preferences.opacity,
            backgroundImage: `url(${customSrc})`,
            backgroundSize: `${1152 * scale}px ${1716 * scale}px`,
            backgroundPosition: `${-Math.min(frame, durations8x11.length - 1) * 144 * scale}px ${-row8x11 * 156 * scale}px`,
          }}
        />
      </span>
    );
  }

  if (effectiveAtlasMode === 'atlas-custom') {
    const cellW = 144 * scale;
    const cellH = 156 * scale;
    const mappedRow = Math.min(row8x11, customRows - 1);
    return (
      <span className={roamWrapClass}>
        <div
          role="img"
          aria-label="自定义伙伴"
          className="pet-sprite pet-custom-atlas"
          style={{
            width: cellW,
            height: cellH,
            opacity: preferences.opacity,
            backgroundImage: `url(${customSrc})`,
            backgroundSize: `${cellW * customCols}px ${cellH * customRows}px`,
            backgroundPosition: `${-(frame % customCols) * cellW}px ${-mappedRow * cellH}px`,
          }}
        />
      </span>
    );
  }

  return (
    <span className={roamWrapClass}>
      <div
        role="img"
        aria-label="浊蒂"
        title={failedImage && failedImage === preferences.image_id ? '自定义外观暂不可读取，已显示浊蒂；可在外观中重新选择。' : undefined}
        className="pet-sprite"
        style={{
          width: 144 * scale,
          height: 156 * scale,
          opacity: preferences.opacity,
          backgroundImage: `url(/pets/${preferences.sprite === 'skadi' ? 'skadi' : 'skadi-v2'}.webp)`,
          backgroundSize: `${1152 * scale}px ${1716 * scale}px`,
          backgroundPosition: `${-Math.min(frame, durations8x11.length - 1) * 144 * scale}px ${-row8x11 * 156 * scale}px`,
        }}
      />
    </span>
  );
}

export function PetSurface() {
  const state = useCompanion();
  const presence = usePetPresence();
  const quietWork = Boolean(presence?.quietWork);
  const delivery = useNotificationBubble();

  useEffect(() => {
    if (!state.notice || delivery || state.error || state.activity === 'approval' || document.hidden) return;
    const noticeId = state.notice.notice_id;
    const frame = requestAnimationFrame(() => {
      void request('companionship.presented', { notice_id: noticeId }).catch(() => undefined);
    });
    return () => cancelAnimationFrame(frame);
  }, [state.notice?.notice_id, Boolean(delivery), state.error, state.activity]);

  const [sourceReason, setSourceReason] = useState('');
  const [opening, setOpening] = useState(false);
  const [openError, setOpenError] = useState('');
  const [hovered, setHovered] = useState(false);
  const [reaction, setReaction] = useState<{ text: string; id: number; action?: 'chat' | 'daily-report' } | null>(null);
  const [pendingDailyReport, setPendingDailyReport] = useState<DailyReportEntry | null>(null);
  const [restMessage, setRestMessage] = useState<{ createdAt: string; text: string } | null>(null);
  const [reactionAnim, setReactionAnim] = useState<PetActivity | null>(null);
  const [roamState, setRoamState] = useState<PetRoamState>({ phase: 'idle', facing: 'right', eventId: 0 });
  const [dockEdge, setDockEdge] = useState<PetDockEdge>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [typingState, setTypingState] = useState<PetTypingState>(DEFAULT_TYPING_STATE);
  const openingRef = useRef(false);
  const retryNotice = useRef('');
  const recentReactions = useRef<string[]>([]);
  const celebratedMilestones = useRef<Set<number>>(new Set());
  const reactionTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reportSnoozeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const animTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clickTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastShakeAt = useRef(0);
  const lastCuriosityAt = useRef(0);
  const prevFocusState = useRef(state.focus.state);
  const personaRef = useRef(state.onboarding?.profile.persona_preset ?? 'buddy');
  personaRef.current = state.onboarding?.profile.persona_preset ?? 'buddy';

  const showTransientBubble = (
    text: string,
    durationMs = 3800,
    anim: PetActivity | null = 'speaking',
    action: 'chat' | 'daily-report' = 'chat',
  ) => {
    recentReactions.current = [...recentReactions.current.slice(-3), text];
    setReaction({ text, id: Date.now(), action });
    if (anim) setReactionAnim(anim);
    if (reactionTimer.current) clearTimeout(reactionTimer.current);
    if (animTimer.current) clearTimeout(animTimer.current);
    if (anim) animTimer.current = setTimeout(() => { setReactionAnim(null); animTimer.current = null; }, 1500);
    reactionTimer.current = setTimeout(() => { setReaction(null); reactionTimer.current = null; }, durationMs);
  };

  const triggerReaction = (kind: ReactionKind) => {
    const text = pickReaction(kind, personaRef.current, recentReactions.current);
    showTransientBubble(text, 3800, 'speaking');
  };

  useEffect(() => {
    if (state.preferences.sprite !== 'custom' || !state.preferences.image_id) return;
    const syncHint = () => {
      const cfg = readPetAtlasConfig(state.preferences.image_id);
      void window.lobuddy?.setPetAtlasHint({
        imageId: state.preferences.image_id!,
        mode: cfg.mode,
        cols: cfg.cols,
        rows: cfg.rows,
      }).catch(() => undefined);
    };
    syncHint();
    return subscribeUiPrefs(syncHint);
  }, [state.preferences.sprite, state.preferences.image_id]);

  useEffect(() => {
    let alive = true;
    const stop = window.lobuddy?.onPetRoam(next => {
      setRoamState(next);
      const shouldSpeak = next.phase === 'peeking' || next.phase === 'musing';
      if (quietWork || !shouldSpeak || Date.now() - lastCuriosityAt.current < 16_000) return;
      lastCuriosityAt.current = Date.now();
      const kind = next.momentKind ?? (next.phase === 'peeking' ? 'app_peek' : 'idle_musing');
      const targetApp = next.targetApp;
      const recent = recentReactions.current.slice(-4);
      void request('companion.chatter', {
        kind,
        ...(targetApp ? { app_name: targetApp } : {}),
        recent_lines: recent,
      })
        .then(res => {
          if (alive && res?.text) showTransientBubble(res.text, 4800, null);
        })
        .catch(() => {
          if (!alive) return;
          const fallback = targetApp
            ? pickAppCuriosityLine(targetApp, personaRef.current, recentReactions.current)
            : pickReaction('poke', personaRef.current, recentReactions.current);
          showTransientBubble(fallback, 4400, null);
        });
    });
    return () => { alive = false; stop?.(); };
  }, [quietWork]);

  useEffect(() => {
    let alive = true;
    void window.lobuddy?.petDockStatus?.()
      .then(initial => { if (alive && initial) setDockEdge(initial.edge); })
      .catch(() => undefined);
    const stop = window.lobuddy?.onPetDock?.(next => {
      if (alive) setDockEdge(next.edge);
    });
    return () => { alive = false; stop?.(); };
  }, []);

  useEffect(() => {
    let alive = true;
    void window.lobuddy?.typingStatus()
      .then(initial => { if (alive && initial) setTypingState(initial); })
      .catch(() => undefined);
    const stop = window.lobuddy?.onPetTyping(next => {
      setTypingState(next);
      if (next.todayCount === 0) {
        celebratedMilestones.current.clear();
      }
      const milestone = next.milestone;
      if (quietWork || !milestone || celebratedMilestones.current.has(milestone)) return;
      celebratedMilestones.current.add(milestone);
      const recent = recentReactions.current.slice(-4);
      void request('companion.chatter', {
        kind: 'typing_milestone',
        typing_count: milestone,
        recent_lines: recent,
      })
        .then(res => {
          if (alive && res?.text) showTransientBubble(res.text, 5600, null);
        })
        .catch(() => {
          if (!alive) return;
          const fallback = milestone >= 5000
            ? `今天已经敲了 ${milestone} 下键盘啦，战绩惊人，快活动下手腕喝口水～`
            : `已经陪你一起敲了 ${milestone} 下键盘，节奏超稳！`;
          showTransientBubble(fallback, 5200, null);
        });
    });
    return () => { alive = false; stop?.(); };
  }, [quietWork]);

  const markDailyReportSeen = (day: string) => {
    try {
      const raw = JSON.parse(localStorage.getItem('lobuddy-seen-daily-reports') || '[]') as unknown;
      const list = Array.isArray(raw) ? raw.filter((v): v is string => typeof v === 'string') : [];
      if (!list.includes(day)) {
        localStorage.setItem('lobuddy-seen-daily-reports', JSON.stringify([...list.slice(-30), day]));
      }
    } catch { /* ignore */ }
  };

  const isDailyReportSeen = (day: string): boolean => {
    try {
      const raw = JSON.parse(localStorage.getItem('lobuddy-seen-daily-reports') || '[]') as unknown;
      return Array.isArray(raw) && raw.includes(day);
    } catch {
      return false;
    }
  };

  useEffect(() => {
    const stop = window.lobuddy?.onDailyReportReady(entry => {
      if (entry.autoGenerated) {
        if (reportSnoozeTimer.current) { clearTimeout(reportSnoozeTimer.current); reportSnoozeTimer.current = null; }
        setPendingDailyReport(entry);
        setReactionAnim('speaking');
        if (animTimer.current) clearTimeout(animTimer.current);
        animTimer.current = setTimeout(() => { setReactionAnim(null); animTimer.current = null; }, 1800);
        return;
      }
      markDailyReportSeen(entry.day);
      setPendingDailyReport(prev => (prev?.day === entry.day ? null : prev));
      showTransientBubble('日报更新了。', 3500, 'speaking', 'daily-report');
    });
    return () => { stop?.(); };
  }, []);

  useEffect(() => {
    let alive = true;
    const warmup = setTimeout(() => {
      void window.lobuddy?.dailyReportList?.()
        .then(list => {
          if (!alive || !list.length) return;
          const now = new Date();
          const pad = (n: number) => String(n).padStart(2, '0');
          const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
          const yest = new Date(now.getTime() - 86_400_000);
          const yesterday = `${yest.getFullYear()}-${pad(yest.getMonth() + 1)}-${pad(yest.getDate())}`;
          const eligible = list.find(entry =>
            entry.autoGenerated
            && !isDailyReportSeen(entry.day)
            && (entry.day === today || (entry.day === yesterday && now.getHours() < 12)),
          );
          if (eligible) setPendingDailyReport(prev => prev ?? eligible);
        })
        .catch(() => undefined);
    }, 10_000);
    return () => { alive = false; clearTimeout(warmup); };
  }, []);

  useEffect(() => {
    let alive = true;
    const stop = window.lobuddy?.onRestReminder?.(event => {
      const recent = recentReactions.current.slice(-4);
      const fallbackText = event.appName
        ? `已经在「${event.appName}」连续忙了 ${event.continuousMinutes} 分钟啦，歇 5 分钟喝口水、活动下肩颈？`
        : `已经在电脑前连续专注 ${event.continuousMinutes} 分钟啦，起身活动一下、远眺放松几分钟吧～`;
      void request('companion.chatter', {
        kind: 'rest_reminder',
        continuous_minutes: event.continuousMinutes,
        ...(event.appName ? { app_name: event.appName } : {}),
        ...(event.todayKeystrokes > 0 ? { typing_count: event.todayKeystrokes } : {}),
        recent_lines: recent,
      })
        .then(res => (res?.text || fallbackText))
        .catch(() => fallbackText)
        .then(text => {
          if (!alive) return;
          recentReactions.current = [...recentReactions.current.slice(-3), text];
          setRestMessage({ createdAt: event.triggeredAt, text });
        });
    });
    return () => { alive = false; stop?.(); };
  }, []);

  useEffect(() => {
    const stop = window.lobuddy?.onComputerUseState?.(cu => {
      if (cu.status === 'stopped_by_user') {
        showTransientBubble('好嘞，虚拟光标已经停下啦～', 3600, 'speaking');
      } else if (cu.active) {
        const appPart = cu.appName ? `「${cu.appName}」` : '桌面';
        const detail = cu.reason ? `：${cu.reason}` : '';
        showTransientBubble(`正在帮你操作${appPart}${detail}`, 4200, 'speaking');
      }
    });
    return () => { stop?.(); };
  }, []);

  useEffect(() => () => {
    if (reactionTimer.current) clearTimeout(reactionTimer.current);
    if (reportSnoozeTimer.current) clearTimeout(reportSnoozeTimer.current);
    if (animTimer.current) clearTimeout(animTimer.current);
    if (clickTimer.current) clearTimeout(clickTimer.current);
  }, []);

  useEffect(() => {
    const prev = prevFocusState.current;
    prevFocusState.current = state.focus.state;
    if (prev === 'focusing' && state.focus.state !== 'focusing' && state.focus.state !== 'paused' && state.focus.seconds_remaining === 0) {
      triggerReaction('focus_done');
    }
  }, [state.focus.state, state.focus.seconds_remaining]);

  useEffect(() => {
    setSourceReason('');
    if (state.notice && retryNotice.current !== state.notice.notice_id && !openingRef.current) {
      retryNotice.current = '';
      setOpenError('');
    }
  }, [state.notice?.notice_id]);

  const drag = useRef<{ x: number; y: number; lastX: number; lastY: number; dist: number; moved: boolean } | null>(null);
  const call = (action: 'whisper' | 'chat' | 'manage' | 'drag-start' | 'drag-move' | 'drag-end') => {
    void window.lobuddy?.windowAction(action).catch(() => undefined);
  };

  const openConversation = async () => {
    if (openingRef.current) return;
    openingRef.current = true;
    setOpening(true);
    setOpenError('');
    try {
      if (delivery) {
        await window.lobuddy?.windowAction('manage');
        return;
      }
      if (!state.error && state.activity !== 'approval') retryNotice.current ||= state.notice?.notice_id ?? '';
      if (retryNotice.current) {
        const result = await request('companionship.accept', {
          notice_id: retryNotice.current,
          session_id: localStorage.getItem('lobuddy-session') || '',
        });
        localStorage.setItem('lobuddy-session', result.session_id);
      }
      await window.lobuddy?.windowAction('chat');
      retryNotice.current = '';
    } catch {
      setOpenError('暂时没接上这句话，点这里重试。');
    } finally {
      openingRef.current = false;
      setOpening(false);
    }
  };

  const toggleFocus = async () => {
    const method = state.focus.state === 'focusing' ? 'focus.pause' : state.focus.state === 'paused' ? 'focus.resume' : 'focus.start';
    try {
      await request(method, method === 'focus.start' ? { minutes: 25 } : {});
    } catch {
      call('manage');
    }
  };

  const toggleRoam = async () => {
    const next = !(state.preferences.roam_enabled ?? true);
    try {
      await request('companion.save', { ...state.preferences, roam_enabled: next });
      showTransientBubble(next ? '好嘞，空闲时我去桌面上溜达逛逛～' : '好，我乖乖待在这里不乱跑啦。', 2800, 'speaking');
    } catch {
      call('manage');
    }
  };

  const roamEnabled = state.preferences.roam_enabled ?? true;
  const typingEnabled = state.preferences.typing_companion_enabled ?? true;
  const typingActive = typingEnabled && typingState.enabled && typingState.isTyping && state.activity === 'quiet';
  const isEdgePeeking = dockEdge !== null && !typingActive && !isDragging;
  const effectiveRoam: PetRoamState['phase'] =
    !isEdgePeeking && !typingActive && roamEnabled && state.activity === 'quiet' && state.focus.state !== 'focusing' ? roamState.phase : 'idle';
  const effectiveFacing: 'left' | 'right' =
    isEdgePeeking ? (dockEdge === 'right' ? 'left' : 'right') : roamState.facing;
  const effectiveTypingIntensity: PetTypingIntensity = typingActive ? typingState.intensity : 'idle';

  const previousHit = useRef(false);
  const hit = (interactive: boolean) => {
    if (previousHit.current === interactive) return;
    previousHit.current = interactive;
    void window.lobuddy?.petHitTest(interactive).catch(() => undefined);
  };

  const hasOfficialBubble = Boolean(delivery || state.activity === 'approval' || state.error || openError || state.notice);
  const isBriefingNotice = Boolean(hasOfficialBubble && !delivery && state.notice?.kind === 'briefing');
  const activeDailyReportCard = !hasOfficialBubble && !quietWork ? pendingDailyReport : null;
  const hasButlerCard = Boolean(activeDailyReportCard);
  const availableForOffers = state.ready && !hasOfficialBubble && !hasButlerCard;
  useEffect(() => {
    void window.lobuddy?.petPresenceAvailability?.(availableForOffers).catch(() => undefined);
  }, [availableForOffers]);
  const offer = !hasOfficialBubble && !hasButlerCard && !isDragging && !typingState.isTyping &&
    state.focus.state !== 'focusing' ? presence?.activeOffer : null;
  const openOffer = async () => {
    if (!offer || openingRef.current || !window.lobuddy) return;
    openingRef.current = true;
    setOpening(true);
    try {
      if (offer.handoffToken) {
        await window.lobuddy.windowAction('chat', offer.handoffToken);
        localStorage.setItem(composerDraftKey, offer.handoffToken);
      } else {
        await window.lobuddy.petPresenceDismissOffer(offer.id);
        if (offer.kind === 'morning_brief') localStorage.setItem('lobuddy-open-page', 'daily-report');
        await window.lobuddy.windowAction(offer.kind === 'morning_brief' ? 'manage' : 'chat');
      }
    } catch {
      showTransientBubble('这条提醒暂时无法打开。', 2500, null);
    } finally {
      openingRef.current = false;
      setOpening(false);
    }
  };
  const workOffer = offer?.kind === 'work_code' || offer?.kind === 'work_writing';
  const bubbleVisible = hasOfficialBubble || hasButlerCard || Boolean(offer || (!quietWork && reaction));
  const bubbleText = hasOfficialBubble
    ? openError || (state.error ? '服务断开了，点击看看。' : state.activity === 'approval' ? '有件事需要你确认。' : delivery?.text || state.notice?.text || '')
    : activeDailyReportCard
      ? `${activeDailyReportCard.headline}（活跃 ${activeDailyReportCard.activeMinutes} 分钟 · ${activeDailyReportCard.totalKeystrokes.toLocaleString('zh-CN')} 键）`
      : offer?.kind === 'long_focus_care' && restMessage?.createdAt === offer.createdAt
        ? restMessage.text
        : offer?.text || reaction?.text || '';
  const hasFooterControls = Boolean(
    offer || hasButlerCard || (hasOfficialBubble && !delivery && (isBriefingNotice || state.notice?.memory_id || state.notice?.topic_id)),
  );
  const isRichCard = !!offer || hasButlerCard || (hasOfficialBubble && (isBriefingNotice || hasFooterControls || bubbleText.length > 34 || Boolean(delivery)));
  const displayActivity: PetActivity = state.activity === 'quiet' && reactionAnim ? reactionAnim : state.activity;

  const openDailyReportFromCard = (entry: DailyReportEntry) => {
    markDailyReportSeen(entry.day);
    setPendingDailyReport(null);
    try { localStorage.setItem('lobuddy-open-page', 'daily-report'); } catch { /* ignore */ }
    call('manage');
  };

  return (
    <div
      className="pet-surface"
      data-circadian={presence?.circadian}
      data-mood={presence?.mood}
      data-rhythm={presence?.rhythm}
      data-presence-idle={!!presence?.config.proactiveCareEnabled && !typingActive && !isEdgePeeking && !isDragging && displayActivity === 'quiet' && effectiveRoam === 'idle'}
      data-dock={dockEdge ?? 'none'}
      data-peeking={isEdgePeeking ? 'true' : 'false'}
      onPointerMove={event => {
        if (!drag.current) hit(!!(event.target as Element).closest('[data-pet-hit]'));
      }}
    >
      <div className="pet-bubble-space">
        {bubbleVisible && workOffer ? (
          <div data-pet-hit className="pet-bubble work-pause" onPointerEnter={()=>hit(true)} onPointerLeave={()=>hit(false)}>
            <button type="button" disabled={opening} onClick={()=>void openOffer()} title={offer.actionLabel}>
              <Icon name={offer.kind === 'work_code' ? 'search' : 'pencil'} size={15}/>{offer.text}
            </button>
            <button type="button" aria-label="关闭陪伴提醒" title="先安静一阵"
              onClick={()=>void window.lobuddy?.petPresenceDismissOffer(offer.id).catch(()=>undefined)}>
              <Icon name="close" size={14}/>
            </button>
          </div>
        ) : bubbleVisible && (
          <div
            data-pet-hit
            className={
              isRichCard
                ? `pet-bubble pet-bubble-card${isBriefingNotice || hasButlerCard ? ' pet-bubble-briefing' : ''}`
                : !hasOfficialBubble
                  ? 'pet-bubble pet-bubble-pill pet-bubble-transient'
                  : 'pet-bubble pet-bubble-pill'
            }
            onPointerEnter={() => hit(true)}
            onPointerLeave={() => hit(false)}
          >
            {isBriefingNotice && (
              <div className="bubble-badge-row">
                <span className="bubble-badge">
                  <Icon name="briefing" size={11} />
                  速报 · {state.notice?.source_label || '关注动态'}
                  {(() => {
                    if (!state.notice?.url) return '';
                    try {
                      const host = new URL(state.notice.url).hostname.replace(/^www\./i, '');
                      return host && !(state.notice.source_label || '').includes(host) ? ` · ${host}` : '';
                    } catch {
                      return '';
                    }
                  })()}
                </span>
              </div>
            )}
            {activeDailyReportCard && (
              <div className="bubble-badge-row">
                <span className="bubble-badge">
                  <Icon name="journal" size={11} />
                  今日复盘 · {activeDailyReportCard.day}
                </span>
              </div>
            )}
            <button
              className="bubble-content"
              disabled={opening}
              onClick={() => {
                if (offer) { void openOffer(); return; }
                if (activeDailyReportCard) {
                  openDailyReportFromCard(activeDailyReportCard);
                  return;
                }
                if (!hasOfficialBubble) {
                  const targetAction = reaction?.action;
                  setReaction(null);
                  if (targetAction === 'daily-report') {
                    try { localStorage.setItem('lobuddy-open-page', 'daily-report'); } catch { /* ignore */ }
                    call('manage');
                  } else {
                    call('chat');
                  }
                  return;
                }
                void openConversation();
              }}
            >
              {bubbleText}
            </button>
            {hasOfficialBubble && sourceReason && state.notice && !delivery && (
              <small role="note" aria-label="话题来源">{sourceReason.slice(0, 80)}</small>
            )}
            {hasFooterControls && (
              <div className="bubble-footer">
                {offer ? (
                  <>
                    <button type="button" className="bubble-primary-action" disabled={opening} onClick={() => void openOffer()}>{offer.actionLabel}</button>
                    {offer.kind === 'long_focus_care' && <button type="button" onClick={() => {
                      void window.lobuddy?.petPresenceDismissOffer(offer.id).then(() =>
                        showTransientBubble('歇 5 分钟，喝口水、看看远处吧。', 4500)).catch(() => undefined);
                    }}>歇 5 分钟</button>}
                    <button type="button" aria-label="关闭陪伴提醒" onClick={() => void window.lobuddy?.petPresenceDismissOffer(offer.id).catch(() => undefined)}>×</button>
                  </>
                ) : activeDailyReportCard ? (
                  <>
                    <span className="briefing-actions">
                      <button type="button" className="bubble-primary-action" onClick={() => openDailyReportFromCard(activeDailyReportCard)}>
                        看日报
                      </button>
                    </span>
                    <span className="topic-actions">
                      <button
                        type="button"
                        onClick={() => {
                          const snoozed = activeDailyReportCard;
                          setPendingDailyReport(null);
                          if (reportSnoozeTimer.current) clearTimeout(reportSnoozeTimer.current);
                          reportSnoozeTimer.current = setTimeout(() => {
                            if (!isDailyReportSeen(snoozed.day)) setPendingDailyReport(snoozed);
                            reportSnoozeTimer.current = null;
                          }, 2 * 3600 * 1000);
                        }}
                      >
                        稍后
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          markDailyReportSeen(activeDailyReportCard.day);
                          setPendingDailyReport(null);
                        }}
                      >
                        知道了
                      </button>
                    </span>
                  </>
                ) : isBriefingNotice ? (
                  <>
                    <span className="briefing-actions">
                      <button type="button" className="bubble-primary-action" disabled={opening} onClick={() => void openConversation()}>
                        聊聊
                      </button>
                      {state.notice?.url && (
                        <button
                          type="button"
                          onClick={() => {
                            const url = state.notice?.url;
                            state.feedback('opened');
                            if (url) void window.lobuddy?.openExternal(url).catch(() => undefined);
                          }}
                        >
                          原文
                        </button>
                      )}
                    </span>
                    <span className="topic-actions">
                      <button type="button" onClick={() => state.feedback('later')}>稍后</button>
                      <button type="button" onClick={() => state.feedback('never')}>不再推</button>
                    </span>
                  </>
                ) : (
                  <>
                    {state.notice?.memory_id && (
                      <button
                        className="bubble-source"
                        aria-expanded={Boolean(sourceReason)}
                        onClick={() => {
                          if (sourceReason) setSourceReason('');
                          else {
                            void request('companionship.source', { source_id: state.notice!.memory_id! })
                              .then(v => setSourceReason(v.label))
                              .catch(() => setSourceReason('来源暂不可用'));
                          }
                        }}
                      >
                        为什么提这个
                      </button>
                    )}
                    {state.notice?.topic_id && (
                      <span className="topic-actions">
                        <button onClick={() => state.feedback('later')}>稍后</button>
                        <button onClick={() => state.feedback('never')}>不再提</button>
                      </span>
                    )}
                  </>
                )}
              </div>
            )}
            {hasOfficialBubble && (state.notice || openError) && !delivery && (
              <button
                className="bubble-dismiss"
                aria-label="暂时不聊"
                onClick={() => {
                  retryNotice.current = '';
                  setOpenError('');
                  state.feedback('ignored');
                }}
              >
                <Icon name="close" size={13} />
              </button>
            )}
          </div>
        )}
      </div>

      <div
        className="pet-stage"
        onPointerEnter={() => { setHovered(true); hit(true); }}
        onPointerLeave={() => { setHovered(false); if (!drag.current) hit(false); }}
      >
        <button
          className="pet-touch"
          data-pet-hit
          aria-label="单击打开快速聊天，双击轻戳互动，拖动可移动桌宠，右键打开菜单"
          onContextMenu={event => {
            event.preventDefault();
            event.stopPropagation();
            if (clickTimer.current) {
              clearTimeout(clickTimer.current);
              clickTimer.current = null;
            }
            void window.lobuddy?.petContextMenu?.().catch(() => undefined);
          }}
          onPointerDown={event => {
            if (event.button !== 0) return;
            event.currentTarget.setPointerCapture(event.pointerId);
            drag.current = { x: event.screenX, y: event.screenY, lastX: event.screenX, lastY: event.screenY, dist: 0, moved: false };
            setIsDragging(true);
            call('drag-start');
          }}
          onPointerMove={event => {
            if (drag.current) {
              drag.current.dist += Math.hypot(event.screenX - drag.current.lastX, event.screenY - drag.current.lastY);
              drag.current.lastX = event.screenX;
              drag.current.lastY = event.screenY;
              if (Math.hypot(event.screenX - drag.current.x, event.screenY - drag.current.y) > 4) drag.current.moved = true;
              if (drag.current.moved) call('drag-move');
            }
          }}
          onPointerUp={event => {
            if (event.button !== 0) return;
            const moved = drag.current?.moved;
            const dist = drag.current?.dist ?? 0;
            drag.current = null;
            setIsDragging(false);
            call('drag-end');
            if (moved) {
              if (dist > 260 && Date.now() - lastShakeAt.current > 45_000) {
                lastShakeAt.current = Date.now();
                triggerReaction('shake');
              }
              return;
            }
            if (clickTimer.current) {
              clearTimeout(clickTimer.current);
              clickTimer.current = null;
              const rhythm = state.onboarding?.profile.schedule_rhythm ?? 'regular';
              triggerReaction(isLateNight(new Date().getHours(), rhythm) ? 'late_night' : 'poke');
            } else {
              clickTimer.current = setTimeout(() => {
                clickTimer.current = null;
                call('whisper');
              }, 220);
            }
          }}
          onPointerCancel={() => { drag.current = null; setIsDragging(false); call('drag-end'); }}
          onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') call('whisper'); }}
        >
          <PetSprite
            preferences={state.preferences}
            activity={displayActivity}
            roaming={effectiveRoam}
            facing={effectiveFacing}
            typingIntensity={effectiveTypingIntensity}
          />
          {(presence?.mood === 'sleepy' || presence?.circadian === 'late_night') && <span className="pet-sleep-mark" aria-hidden="true">zZ</span>}
          <PetDeskKeyboard
            active={typingActive}
            intensity={effectiveTypingIntensity}
            tier={typingState.tier}
            pulseId={typingState.pulseId}
            pressedKeys={typingState.pressedKeys}
            lastKey={typingState.lastKey}
            keyDetailAccess={typingState.keyDetailAccess}
            isCustom={state.preferences.sprite === 'custom' && Boolean(state.preferences.image_id)}
            accentColor={state.preferences.accent}
            scale={state.preferences.scale ?? 1}
          />
        </button>

        {hovered && !drag.current && (
          <div className="pet-quick-strip" data-pet-hit aria-label="桌宠快捷操作">
            <button type="button" title="快速聊天" aria-label="快速聊天" onClick={() => call('chat')}>
              <Icon name="chat" size={13} />
            </button>
            <button
              type="button"
              title={state.focus.state === 'focusing' ? '暂停专注' : '开始专注'}
              aria-label={state.focus.state === 'focusing' ? '暂停专注' : '开始专注'}
              onClick={() => void toggleFocus()}
            >
              <Icon name="focus" size={13} />
            </button>
            <button
              type="button"
              className={roamEnabled ? 'active' : undefined}
              title={roamEnabled ? '关闭桌面闲逛' : '开启桌面闲逛'}
              aria-label={roamEnabled ? '关闭桌面闲逛' : '开启桌面闲逛'}
              onClick={() => void toggleRoam()}
            >
              <Icon name="compass" size={13} />
            </button>
            <button type="button" title="打开管理窗口" aria-label="打开管理窗口" onClick={() => call('manage')}>
              <Icon name="briefing" size={13} />
            </button>
          </div>
        )}
      </div>

      <span className={`pet-label${typingActive ? ` pet-label-typing pet-label-tier-${typingState.tier}` : ''}`}>
        {state.focus.state === 'focusing'
          ? `陪你专注 · ${String(Math.floor(state.focus.seconds_remaining / 60)).padStart(2, '0')}:${String(state.focus.seconds_remaining % 60).padStart(2, '0')}`
          : typingActive
            ? typingState.intensity === 'fever'
              ? `火力全开 · 今日 ${typingState.todayCount}`
              : typingState.intensity === 'steady'
                ? `一起狂敲中 · 今日 ${typingState.todayCount}`
                : `掏出小键盘 · 今日 ${typingState.todayCount}`
            : effectiveRoam === 'peeking' && roamState.targetApp
              ? `好奇看看 · ${roamState.targetApp}`
              : effectiveRoam === 'walking'
                ? (roamState.targetApp ? `去看看 ${roamState.targetApp}` : '桌面闲逛中')
                : effectiveRoam === 'musing'
                  ? (roamState.momentKind === 'stroll' ? '桌面散步中' : '碎碎念')
                  : typingEnabled && typingState.enabled && typingState.todayCount > 0 && state.activity === 'quiet'
                    ? `安静 · 今日 ${typingState.todayCount} 键`
                    : PET_ACTIVITY_LABELS[state.activity]}
      </span>
    </div>
  );
}

function QuickBriefing({ focus }: { focus: Focus }) {
  const [notifications, setNotifications] = useState<NotificationView[]>([]);
  const [care, setCare] = useState<ResultsByMethod['care.get'] | null>(null);
  const [delegations, setDelegations] = useState<DelegationView[]>([]);
  const [feed, setFeed] = useState<BriefingCard[]>([]);
  const [review, setReview] = useState<ActivityReview | null>(null);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    const [n, c, d, f, r] = await Promise.all([
      request('notification.list', {}),
      request('care.get', {}),
      request('delegation.list', {}),
      request('briefing.feed.list', { status: 'all', limit: 4 }),
      request('activity.review', { window_days: 7 }),
    ]);
    setNotifications(n);
    setCare(c);
    setDelegations(d);
    setFeed(f);
    setReview(r);
  };

  useEffect(() => {
    let alive = true;
    void load().catch(() => undefined);
    const timer = setInterval(() => { if (alive) void load().catch(() => undefined); }, 5000);
    return () => { alive = false; clearInterval(timer); };
  }, []);

  const unread = notifications.filter(item => !['read', 'cancelled', 'missed'].includes(item.status || 'pending'));
  const activeCare = (care?.items || []).filter(item => ['active', 'preparing', 'deferred'].includes(item.status));
  const pendingDelegations = delegations.filter(item => !['completed', 'cancelled', 'failed'].includes(item.status || 'draft'));

  const toggleFocus = async () => {
    setBusy(true);
    try {
      const method = focus.state === 'focusing' ? 'focus.pause' : focus.state === 'paused' ? 'focus.resume' : 'focus.start';
      await request(method, method === 'focus.start' ? { minutes: 25 } : {});
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="quick-briefing" aria-label="快捷管家简报">
      <div className="quick-focus-bar">
        <div>
          <strong>{focus.state === 'focusing' ? '专注进行中' : focus.state === 'paused' ? '专注已暂停' : '专注陪伴'}</strong>
          <small>
            {focus.state === 'focusing' || focus.state === 'paused'
              ? `剩余 ${String(Math.floor(focus.seconds_remaining / 60)).padStart(2, '0')}:${String(focus.seconds_remaining % 60).padStart(2, '0')}`
              : '默认 25 分钟安静陪伴'}
          </small>
        </div>
        <button type="button" className="secondary-btn" disabled={busy} onClick={() => void toggleFocus()}>
          {focus.state === 'focusing' ? '暂停' : focus.state === 'paused' ? '继续' : '开始专注'}
        </button>
      </div>

      {review && (
        <div className="quick-briefing-group">
          <h4>近期回顾（近 7 天）</h4>
          <div className="quick-briefing-item">
            <p>{review.headline}</p>
            <small>专注 {review.stats.focus_minutes} 分钟 · 对话 {review.stats.sessions} 段</small>
          </div>
        </div>
      )}

      {feed.length > 0 && (
        <div className="quick-briefing-group">
          <h4>关注速报（{feed.length}）</h4>
          {feed.slice(0, 3).map(card => (
            <div className="quick-briefing-item" key={card.id}>
              <p><strong>{card.title}</strong></p>
              {card.url && (
                <button
                  type="button"
                  className="ghost-link"
                  onClick={() => void window.lobuddy?.openExternal(card.url).catch(() => undefined)}
                >
                  原文
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      <div className="quick-briefing-group">
        <h4>未读提醒（{unread.length}）</h4>
        {unread.length === 0 ? (
          <p className="quiet">暂时没有未读提醒。</p>
        ) : (
          unread.slice(0, 4).map(item => (
            <div className="quick-briefing-item" key={item.id}>
              <p>{item.text}</p>
              <button
                type="button"
                className="ghost-link"
                onClick={() => void request('notification.read', { notification_id: item.id }).then(() => load()).catch(() => undefined)}
              >
                我看到了
              </button>
            </div>
          ))
        )}
      </div>

      <div className="quick-briefing-group">
        <h4>惦记着你的事（{activeCare.length}）</h4>
        {activeCare.length === 0 ? (
          <p className="quiet">最近没有待跟进的近况。</p>
        ) : (
          activeCare.slice(0, 3).map(item => (
            <div className="quick-briefing-item" key={item.id}>
              <p><strong>{item.title}</strong></p>
              <small>{new Date(item.next_at * 1000).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</small>
            </div>
          ))
        )}
      </div>

      <div className="quick-briefing-group">
        <h4>进行中的托付（{pendingDelegations.length}）</h4>
        {pendingDelegations.length === 0 ? (
          <p className="quiet">暂无进行中的委托。</p>
        ) : (
          pendingDelegations.slice(0, 3).map(item => (
            <div className="quick-briefing-item" key={item.id}>
              <p>{item.spec.goal}</p>
            </div>
          ))
        )}
      </div>

      <button type="button" className="secondary-btn quick-open-manage" onClick={() => { void window.lobuddy?.windowAction('manage'); }}>
        在管理窗口查看完整简报
      </button>
    </section>
  );
}

export function QuickChat() {
  const state = useDesktop();
  useEngagement(true);
  const companion = useCompanion();
  const [tab, setTab] = useState<'chat' | 'briefing'>('chat');
  const [opening, setOpening] = useState<{ line: boolean } | null>(null);
  const [detailedDraft, setDetailedDraft] = useState(false);
  const [voiceActive, setVoiceActive] = useState(false);
  const [sent, setSent] = useState<TurnState>();
  const turn = sent && sent.session_id === state.selected
    ? state.tasks.find(task => task.turn_id === sent.turn_id) ?? sent : undefined;
  const pending = turn && (turn.status === 'queued' || turn.status === 'running');
  const forced = Boolean(state.approvals.length || state.error || voiceActive || detailedDraft);
  const line = opening?.line && !forced;
  const layout = !line ? 'reader' : turn ? 'reply' : 'line';
  const expand = () => setOpening({ line: false });
  const hide = () => { void window.lobuddy?.windowAction('hide').catch(() => undefined); };

  useEffect(() => window.lobuddy?.onQuickOpen?.(compact => {
    setOpening({ line: compact });
    setTab('chat');
  }), []);
  useEffect(() => {
    if (opening) void window.lobuddy?.fitQuick?.(layout).catch(() => undefined);
  }, [layout, opening]);
  useEffect(() => {
    if (!turn || pending) return;
    const timeout = setTimeout(() => setSent(undefined), 24_000);
    return () => clearTimeout(timeout);
  }, [turn?.turn_id, pending]);
  useEffect(() => {
    if (sent && sent.session_id !== state.selected) setSent(undefined);
  }, [sent, state.selected]);
  const background = state.tasks.filter((task: TurnState) => task.lane === 'background' && ['queued', 'running'].includes(task.status));

  useEffect(() => {
    const openDraft = () => { if (localStorage.getItem(composerDraftKey)) setTab('chat'); };
    openDraft();
    window.addEventListener('storage', openDraft);
    return () => window.removeEventListener('storage', openDraft);
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.isComposing && !event.defaultPrevented && state.approvals.length === 0) {
        hide();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [state.approvals.length]);

  return (
    <div className={line ? 'quick-chat quick-line' : 'quick-chat'} data-layout={layout}>
      {line && turn && (
        <div className="line-reply" role="status">
          <button type="button" title="展开阅读" onClick={expand}>
            <span>{pending ? turn.output_text || '想一想…' : turn.status === 'completed' ? turn.output_text || '查看回复' : turn.status === 'failed' ? '没能完成，查看详情' : '已停下'}</span>
          </button>
          {pending ? (
            <button type="button" aria-label="停止回答" onClick={() => state.cancel(turn.turn_id)}><Icon name="stop" size={14} /></button>
          ) : (
            <button type="button" aria-label="收起回复" onClick={() => setSent(undefined)}><Icon name="close" size={14} /></button>
          )}
        </div>
      )}
      {line && <button type="button" className="line-open" title="展开对话、图片和指路" aria-label="展开对话" onClick={expand}><Icon name="plus" size={18} /></button>}
      {!line && <header>
        <div className="quick-header-left">
          <h1>{companion.name}</h1>
          <div className="quick-tabs" role="tablist" aria-label="快捷窗口视图">
            <button type="button" role="tab" aria-selected={tab === 'chat'} className={tab === 'chat' ? 'active' : ''} onClick={() => setTab('chat')}>
              对话
            </button>
            <button type="button" role="tab" aria-selected={tab === 'briefing'} className={tab === 'briefing' ? 'active' : ''} onClick={() => setTab('briefing')}>
              简报
            </button>
          </div>
        </div>
        <div className="quick-header-actions">
          {tab === 'chat' && state.needsModel && (
            <button type="button" className="model-setup" title="配置模型和密钥后重启" onClick={() => {
              try { localStorage.setItem('lobuddy-open-page', 'settings'); } catch { /* Management still has a settings button. */ }
              void window.lobuddy?.windowAction('manage');
            }}>配置模型</button>
          )}
          {!forced && <button type="button" aria-label="收成一行" title="收成一行" onClick={() => { setTab('chat'); setOpening({ line: true }); }}>
            <Icon name="chevron-left" size={16} />
          </button>}
          <button type="button" aria-label="展开管理窗口" onClick={() => { void window.lobuddy?.windowAction('manage'); }}>
            <Icon name="expand" size={16} />
          </button>
          <button type="button" aria-label="关闭快速聊天" onClick={() => { void window.lobuddy?.windowAction('hide'); }}>
            <Icon name="close" size={16} />
          </button>
        </div>
      </header>}
      {state.error && <div className="error" role="alert">{state.error}</div>}
      {tab === 'briefing' && <QuickBriefing focus={companion.focus} />}
      {tab === 'chat' && !line && (
        <>
          <Conversation
            sessionId={state.selected}
            compact
            messages={state.messages}
            tasks={state.tasks.filter(task => task.session_id === state.selected)}
            onCancel={state.cancel}
            companionName={companion.name}
            companionPreferences={companion.preferences}
            onboarding={companion.onboarding}
            onQuickSend={text => { void state.send(text, 'foreground').catch(() => undefined); }}
          />
          {background.length > 0 && (
            <div className="quick-task">
              <Icon name="work" size={14} />
              <span>{background.length} 个后台任务进行中</span>
            </div>
          )}
        </>
      )}
      <div className="quick-input" hidden={tab !== 'chat'}>
        <VoiceControls session={state.selected} create={state.create} onActive={setVoiceActive} />
        <Composer
          compact
          key={state.selected}
          lineName={line ? companion.name : undefined}
          onDetailedDraft={setDetailedDraft}
          disabled={!state.connected}
          onSend={async (...args) => {
            const submitted = await state.send(...args);
            if (line) setSent(submitted);
          }}
          projectSlot={!line && <ProjectSelector inline compact sessionId={state.selected} connected={state.connected} />}
        />
      </div>
      {line && <button type="button" className="line-close" aria-label="关闭快速聊天" title="收起 · Esc" onClick={hide}><Icon name="close" size={14} /></button>}
      <ApprovalDialog approval={state.approvals[0]} onResolve={state.approve} />
    </div>
  );
}
