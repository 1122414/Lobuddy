import { useEffect, useState } from 'react';
import type { ChatSession, CompanionPreferences } from '../../../shared/desktop-protocol';
import { request } from '../api';
import { activeAtmosphere, ATMOSPHERE_THEMES, readUiThemePrefs, subscribeUiPrefs, writeUiThemePrefs } from '../theme';
import { CompanionAvatar } from './CompanionAvatar';
import { Icon, type IconName } from './Icon';
import type { Page } from './KnowledgePanel';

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
  { id: 'briefing', defaultPage: 'briefing', label: '管家简报', icon: 'briefing' },
  { id: 'profile', defaultPage: 'memory', label: '记忆与画像', icon: 'profile' },
  { id: 'companion', defaultPage: 'appearance', label: '桌宠与专注', icon: 'companionship' },
];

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
  onPage: (page: Page) => void;
}) {
  const [uiPrefs, setUiPrefs] = useState(() => readUiThemePrefs());
  const theme = activeAtmosphere(uiPrefs);
  const nextTheme = ATMOSPHERE_THEMES[(ATMOSPHERE_THEMES.indexOf(theme) + 1) % ATMOSPHERE_THEMES.length];
  const space = pageToSpace(page);

  useEffect(() => {
    const sync = () => setUiPrefs(readUiThemePrefs());
    return subscribeUiPrefs(sync);
  }, []);

  const cycleTheme = () => {
    const next = writeUiThemePrefs({ atmosphereId: nextTheme.id });
    setUiPrefs(next);
    void request('config.ui.set', {
      atmosphere_id: next.atmosphereId as 'golden' | 'snow' | 'mirror' | 'afterglow' | 'galaxy',
      intensity: next.intensity,
    }).catch(() => undefined);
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
            <Icon name="palette" size={16} />
          </button>
          <button
            type="button"
            className="icon-btn"
            aria-label="唤起快速聊天"
            title="唤起快速聊天"
            onClick={() => { void window.lobuddy?.windowAction('chat'); }}
          >
            <Icon name="sparkles" size={16} />
          </button>
        </div>
      </div>

      <button type="button" className="primary new-chat" onClick={onCreate}>
        <Icon name="plus" size={17} />
        <span>新对话</span>
      </button>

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
          {sessions.map(session => (
            <button
              type="button"
              key={session.id}
              className={session.id === selected && page === 'chat' ? 'selected' : ''}
              onClick={() => onSelect(session.id!)}
            >
              <Icon name="chat" size={15} />
              <span>{session.title}</span>
            </button>
          ))}
          {sessions.length === 0 && <p className="quiet">还没有对话</p>}
        </div>
      </section>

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
