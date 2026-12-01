import { useEffect, useState } from 'react';
import type { MediaLensConfig, MediaLensHealth } from '../../../shared/desktop-protocol';
import { errorText, request } from '../api';
import { Actions, Card, Chip, Row } from './ui';

export function MediaLensSettings() {
  const [config, setConfig] = useState<MediaLensConfig>({
    enabled: false,
    command: 'media-lens-mcp',
    args: [],
    timeout_seconds: 30,
  });
  const [argsText, setArgsText] = useState('');
  const [health, setHealth] = useState<MediaLensHealth | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    void request('plugin.media_lens.get', {})
      .then(view => {
        if (!alive) return;
        setConfig(view.config);
        setArgsText(view.config.args.join(' '));
        setHealth(view.health);
      })
      .catch(failure => { if (alive) setError(errorText(failure)); });
    return () => { alive = false; };
  }, []);

  const save = async () => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const args = argsText.trim() ? argsText.trim().split(/\s+/).filter(Boolean) : [];
      const saved = await request('plugin.media_lens.configure', { ...config, args });
      setConfig(saved);
      setArgsText(saved.args.join(' '));
      setNotice('外部视频插件配置已保存。');
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  };

  const runDoctor = async () => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await request('plugin.media_lens.doctor', {});
      setHealth(result);
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  };

  const chipTone = health?.status === 'ready' ? 'success' : health?.status === 'unavailable' ? 'warning' : 'neutral';
  const chipLabel = health?.status === 'ready' ? '已就绪' : health?.status === 'unavailable' ? '不可用（已降级）' : config.enabled ? '待体检' : '未开启';

  return (
    <Card
      title="外部视频插件（agent-media-lens MCP）"
      description="可选对接本机 agent-media-lens（media-lens-mcp）用于追踪并理解 B 站 / 抖音视频；未安装或未开启时自动优雅降级，不打进核心安装包。"
      actions={<Chip tone={chipTone}>{chipLabel}</Chip>}
    >
      {error && <p className="error" role="alert">{error}</p>}
      {notice && <p className="notice-banner" role="status">{notice}</p>}
      <div className="rows">
        <Row label="启用外部视频插件" hint="仅在本地已部署 media-lens-mcp 时开启。">
          <input
            type="checkbox"
            aria-label="启用外部视频插件"
            checked={config.enabled}
            onChange={event => setConfig(prev => ({ ...prev, enabled: event.target.checked }))}
          />
        </Row>
        <Row label="MCP 启动命令">
          <input
            type="text"
            aria-label="MCP 启动命令"
            value={config.command}
            placeholder="media-lens-mcp"
            onChange={event => setConfig(prev => ({ ...prev, command: event.target.value }))}
          />
        </Row>
        <Row label="启动参数（空格分隔）">
          <input
            type="text"
            aria-label="启动参数"
            value={argsText}
            placeholder="例如：--stdio"
            onChange={event => setArgsText(event.target.value)}
          />
        </Row>
        <Row label="调用超时（秒）">
          <input
            type="number"
            aria-label="调用超时"
            min="5"
            max="120"
            value={config.timeout_seconds}
            onChange={event => setConfig(prev => ({ ...prev, timeout_seconds: Number(event.target.value) || 30 }))}
          />
        </Row>
      </div>
      <Actions>
        <button type="button" className="primary" disabled={busy} onClick={() => void save()}>保存插件配置</button>
        <button type="button" className="secondary-btn" disabled={busy} onClick={() => void runDoctor()}>一键体检</button>
      </Actions>
      {health && (
        <div className="media-lens-health" role="status">
          <p>{health.message}</p>
          {health.tools.length > 0 && (
            <small>检测到工具：{health.tools.join('、')}</small>
          )}
        </div>
      )}
    </Card>
  );
}
