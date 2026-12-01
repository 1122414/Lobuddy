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
    assert.equal(parsed.appearance.atmosphere_id, 'galaxy');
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
    assert.deepEqual(await f.call('config.ui.get', {}), { atmosphere_id: 'afterglow', intensity: 0.55 });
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
    assert.deepEqual(await f.call('config.ui.get', {}), { atmosphere_id: 'galaxy', intensity: 0.8 });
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
