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
import { OnboardingWizard } from './components/OnboardingWizard';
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

export function App() {
  const state = useDesktop();
  const companion = useCompanion();
  const [page, setPage] = useState<Page>('chat');
  const [editingOnboarding, setEditingOnboarding] = useState(false);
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
        companionName={companion.name}
        companionPreferences={companion.preferences}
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
            {state.connected
              && companion.onboarding
              && !companion.onboarding.profile.completed
              && !companion.onboarding.profile.dismissed
              && state.messages.length === 0
              && state.tasks.filter(task => task.session_id === state.selected).length === 0 ? (
                <div className="onboarding-stage">
                  <OnboardingWizard
                    initial={companion.onboarding}
                    preferences={companion.preferences}
                    mode="inline"
                    onDone={updated => companion.setOnboarding(updated)}
                    onSkip={() => {
                      companion.setOnboarding(current => (
                        current ? { ...current, profile: { ...current.profile, dismissed: true } } : current
                      ));
                    }}
                  />
                </div>
              ) : (
                <Conversation
                  sessionId={state.selected}
                  messages={state.messages}
                  tasks={state.tasks.filter(task => task.session_id === state.selected)}
                  onCancel={state.cancel}
                  companionName={companion.name}
                  companionPreferences={companion.preferences}
                  onboarding={companion.onboarding}
                  onQuickSend={text => { void state.send(text, 'foreground').catch(() => undefined); }}
                />
              )}
            <Composer
              key={state.selected}
              disabled={!state.connected}
              onSend={state.send}
              projectSlot={<ProjectSelector inline sessionId={state.selected} connected={state.connected} />}
            />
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
          <KnowledgePanel
            key={page}
            page={page}
            onboarding={companion.onboarding}
            onEditOnboarding={() => setEditingOnboarding(true)}
          />
        )}
      </main>
      {editingOnboarding && companion.onboarding && (
        <OnboardingWizard
          initial={companion.onboarding}
          preferences={companion.preferences}
          mode="modal"
          onDone={updated => {
            companion.setOnboarding(updated);
            setEditingOnboarding(false);
          }}
          onSkip={() => setEditingOnboarding(false)}
        />
      )}
      <ApprovalDialog approval={state.approvals[0]} onResolve={state.approve} />
    </div>
  );
}
