import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { GrowthApproach, GrowthEditor, GrowthEntry, GrowthOutcome, GrowthPage } from '../../../shared/desktop-protocol';
import { errorText, request } from '../api';
import { Icon } from './Icon';

const outcomes: Record<GrowthOutcome, string> = {
  stuck: '我还有点卡住',
  hinted: '一点提示就够了',
  independent: '我自己解决了',
  delivered: '直接帮我完成最有用',
  heard: '听我说就好',
  challenged: '不同的观点帮到了我',
};
const approaches: Record<GrowthApproach, string> = {
  guide: '先拆开最难的一步，给你一个小例子。',
  hint: '先给一条线索，剩下的留给你试。',
  review: '你已经连续两次自己解决了。我先让你试，再帮你自检。',
  deliver: '先给你能用的结果，再解释关键取舍。',
  listen: '先听你说，不急着给建议。',
  counterpoint: '多想一个不同的角度，和你说说理由。',
};
const approachNames: Record<GrowthApproach, string> = {
  guide: '一步步拆解', hint: '先给线索', review: '让你先试，再帮你检查',
  deliver: '先给结果', listen: '先听你说', counterpoint: '换个角度看',
};
const saveErrors = {
  source: '原对话已失效，不能再记录这次经历。',
  topic: '从原问题中选一个连续的词组，例如「海报排版」。请用 2 到 32 个字，去掉句末标点。',
  sensitive: '请去掉密钥、口令、邮箱等敏感信息后再保存。',
  conflict: '这条记录已在别处修改。请关闭后重新打开，查看最新内容。',
  disabled: '学习或相处记忆已关闭。这次没有保存。',
};
const paused = '学习或相处记忆已关闭。已有记录可以回看或遗忘，暂时不会影响对话。';

function Experience({ entry, onEdit }: { entry: GrowthEntry; onEdit?: (id: string) => void }) {
  const { habit } = entry;
  return (
    <div className="growth-experience">
      <small>{new Date(entry.occurred_at).toLocaleDateString('zh-CN')} · {entry.project_name || '普通对话'}</small>
      <h3>{entry.topic}</h3>
      <p><strong>这次</strong>{outcomes[entry.outcome]}</p>
      {entry.note && <p className="growth-note">{entry.note}</p>}
      <div className="growth-adjustment">
        {entry.previous_approach && entry.previous_approach !== entry.approach && (
          <div className="growth-transition" aria-label="配合方式的变化">
            <span>{approachNames[entry.previous_approach]}</span>
            <Icon name="chevron-right" size={14} />
            <strong>{approachNames[entry.approach]}</strong>
          </div>
        )}
        <p><strong>{entry.latest ? '下次' : '当时'}</strong>{approaches[entry.approach]}</p>
        {habit && (
          <div className="growth-habit">
            <p><strong>我的变化</strong>{habit.description}</p>
            <details>
              <summary>我从哪几次经历里学到的？</summary>
              <p>最近 {habit.days_considered} 个有复盘的日子里，有 {habit.sources.length} 天你说「{outcomes[habit.outcome]}」。同一天只看最后一次。</p>
              <div>{habit.sources.map(({day,turn_id}) => onEdit ? (
                <button key={turn_id} type="button" aria-label={`查看 ${day} 的复盘`} onClick={() => onEdit(turn_id)}>
                  <time dateTime={day}>{day.replaceAll('-', '/')}</time>
                </button>
              ) : <time key={day} dateTime={day}>{day.replaceAll('-', '/')}</time>)}</div>
            </details>
          </div>
        )}
      </div>
    </div>
  );
}

function GrowthHistory({ offset, onOffset, onEdit }: {
  offset: number; onOffset: (offset: number) => void; onEdit: (id: string) => void;
}) {
  const [page, setPage] = useState<GrowthPage>();
  const [error, setError] = useState('');
  const limit = 8;
  useEffect(() => {
    let alive = true;
    setPage(undefined);
    setError('');
    void request('growth.list', { offset, limit }).then(result => {
      if (!alive) return;
      if (!result.entries.length && offset > 0) onOffset(offset - limit);
      else setPage(result);
    }).catch(err => { if (alive) setError(errorText(err)); });
    return () => { alive = false; };
  }, [offset, onOffset]);

  if (error) return <p className="error" role="alert">{error}</p>;
  if (!page) return <p role="status">正在翻看记录…</p>;
  return (
    <>
      {!page.enabled && <p className="growth-help">{paused}</p>}
      {!page.entries.length ? (
        <p className="growth-empty">聊完一件事，在回复时间旁点「一起成长」。以后再提起同一个话题，我会参考你亲自记录的经历。</p>
      ) : (
        <>
          <p className="growth-help">按原对话时间排列。最近的反馈决定我帮到哪一步，多次有用的做法会慢慢成为习惯。你当下的要求优先。</p>
          <ol className="growth-history">
            {page.entries.map(entry => (
              <li key={entry.turn_id}>
                <Experience entry={entry} onEdit={onEdit} />
                <button type="button" className="quiet-link" onClick={() => onEdit(entry.turn_id)}>查看与修改</button>
              </li>
            ))}
          </ol>
          {(offset > 0 || page.has_more) && (
            <div className="growth-actions">
              <button type="button" disabled={!offset} onClick={() => onOffset(offset - limit)}>上一页</button>
              <small>第 {offset / limit + 1} 页</small>
              <button type="button" disabled={!page.has_more} onClick={() => onOffset(offset + limit)}>下一页</button>
            </div>
          )}
        </>
      )}
    </>
  );
}

function ReviewForm({ turnId, fromHistory, onHistory, onClose }: {
  turnId: string; fromHistory: boolean; onHistory: () => void; onClose: () => void;
}) {
  const [editor, setEditor] = useState<GrowthEditor | null>();
  const [topic, setTopic] = useState('');
  const [note, setNote] = useState('');
  const [outcome, setOutcome] = useState<GrowthOutcome>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [saved, setSaved] = useState<GrowthEntry | 'forgotten'>();
  useEffect(() => {
    let alive = true;
    void request('growth.get', { turn_id: turnId }).then(value => {
      if (!alive) return;
      setEditor(value);
      if (value) setTopic(value.entry?.topic || value.suggested_topic);
      if (value?.entry) {
        setOutcome(value.entry.outcome);
        setNote(value.entry.note);
      }
    }).catch(err => { if (alive) setError(errorText(err)); });
    return () => { alive = false; };
  }, [turnId]);

  if (saved) return (
    <>
      {saved === 'forgotten' ? <p role="status">已遗忘这次复盘，原对话仍然保留。</p> : (
        <div className="growth-result" role="status">
          <p><Icon name="check" size={16} />这段经历已记下</p>
          <Experience entry={saved} />
          {!saved.latest && <small>这是较早的经历。下次会参考这个话题最近的记录。</small>}
        </div>
      )}
      <div className="growth-actions">
        <button type="button" className="quiet-link" onClick={onHistory}>回看记录</button>
        <button type="button" className="primary" onClick={onClose}>完成</button>
      </div>
    </>
  );
  if (!editor) return <p role="status">{error || (editor === null ? '原对话已失效或尚未完成。' : '正在读取这次经历…')}</p>;

  const submit = async (forget: boolean) => {
    if (busy) return;
    setError('');
    setBusy(true);
    const reference = { turn_id: turnId, revision: editor.revision };
    try {
      if (forget) {
        const result = await request('growth.forget', reference);
        if (result.forgotten) setSaved('forgotten');
        else setError(saveErrors.conflict);
      } else if (outcome) {
        const result = await request('growth.save', { ...reference, topic: topic.trim(), note: note.trim(), outcome });
        if (result.ok) setSaved(result.entry);
        else setError(saveErrors[result.reason]);
      }
    } catch (err) { setError(errorText(err)); }
    finally { setBusy(false); }
  };

  return (
    <form className="growth-form" onSubmit={e => { e.preventDefault(); if (!confirming) void submit(false); }}>
      {editor.question_excerpt && <blockquote>{editor.question_excerpt}</blockquote>}
      {!editor.enabled && <p className="growth-help">{paused}</p>}
      <fieldset disabled={busy || !editor.enabled || confirming}>
        <label>下次聊到什么话题时用得上？
          <input value={topic} onChange={e => setTopic(e.target.value)} required minLength={2} maxLength={32}
            placeholder="填原问题里的词语，如「海报排版」" />
        </label>
        <small>仅在{editor.project_name ? `项目「${editor.project_name}」` : '未关联项目的对话'}里再次提到这个词时参考。你临时改主意也可以。</small>
        <fieldset className="growth-outcomes">
          <legend>这次对你来说怎么样？</legend>
          {Object.entries(outcomes).map(([key, label]) => (
            <label key={key} className={outcome === key ? 'is-selected' : ''}>
              <input type="radio" name="outcome" value={key} required checked={outcome === key}
                onChange={() => setOutcome(key as GrowthOutcome)} />
              {label}
            </label>
          ))}
        </fieldset>
        <label>给自己留一句话 <small>选填，仅保存在本地，不加入模型上下文</small>
          <input maxLength={160} value={note} onChange={e => setNote(e.target.value)}
            placeholder="比如「这次我学会了先定对齐线」" />
        </label>
      </fieldset>
      {error && <p role="alert" className="error">{error}</p>}
      {confirming ? (
        <div role="alert">
          <p>遗忘这次复盘和笔记？原对话会保留。这个话题将按剩余记录重新判断。</p>
          <div className="growth-actions">
            <button type="button" disabled={busy} onClick={() => setConfirming(false)}>取消</button>
            <button type="button" disabled={busy} className="danger-btn" onClick={() => void submit(true)}>确认遗忘</button>
          </div>
        </div>
      ) : (
        <div className="growth-actions">
          {fromHistory && <button type="button" className="quiet-link" onClick={onHistory}>返回记录</button>}
          {editor.entry && <button type="button" disabled={busy} className="danger-btn" onClick={() => setConfirming(true)}>遗忘这次</button>}
          <button type="submit" className="primary" disabled={busy || !editor.enabled || !outcome || [...topic.trim()].length < 2}>
            {busy ? '正在保存…' : editor.entry ? '保存修改' : '记下这次经历'}
          </button>
        </div>
      )}
    </form>
  );
}

export function GrowthDialog({ turnId, onClose }: { turnId?: string; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [editing, setEditing] = useState(turnId);
  const [fromHistory, setFromHistory] = useState(!turnId);
  const [offset, setOffset] = useState(0);
  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);
  useEffect(() => { if (dialog.current) dialog.current.scrollTop = 0; }, [editing, offset]);
  return createPortal(
    <dialog ref={dialog} className="growth-dialog" aria-labelledby="growth-title"
      onCancel={e => { e.preventDefault(); onClose(); }}>
      <header>
        <h2 id="growth-title"><Icon name="companionship" size={18} />{editing ? '一起成长' : '一起成长的记录'}</h2>
        <button type="button" className="growth-close" aria-label="关闭成长记录" onClick={onClose}><Icon name="close" size={17} /></button>
      </header>
      {editing ? (
        <ReviewForm key={editing} turnId={editing} fromHistory={fromHistory}
          onHistory={() => { setFromHistory(true); setEditing(undefined); }} onClose={onClose} />
      ) : (
        <GrowthHistory offset={offset} onOffset={setOffset} onEdit={setEditing} />
      )}
    </dialog>, document.body,
  );
}
