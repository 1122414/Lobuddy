import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import {
  ExternalMcpHealthSchema,
  ExternalMcpListViewSchema,
  ExternalMcpServerSchema,
  type ExternalMcpHealth,
  type ExternalMcpListView,
  type ExternalMcpServer,
  type ExternalMcpToolInfo,
  type McpCallToolArguments,
} from '@lobuddy/contracts';
import { codepointSlice } from '@lobuddy/domain';
import type { Store } from '../storage/database.js';
import { Preferences } from '../storage/preferences.js';
import { buildSafePluginEnv, resolvePluginCommand } from './media-lens.js';

const STORAGE_KEY = 'external_mcp_servers';
const MAX_SERVERS = 20;
const MAX_RESPONSE_BYTES = 256 * 1024;
const IDLE_TTL_MS = 5 * 60_000;
const UNSAFE_COMMAND = /[\r\n\0|;&`$<>]/;
const SECRET_TOKEN_RE = /\b(?:sk|tvly|ghp|gho|xox[baprs])-[A-Za-z0-9_-]{16,}\b|bearer\s+[A-Za-z0-9._-]{16,}/iu;

const MUTATING_TOOL_RE = /(?:^|[_-])(click|type|fill|press|select|drag|drop|upload|file_upload|submit|eval|evaluate|run_code|exec|shell|write|save|delete|remove|create|update|post|send|install|download|cookie|storage|dialog|handle_dialog)(?:$|[_-])/i;
const SAFE_READ_TOOL_RE = /(?:^|[_-])(list|get|read|snapshot|screenshot|view|search|query|resolve|identify|inspect|navigate|goto|open|back|forward|wait|scroll|tabs|console|network|describe|status|health|doctor|transcript|frames|moment|profile|compare)(?:$|[_-])/i;

interface JsonRpcResponse {
  id?: number | string;
  result?: Record<string, unknown>;
  error?: { message?: string };
}

function validateServer(server: ExternalMcpServer): void {
  const cmd = server.command.trim();
  if (!cmd || UNSAFE_COMMAND.test(cmd)) throw Error('插件启动命令包含非法字符');
  for (const arg of server.args) {
    if (/[\r\n\0]/.test(arg)) throw Error('插件参数包含非法控制字符');
    if (SECRET_TOKEN_RE.test(arg)) throw Error('插件参数中不应直接写入明文密钥');
  }
  if (SECRET_TOKEN_RE.test(server.notes)) throw Error('插件备注中不应写入明文密钥');
}

export function requiresMcpApproval(server: ExternalMcpServer, toolName: string): boolean {
  if (server.require_approval === 'never') return false;
  if (server.require_approval === 'always') return true;
  if (MUTATING_TOOL_RE.test(toolName)) return true;
  if (SAFE_READ_TOOL_RE.test(toolName)) return false;
  return true;
}

function extractMcpText(result: Record<string, unknown> | undefined): string {
  if (!result) return '';
  if (Array.isArray(result.content)) {
    const parts = result.content
      .map(block => {
        if (!block || typeof block !== 'object') return '';
        const record = block as Record<string, unknown>;
        if (typeof record.text === 'string') return record.text;
        if (record.type === 'image') return '[图片结果已省略]';
        return '';
      })
      .filter(Boolean);
    if (parts.length) return parts.join('\n');
  }
  return JSON.stringify(result);
}

class PooledMcpSession {
  private child?: ChildProcessWithoutNullStreams;
  private initialized = false;
  private closed = false;
  private nextId = 1;
  private buffer = '';
  private pending = new Map<number, {
    resolve: (value: Record<string, unknown> | undefined) => void;
    reject: (error: Error) => void;
    bytes: number;
  }>();
  private chain: Promise<unknown> = Promise.resolve();
  private idleTimer?: ReturnType<typeof setTimeout>;

  constructor(private readonly server: ExternalMcpServer) {}

  private resetIdle(): void {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => { this.close(); }, IDLE_TTL_MS);
    this.idleTimer.unref();
  }

  private rejectAll(error: Error): void {
    for (const entry of this.pending.values()) entry.reject(error);
    this.pending.clear();
  }

  private start(): void {
    if (this.child || this.closed) return;
    const child = spawn(resolvePluginCommand(this.server.command), this.server.args, {
      shell: false,
      env: buildSafePluginEnv(),
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    this.child = child;
    this.buffer = '';

    child.on('error', err => {
      const code = (err as NodeJS.ErrnoException).code;
      const reason = Error(code === 'ENOENT' ? `未找到可执行命令：${this.server.command}` : err.message);
      this.teardown(reason);
    });
    child.on('exit', code => {
      this.teardown(Error(`插件进程已退出（exit=${code ?? 'unknown'}）`));
    });
    child.stdout.on('data', (chunk: Buffer) => {
      for (const entry of this.pending.values()) {
        entry.bytes += chunk.length;
        if (entry.bytes > MAX_RESPONSE_BYTES) {
          this.teardown(Error('插件输出超出 256KB 安全上限'));
          return;
        }
      }
      this.buffer += chunk.toString('utf8');
      let idx = this.buffer.indexOf('\n');
      while (idx !== -1) {
        const line = this.buffer.slice(0, idx).trim();
        this.buffer = this.buffer.slice(idx + 1);
        idx = this.buffer.indexOf('\n');
        if (!line) continue;
        let msg: JsonRpcResponse;
        try { msg = JSON.parse(line) as JsonRpcResponse; } catch { continue; }
        if (typeof msg.id === 'number' && this.pending.has(msg.id)) {
          const entry = this.pending.get(msg.id)!;
          this.pending.delete(msg.id);
          if (msg.error) entry.reject(Error(msg.error.message || 'MCP 调用失败'));
          else entry.resolve(msg.result);
        }
      }
    });
  }

  private sendRaw(payload: Record<string, unknown>): void {
    if (!this.child || this.child.killed) throw Error('插件进程未连接');
    this.child.stdin.write(`${JSON.stringify(payload)}\n`);
  }

  private rpc(method: string, params: Record<string, unknown>, signal?: AbortSignal): Promise<Record<string, unknown> | undefined> {
    return new Promise((resolve, reject) => {
      if (signal?.aborted) {
        reject(Error('插件调用已取消'));
        return;
      }
      this.start();
      const id = this.nextId++;
      let done = false;
      const finish = (err?: Error, value?: Record<string, unknown>) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
        this.pending.delete(id);
        if (err) reject(err);
        else resolve(value);
      };
      const onAbort = () => {
        this.teardown(Error('插件调用已取消'));
        finish(Error('插件调用已取消'));
      };
      signal?.addEventListener('abort', onAbort, { once: true });
      const timer = setTimeout(() => {
        this.teardown(Error(`插件响应超时（>${this.server.timeout_seconds}s）`));
        finish(Error(`插件响应超时（>${this.server.timeout_seconds}s）`));
      }, this.server.timeout_seconds * 1000);

      this.pending.set(id, {
        resolve: value => finish(undefined, value),
        reject: err => finish(err),
        bytes: 0,
      });
      try {
        this.sendRaw({ jsonrpc: '2.0', id, method, params });
      } catch (error) {
        finish(error instanceof Error ? error : Error('插件写入失败'));
      }
    });
  }

  request(method: string, params: Record<string, unknown>, signal?: AbortSignal): Promise<Record<string, unknown> | undefined> {
    const run = this.chain.then(async () => {
      if (this.closed) throw Error('插件会话已关闭');
      if (!this.initialized) {
        await this.rpc('initialize', {
          protocolVersion: '2024-11-05',
          capabilities: {},
          clientInfo: { name: 'lobuddy', version: '0.5.0' },
        }, signal);
        this.sendRaw({ jsonrpc: '2.0', method: 'notifications/initialized', params: {} });
        this.initialized = true;
      }
      const res = await this.rpc(method, params, signal);
      this.resetIdle();
      return res;
    });
    this.chain = run.catch(() => {});
    return run;
  }

  private teardown(reason: Error): void {
    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
      this.idleTimer = undefined;
    }
    const proc = this.child;
    this.child = undefined;
    this.initialized = false;
    this.buffer = '';
    if (proc) {
      try { proc.kill('SIGTERM'); } catch { /* ignore */ }
    }
    this.rejectAll(reason);
  }

  close(): void {
    this.closed = true;
    this.teardown(Error('插件会话已关闭'));
  }
}

export class ExternalMcpService {
  private readonly prefs: Preferences;
  private readonly sessions = new Map<string, PooledMcpSession>();
  private readonly healthMap = new Map<string, ExternalMcpHealth>();
  private suspended = false;

  constructor(store: Store, private readonly clock = () => Math.floor(Date.now() / 1000)) {
    this.prefs = new Preferences(store);
  }

  private readServers(): ExternalMcpServer[] {
    const raw = this.prefs.json(STORAGE_KEY);
    if (!Array.isArray(raw)) return [];
    const list: ExternalMcpServer[] = [];
    for (const item of raw) {
      const parsed = ExternalMcpServerSchema.safeParse(item);
      if (parsed.success) list.push(parsed.data);
    }
    return list.slice(0, MAX_SERVERS);
  }

  private writeServers(servers: ExternalMcpServer[]): void {
    this.prefs.set(STORAGE_KEY, JSON.stringify(servers.slice(0, MAX_SERVERS)));
  }

  view(): ExternalMcpListView {
    const servers = this.readServers();
    const health: Record<string, ExternalMcpHealth> = {};
    for (const server of servers) {
      const entry = this.healthMap.get(server.id);
      if (entry) health[server.id] = entry;
    }
    return ExternalMcpListViewSchema.parse({ servers, health });
  }

  save(input: unknown): ExternalMcpServer {
    const next = ExternalMcpServerSchema.parse(input);
    validateServer(next);
    const current = this.readServers();
    const exists = current.some(item => item.id === next.id);
    if (!exists && current.length >= MAX_SERVERS) throw Error(`外部 MCP 插件数量已达上限（最多 ${MAX_SERVERS} 个）`);
    const updated = exists
      ? current.map(item => (item.id === next.id ? next : item))
      : [...current, next];
    this.writeServers(updated);
    this.closeSession(next.id);
    this.healthMap.delete(next.id);
    return next;
  }

  remove(id: string): boolean {
    const current = this.readServers();
    const next = current.filter(item => item.id !== id);
    if (next.length === current.length) return false;
    this.writeServers(next);
    this.closeSession(id);
    this.healthMap.delete(id);
    return true;
  }

  private closeSession(id: string): void {
    const existing = this.sessions.get(id);
    if (existing) {
      existing.close();
      this.sessions.delete(id);
    }
  }

  private getSession(server: ExternalMcpServer): PooledMcpSession {
    let session = this.sessions.get(server.id);
    if (!session) {
      session = new PooledMcpSession(server);
      this.sessions.set(server.id, session);
    }
    return session;
  }

  power(suspended: boolean): void {
    this.suspended = suspended;
    if (suspended) this.closeAll();
  }

  closeAll(): void {
    for (const id of [...this.sessions.keys()]) this.closeSession(id);
  }

  async doctor(id: string, signal?: AbortSignal): Promise<ExternalMcpHealth> {
    const now = this.clock();
    const server = this.readServers().find(item => item.id === id);
    if (!server) {
      return ExternalMcpHealthSchema.parse({
        id,
        enabled: false,
        available: false,
        status: 'unavailable',
        message: `未找到外部 MCP 插件：${id}`,
        checked_at: now,
        tools: [],
      });
    }
    if (!server.enabled) {
      const result = ExternalMcpHealthSchema.parse({
        id: server.id,
        enabled: false,
        available: false,
        status: 'disabled',
        message: '该外部 MCP 插件未开启。启用后即可体检并供对话调用。',
        checked_at: now,
        tools: [],
      });
      this.healthMap.set(server.id, result);
      return result;
    }
    try {
      validateServer(server);
      const response = await this.getSession(server).request('tools/list', {}, signal);
      const rawTools = Array.isArray(response?.tools) ? response.tools : [];
      const tools: ExternalMcpToolInfo[] = rawTools
        .map(item => {
          if (!item || typeof item !== 'object') return null;
          const record = item as Record<string, unknown>;
          const name = typeof record.name === 'string' ? record.name.trim() : '';
          if (!name) return null;
          const description = typeof record.description === 'string' ? codepointSlice(record.description.trim(), 240) : '';
          return { name: codepointSlice(name, 120), description };
        })
        .filter((item): item is ExternalMcpToolInfo => Boolean(item))
        .slice(0, 60);
      const result = ExternalMcpHealthSchema.parse({
        id: server.id,
        enabled: true,
        available: true,
        status: 'ready',
        message: tools.length ? `已连接「${server.name}」，检测到 ${tools.length} 个可用工具。` : `已连接「${server.name}」MCP 服务。`,
        checked_at: now,
        tools,
      });
      this.healthMap.set(server.id, result);
      return result;
    } catch (error) {
      this.closeSession(server.id);
      const reason = error instanceof Error ? error.message : '连接失败';
      const result = ExternalMcpHealthSchema.parse({
        id: server.id,
        enabled: true,
        available: false,
        status: 'unavailable',
        message: codepointSlice(`插件暂不可用（已优雅降级）：${reason}`, 280),
        checked_at: now,
        tools: [],
      });
      this.healthMap.set(server.id, result);
      return result;
    }
  }

  async handleTool(
    args: McpCallToolArguments,
    approve: (tool: string, command: string, reason: string) => Promise<boolean>,
    signal: AbortSignal,
    active: () => boolean,
  ): Promise<string> {
    if (this.suspended) {
      return JSON.stringify({ available: false, message: '应用处于休眠状态，暂停外部插件调用。' });
    }
    const servers = this.readServers();
    if (args.action === 'list_servers') {
      const enabled = servers.filter(item => item.enabled).map(item => ({
        id: item.id,
        name: item.name,
        require_approval: item.require_approval,
        notes: item.notes,
      }));
      return JSON.stringify({
        available: enabled.length > 0,
        servers: enabled,
        hint: enabled.length
          ? '先用 action="list_tools" 查看指定 server_id 暴露的工具，再调用 action="call_tool"。'
          : '当前尚未开启任何外部 MCP 插件。用户可在「设置 → 外部 MCP 插件中心」中一键启用 Playwright 浏览器或其他 MCP。',
      });
    }

    const server = servers.find(item => item.id === args.server_id);
    if (!server || !server.enabled) {
      return JSON.stringify({
        available: false,
        status: 'disabled',
        message: server
          ? `外部 MCP 插件「${server.name}」未启用。`
          : `未找到已启用的外部 MCP 插件：${args.server_id || '（空）'}`,
      });
    }

    if (args.action === 'list_tools') {
      const health = await this.doctor(server.id, signal);
      return JSON.stringify({
        available: health.available,
        server_id: server.id,
        name: server.name,
        status: health.status,
        message: health.message,
        tools: health.tools,
      });
    }

    const toolName = args.tool_name.trim();
    if (!toolName) throw Error('缺少要调用的 tool_name');

    if (requiresMcpApproval(server, toolName)) {
      const argPreview = codepointSlice(JSON.stringify(args.arguments ?? {}), 260);
      const ok = await approve(
        'lobuddy_mcp_call',
        `${server.id}.${toolName} ${argPreview}`,
        `外部插件「${server.name}」请求执行交互或写操作工具 ${toolName}`,
      );
      if (!ok || !active()) throw Error('外部插件工具调用未获批准');
    }

    try {
      validateServer(server);
      const response = await this.getSession(server).request(
        'tools/call',
        { name: toolName, arguments: args.arguments ?? {} },
        signal,
      );
      const text = extractMcpText(response);
      if (SECRET_TOKEN_RE.test(text)) throw Error('返回内容包含敏感凭据模式，已拦截');
      return JSON.stringify({
        available: true,
        untrusted_external_data: true,
        server_id: server.id,
        tool: toolName,
        result: codepointSlice(text, 8000),
      });
    } catch (error) {
      if (signal.aborted) throw error;
      this.closeSession(server.id);
      return JSON.stringify({
        available: false,
        status: 'unavailable',
        server_id: server.id,
        tool: toolName,
        message: codepointSlice(`外部插件「${server.name}」调用失败（已优雅降级）：${error instanceof Error ? error.message : '未知错误'}`, 260),
      });
    }
  }
}
