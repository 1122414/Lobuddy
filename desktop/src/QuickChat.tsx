import { useEffect, useState } from 'react';
import type { TurnState } from '../../shared/desktop-protocol';
import { useCompanion } from './companion';
import { useDesktop } from './useDesktop';
import { useEngagement } from './useEngagement';
import { ApprovalDialog } from './components/ApprovalDialog';
import { Composer } from './components/Composer';
import { Conversation } from './components/Conversation';
import { Icon } from './components/Icon';
import { ProjectSelector } from './components/ProjectsPanel';
import { RecentConversations } from './components/RecentConversations';
import { VoiceControls } from './components/VoiceControls';

export function QuickChat() {
  useEngagement(true);
  const companion = useCompanion();
  const [recent, setRecent] = useState(false);
  const [opening, setOpening] = useState<{ line: boolean } | null>(null);
  const [detailedDraft, setDetailedDraft] = useState(false);
  const [voiceActive, setVoiceActive] = useState(false);
  const state = useDesktop(opening?.line === false || detailedDraft || voiceActive);
  const [sent, setSent] = useState<TurnState>();
  const turn = sent && sent.session_id === state.selected
    ? state.tasks.find(task => task.turn_id === sent.turn_id) ?? sent : undefined;
  const pending = turn && (turn.status === 'queued' || turn.status === 'running');
  const forced = Boolean(state.approvals.length || state.error || voiceActive || detailedDraft);
  const line = (opening?.line ?? true) && !forced;
  const layout = !line ? 'reader' : turn ? 'reply' : 'line';
  const expand = () => setOpening({ line: false });
  const hide = () => { void window.lobuddy?.windowAction('hide').catch(() => undefined); };

  useEffect(() => window.lobuddy?.onQuickOpen?.(compact => {
    setOpening({ line: compact });
    setRecent(false);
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
          <button type="button" className="recent-trigger" aria-expanded={recent}
            onClick={() => setRecent(value => !value)}>
            <Icon name="history" size={14} />最近对话
          </button>
        </div>
        <div className="quick-header-actions">
          {state.needsModel && <button type="button" className="model-setup"
            onClick={() => void window.lobuddy?.openRoom({ page: 'models' })}>配置模型</button>}
          {!forced && <button type="button" aria-label="收成一行" title="收成一行"
            onClick={() => { setRecent(false); setOpening({ line: true }); }}>
            <Icon name="chevron-left" size={16} />
          </button>}
          <button type="button" aria-label="打开小屋" title="今日手账" onClick={() => void window.lobuddy?.windowAction('manage')}>
            <Icon name="expand" size={16} />
          </button>
          <button type="button" aria-label="关闭指令胶囊" onClick={hide}>
            <Icon name="close" size={16} />
          </button>
        </div>
      </header>}
      {state.error && <div className="error" role="alert">
        {state.error}
        <button type="button" aria-label="关闭错误提示" onClick={state.dismissError}><Icon name="close" size={14} /></button>
      </div>}
      {!line && recent && <RecentConversations state={state} onClose={() => setRecent(false)} />}
      {!line && !recent && (
        <>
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
          {background.length > 0 && (
            <div className="quick-task">
              <Icon name="work" size={14} />
              <span>{background.length} 个后台任务进行中</span>
            </div>
          )}
        </>
      )}
      <div className="quick-input">
        <VoiceControls session={state.selected} create={() => state.create(true)} onActive={setVoiceActive} />
        <Composer
          compact
          key={state.draftRevision}
          lineName={line ? companion.name : undefined}
          onDetailedDraft={setDetailedDraft}
          disabled={!state.connected}
          onSend={async (...args) => {
            const submitted = await state.send(...args);
            // Pasting into the line temporarily opens the reader. Keep the reply
            // visible when the accepted attachment clears and the line comes back.
            if (opening?.line && args[1] === 'foreground') setSent(submitted);
          }}
          projectSlot={!line && <ProjectSelector inline compact sessionId={state.selected} connected={state.connected} />}
        />
      </div>
      {line && <button type="button" className="line-close" aria-label="关闭指令胶囊" title="收起 · Esc" onClick={hide}><Icon name="close" size={14} /></button>}
      <ApprovalDialog approval={state.approvals[0]} onResolve={state.approve} />
    </div>
  );
}
