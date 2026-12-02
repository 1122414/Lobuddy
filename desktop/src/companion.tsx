import { useEffect, useRef, useState } from 'react';
import type { ActivityReview, BriefingCard, CompanionNotice, CompanionPreferences, DelegationView, NotificationView, OnboardingView, ResultsByMethod, TurnState } from '../../shared/desktop-protocol';
import type { Focus, PetRoamState, PetTypingIntensity, PetTypingState, PetTypingTier } from '../../shared/desktop-api';
import { errorText, request } from './api';
import { ApprovalDialog } from './components/ApprovalDialog';
import { Composer } from './components/Composer';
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
  todayCount: 0,
  kpm: 0,
  isTyping: false,
  intensity: 'idle',
  tier: 0,
  pulseId: 0,
};

const ROW1_KEYS = [25, 35, 45, 55, 65, 75, 85];
const ROW2_KEYS = [27, 38, 49, 60, 71, 82];
const RGB_COLORS = ['#60a5fa', '#a78bfa', '#f472b6', '#fbbf24', '#34d399', '#38bdf8', '#fb7185'];

export function PetDeskKeyboard({
  active,
  intensity,
  tier,
  pulseId,
  scale = 1,
}: {
  active: boolean;
  intensity: PetTypingIntensity;
  tier: PetTypingTier;
  pulseId: number;
  scale?: number;
}) {
  if (!active) return null;
  const activeR1 = pulseId % ROW1_KEYS.length;
  const activeR2 = (pulseId * 3 + 2) % ROW2_KEYS.length;
  const activeSpace = pulseId % 4 === 0;
  const leftDown = pulseId % 2 === 0;
  const keyAccent = (idx: number) =>
    tier >= 4
      ? '#fbbf24'
      : tier >= 3
        ? RGB_COLORS[(idx + pulseId) % RGB_COLORS.length]
        : intensity === 'fever'
          ? '#f97316'
          : '#38bdf8';

  return (
    <div
      className={`pet-keyboard-prop pet-kb-tier-${tier} pet-kb-${intensity}`}
      aria-hidden="true"
      style={{ width: Math.round(124 * scale), height: Math.round(52 * scale) }}
    >
      <svg viewBox="0 0 132 54" width="100%" height="100%" fill="none">
        <defs>
          <linearGradient id="petKbRgb" x1="16" y1="18" x2="104" y2="46" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#60a5fa" />
            <stop offset="33%" stopColor="#c084fc" />
            <stop offset="66%" stopColor="#f472b6" />
            <stop offset="100%" stopColor="#34d399" />
          </linearGradient>
          <linearGradient id="petKbGold" x1="16" y1="14" x2="108" y2="48" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#fde68a" />
            <stop offset="50%" stopColor="#f59e0b" />
            <stop offset="100%" stopColor="#fef08a" />
          </linearGradient>
        </defs>

        {tier >= 4 && (
          <ellipse cx="61" cy="33" rx="52" ry="18" fill="rgba(251, 191, 36, 0.22)" className="pet-kb-halo" />
        )}

        {tier >= 1 && (
          <rect
            x="8"
            y="34"
            width="116"
            height="15"
            rx="7.5"
            fill="rgba(15, 23, 42, 0.56)"
            stroke={tier >= 4 ? 'rgba(251, 191, 36, 0.5)' : tier >= 3 ? 'rgba(167, 139, 250, 0.45)' : 'rgba(148, 163, 184, 0.28)'}
            strokeWidth="1"
          />
        )}

        <ellipse cx="61" cy="45" rx="44" ry="5" fill="rgba(2, 6, 23, 0.35)" />

        {/* Mini mechanical keyboard body */}
        <rect
          x="19"
          y="17"
          width="84"
          height="28"
          rx="6.5"
          fill={tier >= 3 ? '#1e2436' : '#263042'}
          stroke={tier >= 4 ? 'url(#petKbGold)' : tier >= 3 ? 'url(#petKbRgb)' : '#64748b'}
          strokeWidth={tier >= 3 ? '1.8' : '1.2'}
        />
        <rect x="21" y="19" width="80" height="24" rx="4.5" fill="rgba(15, 23, 42, 0.58)" />

        {/* Row 1 keys */}
        {ROW1_KEYS.map((x, idx) => {
          const pressed = idx === activeR1;
          return (
            <rect
              key={`r1-${x}`}
              x={x}
              y={pressed ? 23.1 : 21.8}
              width="8"
              height="4.6"
              rx="1.4"
              fill={pressed ? keyAccent(idx) : tier >= 3 ? '#334155' : '#cbd5e1'}
              stroke={pressed ? '#ffffff' : 'rgba(15, 23, 42, 0.4)'}
              strokeWidth="0.6"
            />
          );
        })}

        {/* Row 2 keys */}
        {ROW2_KEYS.map((x, idx) => {
          const pressed = idx === activeR2;
          return (
            <rect
              key={`r2-${x}`}
              x={x}
              y={pressed ? 29.6 : 28.3}
              width="9"
              height="4.6"
              rx="1.4"
              fill={pressed ? keyAccent(idx + 3) : tier >= 3 ? '#3b4860' : '#e2e8f0'}
              stroke={pressed ? '#ffffff' : 'rgba(15, 23, 42, 0.4)'}
              strokeWidth="0.6"
            />
          );
        })}

        {/* Row 3 mods + spacebar */}
        <rect x="25" y="34.8" width="12" height="5" rx="1.5" fill={tier >= 3 ? '#334155' : '#94a3b8'} />
        <rect
          x="39"
          y={activeSpace ? 36.1 : 34.8}
          width="39"
          height="5"
          rx="1.8"
          fill={activeSpace ? keyAccent(5) : tier >= 4 ? '#fde68a' : '#f1f5f9'}
          stroke={activeSpace ? '#ffffff' : 'rgba(15, 23, 42, 0.35)'}
          strokeWidth="0.6"
        />
        <rect x="80" y="34.8" width="14" height="5" rx="1.5" fill={tier >= 3 ? '#334155' : '#94a3b8'} />

        {/* Cute tapping mini paws hovering over left/right keys */}
        <g transform={`translate(0, ${leftDown ? 2.4 : -1.2})`} className="pet-kb-paw">
          <ellipse cx="42" cy="18.5" rx="6.2" ry="4.1" fill="#f8fafc" stroke="#475569" strokeWidth="1.1" />
          <circle cx="39.5" cy="18.8" r="1" fill="#fda4af" />
          <circle cx="44.5" cy="18.8" r="1" fill="#fda4af" />
        </g>
        <g transform={`translate(0, ${leftDown ? -1.2 : 2.4})`} className="pet-kb-paw">
          <ellipse cx="78" cy="18.5" rx="6.2" ry="4.1" fill="#f8fafc" stroke="#475569" strokeWidth="1.1" />
          <circle cx="75.5" cy="18.8" r="1" fill="#fda4af" />
          <circle cx="80.5" cy="18.8" r="1" fill="#fda4af" />
        </g>

        {/* Tier 2+: Steaming mini coffee mug beside keyboard */}
        {tier >= 2 && (
          <g className="pet-kb-mug">
            <path d="M111 22 C110 19.5 112.5 18 111.5 15.5" stroke="#e2e8f0" strokeWidth="1.2" strokeLinecap="round" className="pet-kb-steam-1" />
            <path d="M116 21.5 C115 19 117.5 17.5 116.5 15" stroke="#cbd5e1" strokeWidth="1.1" strokeLinecap="round" className="pet-kb-steam-2" />
            <path d="M120 29 C124 29 124 35.5 120 35.5" stroke="#f8fafc" strokeWidth="1.8" fill="none" />
            <rect x="107" y="25.5" width="13.5" height="14.5" rx="3" fill="#fef3c7" stroke="#92400e" strokeWidth="1.1" />
            <ellipse cx="113.75" cy="27" rx="5.2" ry="1.6" fill="#78350f" />
          </g>
        )}

        {/* Tier 3+ or Fever: Spark particles */}
        {(tier >= 3 || intensity === 'fever') && (
          <g className="pet-kb-sparks">
            <path d="M16 12 L17.3 9 L18.6 12 L21.6 13.3 L18.6 14.6 L17.3 17.6 L16 14.6 L13 13.3 Z" fill={tier >= 4 ? '#fbbf24' : '#c084fc'} className="pet-kb-spark-1" />
            <path d="M98 9 L99 6.8 L100 9 L102.2 10 L100 11 L99 13.2 L98 11 L95.8 10 Z" fill={tier >= 4 ? '#fde047' : '#38bdf8'} className="pet-kb-spark-2" />
            <circle cx="61" cy="7.5" r="1.8" fill={intensity === 'fever' ? '#fb923c' : '#f472b6'} className="pet-kb-spark-3" />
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

  const [row8x11, durations8x11] =
    activity === 'quiet' && typingIntensity !== 'idle'
      ? ([
          7,
          typingIntensity === 'fever'
            ? [75, 75, 75, 75, 75, 110]
            : typingIntensity === 'steady'
              ? [110, 110, 110, 110, 110, 150]
              : [150, 150, 150, 150, 150, 200],
        ] as [number, number[]])
      : activity === 'quiet' && roaming === 'walking'
        ? ([1, [110, 110, 110, 110, 110, 110]] as [number, number[]])
        : activity === 'quiet' && roaming === 'peeking'
          ? rows.listening
          : activity === 'quiet' && roaming === 'musing'
            ? rows.speaking
            : rows[activity];
  const roamWrapClass = `pet-roam-wrap${facing === 'left' ? ' pet-facing-left' : ''}${typingIntensity !== 'idle' && activity === 'quiet' ? ` pet-typing-${typingIntensity}` : roaming === 'walking' ? ' pet-roam-walking' : roaming === 'peeking' ? ' pet-roam-peeking' : ''}`;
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
  const [reaction, setReaction] = useState<{ text: string; id: number } | null>(null);
  const [reactionAnim, setReactionAnim] = useState<PetActivity | null>(null);
  const [roamState, setRoamState] = useState<PetRoamState>({ phase: 'idle', facing: 'right', eventId: 0 });
  const [typingState, setTypingState] = useState<PetTypingState>(DEFAULT_TYPING_STATE);
  const openingRef = useRef(false);
  const retryNotice = useRef('');
  const recentReactions = useRef<string[]>([]);
  const celebratedMilestones = useRef<Set<number>>(new Set());
  const reactionTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const animTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clickTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastShakeAt = useRef(0);
  const lastCuriosityAt = useRef(0);
  const prevFocusState = useRef(state.focus.state);
  const personaRef = useRef(state.onboarding?.profile.persona_preset ?? 'buddy');
  personaRef.current = state.onboarding?.profile.persona_preset ?? 'buddy';

  const showTransientBubble = (text: string, durationMs = 3800, anim: PetActivity | null = 'speaking') => {
    recentReactions.current = [...recentReactions.current.slice(-3), text];
    setReaction({ text, id: Date.now() });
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
      if (!shouldSpeak || Date.now() - lastCuriosityAt.current < 16_000) return;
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
      if (!milestone || celebratedMilestones.current.has(milestone)) return;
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
  }, []);

  useEffect(() => () => {
    if (reactionTimer.current) clearTimeout(reactionTimer.current);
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
  const call = (action: 'chat' | 'manage' | 'drag-start' | 'drag-move' | 'drag-end') => {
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
  const effectiveRoam: PetRoamState['phase'] =
    !typingActive && roamEnabled && state.activity === 'quiet' && state.focus.state !== 'focusing' ? roamState.phase : 'idle';
  const effectiveTypingIntensity: PetTypingIntensity = typingActive ? typingState.intensity : 'idle';

  const previousHit = useRef(false);
  const hit = (interactive: boolean) => {
    if (previousHit.current === interactive) return;
    previousHit.current = interactive;
    void window.lobuddy?.petHitTest(interactive).catch(() => undefined);
  };

  const hasOfficialBubble = Boolean(delivery || state.activity === 'approval' || state.error || openError || state.notice);
  const isBriefingNotice = Boolean(hasOfficialBubble && !delivery && state.notice?.kind === 'briefing');
  const bubbleVisible = hasOfficialBubble || Boolean(reaction);
  const bubbleText = hasOfficialBubble
    ? openError || (state.error ? '服务断开了，点击看看。' : state.activity === 'approval' ? '有件事需要你确认。' : delivery?.text || state.notice?.text || '')
    : reaction?.text || '';
  const hasFooterControls = Boolean(hasOfficialBubble && !delivery && (isBriefingNotice || state.notice?.memory_id || state.notice?.topic_id));
  const isRichCard = hasOfficialBubble && (isBriefingNotice || hasFooterControls || bubbleText.length > 34 || Boolean(delivery));
  const displayActivity: PetActivity = state.activity === 'quiet' && reactionAnim ? reactionAnim : state.activity;

  return (
    <div
      className="pet-surface"
      onPointerMove={event => {
        if (!drag.current) hit(!!(event.target as Element).closest('[data-pet-hit]'));
      }}
    >
      <div className="pet-bubble-space">
        {bubbleVisible && (
          <div
            data-pet-hit
            className={
              isRichCard
                ? `pet-bubble pet-bubble-card${isBriefingNotice ? ' pet-bubble-briefing' : ''}`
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
                </span>
              </div>
            )}
            <button
              className="bubble-content"
              disabled={opening}
              onClick={() => {
                if (!hasOfficialBubble) {
                  setReaction(null);
                  call('chat');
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
                {isBriefingNotice ? (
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
          aria-label="单击打开快速聊天，双击轻戳互动，拖动可移动桌宠"
          onPointerDown={event => {
            if (event.button !== 0) return;
            event.currentTarget.setPointerCapture(event.pointerId);
            drag.current = { x: event.screenX, y: event.screenY, lastX: event.screenX, lastY: event.screenY, dist: 0, moved: false };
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
          onPointerUp={() => {
            const moved = drag.current?.moved;
            const dist = drag.current?.dist ?? 0;
            drag.current = null;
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
                call('chat');
              }, 220);
            }
          }}
          onPointerCancel={() => { drag.current = null; call('drag-end'); }}
          onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') call('chat'); }}
        >
          <PetSprite
            preferences={state.preferences}
            activity={displayActivity}
            roaming={effectiveRoam}
            facing={roamState.facing}
            typingIntensity={effectiveTypingIntensity}
          />
          <PetDeskKeyboard
            active={typingActive}
            intensity={effectiveTypingIntensity}
            tier={typingState.tier}
            pulseId={typingState.pulseId}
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
  const background = state.tasks.filter((task: TurnState) => task.lane === 'background' && ['queued', 'running'].includes(task.status));

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.isComposing && state.approvals.length === 0) {
        void window.lobuddy?.windowAction('hide').catch(() => undefined);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [state.approvals.length]);

  return (
    <div className="quick-chat">
      <header>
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
          <button type="button" aria-label="展开管理窗口" onClick={() => { void window.lobuddy?.windowAction('manage'); }}>
            <Icon name="expand" size={16} />
          </button>
          <button type="button" aria-label="关闭快速聊天" onClick={() => { void window.lobuddy?.windowAction('hide'); }}>
            <Icon name="close" size={16} />
          </button>
        </div>
      </header>
      {state.error && <div className="error" role="alert">{state.error}</div>}
      {tab === 'briefing' ? (
        <QuickBriefing focus={companion.focus} />
      ) : (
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
          <VoiceControls session={state.selected} create={state.create} />
          <Composer
            compact
            key={state.selected}
            disabled={!state.connected}
            onSend={state.send}
            projectSlot={<ProjectSelector inline compact sessionId={state.selected} connected={state.connected} />}
          />
        </>
      )}
      <ApprovalDialog approval={state.approvals[0]} onResolve={state.approve} />
    </div>
  );
}
