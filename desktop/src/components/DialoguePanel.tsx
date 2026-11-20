import { useEffect, useState } from 'react';
import type { DialogueState, QuietBoundary } from '../../../shared/desktop-protocol';
import { errorText, request } from '../api';
import { Card } from './ui';

export function DialoguePanel({ sessionId }: { sessionId: string }) {
  const [value, setValue] = useState<{ state: DialogueState | null; boundaries: QuietBoundary[] }>({ state: null, boundaries: [] });
  const [error, setError] = useState('');
  useEffect(() => {
    let alive = true, busy = false;
    setValue({ state: null, boundaries: [] }); setError('');
    const refresh = async () => {
      if (!sessionId || busy || !alive) return;
      busy = true;
      try {
        const next = await request('dialogue.get', { session_id: sessionId });
        if (alive) { setValue(next); setError(''); }
      } catch (failure) { if (alive) setError(errorText(failure)); }
      finally { busy = false; }
    };
    void refresh();
    const timer = setInterval(() => void refresh(), 2000);
    return () => { alive = false; clearInterval(timer); };
  }, [sessionId]);
  const boundaries = value.boundaries.filter(b => b.active);
  return <Card title="现在怎样陪你" description="这些交流状态有有效期，不会自动成为你的性格标签。每天的边界按 Asia/Shanghai 当日结束，提醒与任务不会因此被擅自改期。">
    <p className="mode-line">{value.state ? { listening: '先听你讲，少问一些', discussing: '一起聊聊，不急着下结论', executing: '专心处理你交代的事', quiet: '尊重当前的话题边界' }[value.state.mode] : '自然接话，跟着你的节奏来。'}</p>
    {boundaries.length > 0 && <div className="item-list">{boundaries.map(b => <article className="item" key={b.id}><div className="item-head"><p className="item-body">暂不主动提起：{b.subject} · {b.expires_at ? new Date(b.expires_at * 1000).toLocaleString() : '直到你解除'}</p><button className="chip-btn" onClick={() => void request('dialogue.boundary.remove', { boundary_id: b.id }).then(() => setValue(v => ({ ...v, boundaries: v.boundaries.filter(item => item.id !== b.id) }))).catch(e => setError(errorText(e)))}>可以再聊这个了</button></div></article>)}</div>}
    {error && <p className="error" role="alert">{error}</p>}
  </Card>;
}
