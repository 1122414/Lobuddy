import { spawn } from 'node:child_process';
import {
  MediaLensConfigSchema,
  MediaLensHealthSchema,
  type MediaLensConfig,
  type MediaLensHealth,
} from '@lobuddy/contracts';
import { codepointSlice, SECRETS } from '@lobuddy/domain';
import type { Store } from '../storage/database.js';
import { Preferences } from '../storage/preferences.js';

export interface MediaProfileEntry {
  title: string;
  summary: string;
  url: string;
  published_at?: number;
}

const MAX_RESPONSE_BYTES = 64 * 1024;
const UNSAFE_COMMAND = /[\r\n\0|;&`$<>]/;

interface JsonRpcResponse {
  id?: number | string;
  result?: Record<string, unknown>;
  error?: { message?: string };
}

function validateCommand(config: MediaLensConfig): void {
  const cmd = config.command.trim();
  if (!cmd || UNSAFE_COMMAND.test(cmd)) throw Error('插件启动命令包含非法字符');
  for (const arg of config.args) {
    if (/[\r\n\0]/.test(arg)) throw Error('插件参数包含非法控制字符');
  }
}

function extractMcpText(result: Record<string, unknown> | undefined): string {
  if (!result) return '';
  if (Array.isArray(result.content)) {
    const parts = result.content
      .map(block => (block && typeof block === 'object' && 'text' in block && typeof block.text === 'string' ? block.text : ''))
      .filter(Boolean);
    if (parts.length) return parts.join('\n');
  }
  return JSON.stringify(result);
}

export class AgentMediaLensService {
  private readonly prefs: Preferences;
  private lastHealth: MediaLensHealth | null = null;

  constructor(store: Store, private readonly clock = () => Math.floor(Date.now() / 1000)) {
    this.prefs = new Preferences(store);
  }

  config(): MediaLensConfig {
    const parsed = MediaLensConfigSchema.safeParse(this.prefs.json('media_lens_config'));
    return parsed.success ? parsed.data : MediaLensConfigSchema.parse({});
  }

  view(): { config: MediaLensConfig; health: MediaLensHealth | null } {
    return { config: this.config(), health: this.lastHealth };
  }

  configure(input: unknown): MediaLensConfig {
    const next = MediaLensConfigSchema.parse(input);
    if (next.enabled) validateCommand(next);
    this.prefs.set('media_lens_config', JSON.stringify(next));
    this.lastHealth = null;
    return next;
  }

  async doctor(signal?: AbortSignal): Promise<MediaLensHealth> {
    const cfg = this.config();
    const now = this.clock();
    if (!cfg.enabled) {
      this.lastHealth = MediaLensHealthSchema.parse({
        enabled: false,
        available: false,
        status: 'disabled',
        message: '外部插件未开启。如需追踪并理解 B 站 / 抖音视频，请在配置好本地 media-lens-mcp 后开启。',
        checked_at: now,
        tools: [],
      });
      return this.lastHealth;
    }
    try {
      validateCommand(cfg);
      const response = await this.invokeMcp(cfg, 'tools/list', {}, signal);
      const rawTools = Array.isArray(response?.tools) ? response.tools : [];
      const tools = rawTools
        .map(item => (item && typeof item === 'object' && 'name' in item && typeof item.name === 'string' ? item.name : ''))
        .filter(Boolean)
        .slice(0, 30);
      this.lastHealth = MediaLensHealthSchema.parse({
        enabled: true,
        available: true,
        status: 'ready',
        message: tools.length ? `已连接 agent-media-lens，检测到 ${tools.length} 个可用媒体工具。` : '已连接 agent-media-lens MCP 服务。',
        checked_at: now,
        tools,
      });
    } catch (error) {
      const reason = error instanceof Error ? error.message : '连接失败';
      this.lastHealth = MediaLensHealthSchema.parse({
        enabled: true,
        available: false,
        status: 'unavailable',
        message: codepointSlice(`插件暂不可用（已优雅降级）：${reason}`, 280),
        checked_at: now,
        tools: [],
      });
    }
    return this.lastHealth;
  }

  async listProfile(target: string, limit = 5, signal?: AbortSignal): Promise<MediaProfileEntry[]> {
    const raw = await this.callTool('media_list_profile', { target, limit }, signal);
    try {
      const parsed = JSON.parse(raw) as unknown;
      const list = Array.isArray(parsed)
        ? parsed
        : parsed && typeof parsed === 'object' && Array.isArray((parsed as { items?: unknown[] }).items)
          ? (parsed as { items: unknown[] }).items
          : [];
      const entries: MediaProfileEntry[] = [];
      for (const item of list.slice(0, limit)) {
        if (!item || typeof item !== 'object') continue;
        const record = item as Record<string, unknown>;
        const title = typeof record.title === 'string' ? record.title.trim() : '';
        const summary = typeof record.summary === 'string'
          ? record.summary.trim()
          : typeof record.description === 'string'
            ? record.description.trim()
            : '';
        const url = typeof record.url === 'string' ? record.url.trim() : '';
        if (!title || SECRETS.test(`${title}\n${summary}`)) continue;
        const published = typeof record.published_at === 'number'
          ? record.published_at
          : typeof record.published_at === 'string' && Number.isFinite(Date.parse(record.published_at))
            ? Math.floor(Date.parse(record.published_at) / 1000)
            : undefined;
        entries.push({ title, summary, url, published_at: published });
      }
      return entries;
    } catch {
      const cleaned = codepointSlice(raw.trim(), 800);
      if (!cleaned || SECRETS.test(cleaned)) return [];
      return [{ title: `视频动态 · ${codepointSlice(target, 60)}`, summary: cleaned, url: '' }];
    }
  }

  async inspect(
    action: 'list_profile' | 'analyze' | 'get_moment',
    target: string,
    limit = 5,
    timestampSeconds?: number,
    signal?: AbortSignal,
  ): Promise<string> {
    const cfg = this.config();
    if (!cfg.enabled) {
      return JSON.stringify({
        available: false,
        status: 'disabled',
        message: '外部插件 agent-media-lens 当前未启用，未执行视频解析。用户可在「设置 → 外部视频插件」中开启并完成体检。',
      });
    }
    try {
      const toolName = action === 'list_profile'
        ? 'media_list_profile'
        : action === 'analyze'
          ? 'media_analyze'
          : 'media_get_moment';
      const args: Record<string, unknown> = action === 'list_profile'
        ? { target, limit }
        : action === 'get_moment'
          ? { target, ...(timestampSeconds !== undefined ? { timestamp_seconds: timestampSeconds } : {}) }
          : { target };
      const text = await this.callTool(toolName, args, signal);
      if (SECRETS.test(text)) throw Error('返回内容包含敏感凭据模式，已拦截');
      return JSON.stringify({
        available: true,
        untrusted_external_data: true,
        tool: toolName,
        result: codepointSlice(text, 8000),
      });
    } catch (error) {
      return JSON.stringify({
        available: false,
        status: 'unavailable',
        message: codepointSlice(`agent-media-lens 调用失败（已优雅降级）：${error instanceof Error ? error.message : '未知错误'}`, 260),
      });
    }
  }

  private async callTool(name: string, args: Record<string, unknown>, signal?: AbortSignal): Promise<string> {
    const cfg = this.config();
    if (!cfg.enabled) throw Error('agent-media-lens 未启用');
    validateCommand(cfg);
    const result = await this.invokeMcp(cfg, 'tools/call', { name, arguments: args }, signal);
    return extractMcpText(result);
  }

  private invokeMcp(
    cfg: MediaLensConfig,
    method: string,
    params: Record<string, unknown>,
    outerSignal?: AbortSignal,
  ): Promise<Record<string, unknown> | undefined> {
    return new Promise((resolve, reject) => {
      if (outerSignal?.aborted) {
        reject(Error('操作已取消'));
        return;
      }
      const child = spawn(cfg.command.trim(), cfg.args, {
        shell: false,
        stdio: ['pipe', 'pipe', 'pipe'],
      });
      let settled = false;
      let buffer = '';
      let bytes = 0;

      const finish = (err?: Error, value?: Record<string, unknown>) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        outerSignal?.removeEventListener('abort', onAbort);
        try { child.kill('SIGTERM'); } catch { /* ignore */ }
        if (err) reject(err);
        else resolve(value);
      };

      const onAbort = () => finish(Error('插件调用已取消'));
      outerSignal?.addEventListener('abort', onAbort, { once: true });
      const timer = setTimeout(() => finish(Error(`插件响应超时（>${cfg.timeout_seconds}s）`)), cfg.timeout_seconds * 1000);

      child.on('error', err => {
        const code = (err as NodeJS.ErrnoException).code;
        finish(Error(code === 'ENOENT' ? `未找到可执行命令：${cfg.command}` : err.message));
      });
      child.on('exit', code => {
        if (!settled) finish(Error(`插件进程提前退出（exit=${code ?? 'unknown'}）`));
      });

      const send = (payload: Record<string, unknown>) => {
        child.stdin.write(`${JSON.stringify(payload)}\n`);
      };

      child.stdout.on('data', (chunk: Buffer) => {
        bytes += chunk.length;
        if (bytes > MAX_RESPONSE_BYTES) {
          finish(Error('插件输出超出 64KB 安全上限'));
          return;
        }
        buffer += chunk.toString('utf8');
        let idx = buffer.indexOf('\n');
        while (idx !== -1) {
          const line = buffer.slice(0, idx).trim();
          buffer = buffer.slice(idx + 1);
          idx = buffer.indexOf('\n');
          if (!line) continue;
          let msg: JsonRpcResponse;
          try { msg = JSON.parse(line) as JsonRpcResponse; } catch { continue; }
          if (msg.id === 1) {
            if (msg.error) { finish(Error(msg.error.message || 'MCP 初始化失败')); return; }
            send({ jsonrpc: '2.0', method: 'notifications/initialized', params: {} });
            send({ jsonrpc: '2.0', id: 2, method, params });
          } else if (msg.id === 2) {
            if (msg.error) finish(Error(msg.error.message || 'MCP 调用失败'));
            else finish(undefined, msg.result);
            return;
          }
        }
      });

      send({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2024-11-05',
          capabilities: {},
          clientInfo: { name: 'lobuddy', version: '0.4.0' },
        },
      });
    });
  }
}
