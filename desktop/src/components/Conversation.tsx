import { RememberedNotice } from './RelationshipPanel';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { errorText, request } from '../api';
import Markdown from 'react-markdown';
import type { ChatMessage, CompanionPreferences, ConfigChangeRecord, OnboardingView, PersonaPreset, TurnState } from '../../../shared/desktop-protocol';
import { DeskCorner } from './DeskCorner';
import { Icon, type IconName } from './Icon';
import { CompanionAvatar } from './CompanionAvatar';
import { ConfigReceiptCard } from './ConfigReceiptCard';
import { active } from './TaskList';
import { extractThinking, ThinkingBlock } from './ThinkingBlock';

function friendGreeting(name: string, persona: PersonaPreset, hour: number): { title: string; quick: string } {
  const period = hour < 6 ? 'late' : hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'evening';
  if (persona === 'banter') {
    if (period === 'late') return { title: `${name} 还醒着呢`, quick: '还没睡呀？' };
    if (period === 'morning') return { title: `早呀，${name} 上线了`, quick: '早呀，今天准备先忙啥？' };
    if (period === 'afternoon') return { title: `${name} 在角落摸鱼呢`, quick: '忙累了？' };
    return { title: `忙一天了，${name} 在呢`, quick: '今天怎么样？' };
  }
  if (persona === 'calm') return { title: `${name} 在`, quick: '我在。' };
  if (period === 'late') return { title: '夜深了，我在。', quick: '这么晚还在忙呀，随时喊我。' };
  if (period === 'morning') return { title: '早上好。', quick: '早上好呀，今天想先聊点什么？' };
  if (period === 'afternoon') return { title: '下午好。', quick: '我在呢。' };
  return { title: '晚上好。', quick: '晚上好呀，今天过得怎么样？' };
}

function buildStarterChips(onboarding?: OnboardingView | null) {
  const chips: { label: string; icon:IconName; prompt: string }[] = [];
  if ((onboarding?.watchlist_count ?? 0) > 0) {
    chips.push({ label:'关注动态', icon:'bell', prompt:'看看我关注的今天有啥新动态' });
  }
  const firstFocus = onboarding?.profile.user_focus?.[0];
  if (firstFocus) {
    chips.push({ icon:'chat', label:`聊聊${[...firstFocus].slice(0,8).join('')}${[...firstFocus].length > 8 ? '…' : ''}`, prompt:`聊聊最近在忙的「${firstFocus}」` });
  }
  chips.push({ label:'本周回顾', icon:'history', prompt:'我这周都干了些啥' });
  chips.push({ label:'专注 25 分钟', icon:'focus', prompt:'陪我专注 25 分钟' });
  return chips.slice(0, 3);
}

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
  deskProject,
  messages,
  tasks,
  onCancel,
  compact = false,
  companionName = 'Lobuddy',
  companionPreferences,
  onboarding,
  onQuickSend,
}: {
  sessionId: string;
  deskProject?:string;
  compact?: boolean;
  messages: ChatMessage[];
  tasks: TurnState[];
  onCancel: (id: string) => void;
  companionName?: string;
  companionPreferences?: CompanionPreferences;
  onboarding?: OnboardingView | null;
  onQuickSend?: (text: string) => void;
}) {
  const viewport = useRef<HTMLElement>(null);
  const following = useRef(true);
  const previousSession = useRef(sessionId);
  const [receipts, setReceipts] = useState<ConfigChangeRecord[]>([]);
  const live = tasks.filter(task => active(task) || task.status === 'cancelled' || (task.status === 'failed' && Boolean(task.error))).reverse();
  const avatarSize = compact ? 'sm' : 'md';
  const greeting = friendGreeting(companionName, onboarding?.profile.persona_preset ?? 'buddy', new Date().getHours());
  const starters = buildStarterChips(onboarding);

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
        <div className={compact ? 'quick-empty-wrap' : 'empty'}>
          {compact ? (
            <>
              <div className="quick-empty message">
                <CompanionAvatar preferences={companionPreferences} name={companionName} size="sm" />
                <div className="message-content">{greeting.quick}</div>
              </div>
              {onQuickSend && (
                <div className="starter-chips compact" role="group" aria-label="快捷开场">
                  {starters.map(({ label, prompt, icon }) => (
                    <button key={prompt} title={prompt} type="button" className="starter-chip" onClick={() => onQuickSend(prompt)}>
                      <Icon name={icon} size={15}/>{label}
                    </button>
                  ))}
                </div>
              )}
            </>
          ) : (
            <div className="empty-friend-hero">
              <DeskCorner key={JSON.stringify([sessionId,deskProject])} sessionId={sessionId} preferences={companionPreferences} name={companionName} />
              <h2 className="skadi-hero-title">{greeting.title}</h2>
              <p className="skadi-hero-lead">潮水已经就位。想聊什么都可以。</p>
              {onQuickSend && (
                <div className="starter-chips" role="group" aria-label="快捷开场">
                  {starters.map(({ label, prompt, icon }) => (
                    <button key={prompt} title={prompt} type="button" className="starter-chip" onClick={() => onQuickSend(prompt)}>
                      <Icon name={icon} size={15}/>{label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {messages.map((message, index) => {
        const sent = message.created_at ? new Date(message.created_at) : undefined;
        const previous = messages[index - 1]?.created_at;
        const sameMinute = sent && previous &&
          Math.floor(sent.getTime() / 60000) === Math.floor(Date.parse(previous) / 60000);
        const parsed = message.role === 'assistant'
          ? extractThinking(message.content, message.reasoning)
          : { reasoning: '', content: message.content, isUnclosedThink: false };
        return (
          <article key={message.id} className={`message ${message.role}`} title={sent?.toLocaleString('zh-CN')}>
            {message.role !== 'user' && (
              <CompanionAvatar preferences={companionPreferences} name={companionName} size={avatarSize} />
            )}
            <div className="message-column">
              {parsed.reasoning && <ThinkingBlock reasoning={parsed.reasoning} />}
              <div className="message-content">
                {message.image_path && <Attachment id={message.image_path} />}
                <Content text={parsed.content} />
              </div>
              {message.id && (receiptsByReply.get(message.id) ?? []).map(record => (
                <ConfigReceiptCard key={record.id} record={record} onReverted={handleReverted} />
              ))}
              {sent && !sameMinute && (
                <time dateTime={message.created_at}>
                  {sent.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}
                </time>
              )}
              <DelegateReminder message={message} sessionId={sessionId} />
            </div>
          </article>
        );
      })}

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
        const parsedLive = extractThinking(task.output_text || '', task.reasoning_text);
        const stillThinking = isRunning && (parsedLive.isUnclosedThink || (Boolean(parsedLive.reasoning) && !parsedLive.content));
        return (
          <article key={task.turn_id} className="message assistant message-live">
            <CompanionAvatar preferences={companionPreferences} name={companionName} size={avatarSize} thinking={isRunning} />
            <div className="live-reply-wrap">
              {parsedLive.reasoning && (
                <ThinkingBlock reasoning={parsedLive.reasoning} streaming={stillThinking} />
              )}
              {parsedLive.content ? (
                <div className="message-content">
                  <Content text={parsedLive.content} />
                </div>
              ) : (
                <div className="message-content typing-bubble" role="status" aria-label={task.lane === 'background' ? '后台处理中' : '正在回复'}>
                  <span className="typing-dots" aria-hidden="true">
                    <i />
                    <i />
                    <i />
                  </span>
                  <span className="typing-label">
                    {stillThinking
                      ? '正在整理思路…'
                      : task.lane === 'background'
                        ? '在后台帮你弄着…'
                        : '正在想…'}
                  </span>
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
