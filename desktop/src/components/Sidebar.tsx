import { useEffect, useMemo, useRef, useState } from 'react';
import type { ChatSession, CompanionPreferences, UsageToday } from '../../../shared/desktop-protocol';
import { request } from '../api';
import { activeAtmosphere, ATMOSPHERE_THEMES, readUiThemePrefs, subscribeUiPrefs, writeUiThemePrefs } from '../theme';
import { CompanionAvatar } from './CompanionAvatar';
import { Icon, type IconName } from './Icon';
import type { Page } from './KnowledgePanel';
import { DEFAULT_PAGE_SIZE, PaginationBar, usePagination } from './Pagination';

export type SpaceId = 'chat' | 'briefing' | 'profile' | 'companion' | 'settings';

export function pageToSpace(page: Page): SpaceId {
  if (page === 'chat') return 'chat';
  if (page === 'briefing' || page === 'daily-report' || page === 'notifications' || page === 'delegations' || page === 'tasks') return 'briefing';
  if (page === 'memory' || page === 'projects' || page === 'skills' || page === 'history' || page === 'progress') return 'profile';
  if (page === 'appearance' || page === 'focus' || page === 'companionship') return 'companion';
  return 'settings';
}

const primarySpaces: Array<{ id: Exclude<SpaceId, 'settings'>; defaultPage: Page; label: string; icon: IconName }> = [
  { id: 'chat', defaultPage: 'chat', label: '对话', icon: 'chat' },
  { id: 'briefing', defaultPage: 'daily-report', label: '管家简报', icon: 'briefing' },
  { id: 'profile', defaultPage: 'memory', label: '记忆与画像', icon: 'profile' },
  { id: 'companion', defaultPage: 'appearance', label: '桌宠与专注', icon: 'companionship' },
];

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
  const menuRef = useRef<HTMLDivElement>(null);

  const theme = activeAtmosphere(uiPrefs);
  const nextTheme = ATMOSPHERE_THEMES[(ATMOSPHERE_THEMES.indexOf(theme) + 1) % ATMOSPHERE_THEMES.length];
  const space = pageToSpace(page);

  useEffect(() => {
    const sync = () => setUiPrefs(readUiThemePrefs());
    return subscribeUiPrefs(sync);
  }, []);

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

  const cycleTheme = () => {
    const next = writeUiThemePrefs({ atmosphereId: nextTheme.id });
    setUiPrefs(next);
    void request('config.ui.set', {
      atmosphere_id: next.atmosphereId as 'golden' | 'snow' | 'mirror' | 'afterglow' | 'galaxy',
      intensity: next.intensity,
    }).catch(() => undefined);
  };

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
          <span className="brand-name">{companionName}</span>
        </div>
        <div className="sidebar-tools">
          <button
            type="button"
            className="icon-btn"
            aria-label={`界面主题：${theme.name}，点击切换到${nextTheme.name}`}
            title={`当前主题：${theme.name}（点击切换到「${nextTheme.name}」）`}
            onClick={cycleTheme}
          >
            <Icon name="palette" size={15} />
          </button>
          <button
            type="button"
            className="icon-btn"
            aria-label="唤起快速聊天"
            title="唤起快速聊天"
            onClick={() => { void window.lobuddy?.windowAction('chat'); }}
          >
            <Icon name="sparkles" size={15} />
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
            className={space === item.id ? 'selected' : ''}
            onClick={() => onPage(item.defaultPage)}
          >
            <Icon name={item.icon} size={17} />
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

      <div className="sidebar-usage-slot">
        <button
          type="button"
          className="sidebar-usage-card"
          onClick={() => onPage('settings')}
          title={todayUsage
            ? `今日模型：${todayUsage.model || '未配置'}\n总计：${todayUsage.total_tokens.toLocaleString()} tokens（${todayUsage.calls} 次）\n未命中输入：${todayUsage.uncached_input_tokens.toLocaleString()} | 缓存命中：${todayUsage.cached_tokens.toLocaleString()}（${Math.round(todayUsage.cache_hit_rate * 100)}%）| 输出：${todayUsage.output_tokens.toLocaleString()}${todayUsage.active_rule_label ? `\n当前时段：${todayUsage.active_rule_label}` : ''}${todayUsage.offpeak_savings_cny && todayUsage.offpeak_savings_cny > 0 ? `\n今日闲时/折扣已省：¥${todayUsage.offpeak_savings_cny.toFixed(4)}` : ''}\n点击前往设置自定义或让 Lobuddy 填写单价`
            : '点击查看今日 Token 消耗与模型人民币定价'}
        >
          <div className="sidebar-usage-top">
            <span className="sidebar-usage-label">
              今日消耗
              {todayUsage?.active_multiplier !== null && todayUsage?.active_multiplier !== undefined && todayUsage.active_multiplier < 1 && (
                <span className="sidebar-usage-discount">
                  {Number((todayUsage.active_multiplier * 10).toFixed(1))}折
                </span>
              )}
            </span>
            <strong className="sidebar-usage-cost">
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
          </div>
          <div className="sidebar-usage-meta">
            <span>
              {!todayUsage
                ? '0 tok'
                : todayUsage.total_tokens >= 1_000_000
                  ? `${(todayUsage.total_tokens / 1_000_000).toFixed(2)}M tok`
                  : todayUsage.total_tokens >= 1_000
                    ? `${(todayUsage.total_tokens / 1_000).toFixed(1)}k tok`
                    : `${todayUsage.total_tokens} tok`}
            </span>
            <span className="sidebar-usage-cache">
              {todayUsage && todayUsage.input_tokens > 0
                ? `缓存 ${Math.round(todayUsage.cache_hit_rate * 100)}%`
                : '缓存 0%'}
            </span>
          </div>
          <div className="sidebar-usage-bar" aria-hidden="true">
            <span style={{ width: `${todayUsage && todayUsage.input_tokens > 0 ? Math.min(100, Math.round(todayUsage.cache_hit_rate * 100)) : 0}%` }} />
          </div>
        </button>
      </div>

      <div className="sidebar-footer">
        <button
          type="button"
          className={`footer-nav-btn ${space === 'settings' ? 'selected' : ''}`}
          onClick={() => onPage('settings')}
        >
          <Icon name="settings" size={17} />
          <span>设置</span>
        </button>
        <div className="connection" role="status">
          <span className={connected ? 'dot connected' : 'dot'} />
          <span>{connected ? '服务已连接' : '服务未连接'}</span>
        </div>
      </div>
    </aside>
  );
}
