import { useEffect, useState } from 'react';
import { DoorClosed, Radio } from 'lucide-react';
import type { RoomTarget } from '../../shared/desktop-api';
import { useCompanion } from './companion';
import { ApprovalDialog } from './components/ApprovalDialog';
import { NotificationsPanel } from './components/NotificationsPanel';
import { CompanionPanel, FocusPanel } from './components/CompanionPanel';
import { CompanionshipPanel } from './components/CompanionshipPanel';
import { DailyReportPanel } from './components/DailyReportPanel';
import { Icon } from './components/Icon';
import { KnowledgePanel } from './components/KnowledgePanel';
import { OnboardingWizard } from './components/OnboardingWizard';
import { ProfileAuditDrawer } from './components/ProfileAuditDrawer';
import { ProjectsPanel } from './components/ProjectsPanel';
import { SettingsPanel } from './components/SettingsPanel';
import { pageToSpace, Sidebar, type Page, type SpaceId } from './components/Sidebar';
import { SkadiBackdrop } from './components/SkadiBackdrop';
import { active, TaskList } from './components/TaskList';
import { useDesktop } from './useDesktop';
import { useEngagement } from './useEngagement';

const SUB_TABS: Partial<Record<SpaceId, Array<{ id: Page; label: string }>>> = {
  briefing: [
    { id: 'daily-report', label: '今日手账' },
    { id: 'tasks', label: '任务进度' },
    { id: 'notifications', label: '通知' },
  ],
  profile: [
    { id: 'memory', label: '陪伴记忆' },
    { id: 'projects', label: '项目空间' },
    { id: 'skills', label: '她的能力' },
  ],
  companion: [
    { id: 'appearance', label: '外观' },
    { id: 'focus', label: '专注' },
    { id: 'companionship', label: '桌面感知与陪伴' },
  ],
};

const SPACE_TITLES: Record<SpaceId, string> = {
  briefing: '今日手账',
  profile: '陪伴记忆',
  companion: '桌宠与感官',
  visit: '桌面联机',
  settings: '设置',
};

function DesktopVisit() {
  return (
    <section className="visit-room" aria-label="桌面串门">
      <div className="visit-door">
        <DoorClosed size={36} strokeWidth={1.25} aria-hidden="true" />
        <h2>桌面串门</h2>
        <p>以后可以邀请朋友的桌宠来做客。</p>
        <div role="status"><Radio size={16} />未连接<span>暂未开放</span></div>
      </div>
    </section>
  );
}

export function App() {
  const state = useDesktop(false);
  const companion = useCompanion();
  const [page, setPage] = useState<Page>('daily-report');
  const [bookmark, setBookmark] = useState({ day: '', revision: 0 });
  const [editingOnboarding, setEditingOnboarding] = useState(false);
  const [auditOpen, setAuditOpen] = useState(false);
  useEngagement(false);

  useEffect(() => {
    const open = (target: RoomTarget) => {
      setPage(target.page);
      setAuditOpen(false);
      if (target.page === 'daily-report') {
        setBookmark(last => ({ day: target.day ?? '', revision: last.revision + 1 }));
      }
    };
    return window.lobuddy?.onRoomOpen(open);
  }, []);

  const navigate = (next: Page) => {
    if (next === 'daily-report') setBookmark(last => ({ day: '', revision: last.revision + 1 }));
    setPage(next);
  };
  const select = (id: string) => {
    state.select(id);
    setAuditOpen(false);
    void window.lobuddy?.windowAction('reader');
  };

  const space = pageToSpace(page);
  const tabs = SUB_TABS[space];
  const activeTaskCount = state.tasks.filter(active).length;

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.space = space;
    root.dataset.mode = 'manage';
    return () => {
      delete root.dataset.space;
      delete root.dataset.mode;
    };
  }, [space]);

  const title = SPACE_TITLES[space];
  return (
    <div className="shell" data-view={page} data-space={space} data-mode="manage">
      <SkadiBackdrop />
      <Sidebar page={page} connected={state.connected} companionName={companion.name}
        companionPreferences={companion.preferences} onPage={navigate} />
      <main>
        <header className="page-header unified-topbar">
          <div className="page-header-left">
            {tabs ? (
              <div className="topbar-segmented" role="tablist" aria-label={`${title}子视图`}>
                {tabs.map(tab => (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={page === tab.id}
                    className={page === tab.id ? 'seg-btn active' : 'seg-btn'}
                    onClick={() => navigate(tab.id)}
                  >
                    <span>{tab.label}</span>
                    {tab.id === 'tasks' && activeTaskCount > 0 && (
                      <span className="seg-count">{activeTaskCount}</span>
                    )}
                  </button>
                ))}
              </div>
            ) : (
              <div className="page-header-title">
                <h1>{title}</h1>
              </div>
            )}
          </div>

          <div className="page-header-meta">
            {page==='appearance' && <button className="primary save-appearance" type="submit" form="pet-appearance"
              aria-label="保存外观" title="保存外观"><Icon name="check" size={16}/>保存</button>}
            {companion.focus.state === 'focusing' && (
              <button type="button" className="focus-pill" onClick={() => setPage('focus')}>
                专注中 · {String(Math.floor(companion.focus.seconds_remaining / 60)).padStart(2, '0')}:
                {String(companion.focus.seconds_remaining % 60).padStart(2, '0')}
              </button>
            )}
            {space === 'profile' && (
              <button
                type="button"
                className="topbar-util-btn"
                onClick={() => setAuditOpen(true)}
              >
                <Icon name="clock" size={14} />
                <span>变更与成长</span>
              </button>
            )}
          </div>
        </header>

        {state.error && <div className="error" role="alert">
          {state.error}
          <button type="button" aria-label="关闭错误提示" onClick={state.dismissError}><Icon name="close" size={14} /></button>
        </div>}

        {page === 'daily-report' ? (
          <DailyReportPanel key={bookmark.revision} initialDay={bookmark.day}
            companionName={companion.name}
            onNavigateInbox={() => setPage('notifications')}
          />
        ) : page === 'tasks' ? (
          <TaskList tasks={state.tasks} onCancel={state.cancel} onSelect={select} />
        ) : page === 'notifications' ? (
          <NotificationsPanel />
        ) : page === 'projects' ? (
          <ProjectsPanel sessionId={state.selected} />
        ) : page === 'visit' ? (
          <DesktopVisit />
        ) : page === 'companionship' ? (
          <CompanionshipPanel sessionId={state.selected} />
        ) : page === 'focus' ? (
          <FocusPanel />
        ) : page === 'appearance' ? (
          <CompanionPanel />
        ) : space === 'settings' ? (
          <SettingsPanel initialSection={page === 'models' ? 'credentials' : page === 'updates' ? 'updates' : 'general'} />
        ) : (
          <KnowledgePanel
            key={page === 'skills' ? 'skills' : 'memory'}
            page={page === 'skills' ? 'skills' : 'memory'}
            sessionId={state.selected}
            companionPreferences={companion.preferences}
            onboarding={companion.onboarding}
            onEditOnboarding={() => setEditingOnboarding(true)}
            companionName={companion.name}
          />
        )}
      </main>
      <ProfileAuditDrawer
        open={auditOpen}
        sessionId={state.selected}
        onSelectSession={select}
        onClose={() => setAuditOpen(false)}
      />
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
