import { useState } from 'react';
import type { ChatSession } from '../../../shared/desktop-protocol';
import type { useDesktop } from '../useDesktop';
import { Icon } from './Icon';
import { PaginationBar, usePagination } from './Pagination';

export function RecentConversations({ state, onClose }: {
  state: ReturnType<typeof useDesktop>;
  onClose: () => void;
}) {
  const [query, setQuery] = useState('');
  const [archived, setArchived] = useState(false);
  const [editing, setEditing] = useState<ChatSession>();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const matches = state.sessions.filter(session => Boolean(session.archived) === archived &&
    [session.title, session.group].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
  const pager = usePagination(matches, 6, archived + query);
  const perform = async (action: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    try {
      await action();
      setEditing(undefined);
      setConfirmDelete(false);
    } catch { /* The shared error banner shows the service's safe message. */ }
    finally { setBusy(false); }
  };
  return (
    <section className="recent-conversations" aria-label="最近对话">
      {editing ? (
        <form onSubmit={event => {
          event.preventDefault();
          if (!editing.title.trim() || confirmDelete) return;
          void perform(() => state.updateSession(editing.id, {
            title: editing.title.trim(), group: editing.group.trim(), pinned: editing.pinned, archived: editing.archived,
          }));
        }}>
          <fieldset disabled={busy}>
            <label>标题<input maxLength={100} required value={editing.title}
              onChange={event => setEditing({ ...editing, title: event.target.value })} /></label>
            <label>分组<input maxLength={40} value={editing.group}
              onChange={event => setEditing({ ...editing, group: event.target.value })} /></label>
            <div>
              <label><input type="checkbox" checked={editing.pinned}
                onChange={event => setEditing({ ...editing, pinned: event.target.checked })} />置顶</label>
              <label><input type="checkbox" checked={editing.archived}
                onChange={event => setEditing({ ...editing, archived: event.target.checked })} />归档</label>
            </div>
            {confirmDelete && <p role="alert">删除这段对话及消息后将无法恢复。</p>}
            <div>
              <button type="button" className="danger" onClick={() => {
                if (confirmDelete) void perform(() => state.deleteSession(editing.id));
                else setConfirmDelete(true);
              }}>{confirmDelete ? '确认删除' : '删除'}</button>
              <button type="button" onClick={() => { setEditing(undefined); setConfirmDelete(false); }}>取消</button>
              {!confirmDelete && <button className="primary" type="submit">保存</button>}
            </div>
          </fieldset>
        </form>
      ) : (
        <>
          <div className="recent-tools">
            <input type="search" placeholder="搜索标题或分组" aria-label="搜索最近对话"
              value={query} onChange={event => setQuery(event.target.value)} />
            <button type="button" aria-pressed={archived} onClick={() => setArchived(!archived)}>已归档</button>
            <button type="button" disabled={busy} onClick={() => void perform(async () => {
              await state.create();
              onClose();
            })}><Icon name="plus" size={13} />新对话</button>
          </div>
          {pager.pageItems.map(item => (
            <div key={item.id} className="recent-entry">
              <button type="button" title={item.title} aria-current={item.id === state.selected}
                onClick={() => { state.select(item.id); onClose(); }}>
                <Icon name="chat" size={14} /><span>{item.title}</span>
                {item.pinned && <small>置顶</small>}{item.group && <small>{item.group}</small>}
              </button>
              <button type="button" aria-label={'编辑对话 ' + item.title} onClick={() => setEditing(item)}>···</button>
            </div>
          ))}
          {!pager.total && <p className="quiet">这里还没有对话。</p>}
          <PaginationBar page={pager.page} totalPages={pager.totalPages} total={pager.total}
            pageSize={pager.pageSize} compact onChange={pager.setPage} />
        </>
      )}
    </section>
  );
}
