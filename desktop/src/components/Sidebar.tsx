import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { BookOpen, Layers3, MonitorDot, PawPrint } from 'lucide-react';
import type { CompanionPreferences, UsageToday } from '../../../shared/desktop-protocol';
import tideThumb from '../assets/skadi-theme/tide.webp';
import crimsonThumb from '../assets/skadi-theme/crimson.webp';
import abyssThumb from '../assets/skadi-theme/abyss.webp';
import { request } from '../api';
import {
  applyThemeTokens,
  readUiThemePrefs,
  resolveSkadiSpacetime,
  SKADI_SPACETIMES,
  subscribeUiPrefs,
  writeUiThemePrefs,
  type SkadiSpacetime,
} from '../theme';
import { CompanionAvatar } from './CompanionAvatar';
import { Icon } from './Icon';
import type { RoomTarget } from '../../../shared/desktop-api';

export type Page = RoomTarget['page'] | 'projects' | 'skills' | 'focus' | 'companionship' | 'tasks';
export type SpaceId = 'briefing' | 'profile' | 'companion' | 'visit' | 'settings';

export function pageToSpace(page: Page): SpaceId {
  if (page === 'daily-report' || page === 'notifications' || page === 'tasks') return 'briefing';
  if (page === 'memory' || page === 'projects' || page === 'skills') return 'profile';
  if (page === 'appearance' || page === 'focus' || page === 'companionship') return 'companion';
  return page === 'visit' ? 'visit' : 'settings';
}

const primarySpaces = [
  { id: 'briefing', defaultPage: 'daily-report', label: '今日手账', icon: BookOpen },
  { id: 'profile', defaultPage: 'memory', label: '陪伴记忆', icon: Layers3 },
  { id: 'companion', defaultPage: 'appearance', label: '桌宠与感官', icon: PawPrint },
  { id: 'visit', defaultPage: 'visit', label: '桌面联机', icon: MonitorDot },
] as const;

const SKADI_THUMBS: Record<SkadiSpacetime, string> = {
  tide: tideThumb,
  crimson: crimsonThumb,
  abyss: abyssThumb,
};

function pad2(n: number) {
  return String(n).padStart(2, '0');
}

function clockLabel() {
  const d = new Date();
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

export function Sidebar({ page, connected, companionName, companionPreferences, onPage }: {
  page: Page;
  connected: boolean;
  companionName: string;
  companionPreferences: CompanionPreferences;
  onPage: (page: Page) => void;
}) {
  const [uiPrefs, setUiPrefs] = useState(() => readUiThemePrefs());
  const [todayUsage, setTodayUsage] = useState<UsageToday | null>(null);
  const [themeOpen, setThemeOpen] = useState(false);
  const [clock, setClock] = useState(clockLabel);
  const themeBtnRef = useRef<HTMLButtonElement>(null);
  const themePopRef = useRef<HTMLDivElement>(null);
  const [popPos, setPopPos] = useState<{ left: number; bottom: number } | null>(null);

  const spacetime = resolveSkadiSpacetime(uiPrefs);
  const skadiMeta = spacetime ? SKADI_SPACETIMES[spacetime] : null;
  const space = pageToSpace(page);
  const autoOn = uiPrefs.skadiMode === 'auto';

  useEffect(() => {
    const sync = () => setUiPrefs(readUiThemePrefs());
    return subscribeUiPrefs(sync);
  }, []);

  useEffect(() => {
    const tick = () => setClock(clockLabel());
    tick();
    const id = window.setInterval(tick, 30_000);
    return () => window.clearInterval(id);
  }, []);

  useLayoutEffect(() => {
    if (!themeOpen || !themeBtnRef.current) {
      setPopPos(null);
      return;
    }
    const place = () => {
      const r = themeBtnRef.current!.getBoundingClientRect();
      setPopPos({
        left: Math.max(12, Math.min(r.left, window.innerWidth - 292)),
        bottom: window.innerHeight - r.top + 8,
      });
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [themeOpen]);

  useEffect(() => {
    if (!themeOpen) return;
    const close = (event: MouseEvent) => {
      const target = event.target as Node;
      if (themePopRef.current?.contains(target) || themeBtnRef.current?.contains(target)) return;
      setThemeOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setThemeOpen(false);
    };
    window.addEventListener('mousedown', close);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', close);
      window.removeEventListener('keydown', onKey);
    };
  }, [themeOpen]);

  const setSkadiMode = (mode: typeof uiPrefs.skadiMode) => {
    const next = writeUiThemePrefs({ skadiMode: mode });
    setUiPrefs(next);
    applyThemeTokens(next);
  };

  const setSkadiAlpha = (alpha: number) => {
    const next = writeUiThemePrefs({ skadiAlpha: alpha });
    setUiPrefs(next);
    applyThemeTokens(next);
  };

  const bgSyncTimerRef = useRef<number | null>(null);
  useEffect(() => () => {
    if (bgSyncTimerRef.current !== null) window.clearTimeout(bgSyncTimerRef.current);
  }, []);

  const setSkadiBgOpacity = (bgOpacity: number) => {
    const next = writeUiThemePrefs({ skadiBgOpacity: bgOpacity });
    setUiPrefs(next);
    applyThemeTokens(next);
    if (bgSyncTimerRef.current !== null) window.clearTimeout(bgSyncTimerRef.current);
    bgSyncTimerRef.current = window.setTimeout(() => {
      bgSyncTimerRef.current = null;
      void request('config.ui.set', { bg_opacity: next.skadiBgOpacity }).catch(() => undefined);
    }, 180);
  };

  useEffect(() => {
    let alive = true;
    const loadUsage = () => {
      if (!connected) return;
      void request('usage.today', {})
        .then(value => { if (alive) setTodayUsage(value); })
        .catch(() => undefined);
    };
    loadUsage();
    const stop = window.lobuddy?.subscribe(event => {
      if (event.kind === 'turn.completed' || event.kind === 'progress.changed' || event.kind === 'config.changed') {
        loadUsage();
      }
    });
    const timer = setInterval(loadUsage, 60_000);
    return () => {
      alive = false;
      stop?.();
      clearInterval(timer);
    };
  }, [connected]);

  return (
    <aside className="sidebar">
      <div className="sidebar-brand-row">
        <div className="brand">
          <CompanionAvatar preferences={companionPreferences} name={companionName} size="sm" className="brand-avatar" />
          <div className="brand-name">
            <span>{companionName}</span>
            <small title={skadiMeta?.name || '经典纯色'}>{skadiMeta?.name || '经典外观'}</small>
          </div>
        </div>
        <div className="sidebar-tools">
          <button
            type="button"
            className="icon-btn"
            aria-label="唤起指令胶囊"
            title="指令与语音 · ⌘⌥Space"
            onClick={() => { void window.lobuddy?.windowAction('chat'); }}
          >
            <Icon name="quick" size={15} />
          </button>
        </div>
      </div>

      <nav className="primary-nav" aria-label="主导航">
        {primarySpaces.map(item => (
          <button
            type="button"
            key={item.id}
            title={item.label}
            aria-label={item.label}
            aria-current={space===item.id?'page':undefined}
            className={space === item.id ? 'selected' : ''}
            onClick={() => onPage(item.defaultPage)}
          >
            <item.icon size={18} />
            <span className="nav-label">{item.label}</span>
          </button>
        ))}
      </nav>

      <div className="sidebar-footer">
        <button
          ref={themeBtnRef}
          type="button"
          className="skadi-theme-btn"
          aria-expanded={themeOpen}
          aria-haspopup="dialog"
          onClick={() => setThemeOpen(open => !open)}
        >
          <span className="skadi-dots" aria-hidden="true">
            <i className="dot-sw tide" />
            <i className="dot-sw crimson" />
            <i className="dot-sw abyss" />
          </span>
          <span className="skadi-theme-copy">
            <strong>{skadiMeta?.name || '经典纯色'}</strong>
            <small>{(autoOn ? '自动' : '锁定') + ' · ' + clock}</small>
          </span>
        </button>

        {themeOpen && popPos && (
          <div
            ref={themePopRef}
            className="skadi-theme-pop"
            role="dialog"
            aria-label="时空与通透度"
            style={{ left: popPos.left, bottom: popPos.bottom }}
          >
            <div className="skadi-auto-row">
              <span>随时间自动切换</span>
              <button
                type="button"
                className="skadi-switch"
                role="switch"
                aria-checked={autoOn}
                aria-label="随时间自动切换"
                onClick={() => setSkadiMode(autoOn ? (spacetime || 'tide') : 'auto')}
              >
                <i />
              </button>
            </div>
            <div className="skadi-theme-grid" role="group" aria-label="选择时空">
              {(['tide', 'crimson', 'abyss'] as const).map(id => (
                <button
                  key={id}
                  type="button"
                  className="skadi-theme-item"
                  aria-pressed={spacetime === id && !autoOn}
                  onClick={() => setSkadiMode(id)}
                >
                  <img src={SKADI_THUMBS[id]} alt="" />
                  <span>
                    <strong>{SKADI_SPACETIMES[id].name}</strong>
                    <small>{SKADI_SPACETIMES[id].hours}</small>
                  </span>
                </button>
              ))}
            </div>
            <p className="skadi-clock-line">
              本机 {clock} · {SKADI_SPACETIMES[resolveSkadiSpacetime({ ...uiPrefs, skadiMode: 'auto' }) || 'tide'].shortHint}
            </p>
            <div className="skadi-alpha-row">
              <div className="skadi-alpha-head">
                <span>背景透明度</span>
                <strong>{Math.round(uiPrefs.skadiBgOpacity * 100)}%</strong>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={uiPrefs.skadiBgOpacity}
                aria-label="背景透明度"
                onChange={e => setSkadiBgOpacity(Number(e.target.value))}
              />
              <div className="skadi-alpha-marks">
                <button type="button" onClick={() => setSkadiBgOpacity(0)}>隐藏</button>
                <button type="button" onClick={() => setSkadiBgOpacity(0.42)}>柔和</button>
                <button type="button" onClick={() => setSkadiBgOpacity(0.72)}>均衡</button>
                <button type="button" onClick={() => setSkadiBgOpacity(1)}>原画</button>
              </div>
            </div>
            <div className="skadi-alpha-row">
              <div className="skadi-alpha-head">
                <span>界面通透度</span>
                <strong>{Math.round(uiPrefs.skadiAlpha * 100)}%</strong>
              </div>
              <input
                type="range"
                min={0.35}
                max={0.95}
                step={0.01}
                value={uiPrefs.skadiAlpha}
                aria-label="界面通透度"
                onChange={e => setSkadiAlpha(Number(e.target.value))}
              />
              <div className="skadi-alpha-marks">
                <button type="button" onClick={() => setSkadiAlpha(0.45)}>通透</button>
                <button type="button" onClick={() => setSkadiAlpha(0.62)}>均衡</button>
                <button type="button" onClick={() => setSkadiAlpha(0.82)}>专注</button>
              </div>
            </div>
          </div>
        )}

        <div className="sidebar-foot-row">
          <button
            type="button"
            className={`footer-nav-btn ${space === 'settings' ? 'selected' : ''}`}
            onClick={() => onPage('settings')}
          >
            <Icon name="settings" size={17} />
            <span>设置</span>
          </button>
          <button
            type="button"
            className="sidebar-usage-inline"
            onClick={() => onPage('models')}
            title={todayUsage
              ? `今日模型：${todayUsage.model || '未配置'}\n总计：${todayUsage.total_tokens.toLocaleString()} tokens（${todayUsage.calls} 次）\n未命中输入：${todayUsage.uncached_input_tokens.toLocaleString()} | 缓存命中：${todayUsage.cached_tokens.toLocaleString()}（${Math.round(todayUsage.cache_hit_rate * 100)}%）| 输出：${todayUsage.output_tokens.toLocaleString()}${todayUsage.active_rule_label ? `\n当前时段：${todayUsage.active_rule_label}` : ''}${todayUsage.offpeak_savings_cny && todayUsage.offpeak_savings_cny > 0 ? `\n今日闲时/折扣已省：¥${todayUsage.offpeak_savings_cny.toFixed(4)}` : ''}\n点击前往设置自定义或让 Lobuddy 填写单价`
              : '点击查看今日 Token 消耗与模型人民币定价'}
          >
            <span className="quiet-label">今日</span>
            <strong className={todayUsage?.cost_cny === 0 ? 'quiet-label' : 'sidebar-usage-cost'}>
              {!todayUsage
                ? '—'
                : todayUsage.cost_cny === null
                  ? '未定价'
                  : todayUsage.cost_cny === 0
                    ? '¥0.00'
                    : todayUsage.cost_cny < 0.01
                      ? `¥${todayUsage.cost_cny.toFixed(4)}`
                      : todayUsage.cost_cny < 10
                        ? `¥${todayUsage.cost_cny.toFixed(2)}`
                        : `¥${todayUsage.cost_cny.toFixed(1)}`}
            </strong>
          </button>
        </div>
        <div className="connection" role="status" title={connected ? '服务已连接' : '服务未连接'}>
          <span className={connected ? 'dot connected' : 'dot'} />
          <span className={connected ? 'quiet-label' : undefined}>{connected ? '在线' : '离线'}</span>
        </div>
      </div>
    </aside>
  );
}
