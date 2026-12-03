import { Parser } from 'htmlparser2';
import type { WatchSource } from '@lobuddy/contracts';
import { codepointSlice, SECRETS } from '@lobuddy/domain';
import { releaseItems } from '../companion/discovery.js';
import { fetchDocument, pageText, type FetchDocumentOptions } from '../tools/web.js';
import { searchWeb, type SearchCredentials } from '../tools/search.js';
import type { AgentMediaLensService } from './media-lens.js';

export interface ConnectorEntry {
  source_kind: WatchSource['kind'];
  source_label: string;
  title: string;
  summary: string;
  url: string;
  published_at: number;
}

export type DocumentFetcher = (
  url: string,
  signal: AbortSignal,
  options?: FetchDocumentOptions,
) => Promise<{ url: string; text: string; contentType: string }>;

function safeHttpUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    return ['http:', 'https:'].includes(parsed.protocol) && !parsed.username && !parsed.password ? parsed.href.slice(0, 2048) : '';
  } catch {
    return '';
  }
}

function parseTimestamp(raw: string, fallback: number): number {
  const value = Date.parse(raw.trim());
  if (!Number.isFinite(value)) return fallback;
  return Math.min(Math.floor(value / 1000), fallback);
}

export function parseRssOrAtom(
  xml: string,
  sourceKind: 'rss_atom' | 'web_search',
  fallbackLabel: string,
  now: number,
  maxItems = 8,
): ConnectorEntry[] {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw Error('订阅源包含不支持的 XML 声明');
  const entries: Array<{ title: string; link: string; summary: string; date: string }> = [];
  let feedTitle = '';
  const stack: string[] = [];
  let current: { title: string; link: string; summary: string; date: string } | undefined;

  const parser = new Parser({
    onopentag(name, attributes) {
      const tag = name.toLowerCase();
      stack.push(tag);
      if (tag === 'item' || tag === 'entry') {
        current = { title: '', link: '', summary: '', date: '' };
        return;
      }
      if (current && tag === 'link' && attributes.href) {
        const rel = (attributes.rel || 'alternate').toLowerCase();
        if (!current.link || rel === 'alternate') current.link = attributes.href;
      }
    },
    ontext(value) {
      const tag = stack.at(-1);
      if (!tag) return;
      if (!current) {
        if (tag === 'title' && (stack.includes('channel') || stack.includes('feed'))) {
          feedTitle += value;
        }
        return;
      }
      if (tag === 'title') current.title += value;
      else if (tag === 'link' && !current.link) current.link += value;
      else if (tag === 'description' || tag === 'summary' || tag === 'content' || tag === 'content:encoded') {
        if (current.summary.length < 4000) current.summary += value;
      } else if (tag === 'pubdate' || tag === 'published' || tag === 'updated' || tag === 'dc:date') {
        if (!current.date) current.date += value;
      }
    },
    onclosetag(name) {
      const tag = name.toLowerCase();
      if (stack.at(-1) === tag) stack.pop();
      if ((tag === 'item' || tag === 'entry') && current) {
        entries.push(current);
        current = undefined;
      }
    },
  }, { xmlMode: true });
  parser.end(xml);

  const label = codepointSlice((fallbackLabel || feedTitle || (sourceKind === 'web_search' ? '公开检索' : 'RSS 订阅')).trim(), 120);
  const results: ConnectorEntry[] = [];
  for (const item of entries) {
    const title = codepointSlice(pageText(item.title, 'text/html').trim(), 200);
    const summary = codepointSlice(pageText(item.summary, 'text/html').trim(), 1200);
    const url = safeHttpUrl(item.link);
    if (!title || SECRETS.test(`${title}\n${summary}`)) continue;
    results.push({
      source_kind: sourceKind,
      source_label: label,
      title,
      summary,
      url,
      published_at: parseTimestamp(item.date, now),
    });
    if (results.length >= maxItems) break;
  }
  return results;
}

export async function fetchSourceEntries(
  source: WatchSource,
  keywords: string[],
  signal: AbortSignal,
  fetcher: DocumentFetcher = (url, sig, options) => fetchDocument(url, sig, undefined, options),
  mediaLens?: AgentMediaLensService,
  now = Math.floor(Date.now() / 1000),
  searchCredentials?: SearchCredentials,
): Promise<ConnectorEntry[]> {
  if (source.kind === 'rss_atom') {
    const doc = await fetcher(source.target, signal);
    return parseRssOrAtom(doc.text, 'rss_atom', source.label, now);
  }
  if (source.kind === 'web_search') {
    const query = [source.target, ...keywords.slice(0, 3)].join(' ').trim().slice(0, 180);
    const result = await searchWeb(query, {
      credentials: searchCredentials,
      maxResults: 6,
      signal,
      fetcher,
    });
    const fallbackLabel = codepointSlice((source.label || `公开检索 · ${source.target}`).trim(), 120);
    return result.hits.map(hit => ({
      source_kind: 'web_search' as const,
      source_label: codepointSlice((hit.source || fallbackLabel).trim(), 120),
      title: codepointSlice(hit.title, 200),
      summary: codepointSlice(hit.snippet, 1200),
      url: safeHttpUrl(hit.url),
      published_at: hit.publishedAt ? parseTimestamp(hit.publishedAt, now) : now,
    }));
  }
  if (source.kind === 'github_releases') {
    const repo = source.target.trim().toLowerCase();
    const doc = await fetcher(`https://api.github.com/repos/${repo}/releases?per_page=5`, signal);
    const releases = releaseItems(repo, doc, now);
    return releases.map(item => ({
      source_kind: 'github_releases' as const,
      source_label: source.label || `GitHub · ${item.repository}`,
      title: item.title,
      summary: item.text,
      url: item.url,
      published_at: item.published_at,
    }));
  }
  if (!mediaLens) throw Error('agent-media-lens 插件未接入');
  const items = await mediaLens.listProfile(source.target, 5, signal);
  return items.map(item => ({
    source_kind: 'media_lens_profile' as const,
    source_label: source.label || 'agent-media-lens',
    title: codepointSlice(item.title, 200),
    summary: codepointSlice(item.summary, 1200),
    url: safeHttpUrl(item.url),
    published_at: item.published_at ?? now,
  }));
}
