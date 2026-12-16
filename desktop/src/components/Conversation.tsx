import { RememberedNotice } from './RelationshipPanel';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { errorText, request } from '../api';
import Markdown from 'react-markdown';
import type { ChatMessage, CompanionPreferences, ConfigChangeRecord, OnboardingView, PersonaPreset, TurnState } from '../../../shared/desktop-protocol';
import { CompanionAvatar } from './CompanionAvatar';
import { ConfigReceiptCard } from './ConfigReceiptCard';
import { GrowthDialog } from './GrowthDialog';
import { active } from './TaskList';
import { extractThinking, ThinkingBlock } from './ThinkingBlock';

function friendGreeting(name: string, persona: PersonaPreset, hour: number): { title: string; subtitle: string; quick: string } {
  const period = hour < 6 ? 'late' : hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'evening';
  if (persona === 'banter') {
    if (period === 'late') return { title: `${name} 还醒着呢`, subtitle: '这么晚不睡，在折腾啥呢？来吐槽两句。', quick: '这么晚还醒着，在折腾啥呢？' };
    if (period === 'morning') return { title: `早呀，${name} 上线了`, subtitle: '今天准备先啃哪块硬骨头？丢给我一起看也行。', quick: '早呀，今天准备先忙啥？' };
    if (period === 'afternoon') return { title: `${name} 在角落摸鱼呢`, subtitle: '写累了就来聊两句，或者把杂事直接甩给我。', quick: '写累了？来聊两句或者甩个事给我。' };
    return { title: `忙一天了，${name} 在呢`, subtitle: '要复盘一下今天，还是随便吐槽两句？', quick: '忙一天了，要吐槽还是复盘下？' };
  }
  if (persona === 'calm') {
    if (period === 'late') return { title: `${name} 在`, subtitle: '时间不早了，有事直接说，弄完早点歇着。', quick: '在。有事直接说，弄完早点歇着。' };
    return { title: `${name} 在`, subtitle: '有事直接丢过来，或者随便聊两句。', quick: '在，说重点或者随便聊聊都行。' };
  }
  if (period === 'late') return { title: `夜深啦，${name} 陪着你`, subtitle: '还在忙的话随时喊我，忙完记得早点休息呀。', quick: '这么晚还在忙呀，随时喊我。' };
  if (period === 'morning') return { title: `早上好，${name} 在呢`, subtitle: '今天想先看点关注的动态，还是直接开始忙？', quick: '早上好呀，今天想先聊点什么？' };
  if (period === 'afternoon') return { title: `${name} 在桌角蹲着呢`, subtitle: '随口聊两句、丢个提醒，或者一起专注一会儿都行。', quick: '在呢，想聊点什么还是丢件事给我？' };
  return { title: `晚上好，${name} 在呢`, subtitle: '今天过得怎么样？想聊聊还是让我帮你理理近期进度？', quick: '晚上好呀，今天过得怎么样？' };
}

function buildStarterChips(onboarding?: OnboardingView | null): string[] {
  const chips: string[] = [];
  if ((onboarding?.watchlist_count ?? 0) > 0) {
    chips.push('看看我关注的今天有啥新动态');
  }
  const firstFocus = onboarding?.profile.user_focus?.[0];
  if (firstFocus) {
    chips.push(`聊聊最近在忙的「${firstFocus}」`);
  }
  chips.push('我这周都干了些啥');
  chips.push('陪我专注 25 分钟');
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
  const [reviewId, setReviewId] = useState<string>();
  const questions = new Set(messages.filter(m => m.role === 'user' && m.content.trim()).map(m => m.id));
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
      setReviewId(undefined);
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
      {reviewId && <GrowthDialog turnId={reviewId} onClose={() => setReviewId(undefined)} />}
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
                  {starters.map(prompt => (
                    <button key={prompt} type="button" className="starter-chip" onClick={() => onQuickSend(prompt)}>
                      {prompt}
                    </button>
                  ))}
                </div>
              )}
            </>
          ) : (
            <div className="empty-friend-hero">
              <CompanionAvatar preferences={companionPreferences} name={companionName} size="lg" />
              <h2>{greeting.title}</h2>
              <p>{greeting.subtitle}</p>
              {onQuickSend && (
                <div className="starter-chips" role="group" aria-label="快捷开场">
                  {starters.map(prompt => (
                    <button key={prompt} type="button" className="starter-chip" onClick={() => onQuickSend(prompt)}>
                      {prompt}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {messages.map(message => {
        const turnId = !compact && message.role === 'assistant' && message.id?.endsWith('-reply')
          ? message.id.slice(0, -6) : '';
        const parsed = message.role === 'assistant'
          ? extractThinking(message.content, message.reasoning)
          : { reasoning: '', content: message.content, isUnclosedThink: false };
        return (
          <article key={message.id} className={`message ${message.role}`}>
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
              <div className="message-meta">
                <time>
                  {message.created_at
                    ? new Date(message.created_at).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
                    : ''}
                </time>
                {turnId && questions.has(turnId) && (
                  <button type="button" className="growth-trigger" onClick={() => setReviewId(turnId)}>一起成长</button>
                )}
              </div>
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
