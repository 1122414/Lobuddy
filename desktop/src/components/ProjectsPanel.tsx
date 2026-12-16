import { useEffect, useRef, useState } from 'react';
import type { ProjectView, SourceShare, SourceView } from '../../../shared/desktop-protocol';
import { errorText, request } from '../api';
import { Icon } from './Icon';
import { DEFAULT_PAGE_SIZE, PaginationBar, usePagination } from './Pagination';
import { Actions, Chip, Empty, Field, Meta, Row } from './ui';

const LABELS = { material: '资料', recent: '明确近况', decision: '决定', pending: '未完事项', shared: '共同经历' };
const STATUS_TEXT = { active: '可使用', changed: '文件已变更', missing: '来源不可用', expired: '已到期', forgotten: '已遗忘' };
const PROJECT_COLORS = ['#60a5fa', '#34d399', '#a78bfa', '#f59e0b', '#f472b6'];

export function ProjectSelector({
  sessionId,
  connected = true,
  onBind,
  inline = false,
  compact = false,
}: {
  sessionId: string;
  connected?: boolean;
  onBind?: (projectId:string)=>void;
  inline?: boolean;
  compact?: boolean;
}) {
  const [projects, setProjects] = useState<ProjectView[]>([]);
  const [selected, setSelected] = useState('');
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!connected) return;
    let alive = true;
    void Promise.all([
      request('project.list', {}),
      sessionId ? request('project.selection', { session_id: sessionId }) : Promise.resolve({ project_id: '', revision: 0 }),
    ])
      .then(([values, bound]) => {
        if (alive) {
          setProjects(values);
          setSelected(bound.project_id);
          onBind?.(bound.project_id);
          setRevision(bound.revision);
          setError('');
        }
      })
      .catch(e => { if (alive) setError(errorText(e)); });
    return () => { alive = false; };
  }, [sessionId, connected,onBind]);

  const bind = (id: string) => {
    void request('project.bind', { session_id: sessionId, project_id: id, revision })
      .then(value => {
        setRevision(value.revision);
        setSelected(id);
        onBind?.(id);
        setError('');
        setOpen(false);
      })
      .catch(e => setError(errorText(e)));
  };

  if (inline) {
    const current = projects.find(item => item.id === selected);
    return (
      <div className={`project-inline${selected ? ' bound' : ''}`}>
        <button
          type="button"
          className={`project-pill-btn${selected ? ' active' : ''}`}
          aria-expanded={open}
          aria-label="本次关联项目"
          title={current ? `当前关联项目：${current.name}` : '关联项目上下文'}
          disabled={!sessionId}
          onClick={() => setOpen(v => !v)}
        >
          <Icon name="projects" size={14} />
          {!compact && current && <span>{current.name}</span>}
          {compact && current && <span className="project-pill-name">{current.name}</span>}
        </button>
        {open && (
          <div className="project-popover" role="dialog" aria-label="选择关联项目">
            <select
              aria-label="本次关联项目"
              disabled={!sessionId}
              value={selected}
              onChange={event => bind(event.target.value)}
            >
              <option value="">不关联项目</option>
              {projects.map(item => (
                <option key={item.id} value={item.id}>
                  {item.name} · {item.id.slice(0, 6)}{item.status !== 'active' ? '（暂停或结束）' : ''}
                </option>
              ))}
            </select>
            {projects.length === 0 && <small className="quiet">暂无项目，可在「记忆与画像 → 项目空间」中新建。</small>}
            {error && <small role="alert" className="error-inline">{error}</small>}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="project-selector">
      <label>
        本次关联项目
        <select aria-label="本次关联项目" disabled={!sessionId} value={selected} onChange={event => bind(event.target.value)}>
          <option value="">不关联项目</option>
          {projects.map(item => (
            <option key={item.id} value={item.id}>
              {item.name} · {item.id.slice(0, 6)}{item.status !== 'active' ? '（暂停或结束）' : ''}
            </option>
          ))}
        </select>
      </label>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}

export function ProjectsPanel({ sessionId }: { sessionId: string }) {
  const [projects, setProjects] = useState<ProjectView[]>([]);
  const [sources, setSources] = useState<SourceView[]>([]);
  const [selected, setSelected] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [showShare, setShowShare] = useState(false);

  const [name, setName] = useState('');
  const [goal, setGoal] = useState('');
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [kind, setKind] = useState<SourceShare['kind']>('text');
  const [category, setCategory] = useState<SourceShare['category']>('material');
  const [expires, setExpires] = useState('');
  const [sensitive, setSensitive] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState('');
  const [correction, setCorrection] = useState('');
  const [delegations, setDelegations] = useState<Array<{ id: string; status?: string; spec: { goal: string } }>>([]);
  const ids = useRef({ create: crypto.randomUUID(), share: crypto.randomUUID() });

  const refresh = async () => {
    const [p, s] = await Promise.all([request('project.list', {}), request('source.list', {})]);
    setProjects(p);
    setSources(s);
  };

  useEffect(() => {
    void refresh().catch(e => setError(errorText(e)));
  }, []);

  useEffect(() => {
    let alive = true;
    if (selected) {
      void request('project.get', { project_id: selected })
        .then(v => { if (alive) setDelegations(v.delegations); })
        .catch(e => { if (alive) setError(errorText(e)); });
    } else {
      setDelegations([]);
    }
    return () => { alive = false; };
  }, [selected, sources]);

  const perform = async (fn: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    try {
      await fn();
      await refresh();
      setError('');
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const share = async () => {
    const scope = selected ? { project_id: selected } : { session_id: sessionId };
    const options = {
      ...scope,
      title,
      category,
      sensitive_confirmed: sensitive,
      expires_at: expires ? new Date(expires).getTime() / 1000 : null,
    };
    if (kind === 'file') await window.lobuddy?.pickSource(options);
    else await request('source.share', { ...options, kind, text: kind === 'text' ? text : '', locator: kind === 'url' ? text : '' }, ids.current.share);
    ids.current.share = crypto.randomUUID();
    setText('');
    setTitle('');
    setSensitive(false);
    setShowShare(false);
  };

  const selectedProject = projects.find(p => p.id === selected);
  const shared = sources.filter(s => (selected ? s.project_id === selected : s.session_id === sessionId));

  const projectPager = usePagination(projects, DEFAULT_PAGE_SIZE);
  const sourcePager = usePagination(shared, DEFAULT_PAGE_SIZE, selected || sessionId);

  return (
    <section className="dossier-canvas" aria-label="项目空间">
      {error && <p className="error" role="alert">{error}</p>}

      {/* Top Header */}
      <div className="cap-summary-bar">
        <div>
          <h2>项目空间（{projects.length}）</h2>
          <p>把正在推进的事情分成独立工作区，只使用你明确分享给她的材料，项目之间互不串扰。</p>
        </div>
        <div className="dossier-head-actions">
          <button type="button" className="secondary-btn small" onClick={() => setShowShare(v => !v)}>
            {showShare ? '收起分享' : '+ 分享材料'}
          </button>
          <button type="button" className="primary small" onClick={() => setShowCreate(v => !v)}>
            <Icon name="plus" size={14} />
            <span>{showCreate ? '收起' : '新建项目'}</span>
          </button>
        </div>
      </div>

      {/* Collapsible New Project Form */}
      {showCreate && (
        <div className="quiet-form-sheet detail-stack">
          <div className="fields">
            <Field label="项目名称">
              <input
                value={name}
                placeholder="例如：Lobuddy 桌面伴侣 / 2026 求职"
                onChange={e => { setName(e.target.value); ids.current.create = crypto.randomUUID(); }}
              />
            </Field>
            <div className="field-wide">
              <Field label="项目目标与背景">
                <textarea
                  rows={2}
                  value={goal}
                  placeholder="简要说明这个项目要完成什么"
                  onChange={e => { setGoal(e.target.value); ids.current.create = crypto.randomUUID(); }}
                />
              </Field>
            </div>
          </div>
          <Actions>
            <button
              className="primary small"
              disabled={busy || !name.trim()}
              onClick={() => void perform(async () => {
                const item = await request('project.create', { name, goal }, ids.current.create);
                setSelected(item.id);
                setName('');
                setGoal('');
                setShowCreate(false);
                ids.current.create = crypto.randomUUID();
              })}
            >
              建立项目
            </button>
            <button type="button" className="secondary-btn small" onClick={() => setShowCreate(false)}>取消</button>
          </Actions>
        </div>
      )}

      {/* Arc-style 2-column Project Cards (10 per page!) */}
      <div className="project-card-grid">
        <article
          className={`arc-project-card${selected === '' ? ' is-selected' : ''}`}
          onClick={() => { setSelected(''); ids.current.share = crypto.randomUUID(); }}
        >
          <div className="arc-card-wash" style={{ background: 'linear-gradient(90deg, var(--accent), transparent)' }} />
          <div className="arc-card-body">
            <div className="arc-card-top">
              <span className="pillar-icon tone-blue"><Icon name="chat" size={16} /></span>
              {selected === '' && <span className="cap-status-pill is-on">当前查看</span>}
            </div>
            <h3>仅当前会话</h3>
            <p>临时分享给本次对话的文字、文件或链接，默认一天后自动淡出。</p>
            <div className="cap-card-foot">
              <span>临时上下文</span>
              <span>{sources.filter(s => !s.project_id && s.session_id === sessionId).length} 份材料</span>
            </div>
          </div>
        </article>

        {projectPager.pageItems.map((item, idx) => {
          const color = PROJECT_COLORS[idx % PROJECT_COLORS.length]!;
          const isSel = selected === item.id;
          const docCount = sources.filter(s => s.project_id === item.id).length;
          return (
            <article
              key={item.id}
              className={`arc-project-card${isSel ? ' is-selected' : ''}`}
              onClick={() => { setSelected(item.id); ids.current.share = crypto.randomUUID(); }}
            >
              <div className="arc-card-wash" style={{ background: `linear-gradient(90deg, ${color}, transparent)` }} />
              <div className="arc-card-body">
                <div className="arc-card-top">
                  <span className="pillar-icon" style={{ background: `color-mix(in srgb, ${color} 15%, transparent)`, color }}>
                    <Icon name="folder" size={16} />
                  </span>
                  <div className="arc-card-badges">
                    <select
                      aria-label="项目状态"
                      className="arc-status-select"
                      value={item.status || 'active'}
                      onClick={e => e.stopPropagation()}
                      onChange={e => {
                        const value = e.target.value as 'active' | 'paused' | 'completed';
                        void perform(() => request('project.edit', {
                          project_id: item.id,
                          revision: item.revision || 1,
                          name: item.name,
                          goal: item.goal || '',
                          status: value,
                        }));
                      }}
                    >
                      <option value="active">进行中</option>
                      <option value="paused">暂放</option>
                      <option value="completed">已结束</option>
                    </select>
                  </div>
                </div>
                <h3>{item.name}</h3>
                <p>{item.goal || '尚未填写项目目标，点击下方「分享材料」补充资料。'}</p>
                <div className="cap-card-foot">
                  <span>{docCount} 份已分享材料</span>
                  <span>{isSel ? '正在查看' : '点击切换'}</span>
                </div>
              </div>
            </article>
          );
        })}
      </div>

      <PaginationBar
        page={projectPager.page}
        totalPages={projectPager.totalPages}
        total={projectPager.total}
        pageSize={projectPager.pageSize}
        onChange={projectPager.setPage}
      />

      {/* Collapsible Share Material Form */}
      {showShare && (
        <div className="quiet-form-sheet detail-stack" onChange={() => { ids.current.share = crypto.randomUUID(); }}>
          <div className="fields">
            <Field label="分享标题"><input value={title} onChange={e => setTitle(e.target.value)} placeholder="给这份材料起个标题" /></Field>
            <Field label="分享方式">
              <select value={kind} onChange={e => setKind(e.target.value as SourceShare['kind'])}>
                <option value="text">粘贴文字</option>
                <option value="file">选择文本文件</option>
                <option value="url">提交链接</option>
              </select>
            </Field>
            <Field label="内容用途">
              <select value={category} onChange={e => setCategory(e.target.value as SourceShare['category'])}>
                {Object.entries(LABELS).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
              </select>
            </Field>
            <Field label="使用到什么时候（可选）">
              <input aria-label="使用到什么时候" type="datetime-local" value={expires} onChange={e => setExpires(e.target.value)} />
            </Field>
          </div>
          {kind !== 'file' && (
            <Field label={kind === 'url' ? '来源链接' : '分享内容'}>
              <textarea rows={3} value={text} onChange={e => setText(e.target.value)} />
            </Field>
          )}
          <div className="rows">
            <Row label="我明确同意将本项敏感内容用于所选范围（密钥仍不可保存）">
              <input type="checkbox" checked={sensitive} onChange={e => setSensitive(e.target.checked)} />
            </Row>
          </div>
          <Actions>
            <button
              className="primary small"
              disabled={busy || !title.trim() || (!selected && !sessionId) || (category === 'recent' && !expires)}
              onClick={() => void perform(share)}
            >
              {kind === 'file' ? '选择文件并分享' : `确认分享到「${selectedProject ? selectedProject.name : '当前会话'}」`}
            </button>
            <button type="button" className="secondary-btn small" onClick={() => setShowShare(false)}>取消</button>
          </Actions>
        </div>
      )}

      {/* Scoped Shared Materials (10 per page!) */}
      <section className="hairline-section">
        <header className="hairline-section-head">
          <div>
            <h2>{selectedProject ? `「${selectedProject.name}」的已分享材料` : '当前会话的已分享材料'}</h2>
            <span className="hairline-section-sub">
              共 {shared.length} 份{delegations.length > 0 ? ` · 关联 ${delegations.length} 项托付` : ''}
            </span>
          </div>
        </header>

        {shared.length > 0 ? (
          <>
            <div className="hairline-list">
              {sourcePager.pageItems.map(item => (
                <article className="source-hairline-item" key={item.id}>
                  <div className="source-hairline-head">
                    <h4>{item.title}</h4>
                    <Chip tone={item.status === 'forgotten' || item.status === 'missing' ? 'danger' : item.status === 'changed' || item.status === 'expired' ? 'warning' : 'accent'}>
                      {LABELS[item.category]} · {STATUS_TEXT[item.status || 'active']}
                    </Chip>
                  </div>
                  <p className="source-hairline-body">{item.text}</p>
                  <div className="source-hairline-foot">
                    <Meta>
                      {item.locator || '主动分享'} · {new Date(item.created_at * 1000).toLocaleString()}
                      {item.expires_at ? ` · 有效至 ${new Date(item.expires_at * 1000).toLocaleString()}` : ''}
                    </Meta>
                    {item.status !== 'forgotten' && (
                      <div className="source-hairline-actions">
                        {item.kind === 'text' && (
                          <button type="button" className="quiet-link" onClick={() => { setEditing(item.id); setCorrection(item.text); }}>
                            纠正
                          </button>
                        )}
                        <select
                          aria-label="调整归属项目"
                          className="arc-status-select"
                          value={item.project_id || ''}
                          onChange={e => {
                            const project_id = e.target.value;
                            void perform(() => request('source.move', {
                              source_id: item.id,
                              revision: item.revision || 1,
                              project_id,
                              session_id: project_id ? '' : sessionId,
                            }));
                          }}
                        >
                          <option value="">当前会话</option>
                          {projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                        </select>
                        <button
                          type="button"
                          className="quiet-link danger"
                          disabled={busy}
                          onClick={() => void perform(() => request('source.forget', { source_id: item.id, revision: item.revision || 1 }))}
                        >
                          遗忘
                        </button>
                      </div>
                    )}
                  </div>
                  {editing === item.id && (
                    <div className="detail-stack" style={{ marginTop: 8 }}>
                      <textarea rows={3} aria-label="纠正后的内容" value={correction} onChange={e => setCorrection(e.target.value)} />
                      <Actions>
                        <button
                          className="primary small"
                          disabled={busy}
                          onClick={() => void perform(async () => {
                            await request('source.correct', { source_id: item.id, revision: item.revision || 1, text: correction, sensitive_confirmed: sensitive });
                            setEditing('');
                          })}
                        >
                          保存纠正
                        </button>
                        <button type="button" className="secondary-btn small" onClick={() => setEditing('')}>取消</button>
                      </Actions>
                    </div>
                  )}
                </article>
              ))}
            </div>
            <PaginationBar
              page={sourcePager.page}
              totalPages={sourcePager.totalPages}
              total={sourcePager.total}
              pageSize={sourcePager.pageSize}
              onChange={sourcePager.setPage}
            />
          </>
        ) : (
          <Empty>这个范围下还没有分享的材料。</Empty>
        )}
      </section>
    </section>
  );
}
