import { useEffect, useState } from 'react';
import type {
  ExternalMcpApprovalMode,
  ExternalMcpHealth,
  ExternalMcpServer,
} from '../../../shared/desktop-protocol';
import { errorText, request } from '../api';
import { Actions, Card, Chip, Row } from './ui';

type DraftServer = {
  id: string;
  name: string;
  enabled: boolean;
  command: string;
  argsText: string;
  timeout_seconds: number;
  require_approval: ExternalMcpApprovalMode;
  notes: string;
};

const PLAYWRIGHT_PRESET: DraftServer = {
  id: 'playwright',
  name: 'Playwright 浏览器',
  enabled: true,
  command: 'npx',
  argsText: '-y @playwright/mcp@latest --headless',
  timeout_seconds: 60,
  require_approval: 'writes_only',
  notes: '支持打开动态渲染网页、读取页面快照与受控浏览操作；点击/填表默认弹出审批确认。',
};

const EMPTY_CUSTOM: DraftServer = {
  id: '',
  name: '',
  enabled: true,
  command: '',
  argsText: '',
  timeout_seconds: 45,
  require_approval: 'writes_only',
  notes: '',
};

const APPROVAL_LABELS: Record<ExternalMcpApprovalMode, string> = {
  writes_only: '仅交互/写入操作审批（推荐）',
  always: '每次调用都审批',
  never: '免审批（仅限完全信任插件）',
};

function toDraft(server: ExternalMcpServer): DraftServer {
  return {
    id: server.id,
    name: server.name,
    enabled: server.enabled,
    command: server.command,
    argsText: server.args.join(' '),
    timeout_seconds: server.timeout_seconds,
    require_approval: server.require_approval,
    notes: server.notes,
  };
}

export function ExternalMcpSettings() {
  const [servers, setServers] = useState<ExternalMcpServer[]>([]);
  const [health, setHealth] = useState<Record<string, ExternalMcpHealth>>({});
  const [draft, setDraft] = useState<DraftServer | null>(null);
  const [busyId, setBusyId] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const load = async () => {
    const view = await request('plugin.mcp.list', {});
    setServers(view.servers);
    setHealth(view.health);
  };

  useEffect(() => {
    let alive = true;
    void request('plugin.mcp.list', {})
      .then(view => {
        if (!alive) return;
        setServers(view.servers);
        setHealth(view.health);
      })
      .catch(failure => { if (alive) setError(errorText(failure)); });
    return () => { alive = false; };
  }, []);

  const saveDraft = async () => {
    if (!draft) return;
    setBusyId('save');
    setError('');
    setNotice('');
    try {
      const args = draft.argsText.trim() ? draft.argsText.trim().split(/\s+/).filter(Boolean) : [];
      await request('plugin.mcp.save', {
        id: draft.id.trim().toLowerCase(),
        name: draft.name.trim(),
        enabled: draft.enabled,
        command: draft.command.trim(),
        args,
        timeout_seconds: Number(draft.timeout_seconds) || 45,
        require_approval: draft.require_approval,
        notes: draft.notes.trim(),
      });
      await load();
      setDraft(null);
      setNotice('外部 MCP 插件已保存；建议点一次「一键体检」确认连通。');
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusyId('');
    }
  };

  const toggleEnabled = async (server: ExternalMcpServer) => {
    setBusyId(server.id);
    setError('');
    setNotice('');
    try {
      await request('plugin.mcp.save', { ...server, enabled: !server.enabled });
      await load();
      setNotice(`已${server.enabled ? '停用' : '启用'}「${server.name}」。`);
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusyId('');
    }
  };

  const runDoctor = async (id: string) => {
    setBusyId(`doctor:${id}`);
    setError('');
    setNotice('');
    try {
      const result = await request('plugin.mcp.doctor', { id });
      setHealth(prev => ({ ...prev, [id]: result }));
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusyId('');
    }
  };

  const removeServer = async (server: ExternalMcpServer) => {
    setBusyId(`delete:${server.id}`);
    setError('');
    setNotice('');
    try {
      await request('plugin.mcp.delete', { id: server.id });
      await load();
      if (draft?.id === server.id) setDraft(null);
      setNotice(`已移除插件「${server.name}」。`);
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusyId('');
    }
  };

  const hasPlaywright = servers.some(item => item.id === 'playwright');

  return (
    <Card
      title="外部 MCP 插件中心（浏览器自动化与扩展工具）"
      description="按标准 stdio MCP 协议接入本机浏览器或自定义工具（例如 Playwright 浏览器、browser-use MCP 等）。子进程不传递 Lobuddy 密钥；交互或写操作默认走审批确认。"
      actions={
        <Actions>
          {!hasPlaywright && (
            <button
              type="button"
              className="secondary-btn"
              disabled={Boolean(busyId)}
              onClick={() => { setError(''); setNotice(''); setDraft({ ...PLAYWRIGHT_PRESET }); }}
            >
              + Playwright 浏览器
            </button>
          )}
          <button
            type="button"
            className="secondary-btn"
            disabled={Boolean(busyId)}
            onClick={() => { setError(''); setNotice(''); setDraft({ ...EMPTY_CUSTOM }); }}
          >
            + 自定义 MCP
          </button>
        </Actions>
      }
    >
      {error && <p className="error" role="alert">{error}</p>}
      {notice && <p className="notice-banner" role="status">{notice}</p>}

      {servers.length === 0 && !draft && (
        <p className="quiet">
          尚未添加外部 MCP 插件。点右上角「+ Playwright 浏览器」可一键配置无头浏览器抓取动态页面，或点「+ 自定义 MCP」接入你本机的任何 stdio MCP 工具。
        </p>
      )}

      {servers.length > 0 && (
        <div className="rows">
          {servers.map(server => {
            const h = health[server.id];
            const tone = h?.status === 'ready' ? 'success' : h?.status === 'unavailable' ? 'warning' : 'neutral';
            const label = h?.status === 'ready'
              ? `已就绪（${h.tools.length} 工具）`
              : h?.status === 'unavailable'
                ? '不可用'
                : server.enabled ? '已启用' : '未启用';
            return (
              <div className="row" key={server.id} style={{ flexDirection: 'column', alignItems: 'stretch', gap: '6px' }}>
                <div className="credential-line" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <span className="row-label">{server.name}</span>
                    <Chip tone={tone}>{label}</Chip>
                    <small className="quiet">ID: {server.id} · {APPROVAL_LABELS[server.require_approval]}</small>
                  </div>
                  <Actions>
                    <button type="button" className="secondary-btn" disabled={Boolean(busyId)} onClick={() => void toggleEnabled(server)}>
                      {server.enabled ? '停用' : '启用'}
                    </button>
                    <button type="button" className="secondary-btn" disabled={Boolean(busyId) || !server.enabled} onClick={() => void runDoctor(server.id)}>
                      {busyId === `doctor:${server.id}` ? '体检中…' : '一键体检'}
                    </button>
                    <button type="button" className="secondary-btn" disabled={Boolean(busyId)} onClick={() => setDraft(toDraft(server))}>
                      编辑
                    </button>
                    <button type="button" className="secondary-btn" disabled={Boolean(busyId)} onClick={() => void removeServer(server)}>
                      删除
                    </button>
                  </Actions>
                </div>
                <small className="quiet">
                  命令：<code>{[server.command, ...server.args].join(' ')}</code>
                </small>
                {server.notes && <small className="quiet">{server.notes}</small>}
                {h && (
                  <div className="media-lens-health" role="status">
                    <p>{h.message}</p>
                    {h.tools.length > 0 && (
                      <small>可用工具：{h.tools.slice(0, 12).map(t => t.name).join('、')}{h.tools.length > 12 ? ` 等 ${h.tools.length} 项` : ''}</small>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {draft && (
        <div className="detail-stack" style={{ marginTop: '12px', paddingTop: '12px', borderTop: '1px solid var(--border-subtle, rgba(255,255,255,0.08))' }}>
          <div className="rows">
            <Row label="插件 ID（英文标识）" hint="小写字母/数字/连字符，如 playwright 或 browser-use">
              <input
                type="text"
                aria-label="插件 ID"
                value={draft.id}
                placeholder="playwright"
                onChange={event => setDraft(prev => prev ? { ...prev, id: event.target.value } : prev)}
              />
            </Row>
            <Row label="显示名称">
              <input
                type="text"
                aria-label="插件显示名称"
                value={draft.name}
                placeholder="Playwright 浏览器"
                onChange={event => setDraft(prev => prev ? { ...prev, name: event.target.value } : prev)}
              />
            </Row>
            <Row label="启用此插件">
              <input
                type="checkbox"
                aria-label="启用此插件"
                checked={draft.enabled}
                onChange={event => setDraft(prev => prev ? { ...prev, enabled: event.target.checked } : prev)}
              />
            </Row>
            <Row label="启动命令" hint="可执行文件名或绝对路径（自动查找 ~/.local/bin 和 Homebrew）">
              <input
                type="text"
                aria-label="外部 MCP 启动命令"
                value={draft.command}
                placeholder="npx"
                onChange={event => setDraft(prev => prev ? { ...prev, command: event.target.value } : prev)}
              />
            </Row>
            <Row label="启动参数（空格分隔）">
              <input
                type="text"
                aria-label="外部 MCP 启动参数"
                value={draft.argsText}
                placeholder="-y @playwright/mcp@latest --headless"
                onChange={event => setDraft(prev => prev ? { ...prev, argsText: event.target.value } : prev)}
              />
            </Row>
            <Row label="审批安全策略">
              <select
                aria-label="审批安全策略"
                value={draft.require_approval}
                onChange={event => setDraft(prev => prev ? { ...prev, require_approval: event.target.value as ExternalMcpApprovalMode } : prev)}
              >
                <option value="writes_only">{APPROVAL_LABELS.writes_only}</option>
                <option value="always">{APPROVAL_LABELS.always}</option>
                <option value="never">{APPROVAL_LABELS.never}</option>
              </select>
            </Row>
            <Row label="调用超时（秒）">
              <input
                type="number"
                aria-label="外部 MCP 调用超时"
                min="5"
                max="120"
                value={draft.timeout_seconds}
                onChange={event => setDraft(prev => prev ? { ...prev, timeout_seconds: Number(event.target.value) || 45 } : prev)}
              />
            </Row>
            <Row label="用途说明（可选）">
              <input
                type="text"
                aria-label="外部 MCP 用途说明"
                value={draft.notes}
                placeholder="例如：抓取动态网页和招聘信息"
                onChange={event => setDraft(prev => prev ? { ...prev, notes: event.target.value } : prev)}
              />
            </Row>
          </div>
          <Actions>
            <button type="button" className="primary" disabled={Boolean(busyId)} onClick={() => void saveDraft()}>
              保存插件
            </button>
            <button type="button" className="secondary-btn" disabled={Boolean(busyId)} onClick={() => setDraft(null)}>
              取消
            </button>
          </Actions>
        </div>
      )}
    </Card>
  );
}
