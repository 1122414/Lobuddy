import { useEffect, useMemo, useState } from 'react';
import type {
  DailyActivityCategory,
  DailyJournalSnapshot,
  DailyReportEntry,
  ResultsByMethod,
} from '../../../shared/desktop-api';
import type {
  CompanionPreferences,
  MemoryItem,
  WatchItem,
  MemoryType,
  OnboardingView,
  ProgressOverview,
  SkillCandidate,
  SkillDetail,
  SkillRecord,
} from '../../../shared/desktop-protocol';
import { BookOpen, CalendarCheck, Gem, Sparkles, Timer } from 'lucide-react';
import { errorText, request } from '../api';
import { Icon } from './Icon';
import { DEFAULT_PAGE_SIZE, PaginationBar, usePagination } from './Pagination';
import { RelationshipPanel } from './RelationshipPanel';
import { DeskCorner } from './DeskCorner';
import { SkillVersions } from './SkillVersions';
import { TopicPanel } from './TopicPanel';
import { Actions, Chip, Disclosure, Empty, Field, Meta } from './ui';
import { WorkflowPanel } from './WorkflowPanel';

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
  project_memory: '近期重心',
  conversation_summary: '对话摘要',
  episodic_memory: '共同经历',
  procedural_memory: '沟通与习惯',
};

const kindColor: Record<MemoryType, string> = {
  user_profile: '#60a5fa',
  project_memory: '#60a5fa',
  procedural_memory: '#a78bfa',
  system_profile: '#a78bfa',
  episodic_memory: '#34d399',
  conversation_summary: '#94a3b8',
};

const sourceName = (source?: string) => ({
  manual: '你亲自记录',
  onboarding: '初始画像',
  knowledge_archive: '资料知识库',
  app_event: '应用内共同经历',
  bootstrap: '初始设定',
  migration: '旧版导入',
  strong_signal: '对话中明确告知',
  ai_patch: '对话中确认',
  auto: '任务中积累',
  import: '导入',
}[source || ''] || source || '日常积累');

const statuses: Record<string, string> = {
  active: '已启用',
  disabled: '已停用',
  draft: '草稿',
  needs_review: '待确认',
  archived: '已归档',
  deprecated: '已失效',
};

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
    if (!sourceLabel && trimmed.startsWith('来源：')) sourceLabel = trimmed.slice(3).trim();
    else if (!url && trimmed.startsWith('链接：')) {
      const candidate = trimmed.slice(3).trim();
      if (/^https?:\/\//i.test(candidate)) url = candidate;
    }
  }
  return { sourceLabel, url };
}

type PillarFilter = 'all' | 'focus' | 'habit' | 'profile' | 'knowledge_archive';

function matchesPillar(item: MemoryItem, filter: PillarFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'knowledge_archive') return isKnowledgeArchiveItem(item);
  if (isKnowledgeArchiveItem(item)) return false;
  if (filter === 'focus') return item.memory_type === 'project_memory' || item.memory_type === 'conversation_summary';
  if (filter === 'habit') return item.memory_type === 'procedural_memory' || item.memory_type === 'system_profile';
  return item.memory_type === 'user_profile' || item.memory_type === 'episodic_memory';
}

function buildSparklinePaths(hourlySeconds: number[], hourlyKeystrokes: number[]) {
  const scores = Array.from({ length: 24 }, (_, h) => (hourlySeconds[h] ?? 0) + (hourlyKeystrokes[h] ?? 0) * 0.25);
  const maxScore = Math.max(1, ...scores);
  const hasRealData = scores.some(s => s > 0);
  const normalized = hasRealData
    ? scores.map(s => s / maxScore)
    : [0.05, 0.04, 0.03, 0.03, 0.03, 0.04, 0.06, 0.12, 0.25, 0.42, 0.55, 0.48, 0.35, 0.52, 0.78, 0.92, 0.86, 0.65, 0.48, 0.42, 0.35, 0.25, 0.15, 0.08];

  const width = 260;
  const baseline = 60;
  const top = 10;
  const points = normalized.map((v, i) => ({
    x: Number(((i / 23) * width).toFixed(1)),
    y: Number((baseline - v * (baseline - top)).toFixed(1)),
  }));

  let peakIdx = 15;
  let peakVal = -1;
  normalized.forEach((v, i) => {
    if (v > peakVal) { peakVal = v; peakIdx = i; }
  });

  let d = `M ${points[0]!.x} ${points[0]!.y}`;
  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1]!;
    const curr = points[i]!;
    const midX = Number(((prev.x + curr.x) / 2).toFixed(1));
    d += ` C ${midX} ${prev.y}, ${midX} ${curr.y}, ${curr.x} ${curr.y}`;
  }
  const area = `${d} L ${width} ${baseline} L 0 ${baseline} Z`;
  const peak = points[peakIdx]!;
  const peakLabel = hasRealData
    ? `高峰 ${String(peakIdx).padStart(2, '0')}:00–${String((peakIdx + 1) % 24).padStart(2, '0')}:00`
    : '等待今日记录';
  return { line: d, area, peak, peakLabel, hasRealData };
}

const awards={
  week:{title:'七日相伴',detail:'连续 7 天相伴',icon:CalendarCheck},
  month:{title:'满月星辉',detail:'连续 30 天相伴',icon:Sparkles},
  gold:{title:'香槟金键帽',detail:'单日敲击 7,000 键',icon:Gem},
  focus:{title:'专注沙漏',detail:'累计专注 100 分钟',icon:Timer},
};

function Milestones({ name, preferences, sessionId, created }: {
  name: string; preferences: CompanionPreferences; sessionId: string; created?: string;
}) {
  type Archive=Pick<DailyReportEntry,'day'|'headline'|'totalKeystrokes'|'focusMinutes'>;
  const [reports,setReports]=useState<Archive[]>([]);
  const [timeline,setTimeline]=useState<ResultsByMethod['growth.milestones']['timeline']>([]);
  const [interests, setInterests] = useState<WatchItem[]>([]);
  useEffect(() => {
    let alive=true, revision=0;
    const load=()=>{
      const id=++revision;
      if (document.hidden) return;
      void request('growth.milestones',{}).then(value=>{
        if (alive && revision===id) setTimeline(value.timeline);
      }).catch(()=>{if (alive && revision===id) setTimeline([]);});
      void window.lobuddy?.dailyReportList().then(rows=>{
        if (alive && revision===id) setReports(rows.map(({day,headline,totalKeystrokes,focusMinutes})=>
          ({day,headline:headline.slice(0,96),totalKeystrokes,focusMinutes})));
      }).catch(()=>{if (alive && revision===id) setReports([]);});
    };
    load();
    const stop=window.lobuddy?.onDailyReportReady(load);
    const changed=window.lobuddy?.onMilestonesChanged?.(()=>{setTimeline([]);load();});
    const timer=setInterval(load,60_000);
    document.addEventListener('visibilitychange',load);
    void request('watchlist.list', {}).then(items => {
      if (alive) setInterests(items.filter(item => item.enabled));
    }).catch(() => undefined);
    return () => {
      alive=false; stop?.(); changed?.(); clearInterval(timer);
      document.removeEventListener('visibilitychange',load);
    };
  }, []);
  const start = created ? new Date(created) : undefined;
  const calendarDay = (date: Date) => Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  const days = start && Number.isFinite(start.valueOf())
    ? Math.max(1, 1 + (calendarDay(new Date()) - calendarDay(start)) / 86_400_000) : undefined;
  // The archive still shows its own maxima. It cannot restore a revoked
  // milestone, including when a report survives the original counter.
  const archive=reports.filter(row=>row.focusMinutes!==undefined);
  const keys=archive.reduce((best,row)=>Math.max(best,row.totalKeystrokes),0);
  const focus=archive.reduce((best,row)=>Math.max(best,row.focusMinutes ?? 0),0);
  return (
    <section className="memory-milestones" aria-label="相伴里程碑">
      <DeskCorner sessionId={sessionId} preferences={preferences} name={name} />
      <div>
        <h2>{days ? '相伴第 ' + days.toLocaleString() + ' 天' : '相伴里程碑'}</h2>
        <p>{timeline.length ? '近 90 天 · ' + timeline.length + ' 件桌面纪念物' : '近 90 天里，连续相伴 7 天、单日敲击 7,000 键或累计专注 100 分钟，会留下桌面纪念物。'}</p>
        {timeline.length>0 && <ol className="memory-timeline" aria-label="纪念物时间轴">
          {timeline.map(({kind,day})=>{
            const {icon:Symbol,title,detail}=awards[kind];
            const headline=reports.find(row=>row.day===day)?.headline;
            return <li key={kind} data-kind={kind}>
              <Symbol size={16} aria-hidden="true"/>
              <time dateTime={day}>{day}</time>
              <strong>{title}</strong>
              <span>{detail}</span>
              {headline!==undefined
                ? <button type="button" aria-label={'回看 '+day+' 的手账 · '+title}
                    onClick={()=>void window.lobuddy?.openRoom({page:'daily-report',day})}>
                    <BookOpen size={14}/>看手账
                  </button>
                : <small>暂无手账</small>}
              {headline && headline!=='每日活动复盘报告' && <q title={headline}>{headline}</q>}
            </li>;
          })}
        </ol>}
        {archive.length>0 && <p>手账归档 · {archive.length} 份手账中，单日最多敲击 {keys.toLocaleString()} 键，专注最长 {focus} 分钟。</p>}
        <p className="memory-interests"><strong>长期关注</strong>
          {interests.length ? interests.map(item => <span key={item.id}>{item.title}</span>) : '可以在今日手账里添加感兴趣的主题。'}
        </p>
      </div>
    </section>
  );
}

export function KnowledgePanel({
  sessionId,
  companionPreferences,
  page,
  onboarding,
  onEditOnboarding,
  companionName = 'Lobuddy',
}: {
  page: 'memory' | 'skills';
  sessionId: string;
  companionPreferences: CompanionPreferences;
  onboarding?: OnboardingView | null;
  onEditOnboarding?: () => void;
  companionName?: string;
}) {
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [skills, setSkills] = useState<SkillRecord[]>([]);
  const [candidates, setCandidates] = useState<SkillCandidate[]>([]);
  const [progress, setProgress] = useState<ProgressOverview | null>(null);
  const [journal, setJournal] = useState<DailyJournalSnapshot | null>(null);
  const [cuEnabled, setCuEnabled] = useState<boolean>(false);

  const [query, setQuery] = useState('');
  const [pillar, setPillar] = useState<PillarFilter>('all');
  const [memory, setMemory] = useState<MemoryItem | null>(null);
  const [skill, setSkill] = useState<SkillDetail | null>(null);
  const [candidate, setCandidate] = useState<SkillCandidate | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [removing, setRemoving] = useState(false);

  const refresh = async () => {
    const [m, s, c] = await Promise.all([
      request('memory.list', {}),
      request('skill.list', {}),
      request('skill.candidates', {}),
    ]);
    setMemories(m);
    setSkills(s);
    setCandidates(c);
  };

  useEffect(() => {
    let alive = true;
    void Promise.all([
      request('memory.list', {}),
      request('skill.list', {}),
      request('skill.candidates', {}),
      request('progress.get', {}).catch(() => null),
      window.lobuddy?.dailyJournalStatus?.().catch(() => null) ?? Promise.resolve(null),
      window.lobuddy?.computerUseStatus?.().catch(() => null) ?? Promise.resolve(null),
    ])
      .then(([m, s, c, p, j, cu]) => {
        if (!alive) return;
        setMemories(m);
        setSkills(s);
        setCandidates(c);
        setProgress(p);
        setJournal(j);
        if (cu) setCuEnabled(Boolean(cu.config.enabled));
      })
      .catch(err => { if (alive) setError(errorText(err)); });
    return () => { alive = false; };
  }, [onboarding?.profile.updated_at]);

  const isMemory = page === 'memory';
  const editProfile = memory?.source === 'onboarding' && onEditOnboarding;

  useEffect(() => {
    if (!memory && !skill && !candidate) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busy) {
        setMemory(null);
        setSkill(null);
        setCandidate(null);
        setRemoving(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [memory, skill, candidate, busy]);

  const runAction = async (work: () => Promise<unknown>, message = '已保存，后续对话会立即生效。') => {
    if (busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await work();
      await refresh();
      if (message) setNotice(message);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const openMemory = (item: MemoryItem) => {
    setMemory(item);
    setRemoving(false);
    setNotice('');
    setError('');
  };

  const createNew = () => {
    setNotice('');
    setError('');
    setRemoving(false);
    setCandidate(null);
    if (isMemory) {
      const defaultType: MemoryType = pillar === 'focus' ? 'project_memory' : pillar === 'habit' ? 'procedural_memory' : 'user_profile';
      setMemory({ id: '', memory_type: defaultType, title: '', content: '', source: 'manual' });
    } else {
      setSkill({
        record: { id: '', name: '', path: '', description: '' },
        content: '---\nname: my-skill\ndescription: 描述适用的任务\n---\n\n## When to use\nUse this skill when the user asks for ...\n\n## Steps\n1. 描述执行步骤。\n',
      });
    }
  };

  const qLower = query.trim().toLowerCase();

  const pillarCounts = useMemo(() => {
    let focus = 0, habit = 0, profile = 0, archive = 0;
    for (const item of memories) {
      if (isKnowledgeArchiveItem(item)) archive++;
      else if (item.memory_type === 'project_memory' || item.memory_type === 'conversation_summary') focus++;
      else if (item.memory_type === 'procedural_memory' || item.memory_type === 'system_profile') habit++;
      else profile++;
    }
    return { focus, habit, profile, archive };
  }, [memories]);

  const filteredMemories = useMemo(() => {
    return memories.filter(item => {
      if (!matchesPillar(item, pillar)) return false;
      if (!qLower) return true;
      return `${item.title || ''} ${item.content}`.toLowerCase().includes(qLower);
    });
  }, [memories, pillar, qLower]);

  const memoryPager = usePagination(filteredMemories, DEFAULT_PAGE_SIZE, `${pillar}|${qLower}`);

  const filteredSkills = useMemo(() => {
    const skillEntries = skills
      .filter(s => !qLower || `${s.name} ${s.description}`.toLowerCase().includes(qLower))
      .map(s => ({ kind: 'skill' as const, id: s.id, data: s }));
    const candEntries = candidates
      .filter(c => !qLower || `${c.title} ${c.rationale}`.toLowerCase().includes(qLower))
      .map(c => ({ kind: 'candidate' as const, id: c.id, data: c }));
    return [...candEntries, ...skillEntries];
  }, [skills, candidates, qLower]);

  const skillPager = usePagination(filteredSkills, DEFAULT_PAGE_SIZE, qLower);

  const sparkline = useMemo(
    () => buildSparklinePaths(journal?.today.hourlySeconds ?? [], journal?.today.hourlyKeystrokes ?? []),
    [journal],
  );

  const topCategories = useMemo(() => {
    const apps = journal?.today.apps ?? [];
    const map = new Map<DailyActivityCategory, number>();
    for (const a of apps) map.set(a.category, (map.get(a.category) ?? 0) + a.seconds);
    const total = [...map.values()].reduce((acc, v) => acc + v, 0);
    if (total <= 0) {
      return [
        { label: '开发构建', pct: 0, color: '#60a5fa' },
        { label: '浏览调研', pct: 0, color: '#34d399' },
        { label: '沟通写作', pct: 0, color: '#a78bfa' },
      ];
    }
    const palette = ['#60a5fa', '#34d399', '#a78bfa'];
    return [...map.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([label, secs], idx) => ({
        label,
        pct: Math.max(1, Math.round((secs / total) * 100)),
        color: palette[idx] ?? '#94a3b8',
      }));
  }, [journal]);

  const portraitText = useMemo(() => {
    if (onboarding?.profile.user_bio?.trim()) return onboarding.profile.user_bio.trim();
    const parts: string[] = [];
    if (onboarding?.profile.user_focus?.length) {
      parts.push(`近期主要关注 ${onboarding.profile.user_focus.slice(0, 4).join('、')}`);
    }
    if (onboarding?.profile.completed) {
      parts.push([PERSONA_NAMES[onboarding.profile.persona_preset], SCHEDULE_NAMES[onboarding.profile.schedule_rhythm],
        CHECKIN_NAMES[onboarding.profile.checkin_rhythm]].join(' · '));
    }
    return parts.join(' · ');
  }, [onboarding]);

  const pillarSummaries = useMemo(() => {
    const findSample = (f: PillarFilter, fallback: string) => {
      const hit = memories.find(m => matchesPillar(m, f) && m.content.trim());
      return hit ? (hit.title || hit.content).slice(0, 42) : fallback;
    };
    return {
      focus: findSample('focus', '正在推进的项目、目标与阶段脉络'),
      habit: findSample('habit', '你偏好的沟通风格、约定与协作习惯'),
      profile: findSample('profile', '个人偏好、生活轮廓与一起经历的小事'),
    };
  }, [memories]);

  const activeSkillsCount = skills.filter(s => s.status === 'active').length;

  // ==================== TAB 1: ABOUT ME (v3 Elevated Dossier) ====================
  if (isMemory) {
    return (
      <section className="dossier-canvas" aria-label="关于我与记忆档案">
        {!memory && error && <p className="error" role="alert">{error}</p>}
        {!memory && notice && <p className="notice-banner" role="status">{notice}</p>}

        {/* 1. Editorial Dossier Hero Card */}
        <section className="dossier-hero">
          <div className="dossier-hero-grid">
            <div className="dossier-hero-left">
              <div className="dossier-hero-head">
                <div className="dossier-identity">
                  <div className="dossier-ring-avatar" aria-hidden="true">
                    <svg viewBox="0 0 48 48" className="dossier-ring-svg">
                      <circle cx="24" cy="24" r="21" className="dossier-ring-track" />
                      <circle
                        cx="24"
                        cy="24"
                        r="21"
                        className="dossier-ring-progress"
                        style={{ strokeDashoffset: Math.max(12, 132 - Math.min(115, (progress?.pet.level ?? 1) * 18)) }}
                      />
                    </svg>
                    <span className="dossier-ring-letter">{(onboarding?.pet_name || companionName).slice(0, 1)}</span>
                  </div>
                  <div>
                    <div className="dossier-title-row">
                      <h1>她眼中的你</h1>
                      {progress && <span className="dossier-pill">Lv. {progress.pet.level}</span>}
                    </div>
                  </div>
                </div>
                <div className="dossier-head-actions">
                  {onEditOnboarding && (
                    <button type="button" className="quiet-link" onClick={onEditOnboarding}>
                      编辑画像
                    </button>
                  )}
                  <button type="button" className="primary small" onClick={createNew}>
                    <Icon name="plus" size={14} />
                    <span>记下一条</span>
                  </button>
                </div>
              </div>

              {portraitText && <p className="dossier-portrait-text">{portraitText}</p>}

              <div className="dossier-bond-strip">
                <span>有效记忆 <strong>{memories.length}</strong> 条</span>
                <span>资料归档 <strong>{pillarCounts.archive}</strong> 条</span>
                {progress && <span>协作记录 <strong>{progress.completed_tasks}</strong> 次</span>}
              </div>
            </div>

            {/* Right: Real 24h Focus Rhythm Sparkline */}
            <div className="dossier-rhythm-box">
              <div className="dossier-rhythm-head">
                <span>今日专注节律</span>
                <small>{sparkline.peakLabel}</small>
              </div>
              <svg viewBox="0 0 260 76" className="dossier-sparkline-svg" role="img" aria-label="24小时专注节律曲线">
                <defs>
                  <linearGradient id="lobuddyRhythmFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.32" />
                    <stop offset="100%" stopColor="var(--accent)" stopOpacity="0.02" />
                  </linearGradient>
                </defs>
                <line x1="0" y1="60" x2="260" y2="60" className="spark-axis" />
                <line x1="0" y1="34" x2="260" y2="34" className="spark-guide" />
                <path d={sparkline.area} fill="url(#lobuddyRhythmFill)" stroke="none" />
                <path d={sparkline.line} fill="none" stroke="var(--accent)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                <circle cx={sparkline.peak.x} cy={sparkline.peak.y} r="3.5" fill="var(--accent)" />
                <circle cx={sparkline.peak.x} cy={sparkline.peak.y} r="7" fill="var(--accent)" fillOpacity="0.2" />
                <text x="0" y="74" className="spark-label">08:00</text>
                <text x="86" y="74" className="spark-label">12:00</text>
                <text x="164" y="74" className="spark-label">16:00</text>
                <text x="232" y="74" className="spark-label">22:00</text>
              </svg>
              <div className="dossier-topic-weights">
                {topCategories.map(cat => (
                  <div key={cat.label} className="dossier-topic-item">
                    <span><i style={{ backgroundColor: cat.color }} />{cat.label}</span>
                    <strong>{cat.pct > 0 ? `${cat.pct}%` : '—'}</strong>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        <Milestones name={companionName} preferences={companionPreferences} sessionId={sessionId} created={progress?.pet.created_at} />
        <div className="dossier-pillars">
          <button
            type="button"
            className={`pillar-card${pillar === 'focus' ? ' is-active' : ''}`}
            onClick={() => setPillar(p => (p === 'focus' ? 'all' : 'focus'))}
          >
            <div className="pillar-head">
              <span className="pillar-icon tone-blue"><Icon name="target" size={15} /></span>
              <small>{pillarCounts.focus} 条</small>
            </div>
            <strong>近期重心</strong>
            <p>{pillarSummaries.focus}</p>
          </button>

          <button
            type="button"
            className={`pillar-card${pillar === 'habit' ? ' is-active' : ''}`}
            onClick={() => setPillar(p => (p === 'habit' ? 'all' : 'habit'))}
          >
            <div className="pillar-head">
              <span className="pillar-icon tone-violet"><Icon name="chat" size={15} /></span>
              <small>{pillarCounts.habit} 条</small>
            </div>
            <strong>沟通与习惯</strong>
            <p>{pillarSummaries.habit}</p>
          </button>

          <button
            type="button"
            className={`pillar-card${pillar === 'profile' ? ' is-active' : ''}`}
            onClick={() => setPillar(p => (p === 'profile' ? 'all' : 'profile'))}
          >
            <div className="pillar-head">
              <span className="pillar-icon tone-emerald"><Icon name="monitor" size={15} /></span>
              <small>{pillarCounts.profile} 条</small>
            </div>
            <strong>关于你与经历</strong>
            <p>{pillarSummaries.profile}</p>
          </button>
        </div>

        {/* 3. Tactile Memory Card Vault (10 items per page!) */}
        <section className="memory-vault-section" aria-label="记忆档案库">
          <div className="memory-vault-toolbar">
            <div className="memory-vault-filters" role="tablist">
              {([
                ['all', `全部 ${memories.length}`],
                ['focus', '近期重心'],
                ['habit', '沟通偏好'],
                ['profile', '关于你'],
                ['knowledge_archive', `资料库 ${pillarCounts.archive}`],
              ] as const).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={pillar === key}
                  className={pillar === key ? 'seg-btn active' : 'seg-btn'}
                  onClick={() => setPillar(key)}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="memory-search">
              <Icon name="search" size={14} className="memory-search-icon" />
              <input
                className="search-input"
                type="search"
                aria-label="搜索记忆"
                placeholder="搜索她记住的事…"
                value={query}
                onChange={e => setQuery(e.target.value)}
              />
            </div>
          </div>

          {filteredMemories.length === 0 ? (
            <div className="memory-empty-sheet">
              <Empty title={memories.length === 0 ? '记忆档案还是空的' : '没有匹配的记忆'}>
                {memories.length === 0
                  ? '日常聊天里的偏好与约定会自然沉淀在这里，也可以点「记下一条」手动补充。'
                  : '换个关键词，或切回「全部」看看。'}
              </Empty>
            </div>
          ) : (
            <>
              <div className="mem-card-grid">
                {memoryPager.pageItems.map(item => {
                  const archive = isKnowledgeArchiveItem(item);
                  const archiveMeta = archive ? extractArchiveSource(item.content) : null;
                  const barColor = archive ? '#38bdf8' : kindColor[item.memory_type];
                  const dateLabel = formatMemoryDate(item.updated_at);
                  return (
                    <article
                      key={item.id}
                      className={`mem-tactile-card${memory?.id === item.id ? ' selected' : ''}`}
                      onClick={() => openMemory(item)}
                    >
                      <span className="mem-card-bar" style={{ backgroundColor: barColor }} aria-hidden="true" />
                      <div className="mem-card-top">
                        <span className="mem-card-cat" style={{ color: barColor }}>
                          {archive ? '资料知识库' : kinds[item.memory_type]}
                        </span>
                        <span className="mem-card-actions">
                          <span>编辑</span>
                        </span>
                      </div>
                      {item.title && <h4 className="mem-card-title">{item.title}</h4>}
                      <p className="mem-card-body">{item.content}</p>
                      <div className="mem-card-foot">
                        <span>
                          {archive && archiveMeta?.sourceLabel ? archiveMeta.sourceLabel : sourceName(item.source)}
                          {dateLabel ? ` · ${dateLabel}` : ''}
                        </span>
                        {archiveMeta?.url && (
                          <button
                            type="button"
                            className="ghost-link"
                            onClick={e => {
                              e.stopPropagation();
                              void window.lobuddy?.openExternal(archiveMeta.url!).catch(() => undefined);
                            }}
                          >
                            原文 ↗
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
              <PaginationBar
                page={memoryPager.page}
                totalPages={memoryPager.totalPages}
                total={memoryPager.total}
                pageSize={memoryPager.pageSize}
                onChange={memoryPager.setPage}
              />
            </>
          )}
        </section>

        {/* Quiet Collapsible Deep Companionship Memories (Both paginated 10/page) */}
        <div className="dossier-extra-disclosures">
          <Disclosure summary="相处记忆与待确认理解（可逐条修正或遗忘）">
            <RelationshipPanel />
          </Disclosure>
          <Disclosure summary="共同经历与主动话题冷却管理">
            <TopicPanel />
          </Disclosure>
        </div>

        {/* Memory Edit Slide-Over Drawer */}
        {memory && (
          <div
            className="memory-drawer-backdrop"
            onClick={e => { if (e.target === e.currentTarget && !busy) { setMemory(null); setRemoving(false); } }}
          >
            <aside className="memory-drawer" role="dialog" aria-modal="true" aria-label={memory.id ? '编辑记忆' : '添加记忆'}>
              <header className="memory-drawer-head">
                <div className="memory-drawer-title">
                  <span className="mem-drawer-dot" style={{ backgroundColor: kindColor[memory.memory_type] }} />
                  <div>
                    <h3>{memory.id ? '这条记忆' : '记下一条新记忆'}</h3>
                    <p>{kinds[memory.memory_type]} · {sourceName(memory.source)}</p>
                  </div>
                </div>
                <button type="button" className="icon-btn" aria-label="关闭" onClick={() => { if (!busy) { setMemory(null); setRemoving(false); } }}>
                  <Icon name="close" size={16} />
                </button>
              </header>
              <div className="memory-drawer-body">
                {error && <p className="error" role="alert">{error}</p>}
                {notice && <p className="notice" role="status">{notice}</p>}
                <form
                  className="memory-drawer-form"
                  key={memory.id || 'new'}
                  onSubmit={e => {
                    e.preventDefault();
                    if (editProfile) {
                      setMemory(null);
                      setRemoving(false);
                      editProfile();
                      return;
                    }
                    void runAction(async () => {
                      const saved = await request('memory.save', {
                        memory_id: memory.id || null,
                        memory_type: memory.memory_type,
                        title: memory.title || '',
                        content: memory.content,
                      });
                      setMemory(saved);
                    });
                  }}
                >
                  {editProfile ? <p>{memory.content}</p> : <>
                    <div className="fields">
                      <Field label="分类">
                        <select value={memory.memory_type} onChange={e => setMemory({ ...memory, memory_type: e.target.value as MemoryType })}>
                          {MEMORY_ORDER.map(id => <option key={id} value={id}>{kinds[id]}</option>)}
                        </select>
                      </Field>
                      <Field label="标题">
                        <input maxLength={100} value={memory.title || ''} onChange={e => setMemory({ ...memory, title: e.target.value })} />
                      </Field>
                    </div>
                    <Field label="记忆内容">
                      <textarea required maxLength={2000} rows={7} value={memory.content} onChange={e => setMemory({ ...memory, content: e.target.value })} />
                    </Field>
                  </>}
                  {memory.id && (
                    <Disclosure summary="查看来源信息">
                      <dl className="kv">
                        <dt>来源</dt><dd>{sourceName(memory.source)}</dd>
                        <dt>会话 ID</dt><dd>{memory.source_session_id || '手动添加'}</dd>
                        <dt>可信度</dt><dd>{Math.round((memory.confidence || 0) * 100)}%</dd>
                      </dl>
                    </Disclosure>
                  )}
                  <Actions align="between">
                    <button className="primary small" disabled={busy} type="submit">{editProfile ? '编辑初始画像' : '保存记忆'}</button>
                    {memory.id && (
                      <button type="button" disabled={busy} className="danger-btn small" onClick={() => setRemoving(true)}>遗忘记忆</button>
                    )}
                  </Actions>
                  {removing && (
                    <div className="inline-confirm" role="alert">
                      <p>{editProfile ? (memory.memory_type === 'user_profile'
                        ? '同时清空初始画像里的近况和关注方向，并恢复默认作息？'
                        : '同时清空补充风格，并恢复默认相处气质和闲聊长度？')
                        : '删除这条长期记忆？原始聊天记录仍会保留。'}</p>
                      <button
                        type="button"
                        className="danger-btn small"
                        disabled={busy}
                        onClick={() => void runAction(async () => {
                          await request('memory.delete', { memory_id: memory.id });
                          setMemory(null);
                          setRemoving(false);
                        }, '记忆已遗忘。')}
                      >
                        确认遗忘
                      </button>
                      <button type="button" className="secondary-btn small" onClick={() => setRemoving(false)}>保留</button>
                    </div>
                  )}
                </form>
              </div>
            </aside>
          </div>
        )}
      </section>
    );
  }

  // ==================== TAB 3: HER CAPABILITIES (v3 Raycast / Shortcuts 2x2) ====================
  return (
    <section className="dossier-canvas" aria-label="她的能力与技能">
      {error && <p className="error" role="alert">{error}</p>}
      {notice && <p className="notice-banner" role="status">{notice}</p>}

      {/* Capability Summary Strip */}
      <div className="cap-summary-bar">
        <div>
          <h2>已启用 {activeSkillsCount} / {skills.length} 项技能 · 3 项内置感知能力</h2>
          <p>所有桌面点击与写操作均受审批护栏保护，随时可一键停用。</p>
        </div>
        <button type="button" className="primary small" onClick={createNew}>
          <Icon name="plus" size={14} />
          <span>添加技能</span>
        </button>
      </div>

      {/* Built-in Core Capabilities (2x2 tactile cards) */}
      <div className="cap-card-grid">
        <article className="cap-tactile-card">
          <div className="cap-card-top">
            <span className="pillar-icon tone-blue"><Icon name="monitor" size={16} /></span>
            <span className={`cap-status-pill${cuEnabled ? ' is-on' : ''}`}>{cuEnabled ? '已开启' : '未开启'}</span>
          </div>
          <h3>桌面操控（Computer Use）</h3>
          <p>独立虚拟宠物光标操作桌面软件与浏览器，支持多屏坐标校准与 Esc 一键中止。</p>
          <div className="cap-card-foot">
            <span>高危操作二次确认</span>
            <span>可在「设置」开关</span>
          </div>
        </article>

        <article className="cap-tactile-card">
          <div className="cap-card-top">
            <span className="pillar-icon tone-emerald"><Icon name="journal" size={16} /></span>
            <span className={`cap-status-pill${journal?.config.enabled ? ' is-on' : ''}`}>
              {journal?.config.enabled ? `每晚 ${journal.config.reportTime}` : '已暂停'}
            </span>
          </div>
          <h3>全天足迹与每日报告</h3>
          <p>每天整理电脑活动，从多天的变化中了解你。可在简报设置里暂停。</p>
          <div className="cap-card-foot">
            <span>本地统计</span>
            <span>自动归档 .md</span>
          </div>
        </article>

        <article className="cap-tactile-card">
          <div className="cap-card-top">
            <span className="pillar-icon tone-violet"><Icon name="image" size={16} /></span>
            <span className="cap-status-pill is-on">本地就绪</span>
          </div>
          <h3>离线截图识字（Apple Vision）</h3>
          <p>粘贴或拖入截图时自动在本地提取中英文文字，纯文本模型也能直接读懂画面。</p>
          <div className="cap-card-foot">
            <span>离线零上传</span>
            <span>中英双语</span>
          </div>
        </article>

        <article className="cap-tactile-card">
          <div className="cap-card-top">
            <span className="pillar-icon tone-amber"><Icon name="skills" size={16} /></span>
            <span className="cap-status-pill is-on">{activeSkillsCount} 项生效</span>
          </div>
          <h3>自定义与沉淀技能</h3>
          <p>通过对话沉淀或手动编写的专项技能，仅启用状态的技能会按场景自动召回。</p>
          <div className="cap-card-foot">
            <span>候选技能 {candidates.length} 项</span>
            <span>版本可回退</span>
          </div>
        </article>
      </div>

      {/* Custom Skills & Candidates Grid (10 items per page!) */}
      <section className="memory-vault-section">
        <div className="memory-vault-toolbar">
          <h3 className="vault-section-heading">技能库与待审核候选（{filteredSkills.length}）</h3>
          <div className="memory-search">
            <Icon name="search" size={14} className="memory-search-icon" />
            <input
              className="search-input"
              type="search"
              aria-label="筛选技能"
              placeholder="查找技能…"
              value={query}
              onChange={e => setQuery(e.target.value)}
            />
          </div>
        </div>

        {filteredSkills.length === 0 ? (
          <div className="memory-empty-sheet">
            <Empty title="还没有自定义技能">点右上角「添加技能」，或在长期协作中让她自动沉淀常用流程。</Empty>
          </div>
        ) : (
          <>
            <div className="cap-card-grid">
              {skillPager.pageItems.map(entry => {
                if (entry.kind === 'candidate') {
                  const item = entry.data;
                  return (
                    <article
                      key={`cand-${item.id}`}
                      className="cap-tactile-card clickable"
                      onClick={() => { setCandidate(item); setSkill(null); }}
                    >
                      <div className="cap-card-top">
                        <Chip tone="warning">待审核候选</Chip>
                        <small>{item.source_kind}</small>
                      </div>
                      <h3>{item.title}</h3>
                      <p>{item.rationale}</p>
                      <div className="cap-card-foot">
                        <span>点击审核并决定是否启用</span>
                        <span>→</span>
                      </div>
                    </article>
                  );
                }
                const item = entry.data;
                const enabled = item.status === 'active';
                return (
                  <article
                    key={item.id}
                    className="cap-tactile-card clickable"
                    onClick={() => void runAction(async () => {
                      setSkill(await request('skill.get', { skill_id: item.id }));
                      setCandidate(null);
                    }, '')}
                  >
                    <div className="cap-card-top">
                      <span className="cap-skill-ver">v{item.version || 1} · {statuses[item.status || 'draft']}</span>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={enabled}
                        aria-label={`切换技能 ${item.name}`}
                        className="mac-switch"
                        disabled={busy}
                        onClick={e => {
                          e.stopPropagation();
                          void runAction(
                            () => request('skill.toggle', { skill_id: item.id, enabled: !enabled }),
                            enabled ? `已停用「${item.name}」` : `已启用「${item.name}」`,
                          );
                        }}
                      >
                        <span className="mac-switch-knob" />
                      </button>
                    </div>
                    <h3>{item.name}</h3>
                    <p>{item.description}</p>
                    <div className="cap-card-foot">
                      <span>{sourceName(item.source)}</span>
                      <span>成功 {item.success_count || 0} 次</span>
                    </div>
                  </article>
                );
              })}
            </div>
            <PaginationBar
              page={skillPager.page}
              totalPages={skillPager.totalPages}
              total={skillPager.total}
              pageSize={skillPager.pageSize}
              onChange={skillPager.setPage}
            />
          </>
        )}
      </section>

      {/* Collapsible Workflow Evolution */}
      <div className="dossier-extra-disclosures">
        <Disclosure summary="工作方式与自动进化记录（高级）">
          <WorkflowPanel />
        </Disclosure>
      </div>

      {/* Skill / Candidate Slide-Over Drawer */}
      {(skill || candidate) && (
        <div
          className="memory-drawer-backdrop"
          onClick={e => { if (e.target === e.currentTarget && !busy) { setSkill(null); setCandidate(null); } }}
        >
          <aside className="memory-drawer" role="dialog" aria-modal="true" aria-label={skill ? '技能详情' : '审核候选技能'}>
            <header className="memory-drawer-head">
              <div className="memory-drawer-title">
                <div>
                  <h3>{skill ? (skill.record.id ? skill.record.name : '新建技能') : candidate?.title}</h3>
                  <p>{skill ? '仅已启用状态会参与对话' : '审核通过后启用'}</p>
                </div>
              </div>
              <button type="button" className="icon-btn" aria-label="关闭" onClick={() => { if (!busy) { setSkill(null); setCandidate(null); } }}>
                <Icon name="close" size={16} />
              </button>
            </header>
            <div className="memory-drawer-body">
              {skill ? (
                <form
                  className="memory-drawer-form"
                  key={skill.record.id || 'new-skill'}
                  onSubmit={e => {
                    e.preventDefault();
                    void runAction(async () => {
                      const record = await request('skill.save', {
                        skill_id: skill.record.id || null,
                        name: skill.record.name,
                        description: skill.record.description,
                        content: skill.content || '',
                      });
                      setSkill({ record, content: skill.content });
                    });
                  }}
                >
                  {skill.content_error && <p className="error">{skill.content_error}</p>}
                  <Field label="技能名称">
                    <input
                      required
                      disabled={Boolean(skill.record.id)}
                      pattern="[A-Za-z0-9][A-Za-z0-9_-]*"
                      maxLength={80}
                      value={skill.record.name}
                      onChange={e => setSkill({ ...skill, record: { ...skill.record, name: e.target.value } })}
                    />
                  </Field>
                  <Field label="适用场景">
                    <input
                      required
                      maxLength={500}
                      value={skill.record.description}
                      onChange={e => setSkill({ ...skill, record: { ...skill.record, description: e.target.value } })}
                    />
                  </Field>
                  <Field label="技能正文">
                    <textarea
                      className="mono"
                      required
                      maxLength={64000}
                      rows={11}
                      value={skill.content || ''}
                      onChange={e => setSkill({ ...skill, content: e.target.value })}
                    />
                  </Field>
                  <Actions>
                    <button className="primary small" disabled={busy} type="submit">保存技能</button>
                    {skill.record.id && (
                      <>
                        <button
                          className="secondary-btn small"
                          disabled={busy}
                          type="button"
                          onClick={() => void runAction(async () => {
                            await request('skill.toggle', { skill_id: skill.record.id, enabled: skill.record.status !== 'active' });
                            setSkill(await request('skill.get', { skill_id: skill.record.id }));
                          }, skill.record.status === 'active' ? '技能已停用。' : '技能已启用。')}
                        >
                          {skill.record.status === 'active' ? '停用' : '启用'}
                        </button>
                        <button
                          className="secondary-btn small"
                          disabled={busy}
                          type="button"
                          onClick={() => void runAction(async () => {
                            await request('skill.archive', { skill_id: skill.record.id });
                            setSkill(await request('skill.get', { skill_id: skill.record.id }));
                          }, '技能已归档。')}
                        >
                          归档
                        </button>
                      </>
                    )}
                  </Actions>
                  {skill.record.id && <SkillVersions id={skill.record.id} version={skill.record.version || 1} />}
                </form>
              ) : candidate ? (
                <div className="detail-stack">
                  <p>{candidate.rationale}</p>
                  <Meta>证据类型：{candidate.source_kind} · 修订 {candidate.revision}</Meta>
                  <pre className="daily-md-raw">{candidate.proposed_content}</pre>
                  <Actions>
                    <button
                      className="primary small"
                      disabled={busy}
                      onClick={() => void runAction(async () => {
                        await request('skill.candidate.resolve', { candidate_id: candidate.id, approved: true });
                        setCandidate(null);
                      }, '候选技能已审核并启用。')}
                    >
                      审核并启用
                    </button>
                    <button
                      className="secondary-btn small"
                      disabled={busy}
                      onClick={() => void runAction(async () => {
                        await request('skill.candidate.resolve', { candidate_id: candidate.id, approved: false });
                        setCandidate(null);
                      }, '已拒绝候选技能。')}
                    >
                      拒绝
                    </button>
                  </Actions>
                </div>
              ) : null}
            </div>
          </aside>
        </div>
      )}
    </section>
  );
}
