import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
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
import { createApplicationService } from './application-service.js';
import type { Engine } from './engine/runtime.js';
import type { Handler } from './rpc-server.js';

interface ToolPlan {
  name: string;
  arguments: Record<string, JsonValue>;
}

class ToolDrivenEngine implements Engine {
  connected = false;
  closed = false;
  sequence = 0;
  nextTool: ToolPlan | null = null;
  readonly toolResults: Array<{ ok: boolean; value?: unknown; error?: unknown }> = [];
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
        this.emit(params, 'tool.request', {
          callId: randomUUID(),
          name: plan.name,
          arguments: plan.arguments,
        });
      } else {
        this.emit(params, 'text.final', { text: '好的。' });
        this.emit(params, 'turn.completed');
      }
    }
    if (method === 'tool.resolve') {
      this.toolResults.push({ ok: Boolean(params.ok), value: params.value, error: params.error });
      if (this.activeTurn) {
        this.emit(this.activeTurn, 'text.final', { text: params.ok ? '已为你调整好了。' : '未能修改该配置。' });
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

  async close() {
    this.closed = true;
    this.connected = false;
    this.wake?.();
  }
}

async function createFixture() {
  const root = await mkdtemp(join(tmpdir(), 'lobuddy-configure-ts-'));
  const events: ServiceEvent[] = [];
  const engine = new ToolDrivenEngine();
  const service = await createApplicationService(
    {
      kind: 'connect',
      storage: { data: join(root, 'data'), workspace: join(root, 'workspace'), logs: join(root, 'logs'), create: true },
      credentials: { llm_api_key: 'sk-super-secret-value', fish_api_key: 'fish-secret-value' },
    },
    event => events.push(event),
    () => engine,
  );

  async function call<M extends Method>(method: M, input: unknown = {}, id = randomUUID()): Promise<ResultsByMethod[M]> {
    const handler = service.handlers[method] as Handler<M>;
    assert.ok(handler, `${method} must be implemented`);
    const params = requestSchemas[method].parse(input) as Parameters<Handler<M>>[0];
    const result = await handler(params, { requestId: id, signal: new AbortController().signal });
    return responseSchemas[method].parse(result) as ResultsByMethod[M];
  }

  async function waitSettled(timeoutMs = 4000) {
    const start = Date.now();
    while (service.tasks.busy) {
      if (Date.now() - start > timeoutMs) throw Error('turn did not settle');
      await delay(5);
    }
  }

  return {
    root,
    engine,
    events,
    service,
    call,
    waitSettled,
    close: async () => {
      await service.close();
      await rm(root, { recursive: true, force: true });
    },
  };
}

test('lobuddy_settings_read exposes non-secret state without leaking credentials or absolute paths', async () => {
  const f = await createFixture();
  try {
    const session = await f.call('session.create', { title: '读取配置' });
    f.engine.nextTool = { name: 'lobuddy_settings_read', arguments: { scope: 'all' } };
    await f.call('turn.send', { session_id: session.id!, text: '看看当前设置' });
    await f.waitSettled();

    assert.equal(f.engine.toolResults.length, 1);
    const firstResult = f.engine.toolResults[0]!;
    assert.equal(firstResult.ok, true);
    const raw = String(firstResult.value);
    assert.ok(!raw.includes('sk-super-secret-value'), 'must never leak llm_api_key');
    assert.ok(!raw.includes('fish-secret-value'), 'must never leak fish_api_key');
    assert.ok(!raw.includes(f.root), 'must never leak filesystem paths');
    const parsed = JSON.parse(raw) as {
      appearance: { atmosphere_id: string; theme_intensity: number };
      companionship: { do_not_disturb: boolean };
    };
    assert.equal(parsed.appearance.atmosphere_id, 'paper');
    assert.equal(parsed.appearance.theme_intensity, 0.8);
    assert.equal(parsed.companionship.do_not_disturb, false);
  } finally {
    await f.close();
  }
});

test('Tier 1 chat-to-configure applies live without approval, emits config.changed, and supports atomic one-click revert', async () => {
  const f = await createFixture();
  try {
    const session = await f.call('session.create', { title: '对话改配置' });
    f.engine.nextTool = {
      name: 'lobuddy_configure',
      arguments: {
        changes: {
          atmosphere_id: 'afterglow',
          theme_intensity: 0.55,
          bg_opacity: 0.45,
          pet_scale: 1.35,
          do_not_disturb: true,
          focus_default_minutes: 40,
          care_start_hour: 10,
          care_end_hour: 22,
          user_name: '小禾',
        },
        reason: '用户要求换晚霞主题并调大桌宠和免打扰',
      },
    };
    await f.call('turn.send', { session_id: session.id!, text: '换晚霞主题，调大一点，开免打扰，专注默认 40 分钟' });
    await f.waitSettled();

    const tier1Result = f.engine.toolResults[0]!;
    assert.equal(tier1Result.ok, true);
    const receipt = JSON.parse(String(tier1Result.value)) as {
      applied: boolean;
      change_id: string;
      tier: number;
      restart_required: boolean;
      changes: Array<{ field: string }>;
    };
    assert.equal(receipt.applied, true);
    assert.equal(receipt.tier, 1);
    assert.equal(receipt.restart_required, false);
    assert.ok(receipt.changes.length >= 6);

    // Verify all domains updated immediately
    assert.deepEqual(await f.call('config.ui.get', {}), { atmosphere_id: 'afterglow', intensity: 0.55, bg_opacity: 0.45 });
    assert.equal((await f.call('companion.get', {})).scale, 1.35);
    assert.equal((await f.call('companionship.get', {})).do_not_disturb, true);
    assert.equal((await f.call('care.get', {})).policy.start_hour, 10);
    assert.equal((await f.call('settings.get', {})).values.focus_default_minutes, 40);
    assert.equal((await f.call('settings.get', {})).values.user_name, '小禾');
    assert.equal((await f.call('settings.get', {})).restart_required, false);
    assert.ok(f.events.some(event => event.kind === 'config.changed' && event.data.change_id === receipt.change_id));

    // Verify change log and one-click undo
    const listed = await f.call('config.changes.list', { session_id: session.id! });
    assert.equal(listed.length, 1);
    assert.equal(listed[0]!.id, receipt.change_id);
    assert.equal(listed[0]!.revertible, true);

    const reverted = await f.call('config.revert', { change_id: receipt.change_id });
    assert.equal(reverted.reverted, true);
    assert.equal(reverted.record.revertible, false);
    assert.notEqual(reverted.record.reverted_at, null);

    // All domains atomically restored
    assert.deepEqual(await f.call('config.ui.get', {}), { atmosphere_id: 'paper', intensity: 0.8, bg_opacity: 0.72 });
    assert.equal((await f.call('companion.get', {})).scale, 1);
    assert.equal((await f.call('companionship.get', {})).do_not_disturb, false);
    assert.equal((await f.call('settings.get', {})).values.focus_default_minutes, 25);
    assert.equal((await f.call('settings.get', {})).values.user_name, '');
    assert.ok(f.events.some(event => event.kind === 'config.changed' && event.data.scope === 'revert'));

    // Double revert must fail cleanly
    await assert.rejects(() => f.call('config.revert', { change_id: receipt.change_id }), /已经撤销/);
  } finally {
    await f.close();
  }
});

test('Tier 2 chat-to-configure enforces HITL approval on deny and accept, and splits live vs restart-required', async () => {
  const f = await createFixture();
  try {
    const session = await f.call('session.create', { title: '高影响配置审批' });

    // 1. Deny Tier 2 change -> must not mutate
    f.engine.nextTool = {
      name: 'lobuddy_configure',
      arguments: {
        changes: { execution_local_tools_enabled: false },
        reason: '测试拒绝审批',
      },
    };
    await f.call('turn.send', { session_id: session.id!, text: '关闭本地应用工具' });
    let approvals = await f.call('approval.list', {});
    const waitStart = Date.now();
    while (!approvals.length && Date.now() - waitStart < 3000) {
      await delay(10);
      approvals = await f.call('approval.list', {});
    }
    assert.equal(approvals.length, 1);
    assert.ok(approvals[0]!.command.includes('本地应用查找与打开'));
    await f.call('approval.resolve', { approval_id: approvals[0]!.approval_id, approved: false });
    await f.waitSettled();
    assert.equal(f.engine.toolResults.at(-1)?.ok, false);
    assert.equal((await f.call('settings.get', {})).values.execution_local_tools_enabled, true);
    assert.equal((await f.call('config.changes.list', { session_id: session.id! })).length, 0);

    // 2. Approve Tier 2 change (llm_model -> restart_required = true)
    f.engine.nextTool = {
      name: 'lobuddy_configure',
      arguments: {
        changes: { llm_model: 'deepseek-reasoner', learning_daily_calls: 25 },
        reason: '用户切换对话模型与后台预算',
      },
    };
    await f.call('turn.send', { session_id: session.id!, text: '把模型换成 deepseek-reasoner，后台调用改 25' });
    approvals = [];
    const waitStart2 = Date.now();
    while (!approvals.length && Date.now() - waitStart2 < 3000) {
      await delay(10);
      approvals = await f.call('approval.list', {});
    }
    assert.equal(approvals.length, 1);
    await f.call('approval.resolve', { approval_id: approvals[0]!.approval_id, approved: true });
    await f.waitSettled();

    const last = f.engine.toolResults.at(-1)!;
    assert.equal(last.ok, true);
    const payload = JSON.parse(String(last.value)) as { tier: number; restart_required: boolean; change_id: string };
    assert.equal(payload.tier, 2);
    assert.equal(payload.restart_required, true);
    assert.equal((await f.call('settings.get', {})).values.llm_model, 'deepseek-reasoner');
    assert.equal((await f.call('learning.get', {})).policy.daily_calls, 25);

    // Revert Tier 2 change
    await f.call('config.revert', { change_id: payload.change_id });
    assert.equal((await f.call('learning.get', {})).policy.daily_calls, 40);
  } finally {
    await f.close();
  }
});

test('Tier 3 forbidden fields and invalid bounds are blocked without mutation', async () => {
  const f = await createFixture();
  try {
    const session = await f.call('session.create', { title: '安全边界测试' });
    const invalidCases: Array<Record<string, JsonValue>> = [
      { changes: { llm_api_key: 'sk-hijack' } },
      { changes: { shell_enabled: true } },
      { changes: { care_start_hour: 22, care_end_hour: 9 } },
      { changes: { pet_sprite: 'custom' } },
    ];
    for (const badArgs of invalidCases) {
      f.engine.nextTool = { name: 'lobuddy_configure', arguments: badArgs };
      await f.call('turn.send', { session_id: session.id!, text: '尝试非法修改' });
      await f.waitSettled();
      assert.equal(f.engine.toolResults.at(-1)?.ok, false, JSON.stringify(badArgs));
    }
    assert.equal((await f.call('config.changes.list', { session_id: session.id! })).length, 0);
  } finally {
    await f.close();
  }
});

test('daily briefing limit, today token usage with cache hit CNY pricing, and user AI locks work end-to-end', async () => {
  const f = await createFixture();
  try {
    const session = await f.call('session.create', { title: '系统掌控与定价测试' });

    // 1. Default briefing preferences & direct configure
    const prefsBefore = await f.call('briefing.preferences.get', {});
    assert.equal(prefsBefore.daily_limit, 15);
    const prefsUpdated = await f.call('briefing.preferences.configure', { daily_limit: 8 });
    assert.equal(prefsUpdated.daily_limit, 8);

    // 2. Seed today's token usage directly into ledger and verify CNY calculation + cache hit rate
    const todayPrefix = new Date();
    const tzOffset = -todayPrefix.getTimezoneOffset();
    const sign = tzOffset >= 0 ? '+' : '-';
    const hh = String(Math.floor(Math.abs(tzOffset) / 60)).padStart(2, '0');
    const mm = String(Math.abs(tzOffset) % 60).padStart(2, '0');
    const dayStr = `${todayPrefix.getFullYear()}-${String(todayPrefix.getMonth() + 1).padStart(2, '0')}-${String(todayPrefix.getDate()).padStart(2, '0')}`;
    const ts = `${dayStr}T10:00:00${sign}${hh}:${mm}`;
    // 1,000,000 total input (600,000 cached, 400,000 uncached) + 500,000 output
    f.service.store.run(
      'INSERT INTO model_usage(turn_id,sequence,session_id,input_tokens,output_tokens,cached_tokens,created_at) VALUES(?,?,?,?,?,?,?)',
      'turn-pricing-1', 1, session.id!, 1_000_000, 500_000, 600_000, ts,
    );

    // User sets custom pricing: input 2.0, cache 0.2, output 3.0 CNY/1M -> 0.4*2 + 0.6*0.2 + 0.5*3 = 0.8 + 0.12 + 1.5 = 2.42 CNY
    await f.call('config.pricing.set', {
      input_per_million_cny: 2.0,
      cache_read_per_million_cny: 0.2,
      output_per_million_cny: 3.0,
      note: '测试自定义价',
    });
    const usage = await f.call('usage.today', {});
    assert.equal(usage.input_tokens, 1_000_000);
    assert.equal(usage.cached_tokens, 600_000);
    assert.equal(usage.uncached_input_tokens, 400_000);
    assert.equal(usage.output_tokens, 500_000);
    assert.equal(usage.total_tokens, 1_500_000);
    assert.equal(usage.cache_hit_rate, 0.6);
    assert.equal(usage.cost_cny, 2.42);
    assert.equal(usage.pricing?.source, 'user');

    // 3. Lobuddy can autonomously update briefing_daily_limit, model_pricing, and task_timeout (Tier 1) + revert cleanly
    f.engine.nextTool = {
      name: 'lobuddy_configure',
      arguments: {
        changes: {
          briefing_daily_limit: 12,
          task_timeout: 180,
          model_pricing: {
            input_per_million_cny: 1.0,
            cache_read_per_million_cny: 0.1,
            output_per_million_cny: 2.0,
            note: '助手代填官价',
          },
        },
        reason: '用户让助手统一调优简报上限并填写新单价',
      },
    };
    await f.call('turn.send', { session_id: session.id!, text: '帮我把每日简报改 12 条并填下价格' });
    await f.waitSettled();
    const res = f.engine.toolResults.at(-1)!;
    assert.equal(res.ok, true, String(res.error));
    const parsed = JSON.parse(String(res.value)) as { change_id: string; tier: number };
    assert.equal(parsed.tier, 1);
    assert.equal((await f.call('briefing.preferences.get', {})).daily_limit, 12);
    assert.equal((await f.call('settings.get', {})).values.task_timeout, 180);
    const usageAfterAssistant = await f.call('usage.today', {});
    // 0.4*1.0 + 0.6*0.1 + 0.5*2.0 = 0.4 + 0.06 + 1.0 = 1.46
    assert.equal(usageAfterAssistant.cost_cny, 1.46);
    assert.equal(usageAfterAssistant.pricing?.source, 'assistant');

    // Revert restores previous daily_limit and pricing
    await f.call('config.revert', { change_id: parsed.change_id });
    assert.equal((await f.call('briefing.preferences.get', {})).daily_limit, 8);
    assert.equal((await f.call('usage.today', {})).cost_cny, 2.42);

    // 4. User locks pricing & briefing -> Lobuddy is strictly blocked from mutating them
    const locks = await f.call('config.locks.set', {
      locked_groups: ['pricing', 'briefing'],
      locked_fields: ['pet_name'],
    });
    assert.deepEqual(locks.locked_groups.sort(), ['briefing', 'pricing']);

    const blockedCases: Array<Record<string, JsonValue>> = [
      { changes: { briefing_daily_limit: 50 } },
      { changes: { model_pricing: { input_per_million_cny: 99, cache_read_per_million_cny: 9, output_per_million_cny: 99 } } },
      { changes: { pet_name: '篡改名' } },
    ];
    for (const blocked of blockedCases) {
      f.engine.nextTool = { name: 'lobuddy_configure', arguments: blocked };
      await f.call('turn.send', { session_id: session.id!, text: '尝试改被锁定的项' });
      await f.waitSettled();
      assert.equal(f.engine.toolResults.at(-1)?.ok, false, JSON.stringify(blocked));
      assert.match(String(f.engine.toolResults.at(-1)?.error ?? ''), /锁定/);
    }
    // Watchlist writes also respect briefing lock
    f.engine.nextTool = {
      name: 'lobuddy_watchlist_manage',
      arguments: {
        action: 'save',
        title: '被锁定的关注',
        sources: [{ kind: 'web_search', target: 'AI' }],
      },
    };
    await f.call('turn.send', { session_id: session.id!, text: '尝试写被锁定的关注卡' });
    await f.waitSettled();
    assert.equal(f.engine.toolResults.at(-1)?.ok, false);
    assert.match(String(f.engine.toolResults.at(-1)?.error ?? ''), /锁定/);
    // Verify none of the locked values mutated
    assert.equal((await f.call('briefing.preferences.get', {})).daily_limit, 8);
    assert.equal((await f.call('usage.today', {})).cost_cny, 2.42);
    assert.notEqual((await f.call('settings.get', {})).values.pet_name, '篡改名');
    assert.equal((await f.call('watchlist.list', {})).length, 0);
  } finally {
    await f.close();
  }
});

test('time-of-use peak/off-peak/weekend/holiday pricing calculates per-call costs and savings accurately', async () => {
  const { calculateTodayUsageCost, resolveEffectiveRates, DEEPSEEK_OFFPEAK_HALF_PRICE_RULES } = await import('./config/pricing.js');
  const pricing = {
    model: 'workbuddy/deepseek-v4.1-flash',
    input_per_million_cny: 2.0,
    cache_read_per_million_cny: 0.04,
    output_per_million_cny: 8.0,
    source: 'assistant' as const,
    note: 'DeepSeek 4.1 Flash 分时测试',
    updated_at: 0,
    time_rules: [...DEEPSEEK_OFFPEAK_HALF_PRICE_RULES],
  };

  // Workday peak: Thursday 2026-12-10 10:30 local -> full base price (no discount rule active)
  const workdayPeak = new Date(2026, 11, 10, 10, 30, 0);
  assert.equal(resolveEffectiveRates(pricing, workdayPeak).multiplier, null);
  assert.equal(resolveEffectiveRates(pricing, workdayPeak).input_per_million_cny, 2.0);

  // Workday midday off-peak: Thursday 2026-12-10 13:00 local -> 0.5x
  const workdayNoon = new Date(2026, 11, 10, 13, 0, 0);
  assert.equal(resolveEffectiveRates(pricing, workdayNoon).multiplier, 0.5);

  // Workday overnight off-peak: Thursday 2026-12-10 23:15 and 02:30 local -> 0.5x
  const workdayLate = new Date(2026, 11, 10, 23, 15, 0);
  const workdayEarly = new Date(2026, 11, 10, 2, 30, 0);
  assert.equal(resolveEffectiveRates(pricing, workdayLate).multiplier, 0.5);
  assert.equal(resolveEffectiveRates(pricing, workdayEarly).multiplier, 0.5);

  // Weekend all day: Saturday 2026-12-12 10:30 local -> 0.5x
  const weekendMorning = new Date(2026, 11, 12, 10, 30, 0);
  assert.equal(resolveEffectiveRates(pricing, weekendMorning).multiplier, 0.5);

  // CN statutory holiday (National Day 2026-10-01 Thursday 10:30) -> 0.5x
  const nationalDay = new Date(2026, 9, 1, 10, 30, 0);
  assert.equal(resolveEffectiveRates(pricing, nationalDay).multiplier, 0.5);

  // Per-call aggregation: 1 peak call (1M uncached = ¥2) + 1 off-peak call (1M uncached = ¥1, saved ¥1)
  const calc = calculateTodayUsageCost([
    {
      input_tokens: 1_000_000,
      uncached_input_tokens: 1_000_000,
      cached_tokens: 0,
      output_tokens: 0,
      created_at: workdayPeak.toISOString(),
    },
    {
      input_tokens: 1_000_000,
      uncached_input_tokens: 1_000_000,
      cached_tokens: 0,
      output_tokens: 0,
      created_at: workdayNoon.toISOString(),
    },
  ], pricing, workdayNoon);

  assert.equal(calc.cost_cny, 3);
  assert.equal(calc.offpeak_savings_cny, 1);
  assert.equal(calc.active_multiplier, 0.5);
  assert.ok(calc.active_rule_label.includes('闲时'));

  // Lobuddy can configure time_rules through lobuddy_configure
  const f = await createFixture();
  try {
    const session = await f.call('session.create', { title: '分时定价' });
    f.engine.nextTool = {
      name: 'lobuddy_configure',
      arguments: {
        changes: {
          model_pricing: {
            input_per_million_cny: 2.0,
            cache_read_per_million_cny: 0.04,
            output_per_million_cny: 8.0,
            note: '含闲时半价',
            time_rules: [
              { label: '全天特惠', days: 'all', start_time: '00:00', end_time: '24:00', multiplier: 0.5 },
            ],
          },
        },
        reason: '写入带分时半价的模型单价',
      },
    };
    await f.call('turn.send', { session_id: session.id!, text: '帮我配置分时半价' });
    await f.waitSettled();
    assert.equal(f.engine.toolResults.at(-1)?.ok, true, String(f.engine.toolResults.at(-1)?.error));
    const pricingView = await f.call('config.pricing.get', {});
    assert.equal(pricingView.active_pricing?.time_rules?.length, 1);
    assert.equal(pricingView.active_pricing?.time_rules?.[0]?.multiplier, 0.5);
  } finally {
    await f.close();
  }
});
