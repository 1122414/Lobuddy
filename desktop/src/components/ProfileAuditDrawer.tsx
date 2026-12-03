import { useEffect, useState } from 'react';
import type {
  CompanionOverview,
  ConversationSummary,
  ProgressOverview,
  SessionSearchResponse,
} from '../../../shared/desktop-protocol';
import { errorText, request } from '../api';
import { Icon } from './Icon';
import { DEFAULT_PAGE_SIZE, PaginationBar, usePagination } from './Pagination';
import { Chip, Disclosure, Empty, Meta } from './ui';

const traits: Record<string, string> = {
  friendliness: '亲和',
  curiosity: '好奇',
  diligence: '勤勉',
  creativity: '创造力',
  technical_skill: '技术熟练度',
};

const abilities: Record<string, string> = {
  advanced_chat: '深入交流',
  multi_task: '多任务协作',
  code_assist: '代码助手',
  creative_mode: '创意伙伴',
  social_butterfly: '表达更丰富',
  evolution_stage2: '成长阶段',
  evolution_stage3: '成熟阶段',
};

export function ProfileAuditDrawer({
  open,
  initialTab = 'growth',
  sessionId,
  onSelectSession,
  onClose,
}: {
  open: boolean;
  initialTab?: 'growth' | 'history';
  sessionId: string;
  onSelectSession: (id: string) => void;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<'growth' | 'history'>(initialTab);
  const [progress, setProgress] = useState<ProgressOverview | null>(null);
  const [overview, setOverview] = useState<CompanionOverview | null>(null);
  const [query, setQuery] = useState('');
  const [scope, setScope] = useState<'current_session' | 'all_sessions'>('all_sessions');
  const [searchResult, setSearchResult] = useState<SessionSearchResponse | null>(null);
  const [summaries, setSummaries] = useState<ConversationSummary[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (open) setTab(initialTab);
  }, [open, initialTab]);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    setError('');
    const loadGrowth = () => {
      void Promise.all([
        request('progress.get', {}),
        request('companionship.overview', {}),
      ])
        .then(([p, o]) => {
          if (alive) {
            setProgress(p);
            setOverview(o);
          }
        })
        .catch(err => { if (alive) setError(errorText(err)); });
    };
    loadGrowth();
    if (sessionId) {
      void request('history.summaries', { session_id: sessionId })
        .then(value => { if (alive) setSummaries(value); })
        .catch(() => undefined);
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      alive = false;
      window.removeEventListener('keydown', onKey);
    };
  }, [open, sessionId, onClose]);

  const abilityPager = usePagination(progress?.abilities ?? [], DEFAULT_PAGE_SIZE);
  const searchPager = usePagination(searchResult?.results ?? [], DEFAULT_PAGE_SIZE, query + scope);
  const summaryPager = usePagination(summaries, DEFAULT_PAGE_SIZE, sessionId);

  if (!open) return null;

  return (
    <div
      className="audit-sheet-backdrop"
      onClick={e => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside className="audit-sheet" role="dialog" aria-modal="true" aria-label="变更与成长记录">
        <header className="audit-sheet-head">
          <div className="audit-sheet-title">
            <Icon name="clock" size={15} />
            <span>变更与成长记录</span>
          </div>
          <button type="button" className="icon-btn" aria-label="关闭" onClick={onClose}>
            <Icon name="close" size={16} />
          </button>
        </header>

        <div className="audit-sheet-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'growth'}
            className={tab === 'growth' ? 'seg-btn active' : 'seg-btn'}
            onClick={() => setTab('growth')}
          >
            成长与指标
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'history'}
            className={tab === 'history' ? 'seg-btn active' : 'seg-btn'}
            onClick={() => setTab('history')}
          >
            对话历史检索
          </button>
        </div>

        <div className="audit-sheet-body">
          {error && <p className="error" role="alert">{error}</p>}

          {tab === 'growth' ? (
            progress ? (
              <div className="audit-stack">
                <div className="audit-kpi-strip">
                  <div>
                    <small>等级</small>
                    <strong>Lv. {progress.pet.level}</strong>
                  </div>
                  <div>
                    <small>完成记录</small>
                    <strong>{progress.completed_tasks}</strong>
                  </div>
                  <div>
                    <small>累计调用</small>
                    <strong>{progress.usage.calls} 次</strong>
                  </div>
                </div>

                <div className="audit-section">
                  <h4>表达倾向</h4>
                  <div className="audit-traits">
                    {Object.entries(progress.pet.personality || {})
                      .filter(([k]) => k in traits)
                      .map(([k, v]) => (
                        <div className="audit-trait-row" key={k}>
                          <span>{traits[k]}</span>
                          <div className="audit-trait-bar">
                            <span style={{ width: `${Math.min(100, Math.max(4, Number(v)))}%` }} />
                          </div>
                          <small>{Number(v).toFixed(0)}</small>
                        </div>
                      ))}
                  </div>
                </div>

                {overview && (
                  <div className="audit-section">
                    <h4>已验证能力</h4>
                    <p className="audit-muted">
                      {overview.verified_skills?.length ? overview.verified_skills.join(' · ') : '暂无通过结果验证的技能记录'}
                    </p>
                  </div>
                )}

                <div className="audit-section">
                  <h4>历程徽章（{progress.abilities.length}）</h4>
                  <div className="audit-list">
                    {abilityPager.pageItems.map(ability => (
                      <div className="audit-list-row" key={ability.id}>
                        <div>
                          <div className="audit-row-title">{abilities[ability.id] || ability.name}</div>
                          <Meta>
                            {[
                              ability.min_level && `Lv.${ability.min_level}`,
                              ability.min_stage && `阶段 ${ability.min_stage}`,
                              ability.tasks_completed && `完成 ${ability.tasks_completed} 次`,
                            ].filter(Boolean).join(' · ') || '相处里程碑'}
                          </Meta>
                        </div>
                        <Chip tone={ability.unlocked_at ? 'success' : 'neutral'}>
                          {ability.unlocked_at ? '已获得' : '未获得'}
                        </Chip>
                      </div>
                    ))}
                  </div>
                  <PaginationBar
                    compact
                    page={abilityPager.page}
                    totalPages={abilityPager.totalPages}
                    total={abilityPager.total}
                    pageSize={abilityPager.pageSize}
                    onChange={abilityPager.setPage}
                  />
                </div>

                <Disclosure summary="Token 用量明细">
                  <p>
                    输入 {progress.usage.input.toLocaleString()} · 输出 {progress.usage.output.toLocaleString()} · 缓存 {progress.usage.cached.toLocaleString()}
                  </p>
                </Disclosure>
              </div>
            ) : (
              <Empty>正在加载成长记录…</Empty>
            )
          ) : (
            <div className="audit-stack">
              <form
                className="audit-search-form"
                onSubmit={e => {
                  e.preventDefault();
                  if (!query.trim()) return;
                  setBusy(true);
                  setError('');
                  void request('history.search', { session_id: sessionId, query: query.trim(), scope })
                    .then(setSearchResult)
                    .catch(err => setError(errorText(err)))
                    .finally(() => setBusy(false));
                }}
              >
                <input
                  type="search"
                  required
                  maxLength={200}
                  value={query}
                  onChange={e => setQuery(e.target.value)}
                  placeholder="按关键词找回聊过的话…"
                />
                <div className="audit-search-row">
                  <select value={scope} onChange={e => setScope(e.target.value as typeof scope)}>
                    <option value="all_sessions">所有会话</option>
                    <option value="current_session">当前会话</option>
                  </select>
                  <button type="submit" className="primary small" disabled={!sessionId || busy}>
                    {busy ? '检索中…' : '检索'}
                  </button>
                </div>
              </form>

              {searchResult && (
                <div className="audit-section">
                  <h4>检索结果（共 {searchResult.total_shown} 条）</h4>
                  <div className="audit-list">
                    {searchPager.pageItems.map(item => (
                      <article className="audit-search-item" key={item.message_id}>
                        <div className="audit-search-item-head">
                          <Meta>
                            {item.role === 'user' ? '你' : 'Lobuddy'} · {item.created_at.slice(0, 16).replace('T', ' ')}
                          </Meta>
                          <button
                            type="button"
                            className="ghost-link"
                            onClick={() => {
                              onSelectSession(item.session_id);
                              onClose();
                            }}
                          >
                            打开会话
                          </button>
                        </div>
                        <p>{item.content}</p>
                      </article>
                    ))}
                  </div>
                  <PaginationBar
                    compact
                    page={searchPager.page}
                    totalPages={searchPager.totalPages}
                    total={searchPager.total}
                    pageSize={searchPager.pageSize}
                    onChange={searchPager.setPage}
                  />
                </div>
              )}

              <div className="audit-section">
                <h4>当前会话阶段摘要（{summaries.length}）</h4>
                {summaries.length ? (
                  <>
                    <div className="audit-list">
                      {summaryPager.pageItems.map(item => (
                        <Disclosure
                          key={item.id}
                          summary={`${item.created_at?.slice(0, 16).replace('T', ' ') || ''} · ${item.summary_type === 'rolling' ? '阶段摘要' : '会话摘要'}`}
                        >
                          <p>{item.content}</p>
                        </Disclosure>
                      ))}
                    </div>
                    <PaginationBar
                      compact
                      page={summaryPager.page}
                      totalPages={summaryPager.totalPages}
                      total={summaryPager.total}
                      pageSize={summaryPager.pageSize}
                      onChange={summaryPager.setPage}
                    />
                  </>
                ) : (
                  <p className="audit-muted">对话积累到一定轮次后，会自动沉淀阶段摘要。</p>
                )}
              </div>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
