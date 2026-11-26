import { RememberedNotice } from './RelationshipPanel';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { errorText, request } from '../api';
import Markdown from 'react-markdown';
import type { ChatMessage, CompanionPreferences, ConfigChangeRecord, TurnState } from '../../../shared/desktop-protocol';
import { CompanionAvatar } from './CompanionAvatar';
import { ConfigReceiptCard } from './ConfigReceiptCard';
import { active } from './TaskList';

function Content({ text }: { text: string }) {
  return (
    <Markdown
      skipHtml
      components={{
        img: () => null,
        a: ({ href, children }) => (
          <a
            href={href}
            onClick={event => {
              event.preventDefault();
              if (href) void window.lobuddy?.openExternal(href).catch(() => undefined);
            }}
          >
            {children}
          </a>
        ),
      }}
    >
      {text}
    </Markdown>
  );
}

function Attachment({ id }: { id: string }) {
  const [preview, setPreview] = useState('');
  useEffect(() => {
    let alive = true;
    setPreview('');
    if (/^[a-f0-9]{64}$/.test(id)) {
      void request('image.get', { image_id: id })
        .then(image => { if (alive) setPreview(image.preview); })
        .catch(() => undefined);
    }
    return () => { alive = false; };
  }, [id]);
  return preview ? <img className="message-image" src={preview} alt="已发送图片" /> : <p className="quiet">图片暂不可预览</p>;
}

function DelegateReminder({ message, sessionId }: { message: ChatMessage; sessionId: string }) {
  const identity = useRef(crypto.randomUUID());
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  if (message.role !== 'user' || !message.id || !/提醒|接着看|以后继续/.test(message.content) || /[“”「」"`]|假如|如果|角色扮演/.test(message.content)) return null;
  return (
    <div>
      <button
        disabled={busy}
        onClick={() => {
          setBusy(true);
          void (async () => {
            const project = await request('project.selection', { session_id: sessionId });
            await request(
              'delegation.create',
              {
                goal: message.content.slice(0, 2000),
                kind: 'reminder',
                criteria: ['通知按规则投递（不代表已读）'],
                session_id: sessionId,
                source_message_id: message.id,
                project_id: project.project_id,
                wait: { kind: 'user' },
              },
              identity.current,
            );
            await window.lobuddy?.windowAction('manage');
            setError('已保存待确认草稿。在“托付给她的事”选择具体时间后才会安排。');
          })().catch(e => { setError(errorText(e)); setBusy(false); });
        }}
      >
        把这件事设为提醒
      </button>
      {error && <small role="status">{error}</small>}
    </div>
  );
}

export function Conversation({
  sessionId,
  messages,
  tasks,
  onCancel,
  compact = false,
  companionName = 'Lobuddy',
  companionPreferences,
}: {
  sessionId: string;
  compact?: boolean;
  messages: ChatMessage[];
  tasks: TurnState[];
  onCancel: (id: string) => void;
  companionName?: string;
  companionPreferences?: CompanionPreferences;
}) {
  const viewport = useRef<HTMLElement>(null);
  const following = useRef(true);
  const previousSession = useRef(sessionId);
  const [receipts, setReceipts] = useState<ConfigChangeRecord[]>([]);
  const live = tasks.filter(task => active(task) || task.status === 'cancelled' || (task.status === 'failed' && Boolean(task.error))).reverse();
  const avatarSize = compact ? 'sm' : 'md';

  useEffect(() => {
    let alive = true;
    const loadReceipts = () => {
      if (!sessionId) { setReceipts([]); return; }
      void request('config.changes.list', { session_id: sessionId, limit: 20 })
        .then(items => { if (alive) setReceipts(items); })
        .catch(() => undefined);
    };
    loadReceipts();
    const stopEvents = window.lobuddy?.subscribe(event => {
      if (event.kind === 'config.changed') loadReceipts();
    });
    return () => { alive = false; stopEvents?.(); };
  }, [sessionId, messages.length]);

  const handleReverted = (updated: ConfigChangeRecord) => {
    setReceipts(current => current.map(item => (item.id === updated.id ? updated : item)));
  };

  const replyIds = new Set(messages.filter(m => m.role === 'assistant' && m.id).map(m => m.id!));
  const receiptsByReply = new Map<string, ConfigChangeRecord[]>();
  const floatingReceipts: ConfigChangeRecord[] = [];
  for (const record of [...receipts].reverse()) {
    const replyId = record.turn_id ? `${record.turn_id}-reply` : '';
    if (replyId && replyIds.has(replyId)) {
      const group = receiptsByReply.get(replyId) ?? [];
      group.push(record);
      receiptsByReply.set(replyId, group);
    } else {
      floatingReceipts.push(record);
    }
  }

  useLayoutEffect(() => {
    if (previousSession.current !== sessionId) {
      previousSession.current = sessionId;
      following.current = true;
    }
    const element = viewport.current;
    if (element && following.current) element.scrollTop = element.scrollHeight;
  }, [sessionId, messages, tasks, receipts.length]);

  return (
    <section
      ref={viewport}
      className="conversation"
      aria-label="消息历史"
      onScroll={event => {
        const element = event.currentTarget;
        following.current = element.scrollHeight - element.clientHeight - element.scrollTop <= 2;
      }}
      onWheel={event => { if (event.deltaY < 0) following.current = false; }}
    >
      <RememberedNotice sessionId={sessionId} />
      {!messages.length && !live.length && (
        <div className={compact ? 'quick-empty message' : 'empty'}>
          {compact ? (
            <>
              <CompanionAvatar preferences={companionPreferences} name={companionName} size="sm" />
              <div className="message-content">在呢，想聊点什么？</div>
            </>
          ) : (
            <div className="empty-friend-hero">
              <CompanionAvatar preferences={companionPreferences} name={companionName} size="lg" />
              <h2>{companionName} 在呢</h2>
              <p>随口聊两句，或者丢件事给我帮你盯着都行。</p>
            </div>
          )}
        </div>
      )}

      {messages.map(message => (
        <article key={message.id} className={`message ${message.role}`}>
          {message.role !== 'user' && (
            <CompanionAvatar preferences={companionPreferences} name={companionName} size={avatarSize} />
          )}
          <div>
            <div className="message-content">
              {message.image_path && <Attachment id={message.image_path} />}
              <Content text={message.content} />
            </div>
            {message.id && (receiptsByReply.get(message.id) ?? []).map(record => (
              <ConfigReceiptCard key={record.id} record={record} onReverted={handleReverted} />
            ))}
            <time>
              {message.created_at
                ? new Date(message.created_at).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
                : ''}
            </time>
            <DelegateReminder message={message} sessionId={sessionId} />
          </div>
        </article>
      ))}

      {live.map(task => {
        const isRunning = active(task);
        if (task.status === 'cancelled') {
          return (
            <div key={task.turn_id} className="turn-quiet-note" role="status">
              已停止这次回复
            </div>
          );
        }
        if (task.status === 'failed') {
          return (
            <article key={task.turn_id} className="message assistant">
              <CompanionAvatar preferences={companionPreferences} name={companionName} size={avatarSize} />
              <div>
                <div className="message-content turn-error-bubble" role="alert">
                  {task.error || '这次没接上，可以再试一次。'}
                </div>
              </div>
            </article>
          );
        }
        return (
          <article key={task.turn_id} className="message assistant message-live">
            <CompanionAvatar preferences={companionPreferences} name={companionName} size={avatarSize} thinking={isRunning} />
            <div className="live-reply-wrap">
              {task.output_text ? (
                <div className="message-content">
                  <Content text={task.output_text} />
                </div>
              ) : (
                <div className="message-content typing-bubble" role="status" aria-label={task.lane === 'background' ? '后台处理中' : '正在回复'}>
                  <span className="typing-dots" aria-hidden="true">
                    <i />
                    <i />
                    <i />
                  </span>
                  <span className="typing-label">{task.lane === 'background' ? '在后台帮你弄着…' : '正在想…'}</span>
                </div>
              )}
              {isRunning && (
                <button
                  type="button"
                  className="typing-stop-btn"
                  aria-label="停止回复"
                  onClick={() => onCancel(task.turn_id)}
                >
                  停止
                </button>
              )}
            </div>
          </article>
        );
      })}

      {floatingReceipts.length > 0 && (
        <div className="message assistant">
          <CompanionAvatar preferences={companionPreferences} name={companionName} size={avatarSize} />
          <div>
            {floatingReceipts.map(record => (
              <ConfigReceiptCard key={record.id} record={record} onReverted={handleReverted} />
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
