import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Store } from './storage/database.js';
import { CompanionChatter, parseChatterModelOutput, pickLocalChatter } from './companion/chatter.js';

test('CompanionChatter uses lightweight governed AI with cooldown, secret filtering, and rich local fallback', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'lobuddy-chatter-'));
  const store = new Store(join(dir, 'lobuddy.db'), { create: true });
  try {
    let now = Date.parse('2026-12-02T15:30:00+08:00');
    let calls = 0;
    const responses = [
      '{"text":"下午有点犯困啦，起来倒杯水伸个懒腰吧～"}',
      '{"text":"我的 api_key 是 sk-1234567890abcdefghijklmnop"}',
      '{"text":"溜达到 Cursor 旁边看看，今天思路挺顺嘛！"}',
    ];
    const chatter = new CompanionChatter({
      store,
      clock: () => now,
      aiCooldownMs: 60_000,
      dailyAiLimit: 2,
      canRunAi: () => true,
      analyze: async () => responses[calls++] ?? '{"text":"发会儿呆"}',
    });

    // 1. First call uses governed AI
    const first = await chatter.generate({ kind: 'idle_musing', recent_lines: [] });
    assert.equal(first.source, 'ai');
    assert.equal(first.text, '下午有点犯困啦，起来倒杯水伸个懒腰吧～');
    assert.equal(calls, 1);

    // 2. Within cooldown -> falls back to local pool without calling AI
    now += 10_000;
    const second = await chatter.generate({ kind: 'stroll', recent_lines: [first.text] });
    assert.equal(second.source, 'local');
    assert.ok(second.text.length >= 6);
    assert.equal(calls, 1);

    // 3. After cooldown, secret-containing AI response is rejected and falls back cleanly
    now += 65_000;
    const third = await chatter.generate({ kind: 'app_peek', app_name: '预览', recent_lines: [] });
    assert.equal(third.source, 'local');
    assert.match(third.text, /预览/);
    assert.equal(calls, 2);

    // 4. Valid AI app_peek call succeeds and hits daily limit (2)
    now += 65_000;
    const fourth = await chatter.generate({ kind: 'app_peek', app_name: 'Cursor', recent_lines: [] });
    assert.equal(fourth.source, 'ai');
    assert.match(fourth.text, /Cursor/);
    assert.equal(calls, 3);

    // 5. Daily cap reached -> stays local even after cooldown
    now += 120_000;
    const fifth = await chatter.generate({ kind: 'idle_musing', recent_lines: [] });
    assert.equal(fifth.source, 'local');
    assert.equal(calls, 3);

    // 6. typing_milestone includes today's count in local fallback
    const milestone = await chatter.generate({ kind: 'typing_milestone', typing_count: 3000, recent_lines: [] });
    assert.equal(milestone.source, 'local');
    assert.match(milestone.text, /3,?000/);

    // 7. rest_reminder includes continuous minutes in local fallback
    const rest = await chatter.generate({ kind: 'rest_reminder', continuous_minutes: 52, app_name: 'Cursor', typing_count: 2400, recent_lines: [] });
    assert.equal(rest.source, 'local');
    assert.match(rest.text, /52/);

    assert.equal(parseChatterModelOutput('```json\n{"text":"「今天风挺轻的呢」"}\n```'), '今天风挺轻的呢');
    assert.equal(parseChatterModelOutput('{"text":"ok"}'), null);
    for (const persona of ['banter', 'buddy', 'calm'] as const) {
      for (const kind of ['app_peek', 'stroll', 'idle_musing', 'typing_milestone', 'rest_reminder'] as const) {
        const line = pickLocalChatter({ kind, persona, hour: 15, appName: '微信', typingCount: 5000, continuousMinutes: 55, recentLines: [] });
        assert.ok(line.length >= 4);
      }
    }
  } finally {
    store.close();
    await rm(dir, { recursive: true, force: true });
  }
});
