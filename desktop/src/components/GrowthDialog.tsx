import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Character, GrowthApproach, GrowthEntry, GrowthPage } from '../../../shared/desktop-protocol';
import { errorText, request } from '../api';
import { Icon,type IconName } from './Icon';

const approach: Record<GrowthApproach,string> = {
  guide: '拆成小步', hint: '给条线索', review: '留出尝试空间', deliver: '直接给结果',
  listen: '先听你说', counterpoint: '换个角度', inspect: '从现有稿件看起',
  diagnose: '换条路排查', compare: '对比取舍', report: '先给结果', concise: '说重点',
  resume: '待续', retain: '已选定', close: '已完成', pause: '搁置',
};

const markers:Record<GrowthApproach,IconName> = {
  guide:'steps',hint:'compass',review:'pencil',deliver:'tasks',listen:'companionship',counterpoint:'compare',
  inspect:'pencil',diagnose:'search',compare:'compare',report:'tasks',concise:'target',
  resume:'play',retain:'check',close:'tasks',pause:'pause',
};
const interests = { drawing:'画小景', writing:'写故事', making:'做小玩意', collecting:'收集小物' };
const manners = { craft:'爱琢磨细节', explore:'爱试新路', test:'喜欢先动手', quiet:'喜欢留白' };

export function GrowthDialog({ onClose,sessionId }: { onClose: () => void; sessionId?:string }) {
  const [character,setCharacter] = useState<Character|null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const [page, setPage] = useState<GrowthPage>();
  const [offset, setOffset] = useState(0);
  const [refresh, setRefresh] = useState(0);
  const [confirming, setConfirming] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const limit = 8;

  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);
  useEffect(() => {
    let alive = true;
    setPage(undefined);
    setConfirming('');
    if (dialog.current) dialog.current.scrollTop = 0;
    void Promise.all([
      request('growth.list', { offset, limit }),
      request('growth.character', sessionId ? {session_id:sessionId} : {}).catch(()=>null),
    ]).then(([result,portrait]) => {
      if (!alive) return;
      setCharacter(portrait);
      if (!result.entries.length && offset > 0) setOffset(offset - limit);
      else setPage(result);
    }).catch(reason => { if (alive) setError(errorText(reason)); });
    return () => { alive = false; };
  }, [offset,refresh,sessionId]);

  const forget = async ({ turn_id,revision }: GrowthEntry) => {
    setBusy(true);
    setError('');
    try {
      const result = await request('growth.forget', { turn_id,revision });
      if (!result.forgotten) setError('记录有变化，已刷新。');
      setRefresh(n => n + 1);
    } catch (reason) { setError(errorText(reason)); }
    finally { setBusy(false); }
  };

  return createPortal(
    <dialog ref={dialog} className="growth-dialog" aria-labelledby="growth-title"
      onCancel={e => { e.preventDefault(); onClose(); }}>
      <header>
        <h2 id="growth-title">相处记录</h2>
        {page && !page.enabled && <small>学习已暂停</small>}
        <button type="button" className="growth-close" aria-label="关闭相处记录" onClick={onClose}><Icon name="close" size={17} /></button>
      </header>
      {error && <p className="error" role="alert">{error}</p>}
      {!page && !error && <p role="status">读取中…</p>}
      {page?.enabled && character && <div className="character-line">
        <Icon name="compass" size={16} />
        {[character.interest && interests[character.interest],character.manner && manners[character.manner]].filter(Boolean).join(' · ')}
      </div>}
      {page && !page.entries.length && <p className="quiet">暂无记录</p>}
      {page?.entries.map(entry => (
        <details key={entry.turn_id} className="growth-row" onToggle={e => {
          if (!e.currentTarget.open && confirming === entry.turn_id) setConfirming('');
        }}>
          <summary>
            <Icon name="chevron-right" size={14} />
            <span>{entry.topic}</span>
            <small title={approach[entry.approach]} role="img" aria-label={approach[entry.approach]}>
              <Icon name={markers[entry.approach]} size={16} />
            </small>
            <time dateTime={entry.occurred_at}>{entry.occurred_at.slice(0,10).replaceAll('-','/')}</time>
          </summary>
          <div className="growth-detail">
            <small>{[entry.project_name,approach[entry.approach]].filter(Boolean).join(' · ')}</small>
            {entry.note && <p>{entry.note}</p>}
            {entry.habit && <p>{entry.habit.description}</p>}
            {confirming === entry.turn_id ? (
              <div className="growth-actions">
                <small>保留原对话</small>
                <button type="button" disabled={busy} onClick={() => setConfirming('')}>取消</button>
                <button type="button" disabled={busy} className="danger-btn" onClick={() => void forget(entry)}>确认忘记</button>
              </div>
            ) : (
              <button type="button" className="quiet-link" disabled={busy} onClick={() => setConfirming(entry.turn_id)}>忘记</button>
            )}
          </div>
        </details>
      ))}
      {page && (offset > 0 || page.has_more) && (
        <div className="growth-actions">
          <button type="button" disabled={busy || !offset} onClick={() => setOffset(offset - limit)}>上一页</button>
          <small>第 {offset / limit + 1} 页</small>
          <button type="button" disabled={busy || !page.has_more} onClick={() => setOffset(offset + limit)}>下一页</button>
        </div>
      )}
    </dialog>, document.body,
  );
}
