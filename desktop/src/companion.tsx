import { PetBody, PET_ACTIVITY_LABELS, type PetActivity } from './components/PetBody';
import { useEffect, useRef, useState } from 'react';
import type { ActivityReview, BriefingCard, CompanionNotice, CompanionPreferences, DelegationView, NotificationView, OnboardingView, ResultsByMethod, TurnState } from '../../shared/desktop-protocol';
import type { DailyReportEntry, Focus, PetDockEdge, PetRoamState, PetTypingIntensity, PetTypingState, PetTypingTier } from '../../shared/desktop-api';
import { errorText, request } from './api';
import { ApprovalDialog } from './components/ApprovalDialog';
import { Composer, composerDraftKey } from './components/Composer';
import { Conversation } from './components/Conversation';
import { Icon } from './components/Icon';
import { ProjectSelector } from './components/ProjectsPanel';
import { VoiceControls } from './components/VoiceControls';
import {
  applyThemeTokens,
  readPetAtlasConfig,
  readUiThemePrefs,
  subscribeUiPrefs,
  writeUiThemePrefs,
} from './theme';
import { isLateNight, pickAppCuriosityLine, pickReaction, type ReactionKind } from './petReactions';
import { useDesktop } from './useDesktop';
import { usePetPresence } from './usePetPresence';
import { useEngagement } from './useEngagement';
import { useNotificationBubble } from './useNotificationBubble';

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

export function PetSurface() {
  const state = useCompanion();
  const presence = usePetPresence();
  const [paused,setPaused]=useState(true);
  useEffect(()=>window.lobuddy?.onPetStage?.(cue=>setPaused(cue.paused)),[]);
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
  const [pat,setPat]=useState(0);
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
    if (kind==='poke' || kind==='late_night') setPat(value=>value+1);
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
      // Walking and musing have their own gestures. Keep words for a real visit.
      if (paused || quietWork || next.phase !== 'peeking' || !next.targetApp ||
          (lastCuriosityAt.current && Date.now()-lastCuriosityAt.current < 300_000)) return;
      lastCuriosityAt.current = Date.now();
      const targetApp = next.targetApp;
      const recent = recentReactions.current.slice(-4);
      void request('companion.chatter', {
        kind: 'app_peek', app_name: targetApp,
        recent_lines: recent,
      })
        .then(res => {
          if (alive && res?.text) showTransientBubble(res.text, 4800, null);
        })
        .catch(() => {
          if (!alive) return;
          const fallback = pickAppCuriosityLine(targetApp, personaRef.current, recentReactions.current);
          showTransientBubble(fallback, 4400, null);
        });
    });
    return () => { alive = false; stop?.(); };
  }, [quietWork,paused]);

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

  const sleepy=presence?.mood==='sleepy';
  const autonomous=state.ready && !paused && !bubbleVisible && !isEdgePeeking && !isDragging && !hovered &&
    !quietWork && !typingActive && !sleepy && state.focus.state!=='focusing' && displayActivity==='quiet' &&
    (effectiveRoam==='idle' || effectiveRoam==='musing');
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
          <PetBody preferences={state.preferences} activity={displayActivity}
            roaming={effectiveRoam} facing={effectiveFacing} dragging={isDragging} peek={isEdgePeeking}
            sleepy={sleepy} pat={pat} autonomous={autonomous}
            focus={quietWork || state.focus.state==='focusing'}
            keyboard={{ ...typingState, active:typingActive, intensity:effectiveTypingIntensity }} />
          {sleepy && !typingActive && <span className="pet-sleep-mark" aria-hidden="true">zZ</span>}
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
