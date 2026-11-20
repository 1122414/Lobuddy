import { useEffect, useState } from 'react';
import type { ChatSession } from '../../../shared/desktop-protocol';
import { ATMOSPHERE_THEMES, readUiThemePrefs, subscribeUiPrefs, writeUiThemePrefs, type ColorMode } from '../theme';
import { Icon, type IconName } from './Icon';
import type { Page } from './KnowledgePanel';

export type SpaceId = 'chat' | 'briefing' | 'profile' | 'companion' | 'settings';

export function pageToSpace(page: Page): SpaceId {
  if (page === 'chat') return 'chat';
  if (page === 'briefing' || page === 'notifications' || page === 'delegations' || page === 'tasks') return 'briefing';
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

const nextMode: Record<ColorMode, ColorMode> = { system: 'light', light: 'dark', dark: 'system' };
const modeLabel: Record<ColorMode, string> = { system: '跟随系统', light: '浅色模式', dark: '深色模式' };
const modeIcon: Record<ColorMode, IconName> = { system: 'monitor', light: 'sun', dark: 'moon' };

export function Sidebar({
  sessions,
  selected,
  page,
  connected,
  activeTaskCount = 0,
  onCreate,
  onSelect,
  onPage,
}: {
  sessions: ChatSession[];
  selected: string;
  page: Page;
  connected: boolean;
  activeTaskCount?: number;
  onCreate: () => void;
  onSelect: (id: string) => void;
  onPage: (page: Page) => void;
}) {
  const [uiPrefs, setUiPrefs] = useState(() => readUiThemePrefs());
  const { colorMode } = uiPrefs;
  const atmosphere = ATMOSPHERE_THEMES.find(item => item.id === uiPrefs.atmosphereId);
  const space = pageToSpace(page);

  useEffect(() => {
    const sync = () => setUiPrefs(readUiThemePrefs());
    return subscribeUiPrefs(sync);
  }, []);

  const cycleMode = () => {
    setUiPrefs(writeUiThemePrefs(atmosphere ? { atmosphereId: '' } : { colorMode: nextMode[colorMode] }));
  };

  return (
    <aside className="sidebar">
      <div className="sidebar-brand-row">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">L</span>
          <span>Lobuddy</span>
        </div>
        <div className="sidebar-tools">
          <button
            type="button"
            className="icon-btn"
            aria-label={atmosphere ? `沉浸主题：${atmosphere.name}，点击回到经典外观` : `外观模式：${modeLabel[colorMode]}，点击切换`}
            title={atmosphere ? `当前：沉浸主题「${atmosphere.name}」（点击回到经典外观）` : `当前：${modeLabel[colorMode]}（点击切换）`}
            onClick={cycleMode}
          >
            <Icon name={atmosphere ? 'palette' : modeIcon[colorMode]} size={16} />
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
