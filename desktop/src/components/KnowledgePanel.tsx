import { WorkflowPanel } from './WorkflowPanel';
import { SkillVersions } from './SkillVersions';
import { TopicPanel } from './TopicPanel';
import { RelationshipPanel } from './RelationshipPanel';
import { useEffect, useMemo, useState } from 'react';
import type { MemoryItem, MemoryType, OnboardingView, SkillCandidate, SkillDetail, SkillRecord } from '../../../shared/desktop-protocol';
import { errorText, request } from '../api';
import { Icon } from './Icon';
import { Actions, Card, Chip, Disclosure, Empty, Field, Meta, PageShell } from './ui';

const PERSONA_NAMES = { banter: '松弛损友', buddy: '日常搭子', calm: '冷静老友' } as const;
const SCHEDULE_NAMES = { early: '早起型', regular: '常规作息', night_owl: '夜猫子' } as const;
const CHECKIN_NAMES = { quiet: '安静为主', twice_daily: '早晚碰头', casual: '随缘聊几句' } as const;

const MEMORY_ORDER: MemoryType[] = [
  'user_profile',
  'system_profile',
  'procedural_memory',
  'episodic_memory',
  'project_memory',
  'conversation_summary',
];

const kinds: Record<MemoryType, string> = {
  user_profile: '关于你',
  system_profile: '关于我',
  project_memory: '项目',
  conversation_summary: '对话摘要',
  episodic_memory: '共同经历',
  procedural_memory: '做事习惯',
};

const kindMeta: Record<MemoryType, { hint: string; tone: 'accent' | 'warning' | 'success' | 'neutral' }> = {
  user_profile: { hint: '你的偏好、兴趣与生活轮廓', tone: 'accent' },
  system_profile: { hint: '你给我的名字、角色与定位', tone: 'warning' },
  procedural_memory: { hint: '约定好的回复与协作习惯', tone: 'success' },
  episodic_memory: { hint: '一起经历过的小事，以及归档保存的搜索/速报资料（同步至 workspace/KNOWLEDGE.md）', tone: 'accent' },
  project_memory: { hint: '正在推进的事项背景', tone: 'accent' },
  conversation_summary: { hint: '长对话沉淀下来的脉络', tone: 'neutral' },
};

const sourceName = (source?: string) => ({ manual: '你亲自记录', knowledge_archive: '资料知识库归档', app_event: '应用内共同经历', bootstrap: '初始设定', migration: '旧版导入', strong_signal: '对话中明确告知', ai_patch: '对话中确认', auto: '任务中积累', import: '导入' }[source || ''] || source || '未注明');
const statuses: Record<string, string> = { active: '已启用', disabled: '已停用', draft: '草稿', needs_review: '待确认', archived: '已归档', deprecated: '已失效' };
const statusTone = (status?: string) => status === 'active' ? 'success' : status === 'needs_review' ? 'warning' : 'neutral';
const formatMemoryDate = (iso?: string) => {
  if (!iso) return '';
  const date = iso.slice(0, 10);
  const year = String(new Date().getFullYear());
  return date.startsWith(`${year}-`) ? date.slice(5) : date;
};

const isKnowledgeArchiveItem = (item: MemoryItem) =>
  item.source === 'knowledge_archive' || (item.title || '').startsWith('资料 ·');

function extractArchiveSource(content: string): { sourceLabel?: string; url?: string } {
  let sourceLabel: string | undefined;
  let url: string | undefined;
  for (const line of content.split('\n')) {
    const trimmed = line.trim();
    if (!sourceLabel && trimmed.startsWith('来源：')) {
      sourceLabel = trimmed.slice(3).trim();
    } else if (!url && trimmed.startsWith('链接：')) {
      const candidate = trimmed.slice(3).trim();
      if (/^https?:\/\//i.test(candidate)) url = candidate;
    }
  }
  return { sourceLabel, url };
}

export type Page = 'briefing' | 'daily-report' | 'projects' | 'notifications' | 'delegations' | 'chat' | 'tasks' | 'memory' | 'skills' | 'history' | 'progress' | 'settings' | 'focus' | 'appearance' | 'companionship';

export function KnowledgePanel({
  page,
  onboarding,
  onEditOnboarding,
}: {
  page: 'memory' | 'skills';
  onboarding?: OnboardingView | null;
  onEditOnboarding?: () => void;
}) {
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [skills, setSkills] = useState<SkillRecord[]>([]);
  const [candidates, setCandidates] = useState<SkillCandidate[]>([]);
  const [query, setQuery] = useState('');
  const [activeKind, setActiveKind] = useState<'all' | 'knowledge_archive' | MemoryType>('all');
  const [memory, setMemory] = useState<MemoryItem | null>(null);
  const [skill, setSkill] = useState<SkillDetail | null>(null);
  const [candidate, setCandidate] = useState<SkillCandidate | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [removing, setRemoving] = useState(false);
  const refresh = async () => {
    const [m, s, c] = await Promise.all([request('memory.list', {}), request('skill.list', {}), request('skill.candidates', {})]);
    setMemories(m); setSkills(s); setCandidates(c);
  };
  useEffect(() => { let alive = true;
    Promise.all([request('memory.list', {}), request('skill.list', {}), request('skill.candidates', {})]).then(([m, s, c]) => {
      if (alive) { setMemories(m); setSkills(s); setCandidates(c); }
    }).catch(error => { if (alive) setError(errorText(error)); });
    return () => { alive = false; };
  }, []);

  const isMemory = page === 'memory';

  useEffect(() => {
    if (!isMemory || !memory) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busy) {
        setMemory(null);
        setRemoving(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isMemory, memory, busy]);

  const action = async (work: () => Promise<unknown>, message = '已保存，后续对话会使用更新后的内容。') => {
    if (busy) return;
    setBusy(true); setError(''); setNotice('');
    try { await work(); await refresh(); setNotice(message); } catch (error) { setError(errorText(error)); }
    finally { setBusy(false); }
  };
  const openMemory = (item: MemoryItem) => { setMemory(item); setRemoving(false); setNotice(''); setError(''); };
  const closeMemory = () => { if (busy) return; setMemory(null); setRemoving(false); };
  const filtered = (value: string) => value.toLowerCase().includes(query.trim().toLowerCase());
  const create = () => { setNotice(''); setError(''); setRemoving(false); setCandidate(null);
    if (isMemory) setMemory({ id: '', memory_type: activeKind === 'all' || activeKind === 'knowledge_archive' ? 'user_profile' : activeKind, title: '', content: '', source: 'manual' });
    else setSkill({ record: { id: '', name: '', path: '', description: '' }, content: '---\nname: my-skill\ndescription: 描述适用的任务\n---\n\n## When to use\nUse this skill when the user asks for ...\n\n## Steps\n1. 描述执行步骤。\n' });
  };

  const archiveItems = useMemo(
    () => memories.filter(item => isKnowledgeArchiveItem(item) && filtered(`${item.title || ''} ${item.content}`)),
    [memories, query],
  );
  const totalArchiveCount = useMemo(
    () => memories.filter(isKnowledgeArchiveItem).length,
    [memories],
  );

  const memoryCounts = useMemo(() => {
    const counts = new Map<MemoryType, number>();
    for (const item of memories) {
      if (isKnowledgeArchiveItem(item)) continue;
      counts.set(item.memory_type, (counts.get(item.memory_type) || 0) + 1);
    }
    return counts;
  }, [memories]);

  const visibleKinds = useMemo(
    () => MEMORY_ORDER.filter(kind => (memoryCounts.get(kind) || 0) > 0),
    [memoryCounts],
  );

  const memoryGroups = useMemo(() => {
    if (activeKind === 'knowledge_archive') return [];
    const matched = memories.filter(item => {
      if (isKnowledgeArchiveItem(item)) return false;
      if (activeKind !== 'all' && item.memory_type !== activeKind) return false;
      return filtered(`${item.title || ''} ${item.content}`);
    });
    return MEMORY_ORDER
      .map(type => ({ type, items: matched.filter(item => item.memory_type === type) }))
      .filter(group => group.items.length > 0);
  }, [memories, activeKind, query]);

  const balancedColumns = useMemo(() => {
    const left: typeof memoryGroups = [];
    const right: typeof memoryGroups = [];
    let leftWeight = 0;
    let rightWeight = 0;
    for (const group of memoryGroups) {
      const weight = group.items.length + 1.2;
      if (leftWeight <= rightWeight) {
        left.push(group);
        leftWeight += weight;
      } else {
        right.push(group);
        rightWeight += weight;
      }
    }
    return [left, right] as const;
  }, [memoryGroups]);

  const renderChapter = (group: { type: MemoryType; items: MemoryItem[] }, wide = false) => {
    const meta = kindMeta[group.type];
    return (
      <section className={`memory-chapter tone-${meta.tone} ${wide ? 'is-wide' : ''}`} key={group.type}>
        <header className="memory-chapter-head">
          <div className="memory-chapter-title-wrap">
            <span className={`memory-dot tone-${meta.tone}`} aria-hidden="true" />
            <div>
              <h3>{kinds[group.type]}</h3>
              <p>{meta.hint}</p>
            </div>
          </div>
          <span className="memory-chapter-count">{group.items.length}</span>
        </header>
        <div className="memory-entries knowledge-list">
          {group.items.map(item => {
            const status = item.status || 'active';
            const dateLabel = formatMemoryDate(item.updated_at);
            return (
              <button
                type="button"
                key={item.id}
                className={`memory-entry knowledge-card ${memory?.id === item.id ? 'selected' : ''}`}
                onClick={() => openMemory(item)}
              >
                <span className="memory-entry-main">
                  <span className="memory-entry-top">
                    <span className="memory-entry-title">{item.title || '一段记忆'}</span>
                    {status !== 'active' && <Chip tone={statusTone(status)}>{statuses[status] || status}</Chip>}
                  </span>
                  <span className="memory-entry-body">{item.content}</span>
                  <span className="memory-entry-meta">
                    {sourceName(item.source)}
                    {dateLabel ? ` · ${dateLabel}` : ''}
                  </span>
                </span>
                <span className="memory-entry-chevron" aria-hidden="true">
                  <Icon name="chevron-right" size={15} />
                </span>
              </button>
            );
          })}
        </div>
      </section>
    );
  };

  const archiveChapter = (activeKind === 'all' || activeKind === 'knowledge_archive') ? (
    <section className="memory-chapter tone-accent is-wide" key="knowledge_archive">
      <header className="memory-chapter-head">
        <div className="memory-chapter-title-wrap">
          <span className="memory-dot tone-accent" aria-hidden="true" />
          <div>
            <h3>资料知识库（本地 KNOWLEDGE.md）</h3>
            <p>联网搜索与关注速报归档后的资料保存在 SQLite 并实时同步到本机 workspace/KNOWLEDGE.md，附带信息源链接，后续对话会自动召回。</p>
          </div>
        </div>
        <span className="memory-chapter-count">{archiveItems.length}</span>
      </header>
      {archiveItems.length === 0 ? (
        <div style={{ padding: '8px 4px' }}>
          <p className="quiet">
            {totalArchiveCount === 0
              ? '知识库还是空的：在「管家简报 → 关注速报」点「存知识库」，或在聊天搜到新资料后让我帮你归档，就会显示在这里并生成 workspace/KNOWLEDGE.md。'
              : '没有匹配当前搜索关键词的知识库条目。'}
          </p>
        </div>
      ) : (
        <div className="memory-entries knowledge-list">
          {archiveItems.map(item => {
            const meta = extractArchiveSource(item.content);
            const dateLabel = formatMemoryDate(item.updated_at);
            return (
              <div
                key={item.id}
                className={`memory-entry knowledge-card ${memory?.id === item.id ? 'selected' : ''}`}
                style={{ cursor: 'pointer' }}
                onClick={() => openMemory(item)}
              >
                <span className="memory-entry-main">
                  <span className="memory-entry-top">
                    <span className="memory-entry-title">{item.title || '归档资料'}</span>
                    {meta.sourceLabel && <Chip tone="accent">信息源 · {meta.sourceLabel}</Chip>}
                  </span>
                  <span className="memory-entry-body">{item.content}</span>
                  <span className="memory-entry-meta">
                    {dateLabel ? `归档于 ${dateLabel} · ` : ''}workspace/KNOWLEDGE.md
                    {meta.url && (
                      <>
                        {' · '}
                        <button
                          type="button"
                          className="ghost-link"
                          style={{ padding: 0, fontSize: 'inherit' }}
                          onClick={event => {
                            event.stopPropagation();
                            void window.lobuddy?.openExternal(meta.url!).catch(() => undefined);
                          }}
                        >
                          打开信息源原文
                        </button>
                      </>
                    )}
                  </span>
                </span>
                <span className="memory-entry-chevron" aria-hidden="true">
                  <Icon name="chevron-right" size={15} />
                </span>
              </div>
            );
          })}
        </div>
      )}
    </section>
  ) : null;

  const memoryBoard = (
    <section className="memory-board" aria-label="记忆手账">
      <div className="memory-toolbar">
        <div className="memory-filter-bar" role="tablist" aria-label="按分类筛选记忆">
          <button
            type="button"
            role="tab"
            aria-selected={activeKind === 'all'}
            className={`memory-filter-pill ${activeKind === 'all' ? 'active' : ''}`}
            onClick={() => setActiveKind('all')}
          >
            全部 <span>{memories.length}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeKind === 'knowledge_archive'}
            className={`memory-filter-pill ${activeKind === 'knowledge_archive' ? 'active' : ''}`}
            onClick={() => setActiveKind('knowledge_archive')}
          >
            <span className="memory-dot tone-accent" aria-hidden="true" />
            资料知识库 <span>{totalArchiveCount}</span>
          </button>
          {visibleKinds.map(kind => (
            <button
              type="button"
              role="tab"
              aria-selected={activeKind === kind}
              key={kind}
              className={`memory-filter-pill ${activeKind === kind ? 'active' : ''}`}
              onClick={() => setActiveKind(kind)}
            >
              <span className={`memory-dot tone-${kindMeta[kind].tone}`} aria-hidden="true" />
              {kinds[kind]} <span>{memoryCounts.get(kind) || 0}</span>
            </button>
          ))}
        </div>
        <div className="memory-search">
          <Icon name="search" size={15} className="memory-search-icon" />
          <input
            className="search-input"
            type="search"
            aria-label="筛选"
            placeholder="查找记忆与知识库内容"
            value={query}
            onChange={event => setQuery(event.target.value)}
          />
        </div>
      </div>

      {activeKind === 'knowledge_archive' ? (
        <div className="memory-single-column">
          {archiveChapter}
        </div>
      ) : memories.length === 0 ? (
        <div className="memory-empty-sheet">
          <Empty title="记忆手账还是空的">
            聊天的偏好和约定会慢慢沉淀在这里，你也可以手动记下第一条。
          </Empty>
          <button type="button" className="secondary-btn" onClick={create}>添加第一条记忆</button>
        </div>
      ) : memoryGroups.length === 0 && archiveItems.length === 0 ? (
        <div className="memory-empty-sheet">
          <Empty title="没有找到匹配的记忆">换个关键词，或切回「全部」分类看看。</Empty>
          <button type="button" className="secondary-btn" onClick={() => { setQuery(''); setActiveKind('all'); }}>清除筛选</button>
        </div>
      ) : (
        <>
          {archiveChapter && (
            <div className="memory-single-column" style={{ marginBottom: 14 }}>
              {archiveChapter}
            </div>
          )}
          {memoryGroups.length === 1 ? (
            <div className="memory-single-column">
              {renderChapter(memoryGroups[0], memoryGroups[0].items.length > 2)}
            </div>
          ) : memoryGroups.length > 1 ? (
            <div className="memory-columns">
              <div className="memory-column">{balancedColumns[0].map(group => renderChapter(group))}</div>
              <div className="memory-column">{balancedColumns[1].map(group => renderChapter(group))}</div>
            </div>
          ) : null}
        </>
      )}
    </section>
  );

  const memoryDrawer = isMemory && memory ? (
    <div
      className="memory-drawer-backdrop"
      onClick={event => {
        if (event.target === event.currentTarget) closeMemory();
      }}
    >
      <aside className="memory-drawer" role="dialog" aria-modal="true" aria-label={memory.id ? '编辑记忆' : '添加记忆'}>
        <header className="memory-drawer-head">
          <div className="memory-drawer-title">
            <span className={`memory-dot tone-${kindMeta[memory.memory_type].tone}`} aria-hidden="true" />
            <div>
              <h3>{memory.id ? '这条记忆' : '一条新的记忆'}</h3>
              <p>{kinds[memory.memory_type]} · {sourceName(memory.source)}</p>
            </div>
          </div>
          <button type="button" className="icon-btn memory-drawer-close" aria-label="关闭" onClick={closeMemory}>
            <Icon name="close" size={16} />
          </button>
        </header>

        <div className="memory-drawer-body">
          {error && <p className="error" role="alert">{error}</p>}
          {notice && <p className="notice" role="status">{notice}</p>}
          <form
            className="memory-drawer-form"
            key={memory.id || 'new'}
            onSubmit={event => {
              event.preventDefault();
              void action(async () => setMemory(await request('memory.save', {
                memory_id: memory.id || null,
                memory_type: memory.memory_type,
                title: memory.title || '',
                content: memory.content,
              })));
            }}
          >
            <div className="fields">
              <Field label="分类">
                <select aria-label="分类" value={memory.memory_type} onChange={event => setMemory({ ...memory, memory_type: event.target.value as MemoryType })}>
                  {MEMORY_ORDER.map(id => <option key={id} value={id}>{kinds[id]}</option>)}
                </select>
              </Field>
              <Field label="标题">
                <input maxLength={100} value={memory.title || ''} onChange={event => setMemory({ ...memory, title: event.target.value })} />
              </Field>
            </div>
            <Field label="记忆内容">
              <textarea aria-label="记忆内容" required maxLength={2000} rows={8} value={memory.content} onChange={event => setMemory({ ...memory, content: event.target.value })} />
            </Field>
            {memory.id && (
              <Disclosure summary="查看来源">
                <dl className="kv">
                  <dt>记录 ID</dt><dd>{memory.id}</dd>
                  <dt>来源</dt><dd>{sourceName(memory.source)}</dd>
                  {(() => {
                    const meta = extractArchiveSource(memory.content);
                    return (
                      <>
                        {meta.sourceLabel && <><dt>信息源</dt><dd>{meta.sourceLabel}</dd></>}
                        {meta.url && (
                          <>
                            <dt>原文链接</dt>
                            <dd>
                              <button
                                type="button"
                                className="ghost-link"
                                style={{ padding: 0 }}
                                onClick={() => void window.lobuddy?.openExternal(meta.url!).catch(() => undefined)}
                              >
                                {meta.url}
                              </button>
                            </dd>
                          </>
                        )}
                      </>
                    );
                  })()}
                  <dt>会话 ID</dt><dd>{memory.source_session_id || '手动添加'}</dd>
                  <dt>消息 ID</dt><dd>{memory.source_message_id || '—'}</dd>
                  <dt>可信度</dt><dd>{Math.round((memory.confidence || 0) * 100)}%</dd>
                </dl>
              </Disclosure>
            )}
            <Actions align="between">
              <button className="primary" disabled={busy} type="submit">保存记忆</button>
              {memory.id && <button type="button" disabled={busy} className="danger-btn" onClick={() => setRemoving(true)}>删除记忆</button>}
            </Actions>
            {removing && (
              <div className="inline-confirm" role="alert">
                <p>删除这条长期记忆？原始聊天记录仍会保留。</p>
                <button type="button" className="danger-btn" disabled={busy} onClick={() => void action(async () => { await request('memory.delete', { memory_id: memory.id }); setMemory(null); setRemoving(false); }, '记忆已删除。')}>确认删除</button>
                <button type="button" className="secondary-btn" onClick={() => setRemoving(false)}>保留</button>
              </div>
            )}
          </form>
        </div>
      </aside>
    </div>
  ) : null;

  const skillList = <div className="item-list knowledge-list">
    {skills.filter(item => filtered(item.name + item.description)).map(item => <button className={`item knowledge-card ${skill?.record.id === item.id ? 'selected' : ''}`} key={item.id} onClick={() => void action(async () => { setSkill(await request('skill.get', { skill_id: item.id })); setCandidate(null); }, '')}>
      <span className="item-head"><span className="item-title">{item.name}</span><Chip tone={statusTone(item.status || 'draft')}>{statuses[item.status || 'draft']} · v{item.version || 1}</Chip></span>
      <span className="item-body">{item.description}</span>
      <Meta>来源：{sourceName(item.source)} · 成功 {item.success_count || 0} 次</Meta>
    </button>)}
    {candidates.map(item => <button className={`item knowledge-card ${candidate?.id === item.id ? 'selected' : ''}`} key={item.id} onClick={() => { setCandidate(item); setSkill(null); }}>
      <span className="item-head"><span className="item-title">{item.title}</span><Chip tone="warning">待审核的候选技能</Chip></span>
      <span className="item-body">{item.rationale}</span>
    </button>)}
    {skills.length + candidates.length === 0 && <Empty>还没有记录，从右上角添加第一条吧。</Empty>}
  </div>;

  const skillDetail = skill ? <Card title={skill.record.id ? '技能详情' : '新技能'}>
    <form key={skill.record.id} onSubmit={event => { event.preventDefault(); void action(async () => { const record = await request('skill.save', { skill_id: skill.record.id || null, name: skill.record.name, description: skill.record.description, content: skill.content || '' }); setSkill({ record, content: skill.content }); }); }}>
      {skill.content_error && <p className="error">{skill.content_error}</p>}
      <div className="fields">
        <Field label="技能名称"><input required disabled={!!skill.record.id} pattern="[A-Za-z0-9][A-Za-z0-9_-]*" maxLength={80} value={skill.record.name} onChange={event => setSkill({ ...skill, record: { ...skill.record, name: event.target.value } })} /></Field>
        <Field label="适用场景"><input required maxLength={500} value={skill.record.description} onChange={event => setSkill({ ...skill, record: { ...skill.record, description: event.target.value } })} /></Field>
      </div>
      <Field label="技能正文" hint="保留顶部的 --- 信息区和 When to use 触发说明；不要放入密钥或危险命令。"><textarea aria-label="技能正文" className="mono" required maxLength={64000} rows={12} value={skill.content || ''} onChange={event => setSkill({ ...skill, content: event.target.value })} /></Field>
      <Disclosure summary="查看来源"><dl className="kv"><dt>记录 ID</dt><dd>{skill.record.id || '保存后生成'}</dd><dt>来源</dt><dd>{sourceName(skill.record.source || 'manual')}</dd><dt>会话 ID</dt><dd>{skill.record.source_session_id || '手动添加'}</dd></dl></Disclosure>
      <Actions><button className="primary" disabled={busy} type="submit">保存技能</button>{skill.record.id && <><button className="secondary-btn" disabled={busy} type="button" onClick={() => void action(async () => { await request('skill.toggle', { skill_id: skill.record.id, enabled: skill.record.status !== 'active' }); setSkill(await request('skill.get', { skill_id: skill.record.id })); }, skill.record.status === 'active' ? '技能已停用。' : '技能已启用。')}>{skill.record.status === 'active' ? '停用技能' : '启用技能'}</button><button className="secondary-btn" type="button" disabled={busy} onClick={() => void action(async () => { await request('skill.archive', { skill_id: skill.record.id }); setSkill(await request('skill.get', { skill_id: skill.record.id })); }, '技能已归档。')}>归档</button></>}</Actions>
      {skill.record.id && <SkillVersions id={skill.record.id} version={skill.record.version || 1} />}
    </form>
  </Card> : candidate ? <Card title="审核候选技能" description={candidate.rationale}>
    <Meta>证据类型：{candidate.source_kind} · 修订 {candidate.revision} · 来源会话：{candidate.source_session_id || '—'}</Meta>
    <pre>{JSON.stringify(candidate.evidence, null, 2)}</pre>
    <pre>{candidate.proposed_content}</pre>
    <Actions><button className="primary" disabled={busy} onClick={() => void action(async () => { await request('skill.candidate.resolve', { candidate_id: candidate.id, approved: true }); setCandidate(null); }, '技能已审核并启用。')}>审核并启用</button><button className="secondary-btn" disabled={busy} onClick={() => void action(async () => { await request('skill.candidate.resolve', { candidate_id: candidate.id, approved: false }); setCandidate(null); }, '已拒绝候选技能。')}>拒绝候选</button></Actions>
  </Card> : <Card><Empty title="选择一条技能">查看内容、来源，或做一点调整。</Empty></Card>;

  const showPageBanners = !(isMemory && memory);

  return <PageShell className="page-wide knowledge" label={isMemory ? '记忆管理' : '技能管理'}
    title={isMemory ? '慢慢了解彼此' : '越来越懂你的做事方式'}
    description={isMemory ? '你可以随时纠正或删除我记住的内容。' : '只有已启用的技能会参与对话，停用后仍可恢复。'}
    actions={<button className="primary" onClick={create}>{isMemory ? '添加记忆' : '添加技能'}</button>}>
    {showPageBanners && error && <p className="error" role="alert">{error}</p>}
    {showPageBanners && notice && <p className="notice" role="status">{notice}</p>}
    {isMemory && onboarding && (
      <Card
        title="初始画像与朋友气质"
        description={
          onboarding.profile.completed
            ? `伙伴「${onboarding.pet_name}」· ${PERSONA_NAMES[onboarding.profile.persona_preset]} · ${SCHEDULE_NAMES[onboarding.profile.schedule_rhythm]} · ${CHECKIN_NAMES[onboarding.profile.checkin_rhythm]}`
            : '还没完成 30 秒初始画像。定好朋友气质与关注方向后，日常聊起来和主动冒泡都会更合拍。'
        }
        actions={onEditOnboarding ? (
          <button type="button" className="secondary-btn" onClick={onEditOnboarding}>
            {onboarding.profile.completed ? '编辑初始画像' : '开始设置画像'}
          </button>
        ) : undefined}
      >
        {onboarding.profile.user_focus.length > 0 && (
          <div className="tag-picker">
            {onboarding.profile.user_focus.map(tag => <Chip key={tag} tone="accent">{tag}</Chip>)}
          </div>
        )}
        {onboarding.profile.user_bio && <Meta>近期近况：{onboarding.profile.user_bio}</Meta>}
      </Card>
    )}
    {isMemory ? memoryBoard : (
      <div className="split">
        <div className="detail-stack">
          <input className="search-input" type="search" aria-label="筛选" placeholder="查找技能" value={query} onChange={event => setQuery(event.target.value)} />
          {skillList}
        </div>
        <div className="split-detail">{skillDetail}</div>
      </div>
    )}
    {memoryDrawer}
    {isMemory ? <><RelationshipPanel /><TopicPanel /></> : <WorkflowPanel />}
  </PageShell>;
}
