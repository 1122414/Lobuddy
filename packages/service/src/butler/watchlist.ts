import { createHash, randomUUID } from 'node:crypto';
import {
  BriefingCardSchema,
  BriefingPreferencesConfigureSchema,
  BriefingPreferencesSchema,
  FeedSourcePreferenceSchema,
  WatchItemSchema,
  WatchRefreshResultSchema,
  WatchSaveSchema,
  type BriefingCard,
  type BriefingPreferences,
  type BriefingPreferencesConfigure,
  type FeedSourcePreference,
  type WatchItem,
  type WatchRefreshResult,
  type WatchSave,
  type WatchSource,
} from '@lobuddy/contracts';
import { SECRETS } from '@lobuddy/domain';
import type { Store } from '../storage/database.js';
import { parseStoredJson } from '../storage/json.js';
import { Preferences } from '../storage/preferences.js';
import { fetchSourceEntries, type DocumentFetcher } from './connectors.js';
import type { SearchCredentials } from '../tools/search.js';
import type { AgentMediaLensService } from './media-lens.js';

const MAX_WATCH_ITEMS = 50;
const MAX_CARDS_PER_WATCH = 40;
const AUTO_MUTE_DISMISSALS = 3;
const AUTO_MUTE_SECONDS = 24 * 3600;
const REFRESH_CONCURRENCY = 2;
const AUTO_REFRESH_STATE_KEY = 'watchlist_auto_refresh';
const AUTO_REFRESH_INTERVAL_SECONDS = 4 * 3600;
const AUTO_REFRESH_BACKOFF_SECONDS = [2 * 3600, 6 * 3600, 12 * 3600] as const;

export interface WatchlistAutoRefreshState {
  last_refresh_at: number;
  next_due_at: number;
  consecutive_failures: number;
}

const TRACKING_PARAMS = new Set([
  'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content',
  'spm_id_from', 'vd_source', 'from', 'from_spmid', 'ref', 'fbclid', 'gclid',
  'share_source', 'share_medium', 'share_plat', 'share_from', 'share_tag',
]);

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

export function normalizeUrlForDedup(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    for (const key of [...parsed.searchParams.keys()]) {
      if (TRACKING_PARAMS.has(key.toLowerCase()) || key.toLowerCase().startsWith('utm_')) {
        parsed.searchParams.delete(key);
      }
    }
    parsed.hash = '';
    parsed.searchParams.sort();
    const pathname = parsed.pathname.replace(/\/+$/, '') || '/';
    return `${parsed.protocol}//${parsed.hostname.toLowerCase()}${pathname}${parsed.search}`;
  } catch {
    return trimmed.toLowerCase();
  }
}

export function normalizeTitleForDedup(title: string): string {
  return title
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]+/gu, '')
    .slice(0, 80);
}

function sourcePreferenceKey(sourceKind: string, sourceLabel: string): string {
  return `${sourceKind}:${sourceLabel.trim().toLowerCase()}`.slice(0, 160);
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export class WatchlistService {
  private readonly prefs: Preferences;
  private autoRefreshAbort?: AbortController;
  private autoRefreshInFlight?: Promise<WatchRefreshResult | null>;
  private suspended = false;

  constructor(
    private readonly store: Store,
    private readonly options: {
      fetcher?: DocumentFetcher;
      mediaLens?: AgentMediaLensService;
      searchCredentials?: () => SearchCredentials;
      clock?: () => number;
      onChanged?: (scope: string) => void;
    } = {},
  ) {
    this.prefs = new Preferences(store);
  }

  private now(): number {
    return this.options.clock ? this.options.clock() : Math.floor(Date.now() / 1000);
  }

  autoRefreshState(): WatchlistAutoRefreshState {
    const raw = this.prefs.json(AUTO_REFRESH_STATE_KEY);
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      const record = raw as Record<string, unknown>;
      return {
        last_refresh_at: typeof record.last_refresh_at === 'number' && Number.isFinite(record.last_refresh_at) ? record.last_refresh_at : 0,
        next_due_at: typeof record.next_due_at === 'number' && Number.isFinite(record.next_due_at) ? record.next_due_at : 0,
        consecutive_failures: typeof record.consecutive_failures === 'number' && Number.isInteger(record.consecutive_failures) && record.consecutive_failures >= 0 ? record.consecutive_failures : 0,
      };
    }
    return { last_refresh_at: 0, next_due_at: 0, consecutive_failures: 0 };
  }

  private saveAutoRefreshState(state: WatchlistAutoRefreshState): void {
    this.prefs.set(AUTO_REFRESH_STATE_KEY, JSON.stringify(state));
  }

  power(suspended: boolean): void {
    this.suspended = suspended;
    if (suspended) this.autoRefreshAbort?.abort();
  }

  maybeAutoRefresh(options: { quiet?: boolean } = {}): Promise<WatchRefreshResult | null> {
    if (this.autoRefreshInFlight) return this.autoRefreshInFlight;
    if (this.suspended || options.quiet) return Promise.resolve(null);
    const enabledCount = this.list().filter(item => item.enabled).length;
    if (enabledCount === 0) return Promise.resolve(null);
    const now = this.now();
    const state = this.autoRefreshState();
    if (now < state.next_due_at) return Promise.resolve(null);

    const abort = new AbortController();
    this.autoRefreshAbort = abort;
    const task = (async (): Promise<WatchRefreshResult | null> => {
      try {
        const result = await this.refresh('', abort.signal);
        if (abort.signal.aborted || this.suspended) return null;
        const finishedAt = this.now();
        const totalFailure = result.errors.length > 0 && result.added === 0 && result.skipped === 0 && result.deduplicated === 0;
        const failures = totalFailure ? state.consecutive_failures + 1 : 0;
        const delay = totalFailure
          ? AUTO_REFRESH_BACKOFF_SECONDS[Math.min(failures - 1, AUTO_REFRESH_BACKOFF_SECONDS.length - 1)]!
          : AUTO_REFRESH_INTERVAL_SECONDS;
        this.saveAutoRefreshState({
          last_refresh_at: finishedAt,
          next_due_at: finishedAt + delay,
          consecutive_failures: failures,
        });
        return result;
      } catch {
        if (!abort.signal.aborted && !this.suspended) {
          const finishedAt = this.now();
          const failures = state.consecutive_failures + 1;
          const delay = AUTO_REFRESH_BACKOFF_SECONDS[Math.min(failures - 1, AUTO_REFRESH_BACKOFF_SECONDS.length - 1)]!;
          this.saveAutoRefreshState({
            last_refresh_at: state.last_refresh_at,
            next_due_at: finishedAt + delay,
            consecutive_failures: failures,
          });
        }
        return null;
      } finally {
        if (this.autoRefreshAbort === abort) this.autoRefreshAbort = undefined;
        this.autoRefreshInFlight = undefined;
      }
    })();
    this.autoRefreshInFlight = task;
    return task;
  }

  preferences(): BriefingPreferences {
    const parsed = BriefingPreferencesSchema.safeParse(this.prefs.json('butler_feed_prefs'));
    return parsed.success ? parsed.data : BriefingPreferencesSchema.parse({});
  }

  private savePreferences(next: BriefingPreferences): void {
    const validated = BriefingPreferencesSchema.parse({
      daily_limit: next.daily_limit,
      sources: next.sources.slice(0, 100),
    });
    this.prefs.set('butler_feed_prefs', JSON.stringify(validated));
  }

  configurePreferences(input: BriefingPreferencesConfigure): BriefingPreferences {
    const parsed = BriefingPreferencesConfigureSchema.parse(input);
    const current = this.preferences();
    const next: BriefingPreferences = {
      ...current,
      daily_limit: parsed.daily_limit,
    };
    this.savePreferences(next);
    this.options.onChanged?.('briefing.preferences.configure');
    return this.preferences();
  }

  resetPreferences(key = ''): BriefingPreferences {
    const current = this.preferences();
    const next: BriefingPreferences = key
      ? { ...current, sources: current.sources.filter(item => item.key !== key) }
      : { ...current, sources: [] };
    this.savePreferences(next);
    this.options.onChanged?.('briefing.preferences.reset');
    return next;
  }

  private isSourceMuted(sourceKind: string, sourceLabel: string, now: number): boolean {
    const key = sourcePreferenceKey(sourceKind, sourceLabel);
    const entry = this.preferences().sources.find(item => item.key === key);
    return Boolean(entry?.muted_until && entry.muted_until > now);
  }

  private recordPreferenceSignal(
    sourceKind: string,
    sourceLabel: string,
    action: 'open' | 'save' | 'dismiss' | 'unread',
    now: number,
  ): void {
    if (action === 'unread') return;
    const label = (sourceLabel || sourceKind).trim().slice(0, 120);
    const key = sourcePreferenceKey(sourceKind, label);
    const prefs = this.preferences();
    const existing = prefs.sources.find(item => item.key === key) ?? FeedSourcePreferenceSchema.parse({
      key,
      label,
      score: 0,
      opens: 0,
      saves: 0,
      dismissals: 0,
      consecutive_dismissals: 0,
      muted_until: null,
      updated_at: now,
    });

    const updated: FeedSourcePreference = { ...existing, label, updated_at: now };
    if (action === 'open') {
      updated.opens += 1;
      updated.score = clamp(Number((updated.score + 1.0).toFixed(2)), -10, 20);
      updated.consecutive_dismissals = 0;
      updated.muted_until = null;
    } else if (action === 'save') {
      updated.saves += 1;
      updated.score = clamp(Number((updated.score + 2.5).toFixed(2)), -10, 20);
      updated.consecutive_dismissals = 0;
      updated.muted_until = null;
    } else if (action === 'dismiss') {
      updated.dismissals += 1;
      updated.consecutive_dismissals += 1;
      updated.score = clamp(Number((updated.score - 2.0).toFixed(2)), -10, 20);
      if (updated.consecutive_dismissals >= AUTO_MUTE_DISMISSALS) {
        updated.muted_until = now + AUTO_MUTE_SECONDS;
      }
    }

    const others = prefs.sources.filter(item => item.key !== key);
    this.savePreferences({ ...prefs, sources: [updated, ...others].slice(0, 100) });
  }

  list(): WatchItem[] {
    const rows = this.store.connection
      .prepare('SELECT * FROM watchlist_item ORDER BY updated_at DESC LIMIT ?')
      .all(MAX_WATCH_ITEMS);
    return rows.map(row => this.parseWatch(row));
  }

  get(id: string): WatchItem | undefined {
    const row = this.store.connection.prepare('SELECT * FROM watchlist_item WHERE id=?').get(id);
    return row ? this.parseWatch(row) : undefined;
  }

  save(input: WatchSave): WatchItem {
    const parsed = WatchSaveSchema.parse(input);
    const sensitive = [parsed.title, parsed.domain, ...parsed.keywords, ...parsed.sources.map(s => `${s.label} ${s.target}`)].join('\n');
    if (SECRETS.test(sensitive) || /\bsk-[A-Za-z0-9]{16,}\b/.test(sensitive)) throw Error('关注卡内容包含敏感凭据模式，请移除后再保存');

    const now = this.now();
    const existing = parsed.id ? this.get(parsed.id) : undefined;
    if (!existing) {
      const total = Number(this.store.connection.prepare('SELECT count(*) AS count FROM watchlist_item').get()!.count);
      if (total >= MAX_WATCH_ITEMS) throw Error('关注卡数量已达上限（最多 50 项）');
    }
    const id = existing ? existing.id : (parsed.id || randomUUID());
    const createdAt = existing ? existing.created_at : now;

    this.store.run(
      `INSERT INTO watchlist_item(id,title,domain,keywords_json,sources_json,enabled,created_at,updated_at)
       VALUES(?,?,?,?,?,?,?,?)
       ON CONFLICT(id) DO UPDATE SET
         title=excluded.title,
         domain=excluded.domain,
         keywords_json=excluded.keywords_json,
         sources_json=excluded.sources_json,
         enabled=excluded.enabled,
         updated_at=excluded.updated_at`,
      id,
      parsed.title,
      parsed.domain,
      JSON.stringify(parsed.keywords),
      JSON.stringify(parsed.sources),
      parsed.enabled ? 1 : 0,
      createdAt,
      now,
    );
    const saved = this.get(id)!;
    if (!existing && parsed.enabled) {
      const autoState = this.autoRefreshState();
      if (autoState.next_due_at > now) {
        this.saveAutoRefreshState({ ...autoState, next_due_at: now });
      }
    }
    this.options.onChanged?.('watchlist.save');
    return saved;
  }

  remove(watchId: string): boolean {
    const result = this.store.transaction(() => {
      this.store.run('DELETE FROM briefing_card WHERE watch_id=?', watchId);
      return this.store.run('DELETE FROM watchlist_item WHERE id=?', watchId);
    });
    const deleted = Number(result.changes) > 0;
    if (deleted) this.options.onChanged?.('watchlist.delete');
    return deleted;
  }

  listCards(watchId = '', status: 'all' | 'unread' | 'saved' = 'all', limit = 30, day?: string): BriefingCard[] {
    const prefs = this.preferences();
    const effectiveLimit = status === 'saved' ? limit : Math.min(limit, prefs.daily_limit);
    const clauses: string[] = [];
    const params: Array<string | number> = [];
    if (day) {
      // Match the local intake quota, including days shorter or longer than 24 hours.
      const start = new Date(day + 'T00:00:00'), end = new Date(start);
      end.setDate(end.getDate() + 1);
      clauses.push('w.enabled=1 AND c.fetched_at>=? AND c.fetched_at<? AND c.fetched_at<=? AND c.published_at<=?');
      params.push(start.getTime()/1000,end.getTime()/1000,this.now(),Math.min(this.now(),end.getTime()/1000-0.001));
    }
    if (watchId) {
      clauses.push('c.watch_id=?');
      params.push(watchId);
    }
    if (status === 'unread') clauses.push("c.status='unread'");
    else if (status === 'saved') clauses.push("c.status='saved'");
    else clauses.push("c.status!='dismissed'");

    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = this.store.connection
      .prepare(
        `SELECT c.*, w.title AS watch_title
         FROM briefing_card c
         JOIN watchlist_item w ON w.id = c.watch_id
         ${where}
         ORDER BY c.published_at DESC, c.fetched_at DESC
         LIMIT ?`,
      )
      .all(...params, Math.min(effectiveLimit * 3, 200));

    const now = this.now();
    const prefMap = new Map(prefs.sources.map(item => [item.key, item]));

    const scored = rows.flatMap(row => {
      const base = this.parseCard(row);
      const key = sourcePreferenceKey(base.source_kind, base.source_label || base.watch_title);
      const pref = prefMap.get(key);
      if (day && (pref?.muted_until ?? 0) > now) return [];
      const ageHours = Math.max(0, (now - base.published_at) / 3600);
      const recency = Math.max(0, 10 - ageHours / 12);
      const prefBoost = pref ? pref.score : 0;
      const savedBonus = base.status === 'saved' ? 3 : 0;
      const mutedPenalty = pref?.muted_until && pref.muted_until > now ? -15 : 0;
      const relevance_score = Number((recency + prefBoost + savedBonus + mutedPenalty).toFixed(2));
      return BriefingCardSchema.parse({ ...base, relevance_score });
    });

    // Sort by preference-weighted relevance, then published_at
    scored.sort((a, b) => (b.relevance_score - a.relevance_score) || (b.published_at - a.published_at));

    // Cross-watchlist deduplication by canonical URL and normalized title
    const seenUrls = new Set<string>();
    const seenTitles = new Set<string>();
    const deduped: BriefingCard[] = [];
    for (const card of scored) {
      const normUrl = normalizeUrlForDedup(card.url);
      const normTitle = normalizeTitleForDedup(card.title);
      if (normUrl && seenUrls.has(normUrl)) continue;
      if (normTitle && normTitle.length >= 6 && seenTitles.has(normTitle)) continue;
      if (normUrl) seenUrls.add(normUrl);
      if (normTitle) seenTitles.add(normTitle);
      deduped.push(card);
      if (deduped.length >= effectiveLimit) break;
    }
    return deduped;
  }

  feedback(cardId: string, action: 'open' | 'save' | 'dismiss' | 'unread'): BriefingCard {
    const existingRow = this.store.connection
      .prepare(
        `SELECT c.*, w.title AS watch_title
         FROM briefing_card c
         JOIN watchlist_item w ON w.id = c.watch_id
         WHERE c.id=?`,
      )
      .get(cardId);
    if (!existingRow) throw Error('找不到该条简报卡片');
    const current = this.parseCard(existingRow);

    if (action !== 'open') {
      const nextStatus = action === 'save' ? 'saved' : action === 'dismiss' ? 'dismissed' : 'unread';
      this.store.run('UPDATE briefing_card SET status=? WHERE id=?', nextStatus, cardId);
    }

    const now = this.now();
    this.recordPreferenceSignal(current.source_kind, current.source_label || current.watch_title, action, now);

    const row = this.store.connection
      .prepare(
        `SELECT c.*, w.title AS watch_title
         FROM briefing_card c
         JOIN watchlist_item w ON w.id = c.watch_id
         WHERE c.id=?`,
      )
      .get(cardId);
    if (!row) throw Error('找不到该条简报卡片');
    this.options.onChanged?.('briefing.feed.feedback');
    return this.parseCard(row);
  }

  async refresh(watchId = '', signal: AbortSignal = new AbortController().signal): Promise<WatchRefreshResult> {
    const targets = watchId
      ? this.list().filter(item => item.id === watchId && item.enabled)
      : this.list().filter(item => item.enabled);

    let refreshed = 0;
    let added = 0;
    let skipped = 0;
    let deduplicated = 0;
    let mutedSkipped = 0;
    const errors: Array<{ watch_id: string; source: string; reason: string }> = [];
    const now = this.now();

    // Preload existing canonical URLs & titles across all watches for cross-interest deduplication
    const existingRows = this.store.connection
      .prepare('SELECT url, title FROM briefing_card ORDER BY fetched_at DESC LIMIT 400')
      .all();
    const seenUrls = new Set<string>();
    const seenTitles = new Set<string>();
    for (const row of existingRows) {
      const u = normalizeUrlForDedup(String(row.url ?? ''));
      const t = normalizeTitleForDedup(String(row.title ?? ''));
      if (u) seenUrls.add(u);
      if (t) seenTitles.add(t);
    }

    const nowDate = new Date(now * 1000);
    const localMidnight = Math.floor(new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate()).getTime() / 1000);
    const todayFetched = Number(
      this.store.connection.prepare('SELECT count(*) AS count FROM briefing_card WHERE fetched_at >= ?').get(localMidnight)?.count ?? 0,
    );
    const dailyLimit = this.preferences().daily_limit;
    let remainingQuota = Math.max(0, dailyLimit - todayFetched);

    type FetchedEntry = Awaited<ReturnType<typeof fetchSourceEntries>>[number];
    const perWatchCandidates: Array<{ watch: WatchItem; entries: FetchedEntry[] }> = [];

    const fetchWatch = async (watch: WatchItem) => {
      if (signal.aborted) return;
      refreshed++;
      const fetchedEntries: FetchedEntry[] = [];
      for (const source of watch.sources) {
        if (signal.aborted) break;
        const effectiveLabel = source.label || (source.kind === 'github_releases' ? `GitHub · ${source.target.toLowerCase()}` : watch.title);
        if (this.isSourceMuted(source.kind, effectiveLabel, now) || this.isSourceMuted(source.kind, watch.title, now)) {
          mutedSkipped++;
          continue;
        }
        try {
          const entries = await fetchSourceEntries(
            source,
            watch.keywords,
            signal,
            this.options.fetcher,
            this.options.mediaLens,
            now,
            this.options.searchCredentials?.(),
          );
          fetchedEntries.push(...entries);
        } catch (error) {
          errors.push({
            watch_id: watch.id,
            source: (source.label || source.target).slice(0, 180),
            reason: (error instanceof Error ? error.message : '读取失败').slice(0, 180),
          });
        }
      }
      fetchedEntries.sort((a, b) => b.published_at - a.published_at);
      perWatchCandidates.push({ watch, entries: fetchedEntries });
    };

    // Bounded parallel multi-interest refresh (2 concurrent workers)
    const queue = [...targets];
    const workers = Array.from({ length: Math.min(REFRESH_CONCURRENCY, queue.length) }, async () => {
      while (queue.length > 0 && !signal.aborted) {
        const next = queue.shift();
        if (next) await fetchWatch(next);
      }
    });
    await Promise.all(workers);

    // Fair round-robin insertion across watches up to the user's daily briefing quota
    const cursors = perWatchCandidates.map(() => 0);
    let progressed = true;
    while (progressed && !signal.aborted) {
      progressed = false;
      for (let i = 0; i < perWatchCandidates.length; i++) {
        const bucket = perWatchCandidates[i]!;
        while (cursors[i]! < bucket.entries.length) {
          const entry = bucket.entries[cursors[i]!]!;
          cursors[i] = cursors[i]! + 1;
          progressed = true;

          if (this.isSourceMuted(entry.source_kind, entry.source_label, now)) {
            mutedSkipped++;
            continue;
          }
          const normUrl = normalizeUrlForDedup(entry.url);
          const normTitle = normalizeTitleForDedup(entry.title);
          const cardId = sha256(`${bucket.watch.id}:${entry.source_kind}:${normUrl || normTitle || entry.title}`);

          const existsHere = this.store.connection.prepare('SELECT 1 FROM briefing_card WHERE id=?').get(cardId);
          if (existsHere) {
            skipped++;
            continue;
          }

          if ((normUrl && seenUrls.has(normUrl)) || (normTitle && normTitle.length >= 6 && seenTitles.has(normTitle))) {
            deduplicated++;
            continue;
          }

          if (remainingQuota <= 0) {
            skipped++;
            continue;
          }

          const insertion = this.store.run(
            `INSERT OR IGNORE INTO briefing_card(id,watch_id,source_kind,source_label,title,summary,url,published_at,fetched_at,status)
             VALUES(?,?,?,?,?,?,?,?,?,'unread')`,
            cardId,
            bucket.watch.id,
            entry.source_kind,
            entry.source_label,
            entry.title,
            entry.summary,
            entry.url,
            entry.published_at,
            now,
          );
          if (Number(insertion.changes) > 0) {
            added++;
            remainingQuota--;
            if (normUrl) seenUrls.add(normUrl);
            if (normTitle) seenTitles.add(normTitle);
            break; // Round-robin to next watch after inserting 1 card
          } else {
            skipped++;
          }
        }
      }
    }

    // Trim older unread/dismissed cards beyond cap per watch item while preserving saved cards
    for (const { watch } of perWatchCandidates) {
      this.store.run(
        `DELETE FROM briefing_card
         WHERE watch_id=? AND status!='saved' AND id NOT IN (
           SELECT id FROM briefing_card WHERE watch_id=? ORDER BY published_at DESC, fetched_at DESC LIMIT ?
         )`,
        watch.id,
        watch.id,
        MAX_CARDS_PER_WATCH,
      );
    }

    if (added > 0) this.options.onChanged?.('watchlist.refresh');
    return WatchRefreshResultSchema.parse({
      refreshed,
      added,
      skipped,
      deduplicated,
      muted_skipped: mutedSkipped,
      errors: errors.slice(0, 30),
    });
  }

  private parseWatch(row: Record<string, unknown>): WatchItem {
    return WatchItemSchema.parse({
      id: String(row.id),
      title: String(row.title),
      domain: String(row.domain ?? '通用'),
      keywords: parseStoredJson(String(row.keywords_json ?? '[]')) as string[],
      sources: parseStoredJson(String(row.sources_json ?? '[]')) as WatchSource[],
      enabled: Boolean(Number(row.enabled)),
      created_at: Number(row.created_at),
      updated_at: Number(row.updated_at),
    });
  }

  private parseCard(row: Record<string, unknown>): BriefingCard {
    return BriefingCardSchema.parse({
      id: String(row.id),
      watch_id: String(row.watch_id),
      watch_title: String(row.watch_title ?? ''),
      source_kind: String(row.source_kind),
      source_label: String(row.source_label ?? ''),
      title: String(row.title),
      summary: String(row.summary ?? ''),
      url: String(row.url ?? ''),
      published_at: Number(row.published_at),
      fetched_at: Number(row.fetched_at),
      status: String(row.status ?? 'unread'),
    });
  }
}
