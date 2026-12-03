import { useEffect, useState } from 'react';
import type { AppUpdateState } from '../../../shared/desktop-api';
import { Actions, Card, Chip, Disclosure, Row } from './ui';

function formatBytes(bytes?: number): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}

export function AboutSettings() {
  const [update, setUpdate] = useState<AppUpdateState | null>(null);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let alive = true;
    void window.lobuddy?.updateStatus()
      .then(value => { if (alive && value) setUpdate(value); })
      .catch(() => undefined);
    const stop = window.lobuddy?.onAppUpdate(value => {
      if (alive) setUpdate(value);
    });
    return () => { alive = false; stop?.(); };
  }, []);

  if (!update) return null;

  const busy = ['checking', 'downloading', 'verifying', 'installing'].includes(update.status);

  const check = async () => {
    setNotice('');
    try {
      const next = await window.lobuddy?.checkForUpdates();
      if (next) setUpdate(next);
    } catch {
      setNotice('无法触发更新检查，请稍后重试。');
    }
  };

  const download = async () => {
    setNotice('');
    try {
      const next = await window.lobuddy?.downloadUpdate();
      if (next) setUpdate(next);
    } catch {
      setNotice('下载更新未启动，请稍后重试。');
    }
  };

  const install = async () => {
    setNotice('');
    try {
      const res = await window.lobuddy?.installUpdate();
      if (res?.started) {
        setNotice('正在应用更新并重新启动 Lobuddy，请稍候…');
      } else if (res?.revealed) {
        setNotice('已在访达中打开下载好的安装包；将其拖入「应用程序」即可完成覆盖更新。');
      } else {
        setNotice('当前安装位置暂不支持自动替换，请手动从发布页替换 Lobuddy.app。');
      }
    } catch {
      setNotice('安装更新失败，原版本已完整保留。');
    }
  };

  const statusChip = (() => {
    switch (update.status) {
      case 'checking': return <Chip tone="accent">正在检查更新…</Chip>;
      case 'up-to-date': return <Chip tone="success">已是最新版本</Chip>;
      case 'available': return <Chip tone="warning">发现新版本 v{update.latestVersion}</Chip>;
      case 'downloading': return <Chip tone="accent">下载中 · {update.progress ?? 0}%</Chip>;
      case 'verifying': return <Chip tone="accent">正在校验安装包…</Chip>;
      case 'ready': return <Chip tone="success">v{update.latestVersion} 已就绪</Chip>;
      case 'installing': return <Chip tone="accent">正在安装并重启…</Chip>;
      case 'error': return <Chip tone="warning">检查或下载异常</Chip>;
      default: return <Chip tone="neutral">待检查</Chip>;
    }
  })();

  return (
    <Card
      title="关于 Lobuddy 与远程更新"
      description="直接从官方 GitHub Releases 检查、校验并原地替换升级，无需手动去网页下载。数据、记忆与钥匙串凭据在更新后完整保留。"
      actions={statusChip}
    >
      <div className="rows">
        <Row
          label="当前版本"
          hint={update.installPath ? `安装位置：${update.installPath}` : '当前为开发环境运行，支持检查和下载安装包'}
        >
          <span className="mono">v{update.currentVersion}</span>
        </Row>

        {update.latestVersion && (
          <Row
            label="远端最新版本"
            hint={
              update.publishedAt
                ? `发布于 ${new Date(update.publishedAt).toLocaleString('zh-CN')}${update.assetSize ? ` · ${formatBytes(update.assetSize)}` : ''}`
                : undefined
            }
          >
            <span className="mono">v{update.latestVersion}</span>
          </Row>
        )}
      </div>

      {update.status === 'downloading' && (
        <div style={{ marginTop: 10 }}>
          <div
            role="progressbar"
            aria-valuenow={update.progress ?? 0}
            aria-valuemin={0}
            aria-valuemax={100}
            style={{
              height: 8,
              borderRadius: 999,
              background: 'var(--bg-subtle)',
              overflow: 'hidden',
              border: '1px solid var(--line)',
            }}
          >
            <div
              style={{
                width: `${Math.max(2, update.progress ?? 0)}%`,
                height: '100%',
                background: 'var(--accent)',
                transition: 'width 0.18s ease',
              }}
            />
          </div>
          <small className="quiet" style={{ display: 'block', marginTop: 6 }}>
            正在下载 {update.assetName}：{formatBytes(update.downloadedBytes)}
            {update.assetSize ? ` / ${formatBytes(update.assetSize)}` : ''}（{update.progress ?? 0}%）
          </small>
        </div>
      )}

      {update.error && <p className="error" role="alert" style={{ marginTop: 10 }}>{update.error}</p>}
      {notice && <p className="notice-banner" role="status" style={{ marginTop: 10 }}>{notice}</p>}

      {update.releaseNotes && (
        <Disclosure summary={`查看 v${update.latestVersion || update.currentVersion} 更新说明`}>
          <pre style={{ whiteSpace: 'pre-wrap', fontSize: 12, lineHeight: 1.6, margin: 0 }}>{update.releaseNotes}</pre>
        </Disclosure>
      )}

      <Actions>
        <button type="button" className="secondary-btn" disabled={busy} onClick={() => void check()}>
          {update.status === 'checking' ? '检查中…' : '检查更新'}
        </button>
        {update.status === 'available' && (
          <button type="button" className="primary" disabled={busy} onClick={() => void download()}>
            下载 v{update.latestVersion}
          </button>
        )}
        {update.status === 'ready' && (
          <button type="button" className="primary" disabled={busy} onClick={() => void install()}>
            {update.canAutoInstall ? '立即安装并重启' : '在访达中打开安装包'}
          </button>
        )}
        {update.releaseUrl && (
          <button
            type="button"
            className="ghost-link"
            onClick={() => void window.lobuddy?.openExternal(update.releaseUrl!).catch(() => undefined)}
          >
            打开发布页
          </button>
        )}
      </Actions>
    </Card>
  );
}
