import { useState } from 'react';
import { useCompanion } from './companion';
import { ApprovalDialog } from './components/ApprovalDialog';
import { BriefingOverview } from './components/BriefingOverview';
import { CompanionPanel, FocusPanel } from './components/CompanionPanel';
import { CompanionshipPanel } from './components/CompanionshipPanel';
import { Composer } from './components/Composer';
import { Conversation } from './components/Conversation';
import { DelegationsPanel } from './components/DelegationsPanel';
import { HistoryPanel } from './components/HistoryPanel';
import { KnowledgePanel, type Page } from './components/KnowledgePanel';
import { NotificationsPanel } from './components/NotificationsPanel';
import { ProgressPanel } from './components/ProgressPanel';
import { ProjectsPanel, ProjectSelector } from './components/ProjectsPanel';
import { SettingsPanel } from './components/SettingsPanel';
import { pageToSpace, Sidebar, type SpaceId } from './components/Sidebar';
import { active, TaskList } from './components/TaskList';
import { useDesktop } from './useDesktop';
import { useEngagement } from './useEngagement';

const SUB_TABS: Partial<Record<SpaceId, Array<{ id: Page; label: string }>>> = {
  briefing: [
    { id: 'briefing', label: '概览' },
    { id: 'notifications', label: '通知' },
    { id: 'delegations', label: '托付给她的事' },
    { id: 'tasks', label: '任务' },
  ],
  profile: [
    { id: 'memory', label: '记忆' },
    { id: 'projects', label: '最近与我们' },
    { id: 'skills', label: '技能' },
    { id: 'history', label: '历史' },
    { id: 'progress', label: '成长' },
  ],
  companion: [
    { id: 'appearance', label: '外观' },
    { id: 'focus', label: '专注' },
    { id: 'companionship', label: '陪伴' },
  ],
};

const SPACE_TITLES: Record<Exclude<SpaceId, 'chat'>, string> = {
  briefing: '管家简报',
  profile: '记忆与画像',
  companion: '桌宠与专注',
  settings: '设置',
};

const PAGE_SUBTITLES: Record<Page, string> = {
  chat: '一起慢慢来',
  briefing: '今日提醒、委托与动态一处看清',
  notifications: '提醒与任务结果会静静留在这里',
  delegations: '跨会话托付、范围与验收记录',
  tasks: '查看或取消正在执行的任务',
  memory: '慢慢了解彼此，随时可纠正或忘记',
  projects: '按项目归类你主动分享的资料与近况',
  skills: '沉淀可复用的做事方式与工作流',
  history: '按关键词找回对话或阶段摘要',
  progress: '相处历程、表达倾向与实际用量',
  appearance: '自由定制桌宠形态与全局主题皮肤',
  focus: '计时期间安静陪伴，随时可暂停',
  companionship: '主动节律、惦记的近况与外部关注源',
  settings: '凭据、语音、模型与后台学习偏好',
};

export function App() {
  const state = useDesktop();
  const companion = useCompanion();
  const [page, setPage] = useState<Page>('chat');
  useEngagement(page === 'chat');

  const select = (id: string) => {
    state.select(id);
    setPage('chat');
  };

  const space = pageToSpace(page);
  const tabs = SUB_TABS[space];
  const activeTaskCount = state.tasks.filter(active).length;

  const title =
    space === 'chat'
      ? state.sessions.find(session => session.id === state.selected)?.title || '新对话'
      : SPACE_TITLES[space];

  return (
    <div className="shell">
      <Sidebar
        sessions={state.sessions}
        selected={state.selected}
        page={page}
        connected={state.connected}
        activeTaskCount={activeTaskCount}
        onSelect={select}
        onCreate={() => {
          void state.create().then(() => setPage('chat')).catch(() => undefined);
        }}
        onPage={setPage}
      />
      <main>
        <header className="page-header">
          <div className="page-header-title">
            <h1>{title}</h1>
            <span className="page-subtitle">{PAGE_SUBTITLES[page]}</span>
          </div>
          <div className="page-header-meta">
            {companion.focus.state === 'focusing' && (
              <button type="button" className="focus-pill" onClick={() => setPage('focus')}>
                专注中 · {String(Math.floor(companion.focus.seconds_remaining / 60)).padStart(2, '0')}:
                {String(companion.focus.seconds_remaining % 60).padStart(2, '0')}
              </button>
            )}
          </div>
        </header>

        {tabs && (
          <div className="subtab-bar" role="tablist" aria-label={`${title}子视图`}>
            {tabs.map(tab => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={page === tab.id}
                className={page === tab.id ? 'subtab active' : 'subtab'}
                onClick={() => setPage(tab.id)}
              >
                {tab.label}
              </button>
            ))}
          </div>
        )}

        {state.error && <div className="error" role="alert">{state.error}</div>}

        {page === 'briefing' ? (
          <BriefingOverview tasks={state.tasks} onNavigate={setPage} />
        ) : page === 'projects' ? (
          <ProjectsPanel sessionId={state.selected} />
        ) : page === 'notifications' ? (
          <NotificationsPanel />
        ) : page === 'delegations' ? (
          <DelegationsPanel />
        ) : page === 'chat' ? (
          <div className="chat-workspace">
            <ProjectSelector sessionId={state.selected} connected={state.connected} />
            <Conversation
              sessionId={state.selected}
              messages={state.messages}
              tasks={state.tasks.filter(task => task.session_id === state.selected)}
              onCancel={state.cancel}
            />
            <Composer key={state.selected} disabled={!state.connected} onSend={state.send} />
          </div>
        ) : page === 'tasks' ? (
          <TaskList tasks={state.tasks} onCancel={state.cancel} onSelect={select} />
        ) : page === 'history' ? (
          <HistoryPanel sessionId={state.selected} onSelect={select} />
        ) : page === 'progress' ? (
          <ProgressPanel />
        ) : page === 'companionship' ? (
          <CompanionshipPanel sessionId={state.selected} />
        ) : page === 'focus' ? (
          <FocusPanel />
        ) : page === 'appearance' ? (
          <CompanionPanel />
        ) : page === 'settings' ? (
          <SettingsPanel />
        ) : (
          <KnowledgePanel key={page} page={page} />
        )}
      </main>
      <ApprovalDialog approval={state.approvals[0]} onResolve={state.approve} />
    </div>
  );
}
