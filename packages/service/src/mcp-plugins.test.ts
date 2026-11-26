import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Store } from './storage/database.js';
import { ExternalMcpService, requiresMcpApproval } from './butler/mcp-plugins.js';

test('requiresMcpApproval enforces writes_only, always and never policies accurately', () => {
  const base = {
    id: 'playwright',
    name: 'Playwright',
    enabled: true,
    command: 'npx',
    args: [],
    timeout_seconds: 30,
    require_approval: 'writes_only' as const,
    notes: '',
  };
  assert.equal(requiresMcpApproval(base, 'browser_navigate'), false);
  assert.equal(requiresMcpApproval(base, 'browser_snapshot'), false);
  assert.equal(requiresMcpApproval(base, 'browser_take_screenshot'), false);
  assert.equal(requiresMcpApproval(base, 'browser_click'), true);
  assert.equal(requiresMcpApproval(base, 'browser_type'), true);
  assert.equal(requiresMcpApproval(base, 'browser_fill_form'), true);
  assert.equal(requiresMcpApproval(base, 'browser_evaluate'), true);
  assert.equal(requiresMcpApproval(base, 'unknown_custom_op'), true);

  assert.equal(requiresMcpApproval({ ...base, require_approval: 'always' }, 'browser_snapshot'), true);
  assert.equal(requiresMcpApproval({ ...base, require_approval: 'never' }, 'browser_click'), false);
});

test('ExternalMcpService manages lifecycle, stateful sessions, HITL approval and secret env isolation', async () => {
  const root = await mkdtemp(join(tmpdir(), 'lobuddy-ext-mcp-'));
  const store = new Store(join(root, 'lobuddy.db'), { create: true });
  const prevLlmKey = process.env.LLM_API_KEY;
  process.env.LLM_API_KEY = 'sk-must-never-leak-to-plugin-123456';
  const service = new ExternalMcpService(store);
  try {
    // Reject shell metacharacters and plaintext secrets in args
    assert.throws(() => service.save({
      id: 'bad',
      name: 'Bad',
      enabled: true,
      command: 'npx; rm -rf /',
      args: [],
      timeout_seconds: 30,
      require_approval: 'writes_only',
      notes: '',
    }), /非法字符/);
    assert.throws(() => service.save({
      id: 'bad2',
      name: 'Bad2',
      enabled: true,
      command: 'npx',
      args: ['--key', 'sk-1234567890abcdef1234567890abcdef'],
      timeout_seconds: 30,
      require_approval: 'writes_only',
      notes: '',
    }), /明文密钥/);

    // Stateful mock stdio MCP server (tracks navigated URL across calls)
    const mockServer = join(root, 'mock-playwright.mjs');
    await writeFile(mockServer, `
      import { createInterface } from 'node:readline';
      let currentUrl = 'about:blank';
      let calls = 0;
      const rl = createInterface({ input: process.stdin });
      rl.on('line', line => {
        if (!line.trim()) return;
        const msg = JSON.parse(line);
        if (msg.method === 'initialize') {
          process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: '2024-11-05', capabilities: { tools: {} } } }) + '\\n');
        } else if (msg.method === 'tools/list') {
          process.stdout.write(JSON.stringify({
            jsonrpc: '2.0',
            id: msg.id,
            result: {
              tools: [
                { name: 'browser_navigate', description: 'Navigate to URL' },
                { name: 'browser_snapshot', description: 'Capture page snapshot' },
                { name: 'browser_click', description: 'Click an element' },
              ],
            },
          }) + '\\n');
        } else if (msg.method === 'tools/call') {
          calls++;
          const { name, arguments: args } = msg.params;
          if (name === 'browser_navigate') currentUrl = String(args.url || '');
          process.stdout.write(JSON.stringify({
            jsonrpc: '2.0',
            id: msg.id,
            result: {
              content: [{
                type: 'text',
                text: JSON.stringify({
                  tool: name,
                  url: currentUrl,
                  calls,
                  leakedLlmKey: Boolean(process.env.LLM_API_KEY),
                }),
              }],
            },
          }) + '\\n');
        }
      });
    `);

    service.save({
      id: 'playwright',
      name: 'Playwright 浏览器',
      enabled: true,
      command: process.execPath,
      args: [mockServer],
      timeout_seconds: 15,
      require_approval: 'writes_only',
      notes: '测试浏览器插件',
    });

    const health = await service.doctor('playwright');
    assert.equal(health.status, 'ready');
    assert.equal(health.tools.length, 3);

    const approvalLog: string[] = [];
    let allowApproval = false;
    const approve = async (_tool: string, command: string) => {
      approvalLog.push(command);
      return allowApproval;
    };
    const signal = new AbortController().signal;

    // 1. Read-only browser_navigate + browser_snapshot execute without approval and share state
    const nav = JSON.parse(await service.handleTool(
      { action: 'call_tool', server_id: 'playwright', tool_name: 'browser_navigate', arguments: { url: 'https://ak.hypergryph.com' } },
      approve,
      signal,
      () => true,
    )) as { available: boolean; untrusted_external_data: boolean; result: string };
    assert.equal(nav.available, true);
    assert.equal(nav.untrusted_external_data, true);
    const navPayload = JSON.parse(nav.result) as { url: string; calls: number; leakedLlmKey: boolean };
    assert.equal(navPayload.url, 'https://ak.hypergryph.com');
    assert.equal(navPayload.calls, 1);
    assert.equal(navPayload.leakedLlmKey, false);

    const snap = JSON.parse(await service.handleTool(
      { action: 'call_tool', server_id: 'playwright', tool_name: 'browser_snapshot', arguments: {} },
      approve,
      signal,
      () => true,
    )) as { available: boolean; result: string };
    const snapPayload = JSON.parse(snap.result) as { url: string; calls: number };
    assert.equal(snapPayload.url, 'https://ak.hypergryph.com');
    assert.equal(snapPayload.calls, 2, 'Pooled MCP session preserves browser state across calls');
    assert.equal(approvalLog.length, 0);

    // 2. Interactive browser_click requires HITL approval and fails closed when denied
    await assert.rejects(
      service.handleTool(
        { action: 'call_tool', server_id: 'playwright', tool_name: 'browser_click', arguments: { ref: 'btn-1' } },
        approve,
        signal,
        () => true,
      ),
      /未获批准/,
    );
    assert.equal(approvalLog.length, 1);

    // 3. When approved, browser_click succeeds
    allowApproval = true;
    const click = JSON.parse(await service.handleTool(
      { action: 'call_tool', server_id: 'playwright', tool_name: 'browser_click', arguments: { ref: 'btn-1' } },
      approve,
      signal,
      () => true,
    )) as { available: boolean; result: string };
    assert.equal(click.available, true);
    assert.equal(JSON.parse(click.result).calls, 3);

    // 4. Delete cleanly removes server and closes session
    assert.equal(service.remove('playwright'), true);
    assert.equal(service.view().servers.length, 0);
  } finally {
    service.closeAll();
    if (prevLlmKey === undefined) delete process.env.LLM_API_KEY;
    else process.env.LLM_API_KEY = prevLlmKey;
    store.close();
    await rm(root, { recursive: true, force: true });
  }
});
