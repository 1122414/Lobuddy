import { AppWindow, Keyboard, Move, PanelRight, Pause, Timer } from 'lucide-react';
import { isDailyReportSeen, markDailyReportSeen, onReportRead } from './reportBookmark';
import { VisitSeats, useVisitEffects } from './components/VisitSeats';
import { PetBody, PET_ACTIVITY_LABELS, type PetActivity } from './components/PetBody';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { CompanionNotice, CompanionPreferences, OnboardingView } from '../../shared/desktop-protocol';
import type { DailyReportEntry, Focus, PetDockState, PetRoamState, PetTypingIntensity, PetTypingState, PetTypingTier, PetStageCue } from '../../shared/desktop-api';
import { errorText, request } from './api';
import { composerDraftKey } from './components/Composer';
import { Icon } from './components/Icon';
import {
  applyThemeTokens,
  readPetAtlasConfig,
  readUiThemePrefs,
  subscribeUiPrefs,
  writeUiThemePrefs,
} from './theme';
import { pickAppCuriosityLine, pickReaction, type ReactionKind } from './petReactions';
import { usePetPresence } from './usePetPresence';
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
    const unsub = subscribeUiPrefs(() => applyThemeTokens());
    // Auto spacetime: re-resolve once a minute so hour-boundary switches apply without reload.
    const timer = window.setInterval(() => {
      if (readUiThemePrefs().skadiMode === 'auto') applyThemeTokens();
    }, 60_000);
    return () => {
      unsub();
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    let alive = true, loading = false;
    let lastServerBg: number | null = null;
    const opened=performance.now();
    const petSurface = document.documentElement.dataset.surface === 'pet';

    const refresh = async () => {
      if (loading || document.hidden) return;
      loading = true;
      try {
        const [config, uiTheme, pet, tasks, approvals, timer, invitation, voice, profileView] = await Promise.all([
          request('companion.get', {}),
          request('config.ui.get', {}).catch(() => null),
          request('pet.get', {}),
          petSurface ? request('task.list', {}) : [],
          petSurface ? request('approval.list', {}) : [],
          request('focus.get', {}),
          petSurface ? request('companionship.poll', {}) : Promise.resolve(null),
          petSurface ? request('voice.get', {}) : null,
          request('profile.onboarding.get', {}).catch(() => null),
        ]);
        if (!alive) return;
        if (profileView) setOnboarding(profileView);
        if (uiTheme) {
          const current = readUiThemePrefs();
          const serverBg = typeof uiTheme.bg_opacity === 'number' ? uiTheme.bg_opacity : current.skadiBgOpacity;
          const serverBgChanged = lastServerBg === null || Math.abs(lastServerBg - serverBg) > 0.001;
          lastServerBg = serverBg;
          const nextBgOpacity = serverBgChanged ? serverBg : current.skadiBgOpacity;
          if (
            current.atmosphereId !== uiTheme.atmosphere_id
            || Math.abs(current.intensity - uiTheme.intensity) > 0.001
            || Math.abs(current.skadiBgOpacity - nextBgOpacity) > 0.001
          ) {
            const synced = writeUiThemePrefs({
              atmosphereId: uiTheme.atmosphere_id,
              intensity: uiTheme.intensity,
              skadiBgOpacity: nextBgOpacity,
            });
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
            : voice?.voice_id && voice.state === 'speaking'
              ? 'speaking'
              : voice?.voice_id && voice.state === 'listening'
                ? 'listening'
                : tasks.some(task => task.status === 'running' && task.lane === 'foreground')
                  ? 'thinking'
                  : tasks.some(task => ['running', 'queued'].includes(task.status))
                    ? 'executing'
                    : 'quiet',
        );
        setNotice(invitation);
      } catch (failure) {
        if (alive && performance.now()-opened>=1800) {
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
    document.addEventListener('visibilitychange', refresh);
    const timer = setInterval(() => { void refresh(); }, 1000);
    return () => { alive = false; clearInterval(timer); stopEvents?.(); document.removeEventListener('visibilitychange', refresh); };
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
  const [{paused,concealed,character,listening,night,keepsakes,visit},setStage]=useState<PetStageCue>({paused:true,character:null});
  useEffect(()=>window.lobuddy?.onPetStage?.(setStage),[]);
  const reserved=character?.manner==='quiet';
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
  const [reaction, setReaction] = useState<{ text: string; id: number } | null>(null);
  const [pendingDailyReport, setPendingDailyReport] = useState<DailyReportEntry | null>(null);
  const [restMessage, setRestMessage] = useState<{ createdAt: string; text: string } | null>(null);
  const [pat,setPat]=useState(0);
  const [reactionAnim, setReactionAnim] = useState<PetActivity | null>(null);
  const [roamState, setRoamState] = useState<PetRoamState>({ phase: 'idle', facing: 'right', eventId: 0 });
  const [{edge:dockEdge,perched}, setDock] = useState<PetDockState>({edge:null});
  const [isDragging, setIsDragging] = useState(false);
  const [typingState, setTypingState] = useState<PetTypingState>(DEFAULT_TYPING_STATE);
  const openingRef = useRef(false);
  const retryNotice = useRef('');
  const recentReactions = useRef<string[]>([]);
  const celebratedMilestones = useRef<Set<number>>(new Set());
  const reactionTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [snoozedDay,setSnoozedDay]=useState('');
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
  ) => {
    recentReactions.current = [...recentReactions.current.slice(-3), text];
    setReaction({ text, id: Date.now() });
    if (anim) setReactionAnim(anim);
    if (reactionTimer.current) clearTimeout(reactionTimer.current);
    if (animTimer.current) clearTimeout(animTimer.current);
    if (anim) animTimer.current = setTimeout(() => { setReactionAnim(null); animTimer.current = null; }, 1500);
    reactionTimer.current = setTimeout(() => { setReaction(null); reactionTimer.current = null; }, durationMs);
  };

  const triggerReaction = (kind: ReactionKind) => {
    if (kind==='shake' && reserved) return;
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
      if (paused || quietWork || reserved || next.phase !== 'peeking' || !next.targetApp ||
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
  }, [quietWork,paused,reserved]);

  useEffect(() => {
    let alive = true;
    let delivered=false;
    void window.lobuddy?.petDockStatus?.()
      .then(initial => { if (alive && !delivered && initial) setDock(initial); })
      .catch(() => undefined);
    const stop = window.lobuddy?.onPetDock?.(next => {
      delivered=true;
      if (alive) setDock(next);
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

  useEffect(()=>onReportRead(()=>{
    setPendingDailyReport(entry=>entry && isDailyReportSeen(entry.day)?null:entry);
  }),[]);

  useEffect(() => {
    const stop = window.lobuddy?.onDailyReportReady(entry => {
      if (entry.autoGenerated && !isDailyReportSeen(entry.day)) setPendingDailyReport(entry);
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
      if (delivery && state.activity !== 'approval') {
        await window.lobuddy?.openRoom({ page: 'notifications' });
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
      await window.lobuddy?.windowAction('reader');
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

  const mode=state.preferences.dock_mode ?? 'free';
  const nextMode=mode==='free' ? 'edge' : mode==='edge' ? 'window_top' : 'free';
  const dockLabel={free:'切换到自由停靠',edge:'切换到贴屏幕边缘',window_top:'切换到窗口顶栏'}[nextMode];
  const quickPreference = async (patch:CompanionPreferences) => {
    try {
      const current=await request('companion.get',{});
      await request('companion.save',{...current,...patch});
    } catch {
      call('manage');
    }
  };

  const roamEnabled = state.preferences.roam_enabled ?? true;
  const typingEnabled = state.preferences.typing_companion_enabled ?? true;
  const typingActive = typingEnabled && typingState.enabled && typingState.isTyping && state.activity === 'quiet';
  const effects=useVisitEffects(visit);
  const layout=visit?.layout;
  const scale=layout?.scale ?? state.preferences.scale ?? 1;
  const shift=layout?'calc('+layout.direction*layout.soloWidth/2+'px - '+layout.direction*50+'vw)':undefined;
  const isEdgePeeking = !visit && dockEdge !== null && !typingActive;
  const effectiveRoam: PetRoamState['phase'] =
    !visit && !isEdgePeeking && !perched && !isDragging && !typingActive && roamEnabled && state.activity === 'quiet' && state.focus.state !== 'focusing' ? roamState.phase : 'idle';
  const effectiveFacing: 'left' | 'right' =
    isEdgePeeking ? (dockEdge === 'right' ? 'left' : 'right') : roamState.facing;
  const effectiveTypingIntensity: PetTypingIntensity = typingActive ? typingState.intensity : 'idle';

  const previousHit = useRef(false);
  useEffect(()=>{
    previousHit.current=false;
    setHovered(false);
  },[concealed,visit?.members.length ?? 0]);
  const hit = (interactive: boolean) => {
    if (previousHit.current === interactive) return;
    previousHit.current = interactive;
    void window.lobuddy?.petHitTest(interactive).catch(() => undefined);
  };

  const hasOfficialBubble = Boolean(delivery || state.activity === 'approval' || state.error || openError || state.notice);
  const isBriefingNotice = Boolean(hasOfficialBubble && !delivery && state.notice?.kind === 'briefing');
  const availableForOffers = state.ready && !concealed && !hasOfficialBubble;
  useEffect(() => {
    void window.lobuddy?.petPresenceAvailability?.(availableForOffers).catch(() => undefined);
  }, [availableForOffers]);
  const offer = !hasOfficialBubble && !isDragging && !typingState.isTyping &&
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
  const bubbleVisible = hasOfficialBubble || Boolean(offer || (!quietWork && reaction));
  const bubbleText = hasOfficialBubble
    ? openError || (state.error ? '服务断开了，点击看看。' : state.activity === 'approval' ? '有件事需要你确认。' : delivery?.text || state.notice?.text || '')
    : offer?.kind === 'long_focus_care' && restMessage?.createdAt === offer.createdAt
        ? restMessage.text
        : offer?.text || reaction?.text || '';
  const hasFooterControls = Boolean(
    offer || (hasOfficialBubble && !delivery && (isBriefingNotice || state.notice?.memory_id || state.notice?.topic_id)),
  );
  const isRichCard = !!offer || (hasOfficialBubble && (isBriefingNotice || hasFooterControls || bubbleText.length > 34 || Boolean(delivery)));
  const displayActivity: PetActivity = state.activity === 'quiet' && reactionAnim ? reactionAnim : state.activity;

  const sleepy=presence?.mood==='sleepy';
  const music=!!listening && !paused && !quietWork && !typingState.isTyping && !isDragging &&
    displayActivity==='quiet' && state.focus.state!=='focusing' && !sleepy;
  const autonomous=!visit && state.ready && !paused && !perched && !music && !night && !bubbleVisible && !isEdgePeeking && !isDragging && !hovered &&
    !quietWork && !typingActive && !sleepy && state.focus.state!=='focusing' && displayActivity==='quiet' &&
    (effectiveRoam==='idle' || effectiveRoam==='musing');
  useEffect(()=>{
    if (!snoozedDay) return;
    const timer=setTimeout(()=>setSnoozedDay(''),2*3600*1000);
    return ()=>clearTimeout(timer);
  },[snoozedDay]);
  const letter=pendingDailyReport?.day!==snoozedDay && !paused && !bubbleVisible && !quietWork && !typingActive && !isDragging && !isEdgePeeking &&
    state.ready && state.focus.state!=='focusing' && displayActivity==='quiet' && effectiveRoam==='idle'
    ? pendingDailyReport : null;
  const openPage=(target:'appearance'|'daily-report',entry?:DailyReportEntry)=>{
    void window.lobuddy?.openRoom(target === 'daily-report' ? { page: target, day: entry?.day } : { page: target });
  };

  return (
    <div
      className="pet-surface"
      data-circadian={presence?.circadian}
      data-mood={presence?.mood}
      data-rhythm={presence?.rhythm}
      data-presence-idle={!!presence?.config.proactiveCareEnabled && !typingActive && !isEdgePeeking && !isDragging && displayActivity === 'quiet' && effectiveRoam === 'idle'}
      data-visiting={!!visit || undefined}
      style={{'--pet-height':156*scale+'px','--owner-shift':shift} as CSSProperties}
      data-perched={!!perched}
      data-concealed={concealed}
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
            <button
              className="bubble-content"
              disabled={opening}
              onClick={() => {
                if (offer) { void openOffer(); return; }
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
                {offer ? (
                  <>
                    <button type="button" className="bubble-primary-action" disabled={opening} onClick={() => void openOffer()}>{offer.actionLabel}</button>
                    {offer.kind === 'long_focus_care' && <button type="button" onClick={() => {
                      void window.lobuddy?.petPresenceDismissOffer(offer.id).then(() =>
                        showTransientBubble('歇 5 分钟，喝口水、看看远处吧。', 4500)).catch(() => undefined);
                    }}>歇 5 分钟</button>}
                    <button type="button" aria-label="关闭陪伴提醒" onClick={() => void window.lobuddy?.petPresenceDismissOffer(offer.id).catch(() => undefined)}>×</button>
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
          aria-label="单击打开指令胶囊，双击轻戳互动，拖动可移动桌宠，右键打开菜单"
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
            call('drag-start');
          }}
          onPointerMove={event => {
            if (drag.current) {
              drag.current.dist += Math.hypot(event.screenX - drag.current.lastX, event.screenY - drag.current.lastY);
              drag.current.lastX = event.screenX;
              drag.current.lastY = event.screenY;
              if (!drag.current.moved && Math.hypot(event.screenX - drag.current.x, event.screenY - drag.current.y) > 4) {
                drag.current.moved = true;
                setIsDragging(true);
              }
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
              setPat(value=>value+1);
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
          {(state.ready || state.error) && <PetBody preferences={visit?{...state.preferences,scale}:state.preferences}
            visit={visit} effects={effects} activity={displayActivity}
            roaming={effectiveRoam} facing={effectiveFacing} dragging={isDragging && !isEdgePeeking} peek={isEdgePeeking}
            perched={!!perched && !isDragging} listening={music} night={night} keepsakes={keepsakes}
            sleepy={sleepy} pat={pat} autonomous={autonomous} character={character}
            focus={quietWork || state.focus.state==='focusing'}
            keyboard={{ ...typingState, active:typingActive, intensity:effectiveTypingIntensity }} />}
          {sleepy && !typingActive && !isEdgePeeking && <span className="pet-sleep-mark" aria-hidden="true">zZ</span>}
        </button>

        {visit && <VisitSeats visit={visit} effects={effects}/>}
        {letter && <div className="pet-post" data-pet-hit>
          <button type="button" title={letter.day+' · 看日报'} aria-label="看日报" className="post-boat"
            onClick={()=>openPage('daily-report',letter)}>
            <span className="toy boat" aria-hidden="true"/>
          </button>
          <div className="post-actions">
            <button type="button" title="两小时后再看" aria-label="稍后" onClick={()=>setSnoozedDay(letter.day)}>
              <Icon name="clock" size={14}/>
            </button>
            <button type="button" title="知道了" aria-label="知道了" onClick={()=>{
              markDailyReportSeen(letter.day);setPendingDailyReport(null);
            }}><Icon name="close" size={14}/></button>
          </div>
        </div>}

        {hovered && !drag.current && (
          <div className="pet-quick-strip" data-pet-hit aria-label="桌宠快捷操作">
            <button type="button" title="摸摸" aria-label="摸摸" onClick={()=>setPat(value=>value+1)}>
              <span className="toy paw" aria-hidden="true"/>
            </button>
            <button type="button" aria-pressed={state.focus.state==='focusing'}
              title={state.focus.state==='focusing'?'暂停专注':state.focus.state==='paused'?'继续专注':'开始专注'}
              aria-label={state.focus.state==='focusing'?'暂停专注':state.focus.state==='paused'?'继续专注':'开始专注'}
              onClick={()=>void toggleFocus()}>
              {state.focus.state==='focusing'?<Pause size={15}/>:<span className="toy moon" aria-hidden="true"/>}
            </button>
            <button type="button" title="指令与语音 · ⌘⌥Space" aria-label="指令与语音" onClick={()=>call('chat')}>
              <span className="toy sign" aria-hidden="true"/>
            </button>
            <button type="button" title="手记" aria-label="打开手记" onClick={()=>openPage('daily-report',pendingDailyReport ?? undefined)}>
              <span className="toy book" aria-hidden="true"/>
            </button>
            <button type="button" title="桌宠与感官" aria-label="桌宠与感官" onClick={()=>openPage('appearance')}>
              <span className="toy paint" aria-hidden="true"/>
            </button>
            <button type="button" className={roamEnabled?'active':undefined} aria-pressed={roamEnabled}
              title={roamEnabled?'关闭桌面闲逛':'开启桌面闲逛'} aria-label={roamEnabled?'关闭桌面闲逛':'开启桌面闲逛'}
              onClick={()=>void quickPreference({roam_enabled:!roamEnabled})}><Icon name="steps" size={15}/></button>
            <button type="button" title={dockLabel} aria-label={dockLabel} onClick={()=>void quickPreference({dock_mode:nextMode})}>
              {nextMode==='window_top'?<AppWindow size={15}/>:nextMode==='edge'?<PanelRight size={15}/>:<Move size={15}/>}
            </button>
            <button type="button" title="打开小屋 · 今日手账" aria-label="打开小屋" onClick={()=>call('manage')}>
              <Icon name="expand" size={14}/>
            </button>
          </div>
        )}
      </div>

      <span className={`pet-label${typingActive ? ` pet-label-typing pet-label-tier-${typingState.tier}` : ''}`}
        data-hidden={!typingActive && state.focus.state!=='focusing' && displayActivity==='quiet'}
        title={typingActive ? TYPING_TIER_LABELS[typingState.tier] : PET_ACTIVITY_LABELS[state.activity]}>
        {state.focus.state==='focusing' ?
          <><Timer size={12}/>{String(Math.floor(state.focus.seconds_remaining/60)).padStart(2,'0')}:{String(state.focus.seconds_remaining%60).padStart(2,'0')}</> :
          typingActive ? <><Keyboard size={13}/>{typingState.todayCount.toLocaleString('zh-CN')}</> :
          PET_ACTIVITY_LABELS[displayActivity]}
      </span>
    </div>
  );
}
