import { useCallback, useEffect, useRef, useState } from 'react';
import type { Approval } from '../../shared/desktop-api';
import type { ChatMessage, ChatSession, TurnState } from '../../shared/desktop-protocol';
import { errorText, request } from './api';

export function useDesktop(loadHistory: boolean) {
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [tasks, setTasks] = useState<TurnState[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [approvals, setApprovals] = useState<Approval[]>([]);
  const [selected, setSelected] = useState(() => localStorage.getItem('lobuddy-session') || '');
  const [connected, setConnected] = useState(false);
  const [modelConfigured, setModelConfigured] = useState<boolean>();
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [draftRevision, setDraftRevision] = useState(0);
  const selectedRef = useRef(selected);
  const refreshRef = useRef<() => void>(() => undefined);
  const select = useCallback((id: string, keepDraft = false) => {
    if (id === selectedRef.current) return;
    if (!keepDraft) setDraftRevision(value => value + 1);
    setActionError('');
    selectedRef.current = id; localStorage.setItem('lobuddy-session', id); setSelected(id); setMessages([]); refreshRef.current();
  }, []);
  useEffect(() => {
    let alive = true;
    let pending = false;
    let loading = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = async () => {
      if (!alive || document.hidden) return;
      if (loading) { pending = true; return; }
      loading = true;
      const selectedAtStart = selectedRef.current;
      try {
        const [newSessions, newTasks, newApprovals, health] = await Promise.all([request('session.list', {}), request('task.list', {}), request('approval.list', {}), request('service.health', {})]);
        if (!alive) return;
        setModelConfigured(health.model_configured);
        setError('');
        setConnected(true); setSessions(newSessions); setTasks(newTasks); setApprovals(newApprovals);
        if (selectedAtStart === selectedRef.current && !newSessions.some(item => item.id === selectedRef.current)) {
          const fallback = newSessions.find(item => !item.archived)?.id || '';
          if (fallback !== selectedRef.current) select(fallback);
        }
        const id = selectedRef.current;
        if (id && loadHistory) {
          const history = await request('session.history', { session_id: id });
          if (alive && selectedRef.current === id) setMessages(history);
        }
      } catch (error) { if (alive) { setConnected(false); setError(errorText(error)); } }
      finally { loading = false; if (pending && alive) { pending = false; schedule(); } }
    };
    const schedule = () => {
      if (timer) return;
      timer = setTimeout(() => { timer = undefined; void refresh(); }, 150);
    };
    refreshRef.current = schedule;
    const stopEvents = window.lobuddy?.subscribe(schedule);
    const stopStatus = window.lobuddy?.onStatus(value => { setConnected(value); if (value) schedule(); });
    const sharedSelection = (event: StorageEvent) => { if (event.key === 'lobuddy-session' && event.newValue !== selectedRef.current) select(event.newValue || ''); };
    window.addEventListener('storage', sharedSelection);
    window.addEventListener('focus', schedule);
    document.addEventListener('visibilitychange', schedule);
    void refresh();
    // Reconcile expired approvals and tasks when no renderer event was received.
    const reconcile = setInterval(schedule, 5000);
    return () => { document.removeEventListener('visibilitychange', schedule); window.removeEventListener('storage', sharedSelection); window.removeEventListener('focus', schedule); alive = false; clearTimeout(timer); clearInterval(reconcile); stopEvents?.(); stopStatus?.(); };
  }, [select, loadHistory]);
  const perform = async <T,>(action: () => Promise<T>): Promise<T> => {
    try { const result = await action(); setActionError(''); refreshRef.current(); return result; }
    catch (error) { setActionError(errorText(error)); throw error; }
  };
  const create = async (keepDraft = false) => {
    const session = await perform(() => request('session.create', {}));
    select(session.id!, keepDraft);
    return session.id!;
  };
  return { sessions, tasks, messages, approvals, selected, connected, needsModel: connected && modelConfigured === false,
    error: error || actionError, select, create, draftRevision,
    dismissError: () => { setActionError(''); setError(''); },
    updateSession: async (session_id: string, patch: { title?: string; group?: string; archived?: boolean; pinned?: boolean }) => {
      const updated = await perform(() => request('session.update', { session_id, ...patch }));
      setSessions(current => {
        const next = current.map(item => (item.id === session_id ? updated : item));
        return next.sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)));
      });
      return updated;
    },
    deleteSession: async (session_id: string) => {
      await perform(() => request('session.delete', { session_id }));
      setSessions(current => {
        const remaining = current.filter(item => item.id !== session_id);
        if (selectedRef.current === session_id) {
          const fallback = remaining.find(item => !item.archived)?.id || remaining[0]?.id || '';
          select(fallback);
        }
        return remaining;
      });
    },
    send: async (text: string, lane: 'foreground' | 'background', image_id?: string) => {
      // Creating the very first session belongs to this draft. Only a successful
      // submission clears it. A deliberate session switch remounts the composer.
      const id = selectedRef.current || await create(true);
      // The ID belongs to this submission only. Never auto-retry an uncertain result.
      return perform(() => request('turn.send', { session_id: id, text, lane, image_id }));
    },
    cancel: (id: string) => { void perform(() => request('turn.cancel', { turn_id: id })).catch(() => undefined); },
    approve: async (id: string, approved: boolean) => {
      await perform(() => request('approval.resolve', { approval_id: id, approved }));
      setApprovals(value => value.filter(item => item.approval_id !== id));
    },
  };
}
