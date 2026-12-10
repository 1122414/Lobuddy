import { useEffect, useState } from 'react';
import type { BriefingPreferences, DiscoveryView } from '@lobuddy/contracts';
import type {
  ActivityReview,
  BriefingCard,
  DelegationView,
  NotificationView,
  ResultsByMethod,
  TurnState,
  WatchItem,
  WatchSourceKind,
} from '../../../shared/desktop-protocol';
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

const sourceKindLabel: Record<WatchSourceKind, string> = {
  rss_atom: 'RSS / Atom',
  web_search: '公开检索',
  github_releases: 'GitHub 发布',
  media_lens_profile: 'B站/抖音 (Media Lens)',
};

const activeDelegation = (d: DelegationView) => !['completed', 'cancelled', 'failed'].includes(d.status || 'draft');

function urlHost(raw: string): string {
  try {
    return new URL(raw).hostname.replace(/^www\./i, '');
  } catch {
    return '';
  }
}

export function BriefingOverview({ tasks, onNavigate }: { tasks: TurnState[]; onNavigate: (page: Page) => void }) {
  const [notifications, setNotifications] = useState<NotificationView[]>([]);
  const [care, setCare] = useState<ResultsByMethod['care.get'] | null>(null);
  const [delegations, setDelegations] = useState<DelegationView[]>([]);
  const [discovery, setDiscovery] = useState<DiscoveryView | null>(null);
  const [watchItems, setWatchItems] = useState<WatchItem[]>([]);
  const [feedCards, setFeedCards] = useState<BriefingCard[]>([]);
  const [feedPrefs, setFeedPrefs] = useState<BriefingPreferences>({ daily_limit: 15, sources: [] });
  const [reviewDays, setReviewDays] = useState<1 | 7 | 30>(7);
  const [review, setReview] = useState<ActivityReview | null>(null);
  const [showWatchForm, setShowWatchForm] = useState(false);
  const [watchTitle, setWatchTitle] = useState('');
  const [watchDomain, setWatchDomain] = useState('通用');
  const [watchKind, setWatchKind] = useState<WatchSourceKind>('rss_atom');
  const [watchTarget, setWatchTarget] = useState('');
  const [watchRefreshing, setWatchRefreshing] = useState(false);
  const [watchNotice, setWatchNotice] = useState('');
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState('');
  const [archivedCardIds, setArchivedCardIds] = useState<string[]>([]);

  const loadAll = async (days = reviewDays) => {
    const [n, c, d, disc, watches, cards, prefs, rev] = await Promise.all([
      request('notification.list', {}),
      request('care.get', {}),
      request('delegation.list', {}),
      request('discovery.get', {}),
      request('watchlist.list', {}),
      request('briefing.feed.list', { status: 'all', limit: 12 }),
      request('briefing.preferences.get', {}),
      request('activity.review', { window_days: days }),
    ]);
    setNotifications(n);
    setCare(c);
    setDelegations(d);
    setDiscovery(disc);
    setWatchItems(watches);
    setFeedCards(cards);
    setFeedPrefs(prefs);
    setReview(rev);
    setError('');
  };

  useEffect(() => {
    let alive = true;
    const refresh = () => {
      void loadAll(reviewDays).catch(failure => { if (alive) setError(errorText(failure)); });
    };
    refresh();
    const stopEvents = window.lobuddy?.subscribe(event => {
      if (event.kind === 'config.changed') refresh();
    });
    const timer = setInterval(refresh, 5000);
    return () => { alive = false; clearInterval(timer); stopEvents?.(); };
  }, [reviewDays]);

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

  const createWatch = async () => {
    if (!watchTitle.trim() || !watchTarget.trim()) return;
    setWatchRefreshing(true);
    setError('');
    setWatchNotice('');
    try {
      const saved = await request('watchlist.save', {
        title: watchTitle.trim(),
        domain: watchDomain.trim() || '通用',
        keywords: [],
        sources: [{ kind: watchKind, target: watchTarget.trim(), label: watchTitle.trim() }],
        enabled: true,
      });
      setWatchTitle('');
      setWatchTarget('');
      setShowWatchForm(false);
      const res = await request('watchlist.refresh', { watch_id: saved.id }).catch(() => null);
      if (res && res.errors.length) {
        setWatchNotice(`已加入关注清单，首次抓取暂未成功（${res.errors[0]!.reason}），稍后会自动重试。`);
      } else if (res) {
        setWatchNotice(`已加入关注清单并立即抓取了 ${res.added} 条动态；后续每 4 小时自动刷新并由桌宠主动推送。`);
      } else {
        setWatchNotice('已加入关注清单，点击「立即刷新」即可抓取最新动态。');
      }
      await loadAll(reviewDays);
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setWatchRefreshing(false);
    }
  };

  const deleteWatch = async (watchId: string) => {
    setBusyId(watchId);
    try {
      await request('watchlist.delete', { watch_id: watchId });
      await loadAll(reviewDays);
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusyId('');
    }
  };

  const refreshWatchlist = async () => {
    setWatchRefreshing(true);
    setError('');
    setWatchNotice('');
    try {
      const res = await request('watchlist.refresh', {});
      const extras: string[] = [];
      if (res.deduplicated > 0) extras.push(`已去重 ${res.deduplicated} 条`);
      if (res.muted_skipped > 0) extras.push(`静默冷却跳过 ${res.muted_skipped} 项`);
      const extraText = extras.length ? `（${extras.join('，')}）` : '';
      setWatchNotice(
        res.errors.length
          ? `已检查 ${res.refreshed} 项关注，新增 ${res.added} 条${extraText}；${res.errors.length} 项暂不可达（${res.errors[0]!.reason}）。`
          : `已检查 ${res.refreshed} 项关注，新增 ${res.added} 条动态${extraText}。`,
      );
      await loadAll(reviewDays);
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setWatchRefreshing(false);
    }
  };

  const cardAction = async (cardId: string, action: 'open' | 'save' | 'dismiss' | 'unread') => {
    setBusyId(cardId);
    try {
      const updated = await request('briefing.feed.feedback', { card_id: cardId, action });
      if (action === 'dismiss') {
        setFeedCards(items => items.filter(item => item.id !== cardId));
      } else if (action !== 'open') {
        setFeedCards(items => items.map(item => (item.id === updated.id ? updated : item)));
      }
      const nextPrefs = await request('briefing.preferences.get', {});
      setFeedPrefs(nextPrefs);
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusyId('');
    }
  };

  const archiveCard = async (card: BriefingCard) => {
    setBusyId(card.id);
    setError('');
    try {
      const res = await request('knowledge.archive', {
        card_id: card.id,
        title: card.title,
        summary: card.summary || card.title,
        url: card.url || undefined,
        source_label: card.watch_title || card.source_label || undefined,
      });
      setArchivedCardIds(ids => (ids.includes(card.id) ? ids : [...ids, card.id]));
      setFeedCards(items => items.map(item => (item.id === card.id ? { ...item, status: 'saved' } : item)));
      setWatchNotice(
        res.deduplicated
          ? `已更新知识库中的「${card.title}」（${res.archived_path}），后续对话可自动召回。`
          : `已将「${card.title}」归档到知识库（${res.archived_path}），后续对话会自动检索召回。`,
      );
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusyId('');
    }
  };

  const openCardExternal = (card: BriefingCard) => {
    void request('briefing.feed.feedback', { card_id: card.id, action: 'open' })
      .then(() => request('briefing.preferences.get', {}))
      .then(setFeedPrefs)
      .catch(() => undefined);
    void window.lobuddy?.openExternal(card.url).catch(() => undefined);
  };

  const resetSourcePreference = async (key = '') => {
    setBusyId(key || 'reset-all-prefs');
    try {
      const updated = await request('briefing.preferences.reset', { key });
      setFeedPrefs(updated);
      await loadAll(reviewDays);
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusyId('');
    }
  };

  const today = new Date().toLocaleDateString('zh-CN', { month: 'long', day: 'numeric', weekday: 'long' });

  return (
    <section className="management-panel page page-wide" aria-label="今日简报">
      <header className="page-intro">
        <div>
          <span className="eyebrow-pill"><Icon name="briefing" size={14} />{today}</span>
          <h2>今日管家简报</h2>
          <p>个人近期回顾、全领域关注速报、托付进度与惦记中的近况，集中放在这里慢慢看。</p>
        </div>
        <button type="button" className="primary" onClick={() => onNavigate('daily-report')}>
          <Icon name="journal" size={15} />
          <span>查看每日报告 (20:00)</span>
        </button>
      </header>
      {error && <p className="error" role="alert">{error}</p>}
      {watchNotice && <p className="notice-banner" role="status">{watchNotice}</p>}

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

      {/* Personal Activity Review ("What did I work on recently?") */}
      <section className="card butler-review-card" aria-label="近期活动回顾">
        <div className="card-header">
          <div>
            <h3>我最近干了什么</h3>
            <small className="quiet">{review?.headline || '正在整理你近期在 Lobuddy 里的互动记录…'}</small>
          </div>
          <div className="segmented-tabs" role="group" aria-label="回顾时间窗口">
            {([1, 7, 30] as const).map(days => (
              <button
                key={days}
                type="button"
                className={reviewDays === days ? 'pill-btn active' : 'pill-btn'}
                onClick={() => setReviewDays(days)}
              >
                {days === 1 ? '今天' : `近 ${days} 天`}
              </button>
            ))}
          </div>
        </div>
        {review && (
          <>
            <div className="review-stats-strip">
              <span>对话 <strong>{review.stats.sessions}</strong> 段（{review.stats.user_messages} 条）</span>
              <span>专注 <strong>{review.stats.focus_minutes}</strong> 分钟（{review.stats.focus_sessions} 次）</span>
              <span>已完成托付 <strong>{review.stats.completed_delegations}</strong></span>
              <span>待收尾 <strong>{review.stats.pending_delegations + review.stats.active_care}</strong></span>
            </div>
            <div className="review-two-col">
              <div>
                <h4 className="review-subhead">近期进展</h4>
                {review.highlights.length === 0 ? (
                  <p className="quiet">这段时间暂无新的完成记录。</p>
                ) : (
                  <ul className="review-list">
                    {review.highlights.slice(0, 5).map((item, idx) => (
                      <li key={`h-${idx}`}>
                        <strong>{item.title}</strong>
                        {item.detail && <span> · {item.detail}</span>}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <div>
                <h4 className="review-subhead">尚未收尾</h4>
                {review.open_loops.length === 0 ? (
                  <p className="quiet">目前没有未收尾的委托或近况。</p>
                ) : (
                  <ul className="review-list">
                    {review.open_loops.slice(0, 5).map((item, idx) => (
                      <li key={`o-${idx}`}>
                        <strong>{item.title}</strong>
                        {item.detail && <span> · {item.detail}</span>}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
            <small className="review-privacy-note">{review.privacy_note}</small>
          </>
        )}
      </section>

      {/* General-Purpose Watchlist & Briefing Feed */}
      <section className="card butler-watchlist-card" aria-label="全领域关注与动态速报">
        <div className="card-header">
          <div>
            <h3>全领域关注速报（Watchlist）</h3>
            <small className="quiet">主动推送的数据来源：支持 RSS / Atom、公开检索、GitHub 发布与已开启的 B站/抖音插件；每 4 小时自动刷新并由桌宠空闲时主动冒泡推送，点「存知识库」可永久归档到 workspace/KNOWLEDGE.md。</small>
          </div>
          <div className="watchlist-actions">
            <button type="button" className="ghost-link" onClick={() => onNavigate('memory')}>
              查看知识库
            </button>
            <button type="button" className="secondary-btn" onClick={() => setShowWatchForm(v => !v)}>
              {showWatchForm ? '收起' : '+ 新增关注'}
            </button>
            <button
              type="button"
              className="primary"
              disabled={watchRefreshing || watchItems.length === 0}
              onClick={() => void refreshWatchlist()}
            >
              {watchRefreshing ? '刷新中…' : '立即刷新'}
            </button>
          </div>
        </div>

        {showWatchForm && (
          <form
            className="watchlist-form"
            onSubmit={event => { event.preventDefault(); void createWatch(); }}
          >
            <input
              type="text"
              aria-label="关注标题"
              placeholder="关注名称（例如：AI 开源动态 / 某游戏资讯）"
              value={watchTitle}
              onChange={event => setWatchTitle(event.target.value)}
              required
            />
            <select
              aria-label="来源类型"
              value={watchKind}
              onChange={event => setWatchKind(event.target.value as WatchSourceKind)}
            >
              {(Object.keys(sourceKindLabel) as WatchSourceKind[]).map(kind => (
                <option key={kind} value={kind}>{sourceKindLabel[kind]}</option>
              ))}
            </select>
            <input
              type="text"
              aria-label="来源地址或关键词"
              placeholder={
                watchKind === 'rss_atom'
                  ? 'https://example.com/feed.xml'
                  : watchKind === 'github_releases'
                    ? 'owner/repo'
                    : watchKind === 'media_lens_profile'
                      ? '创作者主页 URL 或 UID'
                      : '公开检索关键词'
              }
              value={watchTarget}
              onChange={event => setWatchTarget(event.target.value)}
              required
            />
            <input
              type="text"
              aria-label="领域标签"
              placeholder="领域（可选）"
              value={watchDomain}
              onChange={event => setWatchDomain(event.target.value)}
            />
            <button type="submit" className="primary" disabled={watchRefreshing}>保存关注</button>
          </form>
        )}

        {watchItems.length > 0 && (
          <div className="watchlist-chips" role="list" aria-label="已配置的关注卡">
            {watchItems.map(item => (
              <span className="watch-chip" key={item.id} role="listitem">
                <strong>{item.title}</strong>
                <small>{item.domain} · {sourceKindLabel[item.sources[0]?.kind || 'rss_atom']}</small>
                <button
                  type="button"
                  aria-label={`删除关注 ${item.title}`}
                  disabled={busyId === item.id}
                  onClick={() => void deleteWatch(item.id)}
                >
                  ×
                </button>
              </span>
            ))}
          </div>
        )}

        {feedPrefs.sources.length > 0 && (() => {
          const nowSec = Math.floor(Date.now() / 1000);
          const muted = feedPrefs.sources.filter(item => item.muted_until && item.muted_until > nowSec);
          const boosted = feedPrefs.sources.filter(item => item.score > 0 && (!item.muted_until || item.muted_until <= nowSec));
          if (!muted.length && !boosted.length) return null;
          return (
            <div className="feed-prefs-strip" aria-label="推送偏好与防打扰状态">
              <span className="feed-prefs-label">偏好与防打扰：</span>
              {boosted.slice(0, 4).map(item => (
                <span className="pref-pill pref-boost" key={item.key}>
                  偏好 · {item.label} (+{item.score.toFixed(1)})
                </span>
              ))}
              {muted.map(item => (
                <span className="pref-pill pref-muted" key={item.key}>
                  静默冷却 · {item.label}
                  <button
                    type="button"
                    disabled={busyId === item.key}
                    onClick={() => void resetSourcePreference(item.key)}
                  >
                    恢复
                  </button>
                </span>
              ))}
              <button
                type="button"
                className="ghost-link"
                disabled={busyId === 'reset-all-prefs'}
                onClick={() => void resetSourcePreference('')}
              >
                重置偏好
              </button>
            </div>
          );
        })()}

        {feedCards.length === 0 ? (
          <p className="quiet">
            {watchItems.length === 0
              ? '还没有配置关注卡。你可以点击右上角「+ 新增关注」，或直接在聊天里对我说“帮我盯一下某个 RSS / 主题”。'
              : '暂无新动态，点击「立即刷新」从已配置的公开来源拉取。'}
          </p>
        ) : (
          <div className="compact-list">
            {feedCards.slice(0, 6).map(card => {
              const host = card.url ? urlHost(card.url) : '';
              const sourceDisplay = card.source_label && host && !card.source_label.includes(host)
                ? `${card.source_label} (${host})`
                : card.source_label || host || sourceKindLabel[card.source_kind];
              return (
                <article className="compact-row" key={card.id}>
                  <div className="compact-row-body">
                    <span className="eyebrow">{card.watch_title || '关注动态'} · {sourceKindLabel[card.source_kind]}</span>
                    <p><strong>{card.title}</strong></p>
                    {card.summary && <p className="feed-summary">{card.summary.slice(0, 180)}</p>}
                    <small>
                      信息源：{sourceDisplay} · {new Date(card.published_at * 1000).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                    </small>
                  </div>
                  <div className="feed-card-actions">
                    {card.url && (
                      <button type="button" className="secondary-btn" onClick={() => openCardExternal(card)}>原文</button>
                    )}
                    <button
                      type="button"
                      className="secondary-btn"
                      disabled={busyId === card.id}
                      onClick={() => void archiveCard(card)}
                    >
                      {archivedCardIds.includes(card.id) ? '已入库' : '存知识库'}
                    </button>
                    <button
                      type="button"
                      className="ghost-link"
                      disabled={busyId === card.id}
                      onClick={() => void cardAction(card.id, card.status === 'saved' ? 'unread' : 'save')}
                    >
                      {card.status === 'saved' ? '已收藏' : '收藏'}
                    </button>
                    <button
                      type="button"
                      className="ghost-link"
                      disabled={busyId === card.id}
                      onClick={() => void cardAction(card.id, 'dismiss')}
                    >
                      不感兴趣
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      <div className="briefing-columns">
        <section className="card">
          <div className="card-header">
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
        </section>

        <section className="card">
          <div className="card-header">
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
                    <span className="chip chip-accent">{delegationStatus[item.status || 'draft'] || item.status}</span>
                    <p>{item.spec.goal}</p>
                    {item.spec.wait?.at && <small>计划时间：{new Date(item.spec.wait.at * 1000).toLocaleString('zh-CN')}</small>}
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>

        <section className="card">
          <div className="card-header">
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
                    <span className="chip chip-accent">{careStatus[item.status] || item.status}</span>
                    <p><strong>{item.title}</strong></p>
                    <small>下次考虑：{new Date(item.next_at * 1000).toLocaleString('zh-CN')}</small>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>

        <section className="card">
          <div className="card-header">
            <h3>旧版 GitHub 发现</h3>
            <button type="button" className="ghost-link" onClick={() => onNavigate('companionship')}>配置来源</button>
          </div>
          {!discovery?.items.length ? (
            <p className="quiet">{discovery?.policy.enabled ? '近七天暂无新发布，空闲时会自动为你留意。' : '尚未开启外部关注源，推荐优先使用上方「全领域关注速报」。'}</p>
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
        </section>
      </div>
    </section>
  );
}
