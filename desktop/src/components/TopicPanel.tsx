import { useEffect, useState } from 'react';
import type { CompanionOverview, TopicView } from '../../../shared/desktop-protocol';
import { errorText, request } from '../api';
import { DEFAULT_PAGE_SIZE, PaginationBar, usePagination } from './Pagination';
import { Actions, Card, Chip, Empty, Group, Meta } from './ui';

export function TopicPanel() {
  const [topics, setTopics] = useState<TopicView[]>([]);
  const [overview, setOverview] = useState<CompanionOverview | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { let alive = true; void Promise.all([request('companionship.topics', {}), request('companionship.overview', {})]).then(([next, history]) => { if (alive) { setTopics(next); setOverview(history); } }).catch(reason => { if (alive) setError(errorText(reason)); }); return () => { alive = false; }; }, []);
  const unblock = async (id: string) => { setBusy(true); setError(''); try { await request('companionship.topic.unblock', { topic_id: id }); setTopics(await request('companionship.topics', {})); } catch (reason) { setError(errorText(reason)); } finally { setBusy(false); } };
  const paused = topics.filter(topic => topic.blocked || topic.cooldown_until > Date.now() / 1000);
  const expPager = usePagination(overview?.experiences ?? [], DEFAULT_PAGE_SIZE);
  const pausedPager = usePagination(paused, DEFAULT_PAGE_SIZE);
  return <Card label="相处话题" title="共同经历与主动话题" description="气泡只依据应用里的记录；同一话题七天内不重复，新的相关记录除外。">
    {error && <p className="error" role="alert">{error}</p>}
    {overview?.experiences.length ? <>
      <div className="item-list">{expPager.pageItems.map(item => <article className="item" key={item.id}><p className="item-body">{item.content}</p><Meta>{new Date(item.at).toLocaleString()} · {item.source === 'app_event' ? '应用事件' : '已保存记忆'}</Meta></article>)}</div>
      <PaginationBar page={expPager.page} totalPages={expPager.totalPages} total={expPager.total} pageSize={expPager.pageSize} onChange={expPager.setPage} />
    </> : <Empty>完成一次专注后，这里会留下真实记录。</Empty>}
    <Group title="暂时不聊或不再提起">
      {paused.length ? <>
        <div className="item-list">{pausedPager.pageItems.map(topic => <article className="item" key={topic.topic_id}><div className="item-head"><span className="item-title">{topic.label}</span><Chip tone={topic.blocked ? 'danger' : 'warning'}>{topic.blocked ? '不再主动提起' : '暂缓这个话题'}</Chip></div><Actions><button className="chip-btn" disabled={busy} onClick={() => void unblock(topic.topic_id)}>允许再次主动聊</button></Actions></article>)}</div>
        <PaginationBar page={pausedPager.page} totalPages={pausedPager.totalPages} total={pausedPager.total} pageSize={pausedPager.pageSize} onChange={pausedPager.setPage} />
      </> : <p className="quiet">暂无</p>}
    </Group>
  </Card>;
}
