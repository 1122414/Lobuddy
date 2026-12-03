import { useEffect, useRef, useState } from 'react';
import type {
  DelegationDetail,
  DelegationSpec,
  DelegationView,
  NotificationView,
  ProjectView,
  TurnState,
} from '../../../shared/desktop-protocol';
import { errorText, request } from '../api';
import { Icon } from './Icon';
import { DEFAULT_PAGE_SIZE, PaginationBar, usePagination } from './Pagination';
import { active, TaskRow } from './TaskList';
import { Actions, Chip, Disclosure, Empty, Field, Group, Meta } from './ui';

const DELEGATION_LABELS: Record<string, string> = {
  draft: '待你确认',
  ready: '可以执行',
  scheduled: '等待时间',
  running: '正在处理',
  waiting_user: '等待你',
  waiting_event: '等待事件',
  paused: '已暂停',
  completed: '已完成',
  cancelled: '已取消',
  failed: '执行失败',
  needs_review: '结果待核对',
};

const CRITERIA = {
  reminder: '通知按规则投递（不代表已读）',
  'source-digest': '资料来源覆盖且引用可追溯',
  'organize-files': '副本数量和内容校验通过，原文件保留',
};

const NOTIF_STATUS: Record<string, string> = {
  pending: '待投递',
  leased: '准备显示',
  delivered: '已投递，未读',
  read: '已读',
  missed: '已错过',
  cancelled: '已撤销',
};

const TERMINAL = new Set(['completed', 'cancelled', 'failed']);

const localTime = (seconds: number, timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone) => {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(new Date(seconds * 1000))
      .map(part => [part.type, part.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
};

export function BriefingInboxPanel({
  tasks,
  onCancelTask,
  onSelectSession,
  initialSection,
}: {
  tasks: TurnState[];
  onCancelTask: (id: string) => void;
  onSelectSession: (id: string) => void;
  initialSection?: 'tasks' | 'delegations' | 'notifications';
}) {
  const [projects, setProjects] = useState<ProjectView[]>([]);
  const [delegations, setDelegations] = useState<DelegationView[]>([]);
  const [notifications, setNotifications] = useState<NotificationView[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [detail, setDetail] = useState<DelegationDetail | null>(null);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [showNotifHistory, setShowNotifHistory] = useState(initialSection === 'notifications');

  // Create / edit delegation state
  const [projectId, setProjectId] = useState('');
  const [goal, setGoal] = useState('');
  const [kind, setKind] = useState<NonNullable<DelegationSpec['kind']>>('reminder');
  const [sources, setSources] = useState('');
  const [sourceDirectory, setSourceDirectory] = useState('');
  const [outputDirectory, setOutputDirectory] = useState('');
  const [at, setAt] = useState('');
  const [waitKind, setWaitKind] = useState<'none' | 'time' | 'event'>('time');
  const [waitEvent, setWaitEvent] = useState<'app_returned' | 'focus_finished' | 'delegation_completed'>('focus_finished');
  const [subjectId, setSubjectId] = useState('');
  const [frequency, setFrequency] = useState<'once' | 'daily' | 'weekly'>('once');
  const [weekdays, setWeekdays] = useState<number[]>([0]);
  const [endAt, setEndAt] = useState('');
  const [expires, setExpires] = useState(localTime(Date.now() / 1000 + 31 * 86400));
  const [editing, setEditing] = useState<DelegationView | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [refreshTick, setRefreshTick] = useState(0);
  const pendingCreate = useRef({ body: '', id: crypto.randomUUID() });
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const [reminderTimezone, setReminderTimezone] = useState(timezone);

  useEffect(() => {
    void request('project.list', {}).then(setProjects).catch(() => undefined);
  }, []);

  useEffect(() => {
    let alive = true;
    const poll = async () => {
      try {
        const [dList, nList] = await Promise.all([
          request('delegation.list', {}),
          request('notification.list', {}),
        ]);
        const value = selectedId ? await request('delegation.get', { delegation_id: selectedId }) : null;
        if (alive) {
          setDelegations(dList);
          setNotifications(nList);
          setDetail(value);
        }
      } catch (failure) {
        if (alive) setError(errorText(failure));
      }
    };
    void poll();
    const timer = setInterval(() => void poll(), 3000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [selectedId, refreshTick]);

  const runAction = async (work: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await work();
      setRefreshTick(v => v + 1);
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  };

  const saveDelegation = () => runAction(async () => {
    const resolveTime = async (local: string) => (await request('schedule.resolve', { local, timezone: reminderTimezone })).at;
    const first = waitKind === 'time' ? await resolveTime(at) : null;
    const end = waitKind === 'time' && frequency !== 'once' && endAt ? await resolveTime(endAt) : null;
    const spec: DelegationSpec = {
      goal,
      kind,
      criteria: [CRITERIA[kind]],
      repeat: waitKind === 'time'
        ? { frequency, local_time: frequency === 'once' ? '' : at.slice(11, 16), weekdays: frequency === 'weekly' ? weekdays : [], end_at: end }
        : { frequency: 'once' },
      sources: kind === 'source-digest' ? sources.split('\n').map(v => v.trim()).filter(Boolean) : [],
      source_directory: kind === 'organize-files' ? sourceDirectory : '',
      output_directory: kind === 'organize-files' ? outputDirectory : '',
      session_id: editing?.spec.session_id || '',
      source_message_id: editing?.spec.source_message_id || '',
      project_id: editing ? editing.spec.project_id : projectId,
      wait: waitKind === 'time'
        ? { kind: 'time', at: first, timezone: reminderTimezone }
        : waitKind === 'event'
          ? { kind: 'event', event: waitEvent, subject_id: waitEvent === 'delegation_completed' ? subjectId : '', timezone: reminderTimezone }
          : { kind: 'none', timezone: reminderTimezone },
    };
    const body = JSON.stringify(spec);
    if (pendingCreate.current.body !== body) pendingCreate.current = { body, id: crypto.randomUUID() };
    const value = editing
      ? await request('delegation.edit', { delegation_id: editing.id, revision: editing.revision, spec })
      : await request('delegation.create', spec, pendingCreate.current.id);
    setDetail(null);
    setSelectedId(value.id);
    setEditing(null);
    setShowCreateForm(false);
    setGoal('');
    setReminderTimezone(timezone);
    setAt('');
    setEndAt('');
    pendingCreate.current = { body: '', id: crypto.randomUUID() };
  });

  const changeDelegation = (method: 'delegation.pause' | 'delegation.resume' | 'delegation.cancel' | 'delegation.run') => {
    const value = detail?.delegation;
    if (value) void runAction(() => request(method, { delegation_id: value.id, revision: value.revision }));
  };

  const startEdit = (value: DelegationView) => {
    setEditing(value);
    setShowCreateForm(true);
    setGoal(value.spec.goal);
    setKind(value.spec.kind || 'reminder');
    setWaitKind(value.spec.wait?.kind === 'user' ? 'time' : value.spec.wait?.kind || 'none');
    setWaitEvent(value.spec.wait?.event || 'focus_finished');
    setSubjectId(value.spec.wait?.subject_id || '');
    setSources(value.spec.sources?.join('\n') || '');
    setSourceDirectory(value.spec.source_directory || '');
    setOutputDirectory(value.spec.output_directory || '');
    const zone = value.spec.wait?.timezone || timezone;
    setReminderTimezone(zone);
    setAt(value.spec.wait?.at ? localTime(value.spec.wait.at, zone) : '');
    setFrequency(value.spec.repeat?.frequency || 'once');
    setWeekdays(value.spec.repeat?.weekdays || []);
    setEndAt(value.spec.repeat?.end_at ? localTime(value.spec.repeat.end_at, zone) : '');
  };

  const markNotifRead = (notification_id: string) => {
    void runAction(async () => {
      const updated = await request('notification.read', { notification_id });
      setNotifications(items => items.map(item => (item.id === updated.id ? updated : item)));
    });
  };

  const activeTasksCount = tasks.filter(active).length;
  const unreadNotifs = notifications.filter(item => !['read', 'cancelled', 'missed'].includes(item.status || 'pending'));

  const taskPager = usePagination(tasks, DEFAULT_PAGE_SIZE);
  const delegationPager = usePagination(delegations, DEFAULT_PAGE_SIZE);
  const notifPager = usePagination(notifications, DEFAULT_PAGE_SIZE);
  const runsPager = usePagination(detail?.runs ?? [], DEFAULT_PAGE_SIZE, selectedId);

  const selectedDelegation = detail?.delegation;
  const tone = (status = 'draft') =>
    status === 'completed'
      ? 'success'
      : status === 'failed' || status === 'needs_review'
        ? 'danger'
        : ['draft', 'waiting_user', 'paused'].includes(status)
          ? 'warning'
          : status === 'cancelled'
            ? 'neutral'
            : 'accent';

  return (
    <section className="editorial-canvas inbox-workspace" aria-label="待办与托付">
      {error && <p className="error" role="alert">{error}</p>}

      {/* Section 1: Running & Recent Tasks */}
      <div className="hairline-section">
        <header className="hairline-section-head">
          <div>
            <h2>正在处理与后台任务</h2>
            <span className="hairline-section-sub">
              {activeTasksCount > 0 ? `${activeTasksCount} 项进行中` : '当前没有运行中的任务'} · 共 {tasks.length} 条记录
            </span>
          </div>
        </header>

        {tasks.length > 0 ? (
          <>
            <div className="hairline-list task-card">
              {taskPager.pageItems.map(task => (
                <TaskRow
                  key={task.turn_id}
                  task={task}
                  onCancel={onCancelTask}
                  onSelect={() => onSelectSession(task.session_id)}
                />
              ))}
            </div>
            <PaginationBar
              page={taskPager.page}
              totalPages={taskPager.totalPages}
              total={taskPager.total}
              pageSize={taskPager.pageSize}
              onChange={taskPager.setPage}
            />
          </>
        ) : (
          <p className="quiet-inline">还没有后台任务记录，需要她帮忙办复杂事务时会出现在这里。</p>
        )}
      </div>

      {/* Section 2: Delegations */}
      <div className="hairline-section">
        <header className="hairline-section-head">
          <div>
            <h2>托付给她的事</h2>
            <span className="hairline-section-sub">跨会话保留的定时提醒、资料归纳与文件整理（共 {delegations.length} 项）</span>
          </div>
          <button
            type="button"
            className="primary small"
            onClick={() => {
              if (showCreateForm && editing) {
                setEditing(null);
                setGoal('');
              }
              setShowCreateForm(v => !v);
            }}
          >
            <Icon name="plus" size={14} />
            <span>{showCreateForm ? '收起表单' : '新增托付'}</span>
          </button>
        </header>

        {showCreateForm && (
          <form
            className="quiet-form-sheet detail-stack"
            onSubmit={e => {
              e.preventDefault();
              void saveDelegation();
            }}
          >
            <div className="fields">
              <div className="field-wide">
                <Field label="想托付的事">
                  <input required maxLength={2000} value={goal} onChange={e => setGoal(e.target.value)} placeholder="例如：每周五晚上提醒我整理本周工作复盘" />
                </Field>
              </div>
              <Field label="处理方式">
                <select
                  value={kind}
                  onChange={e => {
                    const next = e.target.value as NonNullable<DelegationSpec['kind']>;
                    setKind(next);
                    setWaitKind(next === 'reminder' ? 'time' : 'none');
                  }}
                >
                  <option value="reminder">提醒我</option>
                  <option value="source-digest">归纳资料</option>
                  <option value="organize-files">整理文件副本</option>
                </select>
              </Field>
              <Field label="关联项目">
                <select
                  value={editing ? editing.spec.project_id : projectId}
                  disabled={Boolean(editing)}
                  onChange={e => setProjectId(e.target.value)}
                >
                  <option value="">不关联项目</option>
                  {projects.filter(p => p.status === 'active').map(p => (
                    <option key={p.id} value={p.id}>{p.name} · {p.id.slice(0, 6)}</option>
                  ))}
                </select>
              </Field>
              <Field label="何时开始">
                <select aria-label="何时开始" value={waitKind} onChange={e => setWaitKind(e.target.value as typeof waitKind)}>
                  {kind !== 'reminder' && <option value="none">我手动开始</option>}
                  <option value="time">在指定时间</option>
                  <option value="event">在约定事件之后</option>
                </select>
              </Field>
              {waitKind === 'time' && (
                <Field label={<>提醒时间 · {reminderTimezone}</>}>
                  <input type="datetime-local" required value={at} onChange={e => setAt(e.target.value)} />
                </Field>
              )}
              {waitKind === 'event' && (
                <Field label="等待哪个事件">
                  <select aria-label="等待哪个事件" value={waitEvent} onChange={e => setWaitEvent(e.target.value as typeof waitEvent)}>
                    <option value="focus_finished">这一轮专注自然结束</option>
                    <option value="app_returned">下次回到 Lobuddy 窗口</option>
                    <option value="delegation_completed">指定委托完成</option>
                  </select>
                </Field>
              )}
              {waitKind === 'event' && waitEvent === 'delegation_completed' && (
                <Field label="等待的委托">
                  <select aria-label="等待的委托" required value={subjectId} onChange={e => setSubjectId(e.target.value)}>
                    <option value="">请选择</option>
                    {delegations
                      .filter(item => item.id !== editing?.id && !TERMINAL.has(item.status || 'draft'))
                      .map(item => <option key={item.id} value={item.id}>{item.spec.goal}</option>)}
                  </select>
                </Field>
              )}
              {waitKind === 'time' && (
                <Field label="重复方式">
                  <select value={frequency} onChange={e => setFrequency(e.target.value as typeof frequency)}>
                    <option value="once">只执行一次</option>
                    <option value="daily">每天</option>
                    <option value="weekly">每周指定日</option>
                  </select>
                </Field>
              )}
              {waitKind === 'time' && frequency !== 'once' && (
                <Field label="重复结束时间（可选）">
                  <input type="datetime-local" value={endAt} onChange={e => setEndAt(e.target.value)} />
                </Field>
              )}
              {kind === 'organize-files' && (
                <>
                  <Field label="输入目录"><input required value={sourceDirectory} onChange={e => setSourceDirectory(e.target.value)} /></Field>
                  <Field label="副本输出目录"><input required value={outputDirectory} onChange={e => setOutputDirectory(e.target.value)} /></Field>
                </>
              )}
            </div>
            {waitKind === 'time' && frequency === 'weekly' && (
              <fieldset className="check-chips">
                <legend>星期</legend>
                {['一', '二', '三', '四', '五', '六', '日'].map((day, idx) => (
                  <label className="chip-check" key={idx}>
                    <input
                      type="checkbox"
                      checked={weekdays.includes(idx)}
                      onChange={e => setWeekdays(vals => (e.target.checked ? [...vals, idx] : vals.filter(v => v !== idx)))}
                    />
                    周{day}
                  </label>
                ))}
              </fieldset>
            )}
            {kind === 'source-digest' && (
              <Field label="本次授权的文件或链接，每行一个">
                <textarea required value={sources} onChange={e => setSources(e.target.value)} />
              </Field>
            )}
            <Actions>
              <button disabled={busy} className="primary small" type="submit">
                {editing ? '保存修改' : '保存草稿'}
              </button>
              <button
                type="button"
                className="secondary-btn small"
                onClick={() => {
                  setShowCreateForm(false);
                  setEditing(null);
                  setGoal('');
                }}
              >
                取消
              </button>
            </Actions>
          </form>
        )}

        {delegations.length > 0 ? (
          <>
            <div className="hairline-list">
              {delegationPager.pageItems.map(item => {
                const isSelected = selectedId === item.id;
                return (
                  <div key={item.id} className={`hairline-row-wrap${isSelected ? ' is-open' : ''}`}>
                    <button
                      type="button"
                      className="hairline-row-btn"
                      onClick={() => {
                        if (isSelected) {
                          setSelectedId('');
                          setDetail(null);
                        } else {
                          setDetail(null);
                          setSelectedId(item.id);
                        }
                      }}
                    >
                      <span className={`status-dot tone-${tone(item.status)}`} aria-hidden="true" />
                      <span className="hairline-row-main">
                        <span className="hairline-row-title">{item.spec.goal}</span>
                        {item.reason && <span className="hairline-row-sub">{item.reason}</span>}
                      </span>
                      <Chip tone={tone(item.status)}>{DELEGATION_LABELS[item.status || 'draft']}</Chip>
                      <Icon name="chevron-right" size={14} className={isSelected ? 'group-chevron open' : 'group-chevron'} />
                    </button>

                    {isSelected && selectedDelegation && (
                      <div className="hairline-row-detail">
                        <dl className="kv">
                          <dt>范围</dt>
                          <dd>
                            {selectedDelegation.spec.sources?.join('、')
                              || [selectedDelegation.spec.source_directory, selectedDelegation.spec.output_directory].filter(Boolean).join(' → ')
                              || '仅投递提醒'}
                          </dd>
                          <dt>验收</dt>
                          <dd>{selectedDelegation.spec.criteria.join('；')}</dd>
                          {selectedDelegation.spec.wait?.at && (
                            <>
                              <dt>计划时间</dt>
                              <dd>
                                {new Date(selectedDelegation.spec.wait.at * 1000).toLocaleString('zh-CN', {
                                  timeZone: selectedDelegation.spec.wait.timezone,
                                })}
                              </dd>
                            </>
                          )}
                        </dl>

                        {selectedDelegation.status === 'draft' && selectedDelegation.spec.wait?.kind !== 'user' && (
                          <Group title="确认后开始">
                            <Field label={<>授权有效至 · {timezone}</>}>
                              <input type="datetime-local" value={expires} onChange={e => setExpires(e.target.value)} />
                            </Field>
                            <Actions>
                              <button
                                className="primary small"
                                disabled={busy}
                                onClick={() => void runAction(() => request('delegation.confirm', {
                                  delegation_id: selectedDelegation.id,
                                  revision: selectedDelegation.revision,
                                  expires_at: new Date(expires).getTime() / 1000,
                                }))}
                              >
                                确认目标和范围
                              </button>
                            </Actions>
                          </Group>
                        )}

                        {(selectedDelegation.status === 'ready' || !TERMINAL.has(selectedDelegation.status || 'draft')) && (
                          <Actions>
                            {selectedDelegation.status === 'ready' && (
                              <button disabled={busy} className="primary small" onClick={() => changeDelegation('delegation.run')}>执行一次</button>
                            )}
                            {!TERMINAL.has(selectedDelegation.status || 'draft') && (
                              <>
                                {!['draft', 'paused'].includes(selectedDelegation.status || 'draft') && (
                                  <button className="secondary-btn small" disabled={busy} onClick={() => changeDelegation('delegation.pause')}>暂停</button>
                                )}
                                {selectedDelegation.status === 'paused' && !selectedDelegation.active_run_id && (
                                  <button className="secondary-btn small" disabled={busy} onClick={() => changeDelegation('delegation.resume')}>继续等待</button>
                                )}
                                {selectedDelegation.status !== 'running' && !selectedDelegation.active_run_id && (
                                  <button className="secondary-btn small" disabled={busy} onClick={() => startEdit(selectedDelegation)}>修改目标或时间</button>
                                )}
                                <button className="danger-btn small" disabled={busy} onClick={() => changeDelegation('delegation.cancel')}>取消委托</button>
                              </>
                            )}
                          </Actions>
                        )}

                        {selectedDelegation.active_run_id && ['paused', 'needs_review'].includes(selectedDelegation.status || '') && (
                          <Actions>
                            <button
                              className="secondary-btn small"
                              disabled={busy}
                              onClick={() => void runAction(() => request('delegation.recover', {
                                delegation_id: selectedDelegation.id,
                                revision: selectedDelegation.revision,
                                action: 'inspect',
                              }))}
                            >
                              只核对结果
                            </button>
                            {selectedDelegation.spec.kind === 'source-digest' && (
                              <button
                                className="secondary-btn small"
                                disabled={busy}
                                onClick={() => void runAction(() => request('delegation.recover', {
                                  delegation_id: selectedDelegation.id,
                                  revision: selectedDelegation.revision,
                                  action: 'resume_readonly',
                                }))}
                              >
                                校验后继续只读任务
                              </button>
                            )}
                          </Actions>
                        )}

                        {detail && detail.runs.length > 0 && (
                          <div className="delegation-runs">
                            <Meta>执行记录（{detail.runs.length}）</Meta>
                            {runsPager.pageItems.map(run => (
                              <div className="delegation-run-row" key={run.id}>
                                <span>{run.status}</span>
                                <Chip tone={run.verdict === 'verified' ? 'success' : run.verdict === 'failed' ? 'danger' : 'neutral'}>
                                  {run.verdict === 'verified' ? '已验证' : run.verdict === 'failed' ? '验证失败' : '结果未知'}
                                </Chip>
                                {run.reason && <small>{run.reason}</small>}
                              </div>
                            ))}
                            <PaginationBar
                              compact
                              page={runsPager.page}
                              totalPages={runsPager.totalPages}
                              total={runsPager.total}
                              pageSize={runsPager.pageSize}
                              onChange={runsPager.setPage}
                            />
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            <PaginationBar
              page={delegationPager.page}
              totalPages={delegationPager.totalPages}
              total={delegationPager.total}
              pageSize={delegationPager.pageSize}
              onChange={delegationPager.setPage}
            />
          </>
        ) : (
          <p className="quiet-inline">还没有托付事项。点右上角「新增托付」，让她在固定时间或专注结束后提醒你。</p>
        )}
      </div>

      {/* Section 3: Collapsible Notifications & Reminders */}
      <div className="hairline-section">
        <button
          type="button"
          className="hairline-collapse-head"
          aria-expanded={showNotifHistory || unreadNotifs.length > 0}
          onClick={() => setShowNotifHistory(v => !v)}
        >
          <Icon
            name="chevron-right"
            size={14}
            className={(showNotifHistory || unreadNotifs.length > 0) ? 'group-chevron open' : 'group-chevron'}
          />
          <span>提醒与通知记录</span>
          <span className="hairline-section-sub">
            {unreadNotifs.length > 0 ? `${unreadNotifs.length} 条未读 · ` : ''}共 {notifications.length} 条
          </span>
        </button>

        {(showNotifHistory || unreadNotifs.length > 0) && (
          notifications.length > 0 ? (
            <>
              <div className="hairline-list">
                {notifPager.pageItems.map(item => {
                  const open = !['read', 'cancelled', 'missed'].includes(item.status || 'pending');
                  return (
                    <article key={item.id} className="hairline-notif-row">
                      <div className="hairline-notif-main">
                        <div className="hairline-notif-top">
                          <span className={`status-dot ${open ? 'tone-accent' : 'tone-neutral'}`} aria-hidden="true" />
                          <span className="hairline-row-title">{item.text}</span>
                        </div>
                        <Meta>
                          {{ reminder: '定时提醒', task_result: '任务结果', companionship: '陪伴邀请' }[item.reason]}
                          {' · '}{NOTIF_STATUS[item.status || 'pending']}
                          {' · '}{new Date(item.planned_at * 1000).toLocaleString()}
                        </Meta>
                        {item.decision && (
                          <Disclosure summary={`提示判断 · ${item.decision.reason}`}>
                            <p>建议：{{ notify: '立即提示', defer: '延后合并', quiet: '仅留收件箱' }[item.decision.action || 'defer']}</p>
                          </Disclosure>
                        )}
                      </div>
                      {open && (
                        <button
                          type="button"
                          className="secondary-btn small"
                          disabled={busy}
                          onClick={() => markNotifRead(item.id)}
                        >
                          我看到了
                        </button>
                      )}
                    </article>
                  );
                })}
              </div>
              <PaginationBar
                page={notifPager.page}
                totalPages={notifPager.totalPages}
                total={notifPager.total}
                pageSize={notifPager.pageSize}
                onChange={notifPager.setPage}
              />
            </>
          ) : (
            <Empty>暂时没有通知记录。</Empty>
          )
        )}
      </div>
    </section>
  );
}
