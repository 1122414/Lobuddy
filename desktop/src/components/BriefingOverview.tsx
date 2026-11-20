import { useEffect, useState } from 'react';
import type { DiscoveryView } from '@lobuddy/contracts';
import type { DelegationView, NotificationView, ResultsByMethod, TurnState } from '../../../shared/desktop-protocol';
import { errorText, request } from '../api';
import { Icon } from './Icon';
import type { Page } from './KnowledgePanel';

const careStatus: Record<string, string> = {
  preparing: '准备中',
  active: '惦记着',
  deferred: '稍后再问',
  paused: '已暂停',
  closed: '已结束',
  invalid: '已失效',
};

const delegationStatus: Record<string, string> = {
  draft: '待确认',
  ready: '待执行',
  scheduled: '等待时间',
  running: '处理中',
  waiting_user: '等待你',
  waiting_event: '等待事件',
  paused: '已暂停',
  needs_review: '待核对',
};

const activeDelegation = (d: DelegationView) => !['completed', 'cancelled', 'failed'].includes(d.status || 'draft');

export function BriefingOverview({ tasks, onNavigate }: { tasks: TurnState[]; onNavigate: (page: Page) => void }) {
  const [notifications, setNotifications] = useState<NotificationView[]>([]);
  const [care, setCare] = useState<ResultsByMethod['care.get'] | null>(null);
  const [delegations, setDelegations] = useState<DelegationView[]>([]);
  const [discovery, setDiscovery] = useState<DiscoveryView | null>(null);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState('');

  useEffect(() => {
    let alive = true;
    const refresh = async () => {
      try {
        const [n, c, d, disc] = await Promise.all([
          request('notification.list', {}),
          request('care.get', {}),
          request('delegation.list', {}),
          request('discovery.get', {}),
        ]);
        if (!alive) return;
        setNotifications(n);
        setCare(c);
        setDelegations(d);
        setDiscovery(disc);
        setError('');
      } catch (failure) {
        if (alive) setError(errorText(failure));
      }
    };
    void refresh();
    const timer = setInterval(() => { void refresh(); }, 5000);
    return () => { alive = false; clearInterval(timer); };
  }, []);

  const unreadNotifications = notifications.filter(item => !['read', 'cancelled', 'missed'].includes(item.status || 'pending'));
  const activeCare = (care?.items || []).filter(item => ['active', 'preparing', 'deferred'].includes(item.status));
  const pendingDelegations = delegations.filter(activeDelegation);
  const runningTasks = tasks.filter(task => task.status === 'queued' || task.status === 'running');

  const markRead = async (id: string) => {
    setBusyId(id);
    try {
      const updated = await request('notification.read', { notification_id: id });
      setNotifications(items => items.map(item => item.id === updated.id ? updated : item));
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusyId('');
    }
  };

  const today = new Date().toLocaleDateString('zh-CN', { month: 'long', day: 'numeric', weekday: 'long' });

  return (
    <section className="management-panel" aria-label="今日简报">
      <div className="panel-intro">
        <span className="eyebrow-pill"><Icon name="briefing" size={14} />{today}</span>
        <h2>今日管家简报</h2>
        <p className="quiet">提醒、托付进度、惦记中的近况与你关注的外部动态，集中放在这里慢慢看。</p>
      </div>
      {error && <p className="error" role="alert">{error}</p>}

      <div className="briefing-metrics">
        <button type="button" className="metric-card" onClick={() => onNavigate('notifications')}>
          <span className="metric-label"><Icon name="bell" size={15} />未读通知</span>
          <strong>{unreadNotifications.length}</strong>
          <small>共 {notifications.length} 条记录</small>
        </button>
        <button type="button" className="metric-card" onClick={() => onNavigate('delegations')}>
          <span className="metric-label"><Icon name="tasks" size={15} />进行中委托</span>
          <strong>{pendingDelegations.length}</strong>
          <small>{pendingDelegations.filter(d => d.status === 'draft').length} 项待确认</small>
        </button>
        <button type="button" className="metric-card" onClick={() => onNavigate('companionship')}>
          <span className="metric-label"><Icon name="companionship" size={15} />惦记的近况</span>
          <strong>{activeCare.length}</strong>
          <small>{care?.policy.enabled ? '主动关心开启' : '主动关心已暂停'}</small>
        </button>
        <button type="button" className="metric-card" onClick={() => onNavigate('tasks')}>
          <span className="metric-label"><Icon name="work" size={15} />运行中任务</span>
          <strong>{runningTasks.length}</strong>
          <small>最近共 {tasks.length} 次任务</small>
        </button>
      </div>

      <div className="briefing-columns">
        <div className="knowledge-card briefing-section">
          <div className="section-head">
            <h3>最新提醒与结果</h3>
            <button type="button" className="ghost-link" onClick={() => onNavigate('notifications')}>查看全部</button>
          </div>
          {unreadNotifications.length === 0 ? (
            <p className="quiet">暂时没有未读提醒，有新结果时会静静收在这里。</p>
          ) : (
            <div className="compact-list">
              {unreadNotifications.slice(0, 5).map(item => (
                <article className="compact-row" key={item.id}>
                  <div className="compact-row-body">
                    <span className="eyebrow">{{ reminder: '提醒', task_result: '任务结果', companionship: '陪伴消息' }[item.reason]}</span>
                    <p>{item.text}</p>
                    <small>{new Date(item.planned_at * 1000).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</small>
                  </div>
                  <button type="button" className="secondary-btn" disabled={busyId === item.id} onClick={() => void markRead(item.id)}>我看到了</button>
                </article>
              ))}
            </div>
          )}
        </div>

        <div className="knowledge-card briefing-section">
          <div className="section-head">
            <h3>托付给她的事</h3>
            <button type="button" className="ghost-link" onClick={() => onNavigate('delegations')}>管理委托</button>
          </div>
          {pendingDelegations.length === 0 ? (
            <p className="quiet">还没有正在等待或处理的委托。需要提醒或整理资料时随时交代给我。</p>
          ) : (
            <div className="compact-list">
              {pendingDelegations.slice(0, 5).map(item => (
                <article className="compact-row" key={item.id}>
                  <div className="compact-row-body">
                    <span className="status-pill">{delegationStatus[item.status || 'draft'] || item.status}</span>
                    <p>{item.spec.goal}</p>
                    {item.spec.wait?.at && <small>计划时间：{new Date(item.spec.wait.at * 1000).toLocaleString('zh-CN')}</small>}
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>

        <div className="knowledge-card briefing-section">
          <div className="section-head">
            <h3>惦记着你的近况</h3>
            <button type="button" className="ghost-link" onClick={() => onNavigate('companionship')}>调整关怀</button>
          </div>
          {activeCare.length === 0 ? (
            <p className="quiet">最近没有待跟进的近况。聊到重要日程或状态时，我会按你的规则轻声惦记。</p>
          ) : (
            <div className="compact-list">
              {activeCare.slice(0, 4).map(item => (
                <article className="compact-row" key={item.id}>
                  <div className="compact-row-body">
                    <span className="status-pill">{careStatus[item.status] || item.status}</span>
                    <p><strong>{item.title}</strong></p>
                    <small>下次考虑：{new Date(item.next_at * 1000).toLocaleString('zh-CN')}</small>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>

        <div className="knowledge-card briefing-section">
          <div className="section-head">
            <h3>近期关注与发现</h3>
            <button type="button" className="ghost-link" onClick={() => onNavigate('companionship')}>配置来源</button>
          </div>
          {!discovery?.items.length ? (
            <p className="quiet">{discovery?.policy.enabled ? '近七天暂无新发布，空闲时会自动为你留意。' : '尚未开启外部关注源，可在「桌宠与专注 → 陪伴」中按兴趣配置。'}</p>
          ) : (
            <div className="compact-list">
              {discovery.items.slice(0, 4).map(item => (
                <article className="compact-row" key={item.id}>
                  <div className="compact-row-body">
                    <span className="eyebrow">{item.repository}</span>
                    <p><strong>{item.title}</strong></p>
                    <small>{new Date(item.published_at * 1000).toLocaleDateString('zh-CN')}</small>
                  </div>
                  <button type="button" className="secondary-btn" onClick={() => void window.lobuddy?.openExternal(item.url).catch(() => undefined)}>原文</button>
                </article>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
