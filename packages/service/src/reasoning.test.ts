import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { ChatSessionSchema, TurnSendSchema, type BridgeEvent } from '@lobuddy/contracts';
import { Store } from './storage/database.js';
import { ChatRepository } from './storage/chat.js';
import { runtimeSettings } from './config/settings.js';
import { TaskCoordinator } from './tasks/coordinator.js';
import { ImageStore } from './tools/images.js';
import type { Engine } from './engine/runtime.js';

class ReasoningFakeEngine implements Engine {
  connected = false;
  closed = false;
  sequence = 0;
  readonly turns: Record<string, unknown>[] = [];
  private buffer: BridgeEvent[] = [];
  private wake?: () => void;

  async start() {}
  async call(method: string, params: Record<string, unknown>) {
    if (method === 'turn.send') {
      this.turns.push(params);
      this.emit(params, 'turn.started');
      this.emit(params, 'reasoning.delta', { text: '第一步：分析问题背景。' });
      this.emit(params, 'reasoning.delta', { text: '\n第二步：拟定简洁回复。' });
      this.emit(params, 'text.delta', { text: '这是最终回答。' });
      this.emit(params, 'text.final', { text: '这是最终回答。' });
      this.emit(params, 'turn.completed');
    }
    return {};
  }
  emit(turn: Record<string, unknown>, kind: BridgeEvent['kind'], data: BridgeEvent['data'] = {}) {
    this.buffer.push({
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
      if (this.buffer.length) yield this.buffer.shift()!;
      else await new Promise<void>(resolve => { this.wake = resolve; });
    }
    this.connected = false;
  }
  async close() {
    this.closed = true;
    this.connected = false;
    this.wake?.();
  }
}

test('reasoning.delta streams into TurnState, persists to message_reasoning, and loads in session history', async () => {
  const root = await mkdtemp(join(tmpdir(), 'lobuddy-reasoning-'));
  const dbPath = join(root, 'data/lobuddy.db');
  await mkdir(join(root, 'data'), { recursive: true });
  await mkdir(join(root, 'workspace'), { recursive: true });
  const store = new Store(dbPath, { create: true });
  const chat = new ChatRepository(store);
  const engine = new ReasoningFakeEngine();
  const events: string[] = [];
  const coordinator = new TaskCoordinator({
    store,
    images: new ImageStore(join(root, 'data/images')),
    settings: () => runtimeSettings({ data: join(root, 'data'), workspace: join(root, 'workspace'), logs: join(root, 'logs') }),
    engine: () => engine,
    applicationRoot: root,
    publish: event => events.push(event.kind),
  });

  try {
    chat.saveSession(ChatSessionSchema.parse({ id: 'sess-r1', title: '思考测试' }));
    const turn = await coordinator.submit('req-r1', TurnSendSchema.parse({ session_id: 'sess-r1', text: '帮我推导一下', lane: 'foreground' }));
    const deadline = Date.now() + 5000;
    while (coordinator.turns.get(turn.turn_id).status !== 'completed') {
      if (Date.now() > deadline) throw new Error('turn did not complete');
      await delay(10);
    }

    const savedTurn = coordinator.turns.get(turn.turn_id);
    assert.equal(savedTurn.reasoning_text, '第一步：分析问题背景。\n第二步：拟定简洁回复。');
    assert.equal(savedTurn.output_text, '这是最终回答。');
    assert.ok(events.includes('reasoning.delta'));

    const history = chat.messages('sess-r1');
    assert.equal(history.length, 2);
    assert.equal(history[0]!.role, 'user');
    assert.equal(history[0]!.reasoning, null);
    assert.equal(history[1]!.role, 'assistant');
    assert.equal(history[1]!.content, '这是最终回答。');
    assert.equal(history[1]!.reasoning, '第一步：分析问题背景。\n第二步：拟定简洁回复。');

    // Deleting session messages cascades and cleans message_reasoning
    chat.clear('sess-r1');
    const remaining = store.connection.prepare('SELECT count(*) AS c FROM message_reasoning').get() as { c: number };
    assert.equal(remaining.c, 0);
  } finally {
    await coordinator.close();
    store.close();
    await rm(root, { recursive: true, force: true });
  }
});
