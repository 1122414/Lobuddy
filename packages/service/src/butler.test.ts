import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import {
  requestSchemas,
  responseSchemas,
  type BridgeEvent,
  type JsonValue,
  type Method,
  type ResultsByMethod,
  type ServiceEvent,
} from '@lobuddy/contracts';
import { Store } from './storage/database.js';
import { parseRssOrAtom } from './butler/connectors.js';
import { AgentMediaLensService } from './butler/media-lens.js';
import { WatchlistService } from './butler/watchlist.js';
import { ActivityReviewService } from './butler/activity-review.js';
import { createApplicationService } from './application-service.js';
import type { Engine } from './engine/runtime.js';
import type { Handler } from './rpc-server.js';

test('parseRssOrAtom parses RSS 2.0 and Atom, blocks XXE, strips HTML and filters secrets', () => {
  const now = 1763625600;
  const rss = `<?xml version="1.0" encoding="UTF-8"?>
  <rss version="2.0"><channel><title>测试播报</title>
    <item>
      <title>明日方舟新活动预告</title>
      <link>https://example.com/news/1</link>
      <description>&lt;p&gt;包含&lt;b&gt;关卡机制&lt;/b&gt;与开放时间。&lt;/p&gt;</description>
      <pubDate>Thu, 19 Nov 2026 10:00:00 GMT</pubDate>
    </item>
    <item>
      <title>包含密钥 sk-1234567890abcdef1234567890abcdef</title>
      <link>https://example.com/leak</link>
      <description>should be filtered</description>
    </item>
  </channel></rss>`;
  const rssItems = parseRssOrAtom(rss, 'rss_atom', '', now);
  assert.equal(rssItems.length, 1);
  assert.equal(rssItems[0]!.source_label, '测试播报');
  assert.equal(rssItems[0]!.title, '明日方舟新活动预告');
  assert.match(rssItems[0]!.summary, /关卡机制/);
  assert.equal(rssItems[0]!.url, 'https://example.com/news/1');

  const atom = `<?xml version="1.0" encoding="UTF-8"?>
  <feed xmlns="http://www.w3.org/2005/Atom">
    <title>开源日志</title>
    <entry>
      <title>Electron 39 发布</title>
      <link rel="alternate" href="https://example.com/atom/1"/>
      <summary>支持 macOS 26 新特性</summary>
      <updated>2026-11-19T12:00:00Z</updated>
    </entry>
  </feed>`;
  const atomItems = parseRssOrAtom(atom, 'rss_atom', '', now);
  assert.equal(atomItems.length, 1);
  assert.equal(atomItems[0]!.title, 'Electron 39 发布');
  assert.equal(atomItems[0]!.url, 'https://example.com/atom/1');

  assert.throws(
    () => parseRssOrAtom('<!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><rss></rss>', 'rss_atom', '', now),
    /XML 声明/,
  );
});

test('WatchlistService refreshes multi-source cards, deduplicates, handles feedback, and cascades deletion', async () => {
  const root = await mkdtemp(join(tmpdir(), 'lobuddy-watchlist-'));
  const store = new Store(join(root, 'lobuddy.db'), { create: true });
  try {
    let changed = 0;
    const now = 1763625600;
    const service = new WatchlistService(store, {
      clock: () => now,
      onChanged: () => { changed++; },
      fetcher: async url => {
        if (url.includes('feed.xml')) {
          return {
            url,
            contentType: 'application/rss+xml',
            text: `<rss version="2.0"><channel><title>科技简报</title>
              <item><title>AI 助手新进展</title><link>https://example.com/ai-1</link><description>简明摘要</description></item>
            </channel></rss>`,
          };
        }
        return {
          url,
          contentType: 'application/json',
          text: JSON.stringify([{
            id: 42,
            tag_name: 'v1.2.0',
            name: 'Release v1.2.0',
            body: '修复多处问题',
            published_at: new Date((now - 3600) * 1000).toISOString(),
            draft: false,
            prerelease: false,
          }]),
        };
      },
    });

    assert.throws(() => service.save({
      id: '',
      title: 'sk-1234567890abcdef1234567890abcdef',
      domain: '测试',
      keywords: [],
      sources: [{ kind: 'web_search', target: 'test', label: '' }],
      enabled: true,
    }), /敏感凭据/);

    const watch = service.save({
      id: '',
      title: '技术动态',
      domain: '科技',
      keywords: ['Electron'],
      sources: [
        { kind: 'rss_atom', target: 'https://example.com/feed.xml', label: '科技 RSS' },
        { kind: 'github_releases', target: 'example/repo', label: '' },
      ],
      enabled: true,
    });
    assert.equal(service.list().length, 1);

    const first = await service.refresh();
    assert.equal(first.refreshed, 1);
    assert.equal(first.added, 2);
    assert.equal(first.errors.length, 0);

    // Second refresh deduplicates cleanly
    const second = await service.refresh();
    assert.equal(second.added, 0);
    assert.equal(second.skipped, 2);

    const cards = service.listCards();
    assert.equal(cards.length, 2);
    const saved = service.feedback(cards[0]!.id, 'save');
    assert.equal(saved.status, 'saved');
    service.feedback(cards[1]!.id, 'dismiss');
    assert.equal(service.listCards('', 'all').length, 1);
    assert.equal(service.listCards('', 'saved').length, 1);

    // Deleting watch cascades to cards (forgetting barrier)
    assert.equal(service.remove(watch.id), true);
    assert.equal(service.list().length, 0);
    assert.equal(service.listCards('', 'all').length, 0);
    assert.ok(changed >= 3);
  } finally {
    store.close();
    await rm(root, { recursive: true, force: true });
  }
});

test('AgentMediaLensService gracefully degrades when disabled/missing and talks MCP stdio to a real plugin process', async () => {
  const root = await mkdtemp(join(tmpdir(), 'lobuddy-medialens-'));
  const store = new Store(join(root, 'lobuddy.db'), { create: true });
  try {
    const lens = new AgentMediaLensService(store);
    // 1. Disabled by default
    const disabledHealth = await lens.doctor();
    assert.equal(disabledHealth.status, 'disabled');
    assert.equal(disabledHealth.available, false);
    const disabledInspect = JSON.parse(await lens.inspect('analyze', 'https://www.bilibili.com/video/BV1xx')) as { available: boolean; status: string };
    assert.equal(disabledInspect.available, false);
    assert.equal(disabledInspect.status, 'disabled');

    // 2. Reject shell injection in command
    assert.throws(() => lens.configure({ enabled: true, command: 'media-lens-mcp; whoami', args: [], timeout_seconds: 10 }), /非法字符/);

    // 3. Missing binary degrades gracefully
    lens.configure({ enabled: true, command: 'nonexistent-media-lens-binary-xyz', args: [], timeout_seconds: 10 });
    const missingHealth = await lens.doctor();
    assert.equal(missingHealth.status, 'unavailable');
    assert.equal(missingHealth.available, false);

    // 4. Real Node mock MCP stdio server
    const mockServer = join(root, 'mock-mcp.mjs');
    await writeFile(mockServer, `
      import { createInterface } from 'node:readline';
      const rl = createInterface({ input: process.stdin });
      rl.on('line', line => {
        if (!line.trim()) return;
        const msg = JSON.parse(line);
        if (msg.method === 'initialize') {
          process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: '2024-11-05', capabilities: { tools: {} } } }) + '\\n');
        } else if (msg.method === 'tools/list') {
          process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { tools: [{ name: 'media_list_profile' }, { name: 'media_analyze' }, { name: 'media_get_moment' }] } }) + '\\n');
        } else if (msg.method === 'tools/call') {
          if (msg.params.name === 'media_list_profile') {
            process.stdout.write(JSON.stringify({
              jsonrpc: '2.0',
              id: msg.id,
              result: {
                content: [{ type: 'text', text: JSON.stringify([{ title: '新活动摆完挂机攻略', summary: '低配双核稳定通关', url: 'https://www.bilibili.com/video/BV1demo' }]) }]
              }
            }) + '\\n');
          } else {
            process.stdout.write(JSON.stringify({
              jsonrpc: '2.0',
              id: msg.id,
              result: { content: [{ type: 'text', text: '00:15 部署先锋；01:02 开启技能收尾。' }] }
            }) + '\\n');
          }
        }
      });
    `);
    lens.configure({ enabled: true, command: process.execPath, args: [mockServer], timeout_seconds: 15 });
    const ready = await lens.doctor();
    assert.equal(ready.status, 'ready');
    assert.equal(ready.available, true);
    assert.deepEqual(ready.tools, ['media_list_profile', 'media_analyze', 'media_get_moment']);

    const profileItems = await lens.listProfile('https://space.bilibili.com/12345', 3);
    assert.equal(profileItems.length, 1);
    assert.equal(profileItems[0]!.title, '新活动摆完挂机攻略');

    const analyzed = JSON.parse(await lens.inspect('analyze', 'https://www.bilibili.com/video/BV1demo')) as {
      available: boolean;
      untrusted_external_data: boolean;
      result: string;
    };
    assert.equal(analyzed.available, true);
    assert.equal(analyzed.untrusted_external_data, true);
    assert.match(analyzed.result, /00:15 部署先锋/);
  } finally {
    store.close();
    await rm(root, { recursive: true, force: true });
  }
});

test('ActivityReviewService aggregates only internal Lobuddy activity and respects forgetting', async () => {
  const root = await mkdtemp(join(tmpdir(), 'lobuddy-review-'));
  const store = new Store(join(root, 'lobuddy.db'), { create: true });
  try {
    const now = Math.floor(Date.parse('2026-11-20T12:00:00Z') / 1000);
    const recentIso = '2026-11-19T10:00:00Z';
    const oldIso = '2026-10-01T10:00:00Z';

    store.run('INSERT INTO pet_state(id,created_at,updated_at) VALUES(?,?,?)', 'default', recentIso, recentIso);
    store.run('INSERT INTO chat_session VALUES(?,?,?,?,?)', 's1', 'default', '架构讨论', recentIso, recentIso);
    store.run('INSERT INTO chat_session VALUES(?,?,?,?,?)', 's-old', 'default', '很久以前', oldIso, oldIso);
    store.run('INSERT INTO chat_message VALUES(?,?,?,?,?,?)', 'm1', 's1', 'user', '帮我整理下本周计划', null, recentIso);
    store.run(
      "INSERT INTO memory_item(id,memory_type,title,content,source,confidence,importance,status,created_at,updated_at,priority) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
      'mem-focus', 'episodic_memory', '一起专注', '我们一起完成了 45 分钟的专注。', 'manual', 1, 0.9, 'active', recentIso, recentIso, 80,
    );
    store.run(
      "INSERT INTO memory_item(id,memory_type,title,content,source,confidence,importance,status,created_at,updated_at,priority) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
      'mem-forgotten', 'user_profile', '已遗忘内容', '不应该出现在回顾里', 'manual', 1, 0.9, 'deprecated', recentIso, recentIso, 80,
    );

    const review = new ActivityReviewService(store, () => now).review({ window_days: 7 });
    assert.equal(review.stats.sessions, 1);
    assert.equal(review.stats.user_messages, 1);
    assert.equal(review.stats.focus_sessions, 1);
    assert.equal(review.stats.focus_minutes, 45);
    assert.match(review.headline, /45 分钟/);
    assert.match(review.privacy_note, /未读取屏幕/);
    assert.ok(!JSON.stringify(review).includes('不应该出现在回顾里'));
  } finally {
    store.close();
    await rm(root, { recursive: true, force: true });
  }
});

class ButlerToolEngine implements Engine {
  connected = false;
  closed = false;
  sequence = 0;
  nextTool: { name: string; arguments: Record<string, JsonValue> } | null = null;
  readonly toolResults: Array<{ ok: boolean; value?: unknown }> = [];
  private pending: BridgeEvent[] = [];
  private wake?: () => void;
  private activeTurn?: Record<string, unknown>;

  async start() {}
  async call(method: string, params: Record<string, unknown>) {
    if (method === 'turn.send') {
      this.activeTurn = params;
      if (this.nextTool) {
        const plan = this.nextTool;
        this.nextTool = null;
        this.emit(params, 'tool.request', { callId: randomUUID(), name: plan.name, arguments: plan.arguments });
      } else {
        this.emit(params, 'text.final', { text: '收到。' });
        this.emit(params, 'turn.completed');
      }
    }
    if (method === 'tool.resolve') {
      this.toolResults.push({ ok: Boolean(params.ok), value: params.value });
      if (this.activeTurn) {
        this.emit(this.activeTurn, 'text.final', { text: '已整理完成。' });
        this.emit(this.activeTurn, 'turn.completed');
      }
    }
    if (method === 'turn.cancel') return { cancelled: false };
    return {};
  }
  private emit(turn: Record<string, unknown>, kind: BridgeEvent['kind'], data: BridgeEvent['data'] = {}) {
    this.pending.push({
      sessionId: String(turn.sessionId),
      taskId: String(turn.taskId),
      turnId: String(turn.turnId),
      sequence: ++this.sequence,
      kind,
      data,
    });
    this.wake?.();
  }
  async *events(ready?: () => void) {
    this.connected = true;
    ready?.();
    while (!this.closed) {
      if (this.pending.length) yield this.pending.shift()!;
      else await new Promise<void>(resolve => { this.wake = resolve; });
    }
  }
  async close() { this.closed = true; this.connected = false; this.wake?.(); }
}

test('ApplicationService wires butler DSH tools (watchlist, activity review, media inspect) and RPCs end-to-end', async () => {
  const root = await mkdtemp(join(tmpdir(), 'lobuddy-butler-app-'));
  const events: ServiceEvent[] = [];
  const engine = new ButlerToolEngine();
  const service = await createApplicationService(
    {
      kind: 'connect',
      storage: { data: join(root, 'data'), workspace: join(root, 'workspace'), logs: join(root, 'logs'), create: true },
    },
    event => events.push(event),
    () => engine,
  );

  async function call<M extends Method>(method: M, input: unknown = {}, id = randomUUID()): Promise<ResultsByMethod[M]> {
    const handler = service.handlers[method] as Handler<M>;
    assert.ok(handler, `${method} must exist`);
    const params = requestSchemas[method].parse(input) as Parameters<Handler<M>>[0];
    const result = await handler(params, { requestId: id, signal: new AbortController().signal });
    return responseSchemas[method].parse(result) as ResultsByMethod[M];
  }

  async function waitSettled() {
    const start = Date.now();
    while (service.tasks.busy) {
      if (Date.now() - start > 4000) throw Error('turn timeout');
      await delay(5);
    }
  }

  try {
    const session = await call('session.create', { title: '管家工具测试' });

    // 1. Create watchlist card via chat tool
    engine.nextTool = {
      name: 'lobuddy_watchlist_manage',
      arguments: {
        action: 'save',
        title: 'AI 前沿观察',
        domain: '科技',
        keywords: ['Agent'],
        sources: [{ kind: 'rss_atom', target: 'https://example.com/rss.xml', label: '前沿 RSS' }],
      },
    };
    await call('turn.send', { session_id: session.id!, text: '帮我关注一个 AI 前沿 RSS' });
    await waitSettled();
    assert.equal(engine.toolResults.at(-1)?.ok, true);
    const list = await call('watchlist.list', {});
    assert.equal(list.length, 1);
    assert.equal(list[0]!.title, 'AI 前沿观察');
    assert.ok(events.some(e => e.kind === 'config.changed' && e.data.scope === 'watchlist.save'));

    // 2. Ask "what did I work on recently?" via chat tool
    engine.nextTool = { name: 'lobuddy_activity_review', arguments: { window_days: 7 } };
    await call('turn.send', { session_id: session.id!, text: '我最近干了什么' });
    await waitSettled();
    assert.equal(engine.toolResults.at(-1)?.ok, true);
    const review = JSON.parse(String(engine.toolResults.at(-1)!.value)) as { stats: { sessions: number }; privacy_note: string };
    assert.ok(review.stats.sessions >= 1);
    assert.match(review.privacy_note, /未读取屏幕/);

    // 3. Invoke media inspect when disabled -> graceful degrade
    engine.nextTool = { name: 'lobuddy_media_inspect', arguments: { action: 'analyze', target: 'https://www.bilibili.com/video/BV1xx' } };
    await call('turn.send', { session_id: session.id!, text: '帮我看下这个 B 站视频' });
    await waitSettled();
    assert.equal(engine.toolResults.at(-1)?.ok, true);
    const mediaResult = JSON.parse(String(engine.toolResults.at(-1)!.value)) as { available: boolean; status: string };
    assert.equal(mediaResult.available, false);
    assert.equal(mediaResult.status, 'disabled');

    // 4. One-sentence natural-language delegation creation (draft)
    engine.nextTool = {
      name: 'lobuddy_delegation_manage',
      arguments: {
        action: 'create',
        goal: '提醒我喝水并拉伸一下',
        delay_minutes: 30,
        repeat_frequency: 'daily',
      },
    };
    await call('turn.send', { session_id: session.id!, text: '30分钟后提醒我喝水并每天重复' });
    await waitSettled();
    assert.equal(engine.toolResults.at(-1)?.ok, true);
    const createdDelegation = JSON.parse(String(engine.toolResults.at(-1)!.value)) as {
      created: boolean;
      confirmed: boolean;
      delegation: { id: string; status: string; repeat: { frequency: string } };
    };
    assert.equal(createdDelegation.created, true);
    assert.equal(createdDelegation.confirmed, false);
    assert.equal(createdDelegation.delegation.status, 'draft');
    assert.equal(createdDelegation.delegation.repeat.frequency, 'daily');

    // 5. auto_confirm=true MUST go through HITL approval; denying keeps it as draft
    engine.nextTool = {
      name: 'lobuddy_delegation_manage',
      arguments: {
        action: 'create',
        goal: '明早九点提醒我看周报',
        local_time: '2026-11-21 09:00',
        auto_confirm: true,
        reason: '按用户明确时间启用提醒',
      },
    };
    const denyPromise = call('turn.send', { session_id: session.id!, text: '明天上午9点提醒我看周报' });
    let approvalId = '';
    for (let i = 0; i < 80; i++) {
      const pending = await call('approval.list', {});
      if (pending.length) { approvalId = pending[0]!.approval_id; break; }
      await delay(10);
    }
    assert.ok(approvalId, 'auto_confirm must request HITL approval');
    await call('approval.resolve', { approval_id: approvalId, approved: false });
    await denyPromise;
    await waitSettled();
    const deniedRes = JSON.parse(String(engine.toolResults.at(-1)!.value)) as { confirmed: boolean; delegation: { status: string } };
    assert.equal(deniedRes.confirmed, false);
    assert.equal(deniedRes.delegation.status, 'draft');

    // 6. auto_confirm=true when approved transitions to scheduled, then pause/resume/cancel via chat tool
    engine.nextTool = {
      name: 'lobuddy_delegation_manage',
      arguments: {
        action: 'create',
        goal: '晚上八点提醒我复盘',
        local_time: '2026-11-21 20:00',
        auto_confirm: true,
      },
    };
    const approvePromise = call('turn.send', { session_id: session.id!, text: '明晚八点提醒我复盘' });
    let approveId2 = '';
    for (let i = 0; i < 80; i++) {
      const pending = await call('approval.list', {});
      if (pending.length) { approveId2 = pending[0]!.approval_id; break; }
      await delay(10);
    }
    assert.ok(approveId2);
    await call('approval.resolve', { approval_id: approveId2, approved: true });
    await approvePromise;
    await waitSettled();
    const approvedRes = JSON.parse(String(engine.toolResults.at(-1)!.value)) as { confirmed: boolean; delegation: { id: string; status: string } };
    assert.equal(approvedRes.confirmed, true);
    assert.equal(approvedRes.delegation.status, 'scheduled');

    // Pause -> Resume -> Cancel
    engine.nextTool = { name: 'lobuddy_delegation_manage', arguments: { action: 'pause', delegation_id: approvedRes.delegation.id } };
    await call('turn.send', { session_id: session.id!, text: '先暂停这个提醒' });
    await waitSettled();
    assert.equal(JSON.parse(String(engine.toolResults.at(-1)!.value)).delegation.status, 'paused');

    engine.nextTool = { name: 'lobuddy_delegation_manage', arguments: { action: 'resume', delegation_id: approvedRes.delegation.id } };
    await call('turn.send', { session_id: session.id!, text: '恢复那个提醒' });
    await waitSettled();
    assert.equal(JSON.parse(String(engine.toolResults.at(-1)!.value)).delegation.status, 'scheduled');

    engine.nextTool = { name: 'lobuddy_delegation_manage', arguments: { action: 'cancel', delegation_id: approvedRes.delegation.id } };
    await call('turn.send', { session_id: session.id!, text: '取消那个提醒' });
    await waitSettled();
    assert.equal(JSON.parse(String(engine.toolResults.at(-1)!.value)).delegation.status, 'cancelled');

    // 7. Briefing preference RPCs exist and work cleanly
    const prefs = await call('briefing.preferences.get', {});
    assert.deepEqual(prefs.sources, []);
    const resetPrefs = await call('briefing.preferences.reset', {});
    assert.deepEqual(resetPrefs.sources, []);
  } finally {
    await service.close();
    await rm(root, { recursive: true, force: true });
  }
});

test('WatchlistService performs cross-watch deduplication, parallel error isolation, feedback ranking and 3x auto-quiet cooldown', async () => {
  const root = await mkdtemp(join(tmpdir(), 'lobuddy-watchlist-p4-'));
  const store = new Store(join(root, 'lobuddy.db'), { create: true });
  try {
    let now = 1763625600;
    const service = new WatchlistService(store, {
      clock: () => now,
      fetcher: async url => {
        if (url.includes('broken')) throw Error('上游 503 不可达');
        if (url.includes('feed-a')) {
          return {
            url,
            contentType: 'application/rss+xml',
            text: `<rss version="2.0"><channel><title>源A</title>
              <item><title>共同热点：新版桌面管家发布</title><link>https://example.com/post/1?utm_source=rss&amp;spm_id_from=333</link><description>摘要A</description><pubDate>Thu, 19 Nov 2026 10:00:00 GMT</pubDate></item>
              <item><title>源A 独家深度评测</title><link>https://example.com/a-unique</link><description>独家内容</description><pubDate>Thu, 19 Nov 2026 08:00:00 GMT</pubDate></item>
            </channel></rss>`,
          };
        }
        return {
          url,
          contentType: 'application/rss+xml',
          text: `<rss version="2.0"><channel><title>源B</title>
            <item><title>共同热点：新版桌面管家发布</title><link>https://example.com/post/1?vd_source=xyz</link><description>重复推送</description><pubDate>Thu, 19 Nov 2026 11:00:00 GMT</pubDate></item>
            <item><title>源B 噪声推送 1</title><link>https://example.com/b-1</link><description>噪声1</description><pubDate>Thu, 19 Nov 2026 11:30:00 GMT</pubDate></item>
            <item><title>源B 噪声推送 2</title><link>https://example.com/b-2</link><description>噪声2</description><pubDate>Thu, 19 Nov 2026 11:20:00 GMT</pubDate></item>
            <item><title>源B 噪声推送 3</title><link>https://example.com/b-3</link><description>噪声3</description><pubDate>Thu, 19 Nov 2026 11:10:00 GMT</pubDate></item>
          </channel></rss>`,
        };
      },
    });

    service.save({
      id: '',
      title: '关注 A',
      domain: '科技',
      keywords: [],
      sources: [{ kind: 'rss_atom', target: 'https://example.com/feed-a.xml', label: '源A' }],
      enabled: true,
    });
    service.save({
      id: '',
      title: '关注 B',
      domain: '综合',
      keywords: [],
      sources: [{ kind: 'rss_atom', target: 'https://example.com/feed-b.xml', label: '源B' }],
      enabled: true,
    });
    service.save({
      id: '',
      title: '故障源 C',
      domain: '测试',
      keywords: [],
      sources: [{ kind: 'rss_atom', target: 'https://example.com/broken.xml', label: '故障源' }],
      enabled: true,
    });

    // Multi-interest parallel refresh isolates errors and deduplicates canonical URL across watches
    const first = await service.refresh();
    assert.equal(first.refreshed, 3);
    assert.equal(first.errors.length, 1);
    assert.match(first.errors[0]!.reason, /503/);
    assert.equal(first.deduplicated, 1);
    assert.equal(first.added, 5); // 2 from A + 3 unique from B (duplicate stripped!)

    // Feedback: open + save on 源A boosts its older card above newer 源B cards
    const cardsBefore = service.listCards('', 'all', 20);
    const aUnique = cardsBefore.find(c => c.title === '源A 独家深度评测')!;
    service.feedback(aUnique.id, 'open');
    service.feedback(aUnique.id, 'save');
    const cardsRanked = service.listCards('', 'all', 20);
    assert.equal(cardsRanked[0]!.id, aUnique.id);
    assert.ok(cardsRanked[0]!.relevance_score > cardsRanked[1]!.relevance_score);

    // 3 consecutive dismissals on 源B trigger 24h auto-quiet cooldown
    const bCards = cardsRanked.filter(c => c.source_label === '源B');
    assert.equal(bCards.length, 3);
    for (const card of bCards) service.feedback(card.id, 'dismiss');

    const prefs = service.preferences();
    const bPref = prefs.sources.find(s => s.label === '源B');
    assert.ok(bPref);
    assert.equal(bPref!.consecutive_dismissals, 3);
    assert.ok(bPref!.muted_until && bPref!.muted_until > now);

    // Subsequent refresh automatically skips muted 源B without fetching it
    const second = await service.refresh();
    assert.ok(second.muted_skipped >= 1);

    // Resetting preference unmutes 源B cleanly
    const afterReset = service.resetPreferences(bPref!.key);
    assert.equal(afterReset.sources.some(s => s.key === bPref!.key), false);
    const third = await service.refresh();
    assert.equal(third.muted_skipped, 0);
  } finally {
    store.close();
    await rm(root, { recursive: true, force: true });
  }
});

test('AgentMediaLensService sends v0.6 parameter names (url/count/taskId/timestamp) and parses publishedAt and stats', async () => {
  const root = await mkdtemp(join(tmpdir(), 'lobuddy-lens-v06-'));
  const store = new Store(join(root, 'lobuddy.db'), { create: true });
  try {
    const mockServer = join(root, 'mock-v06.mjs');
    await writeFile(mockServer, `
      import { createInterface } from 'node:readline';
      const rl = createInterface({ input: process.stdin });
      rl.on('line', line => {
        if (!line.trim()) return;
        const msg = JSON.parse(line);
        if (msg.method === 'initialize') {
          process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: '2024-11-05', capabilities: { tools: {} } } }) + '\\n');
        } else if (msg.method === 'tools/call') {
          const { name, arguments: args } = msg.params;
          if (name === 'media_list_profile') {
            if (typeof args.url !== 'string' || typeof args.count !== 'number') {
              process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, error: { message: 'missing url/count' } }) + '\\n');
              return;
            }
            process.stdout.write(JSON.stringify({
              jsonrpc: '2.0',
              id: msg.id,
              result: {
                content: [{ type: 'text', text: JSON.stringify({
                  items: [{
                    id: 'BV1ark',
                    title: '明日方舟新SideStory前瞻PV',
                    url: 'https://www.bilibili.com/video/BV1ark/',
                    author: '明日方舟',
                    publishedAt: '2026-11-25T10:00:00Z',
                    duration: 185,
                    stats: { views: 120000, likes: 18000 },
                  }],
                }) }],
              },
            }) + '\\n');
          } else if (name === 'media_get_moment') {
            if (typeof args.taskId !== 'string' || typeof args.timestamp !== 'number') {
              process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, error: { message: 'missing taskId/timestamp' } }) + '\\n');
              return;
            }
            process.stdout.write(JSON.stringify({
              jsonrpc: '2.0',
              id: msg.id,
              result: { content: [{ type: 'text', text: JSON.stringify({ taskId: args.taskId, timestamp: args.timestamp }) }] },
            }) + '\\n');
          } else {
            process.stdout.write(JSON.stringify({
              jsonrpc: '2.0',
              id: msg.id,
              result: { content: [{ type: 'text', text: JSON.stringify({ called: name, args }) }] },
            }) + '\\n');
          }
        }
      });
    `);
    const lens = new AgentMediaLensService(store);
    lens.configure({ enabled: true, command: process.execPath, args: [mockServer], timeout_seconds: 15 });

    const items = await lens.listProfile('https://space.bilibili.com/161775300', 4);
    assert.equal(items.length, 1);
    assert.equal(items[0]!.title, '明日方舟新SideStory前瞻PV');
    assert.match(items[0]!.summary, /明日方舟/);
    assert.match(items[0]!.summary, /3分5秒/);
    assert.equal(items[0]!.published_at, Math.floor(Date.parse('2026-11-25T10:00:00Z') / 1000));

    const moment = JSON.parse(await lens.inspect('get_moment', 'task-123', 5, 32)) as { available: boolean; result: string };
    assert.equal(moment.available, true);
    assert.match(moment.result, /"taskId":"task-123"/);
    assert.match(moment.result, /"timestamp":32/);

    const resolved = JSON.parse(await lens.inspect('resolve', 'https://www.bilibili.com/video/BV1ark/')) as { available: boolean; result: string };
    assert.equal(resolved.available, true);
    assert.match(resolved.result, /"called":"media_resolve"/);
  } finally {
    store.close();
    await rm(root, { recursive: true, force: true });
  }
});

test('WatchlistService maybeAutoRefresh schedules 4h intervals, respects quiet/suspend and backs off on failure', async () => {
  const root = await mkdtemp(join(tmpdir(), 'lobuddy-watch-auto-'));
  const store = new Store(join(root, 'lobuddy.db'), { create: true });
  try {
    let now = 1764100000;
    let shouldFail = false;
    let fetchCount = 0;
    const service = new WatchlistService(store, {
      clock: () => now,
      fetcher: async url => {
        fetchCount++;
        if (shouldFail) throw Error('network down');
        return {
          url,
          contentType: 'application/rss+xml',
          text: `<rss version="2.0"><channel><title>泰拉公告</title>
            <item><title>新版本活动公告 ${fetchCount}</title><link>https://example.com/ark/${fetchCount}</link><description>详情</description></item>
          </channel></rss>`,
        };
      },
    });
    service.save({
      id: '',
      title: '明日方舟',
      domain: '游戏',
      keywords: ['活动'],
      sources: [{ kind: 'rss_atom', target: 'https://example.com/ark.xml', label: '泰拉公告' }],
      enabled: true,
    });

    // Quiet mode skips background refresh
    assert.equal(await service.maybeAutoRefresh({ quiet: true }), null);
    assert.equal(fetchCount, 0);

    // First due run succeeds and schedules +4h
    const first = await service.maybeAutoRefresh();
    assert.ok(first);
    assert.equal(first!.added, 1);
    assert.equal(service.autoRefreshState().next_due_at, now + 4 * 3600);
    assert.equal(service.autoRefreshState().consecutive_failures, 0);

    // Before +4h, subsequent ticks are no-ops
    now += 3600;
    assert.equal(await service.maybeAutoRefresh(), null);
    assert.equal(fetchCount, 1);

    // After +4h with upstream failure, backs off +2h then +6h
    now += 3 * 3600;
    shouldFail = true;
    const failed1 = await service.maybeAutoRefresh();
    assert.ok(failed1);
    assert.equal(failed1!.errors.length, 1);
    assert.equal(service.autoRefreshState().consecutive_failures, 1);
    assert.equal(service.autoRefreshState().next_due_at, now + 2 * 3600);

    now += 2 * 3600;
    await service.maybeAutoRefresh();
    assert.equal(service.autoRefreshState().consecutive_failures, 2);
    assert.equal(service.autoRefreshState().next_due_at, now + 6 * 3600);

    // Suspend skips background refresh until resumed
    now += 6 * 3600;
    shouldFail = false;
    service.power(true);
    assert.equal(await service.maybeAutoRefresh(), null);
    service.power(false);
    const recovered = await service.maybeAutoRefresh();
    assert.ok(recovered);
    assert.equal(recovered!.added, 1);
    assert.equal(service.autoRefreshState().consecutive_failures, 0);
  } finally {
    store.close();
    await rm(root, { recursive: true, force: true });
  }
});

test('WatchlistService enforces daily briefing quota fairly across watches and caps listCards', async () => {
  const root = await mkdtemp(join(tmpdir(), 'lobuddy-watch-quota-'));
  const store = new Store(join(root, 'lobuddy.db'), { create: true });
  try {
    const now = 1764200000;
    const service = new WatchlistService(store, {
      clock: () => now,
      fetcher: async url => {
        const tag = url.includes('feed-a') ? 'A' : 'B';
        const items = Array.from({ length: 6 }, (_, i) =>
          `<item><title>${tag} 主题更新第 ${i + 1} 条</title><link>https://example.com/${tag.toLowerCase()}/${i + 1}</link><description>详情 ${i + 1}</description></item>`,
        ).join('');
        return {
          url,
          contentType: 'application/rss+xml',
          text: `<rss version="2.0"><channel><title>频道 ${tag}</title>${items}</channel></rss>`,
        };
      },
    });
    const wA = service.save({
      id: '',
      title: '关注 A',
      domain: '科技',
      keywords: [],
      sources: [{ kind: 'rss_atom', target: 'https://example.com/feed-a.xml', label: '频道 A' }],
      enabled: true,
    });
    const wB = service.save({
      id: '',
      title: '关注 B',
      domain: '游戏',
      keywords: [],
      sources: [{ kind: 'rss_atom', target: 'https://example.com/feed-b.xml', label: '频道 B' }],
      enabled: true,
    });

    service.configurePreferences({ daily_limit: 4 });
    const first = await service.refresh();
    assert.equal(first.added, 4);
    const cards = service.listCards('', 'all', 30);
    assert.equal(cards.length, 4);
    // Round-robin fairness: both watches get 2 cards each
    assert.equal(cards.filter(c => c.watch_id === wA.id).length, 2);
    assert.equal(cards.filter(c => c.watch_id === wB.id).length, 2);

    // Lowering daily_limit immediately caps displayed non-saved feed cards
    service.configurePreferences({ daily_limit: 2 });
    assert.equal(service.listCards('', 'all', 30).length, 2);
  } finally {
    store.close();
    await rm(root, { recursive: true, force: true });
  }
});
