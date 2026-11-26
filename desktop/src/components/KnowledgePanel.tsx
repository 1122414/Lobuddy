import { WorkflowPanel } from './WorkflowPanel';
import { SkillVersions } from './SkillVersions';
import { TopicPanel } from './TopicPanel';
import { RelationshipPanel } from './RelationshipPanel';
import { useEffect, useState } from 'react';
import type { MemoryItem, MemoryType, OnboardingView, SkillCandidate, SkillDetail, SkillRecord } from '../../../shared/desktop-protocol';
import { errorText, request } from '../api';
import { Actions, Card, Chip, Disclosure, Empty, Field, Meta, PageShell } from './ui';

const PERSONA_NAMES = { banter: '松弛损友', buddy: '日常搭子', calm: '冷静老友' } as const;
const SCHEDULE_NAMES = { early: '早起型', regular: '常规作息', night_owl: '夜猫子' } as const;
const CHECKIN_NAMES = { quiet: '安静为主', twice_daily: '早晚碰头', casual: '随缘聊几句' } as const;

const kinds: Record<MemoryType, string> = {
  user_profile: '关于你', system_profile: '关于我', project_memory: '项目',
  conversation_summary: '对话摘要', episodic_memory: '共同经历', procedural_memory: '做事习惯',
};
const sourceName = (source?: string) => ({ manual: '你亲自记录', app_event: '应用内共同经历', bootstrap: '初始设定', migration: '旧版导入', strong_signal: '对话中明确告知', ai_patch: '对话中确认', auto: '任务中积累', import: '导入' }[source || ''] || source || '未注明');
const statuses: Record<string, string> = { active: '已启用', disabled: '已停用', draft: '草稿', needs_review: '待确认', archived: '已归档', deprecated: '已失效' };
const statusTone = (status?: string) => status === 'active' ? 'success' : status === 'needs_review' ? 'warning' : 'neutral';
export type Page = 'briefing' | 'projects' | 'notifications' | 'delegations' | 'chat' | 'tasks' | 'memory' | 'skills' | 'history' | 'progress' | 'settings' | 'focus' | 'appearance' | 'companionship';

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
  const action = async (work: () => Promise<unknown>, message = '已保存，后续对话会使用更新后的内容。') => {
    if (busy) return;
    setBusy(true); setError(''); setNotice('');
    try { await work(); await refresh(); setNotice(message); } catch (error) { setError(errorText(error)); }
    finally { setBusy(false); }
  };
  const openMemory = (item: MemoryItem) => { setMemory(item); setRemoving(false); setNotice(''); };
  const filtered = (value: string) => value.toLowerCase().includes(query.toLowerCase());
  const isMemory = page === 'memory';
  const create = () => { setNotice(''); setRemoving(false); setCandidate(null);
    if (isMemory) setMemory({ id: '', memory_type: 'user_profile', title: '', content: '', source: 'manual' });
    else setSkill({ record: { id: '', name: '', path: '', description: '' }, content: '---\nname: my-skill\ndescription: 描述适用的任务\n---\n\n## When to use\nUse this skill when the user asks for ...\n\n## Steps\n1. 描述执行步骤。\n' });
  };

  const list = <div className="item-list knowledge-list">
    {isMemory ? memories.filter(item => filtered(item.title + item.content)).map(item => <button className={`item knowledge-card ${memory?.id === item.id ? 'selected' : ''}`} key={item.id} onClick={() => openMemory(item)}>
      <span className="item-head"><span className="item-title">{item.title || '一段记忆'}</span><Chip tone={statusTone(item.status || 'active')}>{kinds[item.memory_type]} · {statuses[item.status || 'active']}</Chip></span>
      <span className="item-body">{item.content}</span>
      <Meta>来源：{sourceName(item.source)} · {item.updated_at?.slice(0, 10)}</Meta>
    </button>)
      : <>{skills.filter(item => filtered(item.name + item.description)).map(item => <button className={`item knowledge-card ${skill?.record.id === item.id ? 'selected' : ''}`} key={item.id} onClick={() => void action(async () => { setSkill(await request('skill.get', { skill_id: item.id })); setCandidate(null); }, '')}>
        <span className="item-head"><span className="item-title">{item.name}</span><Chip tone={statusTone(item.status || 'draft')}>{statuses[item.status || 'draft']} · v{item.version || 1}</Chip></span>
        <span className="item-body">{item.description}</span>
        <Meta>来源：{sourceName(item.source)} · 成功 {item.success_count || 0} 次</Meta>
      </button>)}
        {candidates.map(item => <button className={`item knowledge-card ${candidate?.id === item.id ? 'selected' : ''}`} key={item.id} onClick={() => { setCandidate(item); setSkill(null); }}>
          <span className="item-head"><span className="item-title">{item.title}</span><Chip tone="warning">待审核的候选技能</Chip></span>
          <span className="item-body">{item.rationale}</span>
        </button>)}</>}
    {(isMemory ? memories.length : skills.length + candidates.length) === 0 && <Empty>还没有记录，从右上角添加第一条吧。</Empty>}
  </div>;

  const detail = isMemory && memory ? <Card title={memory.id ? '这条记忆' : '一条新的记忆'}>
    <form key={memory.id} onSubmit={event => { event.preventDefault(); void action(async () => setMemory(await request('memory.save', { memory_id: memory.id || null, memory_type: memory.memory_type, title: memory.title || '', content: memory.content }))); }}>
      <div className="fields">
        <Field label="分类"><select aria-label="分类" value={memory.memory_type} onChange={event => setMemory({ ...memory, memory_type: event.target.value as MemoryType })}>{Object.entries(kinds).map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></Field>
        <Field label="标题"><input maxLength={100} value={memory.title || ''} onChange={event => setMemory({ ...memory, title: event.target.value })} /></Field>
      </div>
      <Field label="记忆内容"><textarea aria-label="记忆内容" required maxLength={2000} rows={7} value={memory.content} onChange={event => setMemory({ ...memory, content: event.target.value })} /></Field>
      {memory.id && <Disclosure summary="查看来源"><dl className="kv"><dt>记录 ID</dt><dd>{memory.id}</dd><dt>来源</dt><dd>{sourceName(memory.source)}</dd><dt>会话 ID</dt><dd>{memory.source_session_id || '手动添加'}</dd><dt>消息 ID</dt><dd>{memory.source_message_id || '—'}</dd><dt>可信度</dt><dd>{Math.round((memory.confidence || 0) * 100)}%</dd></dl></Disclosure>}
      <Actions align="between"><button className="primary" disabled={busy} type="submit">保存记忆</button>{memory.id && <button type="button" disabled={busy} className="danger-btn" onClick={() => setRemoving(true)}>删除记忆</button>}</Actions>
      {removing && <div className="inline-confirm" role="alert"><p>删除这条长期记忆？原始聊天记录仍会保留。</p><button type="button" className="danger-btn" disabled={busy} onClick={() => void action(async () => { await request('memory.delete', { memory_id: memory.id }); setMemory(null); setRemoving(false); }, '记忆已删除。')}>确认删除</button><button type="button" className="secondary-btn" onClick={() => setRemoving(false)}>保留</button></div>}
    </form>
  </Card> : !isMemory && skill ? <Card title={skill.record.id ? '技能详情' : '新技能'}>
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
  </Card> : !isMemory && candidate ? <Card title="审核候选技能" description={candidate.rationale}>
    <Meta>证据类型：{candidate.source_kind} · 修订 {candidate.revision} · 来源会话：{candidate.source_session_id || '—'}</Meta>
    <pre>{JSON.stringify(candidate.evidence, null, 2)}</pre>
    <pre>{candidate.proposed_content}</pre>
    <Actions><button className="primary" disabled={busy} onClick={() => void action(async () => { await request('skill.candidate.resolve', { candidate_id: candidate.id, approved: true }); setCandidate(null); }, '技能已审核并启用。')}>审核并启用</button><button className="secondary-btn" disabled={busy} onClick={() => void action(async () => { await request('skill.candidate.resolve', { candidate_id: candidate.id, approved: false }); setCandidate(null); }, '已拒绝候选技能。')}>拒绝候选</button></Actions>
  </Card> : <Card><Empty title={`选择一条${isMemory ? '记忆' : '技能'}`}>查看内容、来源，或做一点调整。</Empty></Card>;

  return <PageShell className="page-wide knowledge" label={isMemory ? '记忆管理' : '技能管理'}
    title={isMemory ? '慢慢了解彼此' : '越来越懂你的做事方式'}
    description={isMemory ? '你可以随时纠正或删除我记住的内容。' : '只有已启用的技能会参与对话，停用后仍可恢复。'}
    actions={<button className="primary" onClick={create}>{isMemory ? '添加记忆' : '添加技能'}</button>}>
    {error && <p className="error" role="alert">{error}</p>}{notice && <p className="notice" role="status">{notice}</p>}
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
    <div className="split">
      <div className="detail-stack">
        <input className="search-input" type="search" aria-label="筛选" placeholder={isMemory ? '查找记忆内容' : '查找技能'} value={query} onChange={event => setQuery(event.target.value)} />
        {list}
      </div>
      <div className="split-detail">{detail}</div>
    </div>
    {isMemory ? <><RelationshipPanel /><TopicPanel /></> : <WorkflowPanel />}
  </PageShell>;
}
