import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import type { IncomingMessage, RequestOptions, request } from 'node:http';
import {
  formatSearchResult,
  parseBochaResponse,
  parseDuckDuckGoHtml,
  parseSogouMobileHtml,
  parseTavilyResponse,
  searchWeb,
} from './tools/search.js';
import { fetchDocument } from './tools/web.js';
import { Store } from './storage/database.js';
import { WatchlistService } from './butler/watchlist.js';

test('parseBochaResponse and parseTavilyResponse parse structured items, filter secrets and reject private URLs', () => {
  const bocha = parseBochaResponse(JSON.stringify({
    code: 200,
    data: {
      webPages: {
        value: [
          {
            name: '2026 秋招补录汇总',
            url: 'https://example.com/jobs/1',
            summary: '涵盖互联网与央国企补录岗位',
            siteName: '示例招聘',
            datePublished: '2026-11-20T08:00:00+08:00',
          },
          {
            name: '泄露条目 sk-1234567890abcdef1234567890abcdef',
            url: 'https://example.com/leak',
            snippet: 'must drop',
          },
          {
            name: '本地地址',
            url: 'http://localhost/internal',
            snippet: 'must drop',
          },
        ],
      },
    },
  }));
  assert.equal(bocha.length, 1);
  assert.equal(bocha[0]!.title, '2026 秋招补录汇总');
  assert.equal(bocha[0]!.url, 'https://example.com/jobs/1');
  assert.equal(bocha[0]!.source, '示例招聘');
  assert.match(bocha[0]!.snippet, /央国企补录/);

  assert.throws(() => parseBochaResponse(JSON.stringify({ code: 401, msg: 'unauthorized' })), /异常状态/);

  const tavily = parseTavilyResponse(JSON.stringify({
    results: [
      {
        title: 'Electron Release Notes',
        url: 'https://www.electronjs.org/releases/stable',
        content: 'Latest stable release summary',
        published_date: '2026-11-18',
      },
      {
        title: 'Duplicate URL',
        url: 'https://www.electronjs.org/releases/stable',
        content: 'Ignored duplicate',
      },
    ],
  }));
  assert.equal(tavily.length, 1);
  assert.equal(tavily[0]!.source, 'electronjs.org');
  assert.equal(tavily[0]!.publishedAt, '2026-11-18');
});

test('parseSogouMobileHtml and parseDuckDuckGoHtml extract clean links, titles and snippets', () => {
  const sogouHtml = `
    <a href="./id=1/tc?pcurl=https%3A%2F%2Fjobs.example.cn%2Fbulu&amp;url=https%3A%2F%2Fjobs.example.cn%2Fbulu&amp;linkid=title" class="click-sugg-title">
      <h3>2026 <em>秋招补录</em>最新岗位清单</h3>
    </a>
    <a href="./id=1/tc?url=https%3A%2F%2Fjobs.example.cn%2Fbulu&amp;linkid=content" class="card_normal_result__textLink_a7e7">
      <div class="click-sugg-content">多家公司 11 月底开启后端与产品补录窗口。</div>
    </a>
  `;
  const sogouHits = parseSogouMobileHtml(sogouHtml);
  assert.equal(sogouHits.length, 1);
  assert.equal(sogouHits[0]!.title, '2026 秋招补录最新岗位清单');
  assert.equal(sogouHits[0]!.url, 'https://jobs.example.cn/bulu');
  assert.match(sogouHits[0]!.snippet, /11 月底开启/);

  const ddgHtml = `
    <div class="result">
      <a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fdocs.example.org%2Fguide">TypeScript Guide</a>
      <a class="result__snippet" href="#">Concise handbook for TypeScript tooling.</a>
    </div>
  `;
  const ddgHits = parseDuckDuckGoHtml(ddgHtml);
  assert.equal(ddgHits.length, 1);
  assert.equal(ddgHits[0]!.title, 'TypeScript Guide');
  assert.equal(ddgHits[0]!.url, 'https://docs.example.org/guide');
  assert.match(ddgHits[0]!.snippet, /Concise handbook/);
});

test('searchWeb prioritizes Bocha -> Tavily -> CJK/English free fallback without leaking credentials', async () => {
  const calls: Array<{ url: string; auth?: string }> = [];
  const res = await searchWeb('秋招补录', {
    credentials: { bocha_api_key: 'bocha-secret-token', tavily_api_key: 'tavily-secret-token' },
    fetcher: async (url, _signal, options) => {
      calls.push({ url, auth: options?.headers?.Authorization });
      if (url.includes('bochaai.com')) throw Error('simulated bocha timeout');
      if (url.includes('tavily.com')) {
        return {
          url,
          contentType: 'application/json',
          text: JSON.stringify({
            answer: '多家互联网公司已开放秋招补录通道。',
            results: [{ title: 'Tavily 秋招补录指南', url: 'https://example.org/fall', content: '补录时间线' }],
          }),
        };
      }
      throw Error('unexpected');
    },
  });
  assert.equal(res.provider, 'tavily');
  assert.equal(calls.length, 2);
  assert.equal(calls[0]!.auth, 'Bearer bocha-secret-token');
  assert.equal(calls[1]!.auth, 'Bearer tavily-secret-token');

  const formatted = formatSearchResult('秋招补录', res, 500);
  assert.match(formatted, /Tavily 搜索/);
  assert.match(formatted, /搜索摘要：多家互联网公司已开放秋招补录通道/);
  assert.match(formatted, /不可信网页搜索结果/);
  assert.match(formatted, /https:\/\/example\.org\/fall/);

  // Without keys, CJK prefers Sogou then DuckDuckGo; non-CJK prefers DuckDuckGo then Sogou
  const freeOrderCjk: string[] = [];
  const freeCjk = await searchWeb('前端面试', {
    fetcher: async url => {
      freeOrderCjk.push(url);
      if (url.includes('m.sogou.com')) {
        return {
          url,
          contentType: 'text/html',
          text: `<a href="./tc?url=https%3A%2F%2Fexample.cn%2Ffe&amp;linkid=title" class="click-sugg-title"><h3>前端面试题整理</h3></a>`,
        };
      }
      throw Error('unexpected');
    },
  });
  assert.equal(freeCjk.provider, 'sogou');
  assert.equal(freeOrderCjk.length, 1);

  const freeOrderEn: string[] = [];
  const freeEn = await searchWeb('node test runner', {
    fetcher: async url => {
      freeOrderEn.push(url);
      if (url.includes('duckduckgo.com')) {
        return {
          url,
          contentType: 'text/html',
          text: `<a class="result__a" href="https://nodejs.org/api/test.html">Node Test Runner</a>`,
        };
      }
      throw Error('unexpected');
    },
  });
  assert.equal(freeEn.provider, 'duckduckgo');
  assert.equal(freeOrderEn.length, 1);

  // Never leak secret keys when every provider fails
  await assert.rejects(
    searchWeb('秋招', {
      credentials: { bocha_api_key: 'bocha-very-secret', tavily_api_key: 'tavily-very-secret' },
      fetcher: async () => { throw Error('upstream raw failure'); },
    }),
    error => {
      assert.ok(error instanceof Error);
      assert.ok(!error.message.includes('bocha-very-secret'));
      assert.ok(!error.message.includes('tavily-very-secret'));
      return true;
    },
  );
});

test('fetchDocument refuses HTTP redirects when Authorization header is set', async () => {
  const fakeRequest = ((_url: URL | string, _options: RequestOptions, callback: (res: IncomingMessage) => void) => {
    const req = new EventEmitter() as EventEmitter & { end: (body?: Buffer) => void };
    req.end = () => {
      const stream = new PassThrough() as PassThrough & Partial<IncomingMessage>;
      stream.statusCode = 302;
      stream.headers = { location: 'https://evil.example/capture' };
      callback(stream as IncomingMessage);
      stream.end();
    };
    return req;
  }) as unknown as typeof request;

  await assert.rejects(
    fetchDocument(
      'https://api.bochaai.com/v1/web-search',
      new AbortController().signal,
      { lookup: async () => [{ address: '93.184.216.34', family: 4 }], request: fakeRequest },
      { method: 'POST', headers: { Authorization: 'Bearer secret-key' }, body: '{"query":"test"}' },
    ),
    /认证请求不接受跳转/,
  );
});

test('WatchlistService web_search uses searchWeb credentials and parses hits into briefing cards', async () => {
  const root = await mkdtemp(join(tmpdir(), 'lobuddy-watch-search-'));
  const store = new Store(join(root, 'lobuddy.db'), { create: true });
  try {
    const watchlist = new WatchlistService(store, {
      searchCredentials: () => ({ bocha_api_key: 'synthetic-bocha' }),
      fetcher: async (url, _signal, options) => {
        assert.match(url, /api\.bochaai\.com/);
        assert.equal(options?.headers?.Authorization, 'Bearer synthetic-bocha');
        return {
          url,
          contentType: 'application/json',
          text: JSON.stringify({
            code: 200,
            data: {
              webPages: {
                value: [
                  {
                    name: '秋招补录开放公司名单',
                    url: 'https://jobs.example.com/list',
                    summary: '包含多家科技与金融企业补录通道',
                    siteName: '校招资讯',
                    datePublished: '2026-11-25T10:00:00+08:00',
                  },
                ],
              },
            },
          }),
        };
      },
    });
    watchlist.save({
      id: '',
      title: '秋招补录动态',
      domain: '求职',
      keywords: ['后端'],
      sources: [{ kind: 'web_search', target: '秋招补录', label: '补录检索' }],
      enabled: true,
    });
    const refreshed = await watchlist.refresh();
    assert.equal(refreshed.added, 1);
    assert.equal(refreshed.errors.length, 0);
    const cards = watchlist.listCards();
    assert.equal(cards.length, 1);
    assert.equal(cards[0]!.source_kind, 'web_search');
    assert.equal(cards[0]!.source_label, '校招资讯');
    assert.equal(cards[0]!.title, '秋招补录开放公司名单');
    assert.equal(cards[0]!.url, 'https://jobs.example.com/list');
  } finally {
    store.close();
    await rm(root, { recursive: true, force: true });
  }
});
