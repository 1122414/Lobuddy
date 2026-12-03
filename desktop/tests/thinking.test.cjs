const test = require('node:test');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const { resolve } = require('node:path');

test('extractThinking handles explicit reasoning, inline <think> tags, streaming partial tags, and plain replies', async () => {
  const mod = await import(pathToFileURL(resolve(__dirname, '../src/thinking.ts')).href);
  const { extractThinking } = mod;

  // 1. Plain message with no reasoning
  assert.deepEqual(extractThinking('你好呀，今天有什么想聊的？', null), {
    reasoning: '',
    content: '你好呀，今天有什么想聊的？',
    isUnclosedThink: false,
  });

  // 2. Native DSH explicit reasoning
  assert.deepEqual(extractThinking('最终答复内容', '先分析一下用户意图\n再组织结论'), {
    reasoning: '先分析一下用户意图\n再组织结论',
    content: '最终答复内容',
    isUnclosedThink: false,
  });

  // 3. Inline closed <think> tag from OpenAI-compatible gateway
  assert.deepEqual(extractThinking('<think>步骤一：查数据\n步骤二：总结</think>\n这是整理好的结果。', null), {
    reasoning: '步骤一：查数据\n步骤二：总结',
    content: '这是整理好的结果。',
    isUnclosedThink: false,
  });

  // 4. Mid-stream unclosed <think> block
  assert.deepEqual(extractThinking('<think>正在一步步推导中...', null), {
    reasoning: '正在一步步推导中...',
    content: '',
    isUnclosedThink: true,
  });

  // 5. Combined explicit + inline reasoning
  assert.deepEqual(extractThinking('<think>补充思考</think>回复正文', '初始思考'), {
    reasoning: '初始思考\n\n补充思考',
    content: '回复正文',
    isUnclosedThink: false,
  });
});
