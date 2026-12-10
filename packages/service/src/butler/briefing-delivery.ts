import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import {
  type BriefingCard,
  type CompanionNotice,
  type PersonaPreset,
} from '@lobuddy/contracts';
import { codepointSlice, sanitizeMemory } from '@lobuddy/domain';
import { Store } from '../storage/database.js';
import { Preferences } from '../storage/preferences.js';
import { readCompanionProfile } from '../knowledge/onboarding.js';
import type { Companionship } from '../companion/policy.js';
import type { WatchlistService } from './watchlist.js';

const BRIEFING_BUBBLE_STATE_KEY = 'briefing_bubble_state';
const MAX_DAILY_BRIEFING_BUBBLES = 2;
const MAX_CARD_AGE_SECONDS = 72 * 3600;
const DEFER_SECONDS = 4 * 3600;
const BRIEFING_NOTICE_TTL_SECONDS = 180;

const BriefingBubbleStateSchema = z.strictObject({
  day: z.string().default(''),
  daily_sent: z.number().int().nonnegative().default(0),
  pushed_cards: z.record(z.string(), z.number().finite()).default({}),
  deferred_until: z.record(z.string(), z.number().finite()).default({}),
  notice_cards: z.record(z.string(), z.string()).default({}),
});

type BriefingBubbleState = z.infer<typeof BriefingBubbleStateSchema>;

function urlHost(raw: string): string {
  try {
    return new URL(raw).hostname.replace(/^www\./i, '');
  } catch {
    return '';
  }
}

export function formatBriefingBubbleText(card: BriefingCard, persona: PersonaPreset): string {
  const topic = codepointSlice(sanitizeMemory(card.watch_title || card.source_label || '你关注的来源'), 24);
  const origin = codepointSlice(sanitizeMemory(card.source_label || urlHost(card.url)), 24);
  const originTag = origin && origin !== topic ? `（来源：${origin}）` : '';
  const title = codepointSlice(sanitizeMemory(card.title), 64);
  if (persona === 'banter') {
    return `刚帮你刷到一条「${topic}」的新动静${originTag}：${title}，要展开瞅一眼不？`;
  }
  if (persona === 'calm') {
    return `「${topic}」有条新更新${originTag}：${title}。需要的话点开看。`;
  }
  return `你关注的「${topic}」有新动态${originTag}：${title}，要不要顺手看看？`;
}

export class BriefingDelivery {
  private readonly preferences: Preferences;

  constructor(
    private readonly store: Store,
    private readonly watchlist: WatchlistService,
    private readonly clock: () => number = () => Date.now() / 1000,
  ) {
    this.preferences = new Preferences(store);
  }

  private readState(): BriefingBubbleState {
    const raw = this.preferences.json(BRIEFING_BUBBLE_STATE_KEY);
    const parsed = BriefingBubbleStateSchema.safeParse(raw);
    return parsed.success ? parsed.data : BriefingBubbleStateSchema.parse({});
  }

  private writeState(state: BriefingBubbleState): void {
    const prune = <T>(record: Record<string, T>, max: number): Record<string, T> => {
      const entries = Object.entries(record);
      if (entries.length <= max) return record;
      return Object.fromEntries(entries.slice(-max));
    };
    const compact: BriefingBubbleState = {
      ...state,
      pushed_cards: prune(state.pushed_cards, 200),
      deferred_until: prune(state.deferred_until, 100),
      notice_cards: prune(state.notice_cards, 100),
    };
    this.preferences.set(BRIEFING_BUBBLE_STATE_KEY, JSON.stringify(compact));
  }

  private currentDay(companion: Companionship, now: number): string {
    if (companion.dayAt) return companion.dayAt(now);
    const date = new Date(now * 1000);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  }

  pickCandidate(companion: Companionship, now = this.clock()): BriefingCard | undefined {
    const state = this.readState();
    const day = this.currentDay(companion, now);
    const sentToday = state.day === day ? state.daily_sent : 0;
    if (sentToday >= MAX_DAILY_BRIEFING_BUBBLES) return undefined;

    const cards = this.watchlist.listCards('', 'unread', 8);
    if (!cards.length) return undefined;

    const prefs = this.watchlist.preferences();
    const mutedKeys = new Set(
      prefs.sources
        .filter(item => item.muted_until && item.muted_until > now)
        .map(item => item.key),
    );

    for (const card of cards) {
      if (state.pushed_cards[card.id]) continue;
      if ((state.deferred_until[card.id] ?? 0) > now) continue;
      if (card.published_at > 0 && now - card.published_at > MAX_CARD_AGE_SECONDS) continue;
      if (card.relevance_score < 0) continue;
      const sourceKey = `${card.source_kind}:${(card.source_label || card.watch_title).trim().toLowerCase()}`;
      if (mutedKeys.has(sourceKey)) continue;
      return card;
    }
    return undefined;
  }

  poll(companion: Companionship, focused: boolean, running: boolean): CompanionNotice | null {
    const now = this.clock();
    if (companion.state.notice || companion.state.pending) return companion.state.notice;
    if (
      !companion.policy.enabled
      || companion.policy.do_not_disturb
      || focused
      || running
      || companion.engaged
      || !companion.mayDeliver()
    ) {
      return null;
    }
    if (
      companion.state.used >= companion.policy.daily_limit
      || now < companion.state.cooldown_until
      || now - companion.state.last_shown < companion.policy.interval_minutes * 60
    ) {
      return null;
    }

    const card = this.pickCandidate(companion, now);
    if (!card) return null;

    const profile = readCompanionProfile(this.store);
    const text = formatBriefingBubbleText(card, profile.persona_preset);
    const notice: CompanionNotice = {
      notice_id: `briefing:${card.id}:${randomUUID().slice(0, 8)}`,
      kind: 'briefing',
      text,
      source: 'briefing_due',
      expires_at: now + BRIEFING_NOTICE_TTL_SECONDS,
      topic_id: '',
      memory_id: '',
      briefing_card_id: card.id,
      source_label: card.watch_title || card.source_label,
      url: card.url,
    };

    const state = this.readState();
    state.notice_cards[notice.notice_id] = card.id;
    this.writeState(state);

    companion.state.notice = notice;
    companion.save();
    return notice;
  }

  markPresented(companion: Companionship, notice: CompanionNotice): void {
    if (notice.kind !== 'briefing' || !notice.briefing_card_id) return;
    const now = this.clock();
    const state = this.readState();
    const day = this.currentDay(companion, now);
    if (state.day !== day) {
      state.day = day;
      state.daily_sent = 0;
    }
    if (!state.pushed_cards[notice.briefing_card_id]) {
      state.pushed_cards[notice.briefing_card_id] = now;
      state.daily_sent += 1;
    }
    state.notice_cards[notice.notice_id] = notice.briefing_card_id;
    this.writeState(state);
  }

  handleFeedback(notice: CompanionNotice, action: string): void {
    if (notice.kind !== 'briefing' || !notice.briefing_card_id) return;
    const cardId = notice.briefing_card_id;
    const now = this.clock();
    const state = this.readState();

    if (action === 'later' || action === 'ignored') {
      delete state.pushed_cards[cardId];
      state.deferred_until[cardId] = now + DEFER_SECONDS;
      this.writeState(state);
      return;
    }

    state.pushed_cards[cardId] = now;
    delete state.deferred_until[cardId];
    this.writeState(state);

    if (action === 'never') {
      try { this.watchlist.feedback(cardId, 'dismiss'); } catch { /* Card may already be removed. */ }
    } else if (action === 'opened') {
      try { this.watchlist.feedback(cardId, 'open'); } catch { /* Card may already be removed. */ }
    }
  }

  contextForNotice(noticeId: string): { title: string; source: string; summary: string; url: string } | undefined {
    const state = this.readState();
    const cardId = state.notice_cards[noticeId];
    if (!cardId) return undefined;
    const row = this.store.connection
      .prepare(
        `SELECT c.title, c.summary, c.url, c.source_label, w.title AS watch_title
         FROM briefing_card c
         JOIN watchlist_item w ON w.id = c.watch_id
         WHERE c.id=? AND c.status!='dismissed'`,
      )
      .get(cardId);
    if (!row) return undefined;
    return {
      title: String(row.title ?? ''),
      source: String(row.watch_title || row.source_label || ''),
      summary: codepointSlice(String(row.summary ?? ''), 800),
      url: String(row.url ?? ''),
    };
  }
}
