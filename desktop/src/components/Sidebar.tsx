import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { House, Layers3 } from 'lucide-react';
import type { ChatSession, CompanionPreferences, UsageToday } from '../../../shared/desktop-protocol';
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
import { Icon, type IconName } from './Icon';
import type { Page } from './KnowledgePanel';
import { DEFAULT_PAGE_SIZE, PaginationBar, usePagination } from './Pagination';

export type SpaceId = 'chat' | 'briefing' | 'profile' | 'companion' | 'settings';

export function pageToSpace(page: Page): SpaceId {
  if (page === 'chat') return 'chat';
  if (page === 'briefing' || page === 'daily-report' || page === 'notifications' || page === 'delegations' || page === 'tasks') return 'briefing';
  if (page === 'memory' || page === 'projects' || page === 'skills' || page === 'history' || page === 'progress') return 'profile';
  if (page === 'appearance' || page === 'focus' || page === 'companionship' || page === 'courtyard') return 'companion';
  return 'settings';
}

const primarySpaces: Array<{ id: Exclude<SpaceId, 'settings'>; defaultPage: Page; label: string; hint?: string; icon: IconName }> = [
  { id: 'chat', defaultPage: 'chat', label: '对话', icon: 'chat' },
  { id: 'briefing', defaultPage: 'daily-report', label: '管家简报', icon: 'journal' },
  { id: 'profile', defaultPage: 'memory', label: '记忆与画像', hint: '记忆与画像', icon: 'profile' },
  { id: 'companion', defaultPage: 'appearance', label: '桌宠与专注', hint: '桌宠与专注', icon: 'companionship' },
];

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

const PRESET_GROUPS = ['工作', '求职', '学习', '日常'] as const;

type SessionPatch = { title?: string; group?: string; archived?: boolean; pinned?: boolean };

export function Sidebar({
  sessions,
  selected,
  page,
  connected,
  activeTaskCount = 0,
  companionName = 'Lobuddy',
  companionPreferences,
  onCreate,
  onSelect,
  onUpdateSession,
  onDeleteSession,
  onPage,
}: {
  sessions: ChatSession[];
  selected: string;
  page: Page;
  connected: boolean;
  activeTaskCount?: number;
  companionName?: string;
  companionPreferences?: CompanionPreferences;
  onCreate: () => void;
  onSelect: (id: string) => void;
  onUpdateSession?: (sessionId: string, patch: SessionPatch) => Promise<unknown>;
  onDeleteSession?: (sessionId: string) => Promise<unknown>;
  onPage: (page: Page) => void;
}) {
  const [uiPrefs, setUiPrefs] = useState(() => readUiThemePrefs());
  const [menu, setMenu] = useState<{ session: ChatSession; x: number; y: number } | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState('');
  const [groupMenuOpen, setGroupMenuOpen] = useState(false);
  const [customGroup, setCustomGroup] = useState('');
  const [renamingId, setRenamingId] = useState('');
  const [renameDraft, setRenameDraft] = useState('');
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [showArchived, setShowArchived] = useState(false);
  const [todayUsage, setTodayUsage] = useState<UsageToday | null>(null);
  const [themeOpen, setThemeOpen] = useState(false);
  const [clock, setClock] = useState(clockLabel);
  const menuRef = useRef<HTMLDivElement>(null);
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

  useEffect(() => {
    if (!menu) return;
    const close = (event: MouseEvent) => {
      if (menuRef.current && menuRef.current.contains(event.target as Node)) return;
      setMenu(null);
      setConfirmDeleteId('');
      setGroupMenuOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMenu(null);
        setConfirmDeleteId('');
        setGroupMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', close);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', close);
      window.removeEventListener('keydown', onKey);
    };
  }, [menu]);

  const openMenu = (session: ChatSession, clientX: number, clientY: number) => {
    const maxW = typeof window !== 'undefined' ? window.innerWidth : 1200;
    const maxH = typeof window !== 'undefined' ? window.innerHeight : 800;
    const x = Math.max(8, Math.min(maxW - 220, clientX));
    const y = Math.max(8, Math.min(maxH - 290, clientY));
    setConfirmDeleteId('');
    setGroupMenuOpen(false);
    setCustomGroup('');
    setMenu({ session, x, y });
  };

  const closeMenu = () => {
    setMenu(null);
    setConfirmDeleteId('');
    setGroupMenuOpen(false);
    setCustomGroup('');
  };

  const startRename = (session: ChatSession) => {
    setRenamingId(session.id || '');
    setRenameDraft(session.title || '');
    closeMenu();
  };

  const commitRename = (sessionId: string) => {
    const nextTitle = renameDraft.trim();
    setRenamingId('');
    if (!nextTitle || !onUpdateSession) return;
    void onUpdateSession(sessionId, { title: nextTitle }).catch(() => undefined);
  };

  const applyPatch = (sessionId: string, patch: SessionPatch) => {
    closeMenu();
    if (!onUpdateSession) return;
    void onUpdateSession(sessionId, patch).catch(() => undefined);
  };

  const { activeUngrouped, groupedEntries, archivedSessions, allGroupNames } = useMemo(() => {
    const active = sessions.filter(s => !s.archived);
    const archived = sessions.filter(s => Boolean(s.archived));
    const groups = new Map<string, ChatSession[]>();
    const ungrouped: ChatSession[] = [];
    for (const s of active) {
      const g = (s.group || '').trim();
      if (g) {
        const list = groups.get(g) ?? [];
        list.push(s);
        groups.set(g, list);
      } else {
        ungrouped.push(s);
      }
    }
    const groupNames = [...new Set([...PRESET_GROUPS, ...groups.keys()])];
    return {
      activeUngrouped: ungrouped,
      groupedEntries: [...groups.entries()],
      archivedSessions: archived,
      allGroupNames: groupNames,
    };
  }, [sessions]);

  const ungroupedPager = usePagination(activeUngrouped, DEFAULT_PAGE_SIZE);
  const archivedPager = usePagination(archivedSessions, DEFAULT_PAGE_SIZE);

  const renderSessionRow = (session: ChatSession) => {
    const sid = session.id || '';
    const isSelected = sid === selected && page === 'chat';

    if (renamingId === sid) {
      return (
        <div key={sid} className="session-rename-row">
          <input
            className="session-rename-input"
            aria-label="重命名对话"
            autoFocus
            maxLength={100}
            value={renameDraft}
            onChange={e => setRenameDraft(e.target.value)}
            onBlur={() => commitRename(sid)}
            onKeyDown={e => {
              if (e.key === 'Enter') {
                e.preventDefault();
                commitRename(sid);
              } else if (e.key === 'Escape') {
                setRenamingId('');
              }
            }}
          />
        </div>
      );
    }

    return (
      <div
        key={sid}
        className={`session-row${isSelected ? ' selected' : ''}`}
        onContextMenu={e => {
          e.preventDefault();
          openMenu(session, e.clientX, e.clientY);
        }}
      >
        <button
          type="button"
          className={`session-main-btn${isSelected ? ' selected' : ''}`}
          title={`${session.title}（右键可重命名/分组/归档/删除）`}
          onClick={() => onSelect(sid)}
        >
          <Icon name="chat" size={14} />
          <span className="session-title-text">{session.title}</span>
          {session.pinned && <span className="session-pin-dot" title="已置顶" aria-label="已置顶" />}
        </button>
        <button
          type="button"
          className="session-more-btn"
          aria-label={`更多操作：${session.title}`}
          title="更多操作"
          onClick={e => {
            e.stopPropagation();
            const rect = e.currentTarget.getBoundingClientRect();
            openMenu(session, rect.right + 4, rect.top);
          }}
        >
          ···
        </button>
      </div>
    );
  };

  return (
    <aside className="sidebar">
      <div className="sidebar-brand-row">
        <div className="brand">
          <CompanionAvatar preferences={companionPreferences} name={companionName} size="sm" className="brand-avatar" />
          <div className="brand-name">
            <span>{companionName !== 'Lobuddy' ? companionName : 'Lobuddy'}</span>
            <small title={skadiMeta?.name || '经典纯色'}>{skadiMeta?.name || '经典外观'}</small>
          </div>
        </div>
        <div className="sidebar-tools">
          <button
            type="button"
            className="icon-btn"
            aria-label="唤起快速聊天"
            title="唤起快速聊天"
            onClick={() => { void window.lobuddy?.windowAction('chat'); }}
          >
            <Icon name="quick" size={15} />
          </button>
          <button
            type="button"
            className="icon-btn new-chat-icon-btn"
            aria-label="新对话"
            title="新对话"
            onClick={onCreate}
          >
            <Icon name="plus" size={16} />
          </button>
        </div>
      </div>

      <nav className="primary-nav" aria-label="主导航">
        {primarySpaces.map(item => (
          <button
            type="button"
            key={item.id}
            title={item.hint ?? item.label}
            aria-label={item.hint ?? item.label}
            aria-current={space===item.id?'page':undefined}
            className={space === item.id ? 'selected' : ''}
            onClick={() => onPage(item.defaultPage)}
          >
            {item.id==='companion' ? <House size={18}/> : item.id==='profile' ? <Layers3 size={18}/> :
              <Icon name={item.icon} size={18} />}
            <span className="nav-label">{item.label}</span>
            {item.id === 'briefing' && activeTaskCount > 0 && (
              <span className="nav-badge" aria-label={`${activeTaskCount} 个运行中任务`}>{activeTaskCount}</span>
            )}
          </button>
        ))}
      </nav>

      <section className="recent">
        <h2>最近对话</h2>
        <div className="session-list">
          {groupedEntries.map(([groupName, items]) => {
            const collapsed = Boolean(collapsedGroups[groupName]);
            return (
              <div key={groupName} className="session-group">
                <button
                  type="button"
                  className="session-group-head"
                  aria-expanded={!collapsed}
                  onClick={() => setCollapsedGroups(prev => ({ ...prev, [groupName]: !prev[groupName] }))}
                >
                  <Icon name="chevron-right" size={12} className={collapsed ? 'group-chevron' : 'group-chevron open'} />
                  <span>{groupName}</span>
                  <small>{items.length}</small>
                </button>
                {!collapsed && items.map(renderSessionRow)}
              </div>
            );
          })}

          {ungroupedPager.pageItems.map(renderSessionRow)}
          <PaginationBar
            compact
            page={ungroupedPager.page}
            totalPages={ungroupedPager.totalPages}
            total={ungroupedPager.total}
            pageSize={ungroupedPager.pageSize}
            onChange={ungroupedPager.setPage}
          />

          {sessions.length === 0 && <p className="quiet">还没有对话</p>}

          {archivedSessions.length > 0 && (
            <div className="session-archived-wrap">
              <button
                type="button"
                className="session-group-head session-archived-toggle"
                aria-expanded={showArchived}
                onClick={() => setShowArchived(v => !v)}
              >
                <Icon name="chevron-right" size={12} className={showArchived ? 'group-chevron open' : 'group-chevron'} />
                <span>已归档</span>
                <small>{archivedSessions.length}</small>
              </button>
              {showArchived && (
                <>
                  {archivedPager.pageItems.map(renderSessionRow)}
                  <PaginationBar
                    compact
                    page={archivedPager.page}
                    totalPages={archivedPager.totalPages}
                    total={archivedPager.total}
                    pageSize={archivedPager.pageSize}
                    onChange={archivedPager.setPage}
                  />
                </>
              )}
            </div>
          )}
        </div>
      </section>

      {menu && (
        <div
          ref={menuRef}
          className="session-context-menu"
          role="menu"
          style={{ left: menu.x, top: menu.y }}
        >
          <button type="button" role="menuitem" onClick={() => startRename(menu.session)}>
            重命名
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => applyPatch(menu.session.id!, { pinned: !menu.session.pinned })}
          >
            {menu.session.pinned ? '取消置顶' : '置顶对话'}
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => setGroupMenuOpen(v => !v)}
          >
            <span>设置分组{menu.session.group ? `（${menu.session.group}）` : ''}</span>
            <Icon name="chevron-right" size={12} className={groupMenuOpen ? 'group-chevron open' : 'group-chevron'} />
          </button>
          {groupMenuOpen && (
            <div className="session-group-picker">
              <div className="session-group-chips">
                {allGroupNames.map(g => (
                  <button
                    key={g}
                    type="button"
                    className={menu.session.group === g ? 'active' : ''}
                    onClick={() => applyPatch(menu.session.id!, { group: g })}
                  >
                    {g}
                  </button>
                ))}
                {menu.session.group && (
                  <button
                    type="button"
                    onClick={() => applyPatch(menu.session.id!, { group: '' })}
                  >
                    取消分组
                  </button>
                )}
              </div>
              <form
                className="session-group-custom"
                onSubmit={e => {
                  e.preventDefault();
                  const g = customGroup.trim();
                  if (g) applyPatch(menu.session.id!, { group: g });
                }}
              >
                <input
                  type="text"
                  maxLength={24}
                  placeholder="新建分组名…"
                  value={customGroup}
                  onChange={e => setCustomGroup(e.target.value)}
                />
                <button type="submit" disabled={!customGroup.trim()}>确定</button>
              </form>
            </div>
          )}
          <button
            type="button"
            role="menuitem"
            onClick={() => applyPatch(menu.session.id!, { archived: !menu.session.archived })}
          >
            {menu.session.archived ? '取消归档' : '归档对话'}
          </button>
          <div className="session-menu-divider" />
          <button
            type="button"
            role="menuitem"
            className="danger"
            onClick={() => {
              const sid = menu.session.id!;
              if (confirmDeleteId !== sid) {
                setConfirmDeleteId(sid);
                return;
              }
              closeMenu();
              if (onDeleteSession) void onDeleteSession(sid).catch(() => undefined);
            }}
          >
            {confirmDeleteId === menu.session.id ? '确认删除该对话？' : '删除对话'}
          </button>
        </div>
      )}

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
            onClick={() => onPage('settings')}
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
