import {
  ActivityReviewRequestSchema,
  ActivityReviewSchema,
  CareItemSchema,
  DelegationViewSchema,
  ProjectViewSchema,
  type ActivityReview,
  type ActivityReviewItem,
} from '@lobuddy/contracts';
import { codepointSlice } from '@lobuddy/domain';
import type { Store } from '../storage/database.js';
import { parseStoredJson } from '../storage/json.js';

const PRIVACY_NOTE = '仅基于你在 Lobuddy 内的对话、专注、项目、委托与近况记录生成；未读取屏幕、剪贴板或其他桌面应用。';

function parseIsoSeconds(value: unknown): number | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? Math.floor(parsed / 1000) : null;
}

export class ActivityReviewService {
  constructor(
    private readonly store: Store,
    private readonly clock = () => Math.floor(Date.now() / 1000),
  ) {}

  review(rawInput: unknown = {}): ActivityReview {
    const { window_days } = ActivityReviewRequestSchema.parse(rawInput ?? {});
    const now = this.clock();
    const cutoff = now - window_days * 86400;

    // 1. Recent chat sessions & user messages
    const sessionRows = this.store.connection
      .prepare('SELECT id, title, updated_at, created_at FROM chat_session ORDER BY updated_at DESC LIMIT 60')
      .all();
    const recentSessions = sessionRows.filter(row => {
      const ts = parseIsoSeconds(row.updated_at) ?? parseIsoSeconds(row.created_at);
      return ts !== null && ts >= cutoff;
    });

    const msgRows = this.store.connection
      .prepare("SELECT id, session_id, content, created_at FROM chat_message WHERE role='user' ORDER BY created_at DESC LIMIT 500")
      .all();
    const recentUserMessages = msgRows.filter(row => {
      const ts = parseIsoSeconds(row.created_at);
      return ts !== null && ts >= cutoff;
    });

    // 2. Active memories & recorded focus sessions (strictly active, respecting forgetting)
    const memoryRows = this.store.connection
      .prepare("SELECT id, memory_type, title, content, created_at FROM memory_item WHERE status='active' ORDER BY created_at DESC LIMIT 200")
      .all();
    let focusSessions = 0;
    let focusMinutes = 0;
    let newMemories = 0;
    const focusHighlights: ActivityReviewItem[] = [];
    const memoryHighlights: ActivityReviewItem[] = [];

    for (const row of memoryRows) {
      const ts = parseIsoSeconds(row.created_at);
      if (ts === null || ts < cutoff) continue;
      const title = String(row.title ?? '');
      const content = String(row.content ?? '');
      if (title === '一起专注') {
        focusSessions++;
        const mins = /(\d+)\s*分钟/.exec(content)?.[1];
        if (mins) focusMinutes += Number(mins);
        if (focusHighlights.length < 4) {
          focusHighlights.push({
            kind: 'focus',
            title: '完成专注陪伴',
            detail: codepointSlice(content, 200),
            at: ts,
          });
        }
      } else if (String(row.memory_type) !== 'system_profile') {
        newMemories++;
        if (memoryHighlights.length < 4) {
          memoryHighlights.push({
            kind: 'memory',
            title: codepointSlice(title || '新记下的事', 120),
            detail: codepointSlice(content, 240),
            at: ts,
          });
        }
      }
    }

    // 3. Delegations (completed highlights vs open loops)
    const delegationRows = this.store.connection.prepare('SELECT body FROM delegation LIMIT 100').all();
    let completedDelegations = 0;
    let pendingDelegations = 0;
    const completedHighlights: ActivityReviewItem[] = [];
    const openLoops: ActivityReviewItem[] = [];

    for (const row of delegationRows) {
      const parsed = DelegationViewSchema.safeParse(parseStoredJson(String(row.body)));
      if (!parsed.success) continue;
      const d = parsed.data;
      if (d.status === 'completed' && d.updated_at >= cutoff) {
        completedDelegations++;
        if (completedHighlights.length < 4) {
          completedHighlights.push({
            kind: 'delegation',
            title: '已完成托付',
            detail: codepointSlice(d.spec.goal, 240),
            at: d.updated_at,
          });
        }
      } else if (!['completed', 'cancelled', 'failed'].includes(d.status)) {
        pendingDelegations++;
        if (openLoops.length < 6) {
          openLoops.push({
            kind: 'delegation',
            title: '进行中的托付',
            detail: codepointSlice(d.spec.goal, 240),
            at: d.spec.wait?.at ?? d.updated_at,
          });
        }
      }
    }

    // 4. Active care concerns
    const careRows = this.store.connection.prepare('SELECT body FROM companion_care LIMIT 100').all();
    let activeCare = 0;
    for (const row of careRows) {
      const parsed = CareItemSchema.safeParse(parseStoredJson(String(row.body)));
      if (!parsed.success) continue;
      const c = parsed.data;
      if (['active', 'preparing', 'deferred'].includes(c.status)) {
        activeCare++;
        if (openLoops.length < 10) {
          openLoops.push({
            kind: 'care',
            title: codepointSlice(c.title, 120),
            detail: `计划在 ${new Date(c.next_at * 1000).toLocaleDateString('zh-CN')} 前后轻声关心`,
            at: c.next_at,
          });
        }
      }
    }

    // 5. Active recent projects
    const projectRows = this.store.connection
      .prepare('SELECT body FROM personal_project LIMIT 50')
      .all();
    const recentProjects = projectRows
      .map(row => ProjectViewSchema.safeParse(parseStoredJson(String(row.body))))
      .filter((parsed): parsed is { success: true; data: ReturnType<typeof ProjectViewSchema.parse> } => parsed.success)
      .map(parsed => parsed.data)
      .filter(project => project.status === 'active' && (project.updated_at >= cutoff || recentSessions.length > 0))
      .sort((a, b) => b.updated_at - a.updated_at)
      .slice(0, 6)
      .map(project => ({
        id: project.id,
        name: codepointSlice(project.name, 120),
        goal: codepointSlice(project.goal, 240),
      }));

    // 6. Session highlights
    const sessionHighlights: ActivityReviewItem[] = recentSessions.slice(0, 4).map(row => ({
      kind: 'session',
      title: codepointSlice(String(row.title || '日常对话'), 120),
      detail: '在 Lobuddy 内开展过交流',
      at: parseIsoSeconds(row.updated_at) ?? parseIsoSeconds(row.created_at),
    }));

    const highlights = [...completedHighlights, ...focusHighlights, ...memoryHighlights, ...sessionHighlights].slice(0, 12);

    const periodLabel = window_days === 1 ? '今天' : `最近 ${window_days} 天`;
    const parts: string[] = [];
    if (recentSessions.length) parts.push(`聊了 ${recentSessions.length} 个话题`);
    if (focusMinutes > 0) parts.push(`一起专注 ${focusMinutes} 分钟`);
    if (completedDelegations > 0) parts.push(`完成了 ${completedDelegations} 项托付`);
    if (pendingDelegations > 0 || activeCare > 0) {
      parts.push(`还有 ${pendingDelegations + activeCare} 件惦记着的事待收尾`);
    }
    const headline = parts.length
      ? `${periodLabel}里，我们${parts.join('，')}。`
      : `${periodLabel}在 Lobuddy 里很安静，还没有新的对话、专注或托付记录。`;

    return ActivityReviewSchema.parse({
      window_days,
      generated_at: now,
      headline,
      stats: {
        sessions: recentSessions.length,
        user_messages: recentUserMessages.length,
        focus_sessions: focusSessions,
        focus_minutes: focusMinutes,
        completed_delegations: completedDelegations,
        pending_delegations: pendingDelegations,
        active_care: activeCare,
        new_memories: newMemories,
      },
      highlights,
      open_loops: openLoops,
      recent_projects: recentProjects,
      privacy_note: PRIVACY_NOTE,
    });
  }
}
