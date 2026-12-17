import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Store } from './storage/database.js';
import {
  buildLocalDailyNarrative,
  DailyNarrativeService,
  parseDailyNarrativeOutput,
} from './butler/daily-narrative.js';

const SAMPLE_INPUT = {
  day: '2026-12-03',
  active_minutes: 275,
  typing_keystrokes: 6420,
  peak_kpm: 248,
  peak_hour: 15,
  focus_minutes: 50,
  chat_sessions: 3,
  completed_delegations: 2,
  top_apps: [
    { name: 'Cursor', category: '编程开发', minutes: 140, keystrokes: 4200 },
    { name: 'Arc', category: '浏览调研', minutes: 80, keystrokes: 1100 },
  ],
  top_websites: [
    { host: 'github.com', title: 'Lobuddy PR review', minutes: 45 },
    { host: 'docs.electronjs.org', title: 'Electron API', minutes: 20 },
  ],
  highlights: ['完成了个人管家日报原型'],
  open_loops: ['整理下周技术方案'],
};

test('parseDailyNarrativeOutput parses fenced JSON and rejects secret leakage', () => {
  const valid = parseDailyNarrativeOutput(`\`\`\`json
{
  "headline": "高产专注的一天，稳扎稳打推进项目。",
  "summary": "今天你在 Cursor 里投入了 140 分钟并敲下 6420 键，还在 GitHub 上高效完成了评审。",
  "insights": ["下午 15:00-16:00 是今日最专注的黄金时段。", "编程开发与文档调研节奏配合紧密。"],
  "tomorrow_suggestions": ["上午先收尾下周技术方案。"],
  "closing_note": "辛苦啦，今晚早点休息呀～"
}
\`\`\``);
  assert.ok(valid);
  assert.equal(valid.headline, '高产专注的一天，稳扎稳打推进项目。');
  assert.equal(valid.insights.length, 2);

  const leaked = parseDailyNarrativeOutput(JSON.stringify({
    headline: '今天用了 sk-1234567890abcdef12345678 密钥',
    summary: '正常内容',
    insights: ['洞察一'],
    tomorrow_suggestions: ['建议一'],
    closing_note: '晚安',
  }));
  assert.equal(leaked, null);
});

test('buildLocalDailyNarrative adapts tone by persona and summarizes activity metrics', () => {
  const banter = buildLocalDailyNarrative(SAMPLE_INPUT, 'banter', 'Maki');
  assert.equal(banter.source, 'local');
  assert.equal(banter.pet_name, 'Maki');
  assert.match(banter.headline, /战力拉满/);
  assert.match(banter.summary, /Cursor/);
  assert.match(banter.summary, /github\.com/);
  assert.ok(banter.insights.some(item => item.includes('15:00–16:00')));
  assert.ok(banter.tomorrow_suggestions.some(item => item.includes('整理下周技术方案')));

  const calm = buildLocalDailyNarrative({ ...SAMPLE_INPUT, active_minutes: 25, typing_keystrokes: 120 }, 'calm', 'Lobuddy');
  assert.match(calm.headline, /安静/);
  assert.match(calm.closing_note, /Lobuddy/);
});

test('DailyNarrativeService uses governed AI output when available and falls back safely on failure', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'lobuddy-daily-narrative-'));
  const store = new Store(join(dir, 'lobuddy.db'), { create: true });
  try {
    const aiService = new DailyNarrativeService({
      store,
      canRunAi: () => true,
      analyze: async prompt => {
        const boundary = prompt.lastIndexOf('\n');
        assert.ok(boundary > 0, 'separateInstructions requires newline boundary');
        const payload = JSON.parse(prompt.slice(boundary + 1)) as Record<string, unknown>;
        assert.equal(payload.date, '2026-12-03');
        assert.equal(payload.active_minutes, 275);
        assert.match(prompt, /Cursor/);
        return JSON.stringify({
          headline: '今天效率全开，代码与文档齐头并进。',
          summary: '今天累计活跃超过四小时，主要精力投入在 Cursor 编程开发和 GitHub 技术调研，节奏非常稳。',
          insights: ['15 点档是今日输出高峰，峰值手速达到 248 键/分。', '专注与对话协作衔接顺畅。'],
          tomorrow_suggestions: ['明天上午优先推进下周技术方案。'],
          closing_note: '晚上好好放松一下，明天继续加油！',
        });
      },
    });
    const aiResult = await aiService.generate(SAMPLE_INPUT);
    assert.equal(aiResult.source, 'ai');
    assert.equal(aiResult.headline, '今天效率全开，代码与文档齐头并进。');

    const fallbackService = new DailyNarrativeService({
      store,
      canRunAi: () => true,
      analyze: async () => { throw new Error('provider busy'); },
    });
    const fallbackResult = await fallbackService.generate(SAMPLE_INPUT);
    assert.equal(fallbackResult.source, 'local');
    assert.ok(fallbackResult.insights.length >= 1);
    let onWire = '';
    const filtered = new DailyNarrativeService({store,canRunAi:()=>true,analyze:async prompt=>{
      onWire = prompt;
      return '{}';
    }});
    await filtered.generate({...SAMPLE_INPUT,
      top_apps:[...SAMPLE_INPUT.top_apps,{name:'私人应用名',category:'效率写作',minutes:10}],
      top_websites:[...SAMPLE_INPUT.top_websites,{host:'private.invalid',title:'私人标题',minutes:10}],
    });
    assert.match(onWire,/Cursor/);
    assert.match(onWire,/GitHub/);
    assert.doesNotMatch(onWire,/私人标题|私人应用名|private\.invalid|Lobuddy PR review|Electron API/);
  } finally {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
