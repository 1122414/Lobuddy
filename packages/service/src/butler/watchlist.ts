import { createHash, randomUUID } from 'node:crypto';
import {
  BriefingCardSchema,
  WatchItemSchema,
  WatchRefreshResultSchema,
  WatchSaveSchema,
  type BriefingCard,
  type WatchItem,
  type WatchRefreshResult,
  type WatchSave,
  type WatchSource,
} from '@lobuddy/contracts';
import { SECRETS } from '@lobuddy/domain';
import type { Store } from '../storage/database.js';
import { parseStoredJson } from '../storage/json.js';
import { fetchSourceEntries, type DocumentFetcher } from './connectors.js';
import type { AgentMediaLensService } from './media-lens.js';

const MAX_WATCH_ITEMS = 50;
const MAX_CARDS_PER_WATCH = 40;

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

export class WatchlistService {
  constructor(
    private readonly store: Store,
    private readonly options: {
      fetcher?: DocumentFetcher;
      mediaLens?: AgentMediaLensService;
      clock?: () => number;
      onChanged?: (scope: string) => void;
    } = {},
  ) {}

  private now(): number {
    return this.options.clock ? this.options.clock() : Math.floor(Date.now() / 1000);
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

  listCards(watchId = '', status: 'all' | 'unread' | 'saved' = 'all', limit = 30): BriefingCard[] {
    const clauses: string[] = [];
    const params: Array<string | number> = [];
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
      .all(...params, limit);
    return rows.map(row => this.parseCard(row));
  }

  feedback(cardId: string, action: 'save' | 'dismiss' | 'unread'): BriefingCard {
    const nextStatus = action === 'save' ? 'saved' : action === 'dismiss' ? 'dismissed' : 'unread';
    const updated = this.store.run('UPDATE briefing_card SET status=? WHERE id=?', nextStatus, cardId);
    if (Number(updated.changes) === 0) throw Error('找不到该条简报卡片');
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
    const errors: Array<{ watch_id: string; source: string; reason: string }> = [];
    const now = this.now();

    for (const watch of targets) {
      if (signal.aborted) break;
      refreshed++;
      for (const source of watch.sources) {
        if (signal.aborted) break;
        try {
          const entries = await fetchSourceEntries(
            source,
            watch.keywords,
            signal,
            this.options.fetcher,
            this.options.mediaLens,
            now,
          );
          for (const entry of entries) {
            const cardId = sha256(`${watch.id}:${entry.source_kind}:${entry.url || entry.title}`);
            const insertion = this.store.run(
              `INSERT OR IGNORE INTO briefing_card(id,watch_id,source_kind,source_label,title,summary,url,published_at,fetched_at,status)
               VALUES(?,?,?,?,?,?,?,?,?,'unread')`,
              cardId,
              watch.id,
              entry.source_kind,
              entry.source_label,
              entry.title,
              entry.summary,
              entry.url,
              entry.published_at,
              now,
            );
            if (Number(insertion.changes) > 0) added++;
            else skipped++;
          }
          // Trim older unread/dismissed cards beyond cap per watch item while preserving saved cards
          this.store.run(
            `DELETE FROM briefing_card
             WHERE watch_id=? AND status!='saved' AND id NOT IN (
               SELECT id FROM briefing_card WHERE watch_id=? ORDER BY published_at DESC, fetched_at DESC LIMIT ?
             )`,
            watch.id,
            watch.id,
            MAX_CARDS_PER_WATCH,
          );
        } catch (error) {
          errors.push({
            watch_id: watch.id,
            source: (source.label || source.target).slice(0, 180),
            reason: (error instanceof Error ? error.message : '读取失败').slice(0, 180),
          });
        }
      }
    }

    if (added > 0) this.options.onChanged?.('watchlist.refresh');
    return WatchRefreshResultSchema.parse({ refreshed, added, skipped, errors: errors.slice(0, 30) });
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
