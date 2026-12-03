import { useEffect, useState } from 'react';
import type { ComputerUseApprovalMode, ComputerUseConfig, ComputerUseSnapshot, ComputerUseVisionMode } from '../../../shared/desktop-api';
import { Actions, Card, Chip, Disclosure, Row } from './ui';

export function ComputerUseSettings() {
  const [snapshot, setSnapshot] = useState<ComputerUseSnapshot | null>(null);
  const [newBlockedApp, setNewBlockedApp] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const refresh = async () => {
    const api = window.lobuddy;
    if (!api?.computerUseStatus) return;
    try {
      const next = await api.computerUseStatus();
      setSnapshot(next);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : '无法读取桌面操作状态');
    }
  };

  useEffect(() => {
    void refresh();
    const stop = window.lobuddy?.onComputerUseState?.(live => {
      setSnapshot(prev => (prev ? { ...prev, live } : prev));
    });
    const onFocus = () => { void refresh(); };
    window.addEventListener('focus', onFocus);
    return () => {
      stop?.();
      window.removeEventListener('focus', onFocus);
    };
  }, []);

  const update = async (patch: Partial<ComputerUseConfig>, message?: string) => {
    if (!window.lobuddy?.computerUseConfigure) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const updated = await window.lobuddy.computerUseConfigure(patch);
      setSnapshot(updated);
      if (message) setNotice(message);
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存桌面操作设置失败');
    } finally {
      setBusy(false);
    }
  };

  const addBlockedApp = () => {
    const name = newBlockedApp.trim();
    if (!name || !snapshot) return;
    if (snapshot.config.blockedApps.includes(name)) {
      setNewBlockedApp('');
      return;
    }
    setNewBlockedApp('');
    void update({ blockedApps: [...snapshot.config.blockedApps, name] }, `已将「${name}」加入禁止接管列表。`);
  };

  const removeBlockedApp = (name: string) => {
    if (!snapshot) return;
    void update(
      { blockedApps: snapshot.config.blockedApps.filter(item => item !== name) },
      `已从禁止接管列表移除「${name}」。`,
    );
  };

  if (!snapshot) return null;

  const { config, permissions, live, hardBlockedApps } = snapshot;

  return (
    <Card
      title="桌面操作（Computer Use）"
      description="独立虚拟小宠物光标操作 macOS 桌面（不抢占实体鼠标，支持原生 AXPress/AXValue 无扰动交互、截图视觉 + 无障碍树 + Apple Vision 离线 OCR），按 Esc 或点顶部「停止」随时中止。"
    >
      {error && <p className="error" role="alert">{error}</p>}
      {notice && <p className="status-banner" role="status">{notice}</p>}

      {live.active && (
        <div className="status-banner" role="status" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
          <span>
            正在接管桌面{live.appName ? `（${live.appName}）` : ''}：{live.reason || live.action || '执行中'}
          </span>
          <button
            type="button"
            className="secondary-btn"
            onClick={() => { void window.lobuddy?.computerUseStop?.(); }}
          >
            立即停止接管
          </button>
        </div>
      )}

      <div className="rows">
        <Row label="启用桌面操作能力">
          <input
            aria-label="启用桌面操作能力"
            type="checkbox"
            checked={config.enabled}
            disabled={busy}
            onChange={e => {
              void update(
                { enabled: e.target.checked },
                e.target.checked ? '已开启桌面操作能力（Computer Use）。' : '已暂停桌面操作能力。',
              );
            }}
          />
        </Row>

        <div className="row credential-row">
          <div className="credential-line">
            <span className="row-label">macOS 屏幕录制权限（视觉截屏）</span>
            <Chip tone={permissions.screenRecording ? 'success' : 'warning'}>
              {permissions.screenRecording ? '已授权' : '未授权'}
            </Chip>
            {!permissions.screenRecording && (
              <button
                type="button"
                className="secondary-btn"
                onClick={() => { void window.lobuddy?.computerUseOpenPermission?.('screen'); }}
              >
                去系统设置开启
              </button>
            )}
          </div>
        </div>

        <div className="row credential-row">
          <div className="credential-line">
            <span className="row-label">macOS 辅助功能权限（无障碍树 + 键鼠控制）</span>
            <Chip tone={permissions.accessibility ? 'success' : 'warning'}>
              {permissions.accessibility ? '已授权' : '未授权'}
            </Chip>
            {!permissions.accessibility && (
              <button
                type="button"
                className="secondary-btn"
                onClick={() => { void window.lobuddy?.computerUseOpenPermission?.('accessibility'); }}
              >
                去系统设置开启
              </button>
            )}
            <button
              type="button"
              className="ghost small"
              onClick={() => { void refresh(); }}
            >
              重新检测
            </button>
          </div>
        </div>

        <Row label="审批与控制模式">
          <select
            aria-label="审批与控制模式"
            value={config.approvalMode}
            disabled={busy}
            onChange={e => {
              const mode = e.target.value as ComputerUseApprovalMode;
              void update(
                { approvalMode: mode },
                mode === 'task'
                  ? '已切换为 Codex 流畅模式（任务级确认 + 高危二次拦截 + 随时急停）。'
                  : '已切换为保守每步确认模式。',
              );
            }}
          >
            <option value="task">Codex 流畅模式（任务级放行 + 高危拦截 + 随时急停）</option>
            <option value="step">保守模式（每次键鼠动作弹窗确认）</option>
          </select>
        </Row>

        <Row label="屏幕感知引擎">
          <select
            aria-label="屏幕感知引擎"
            value={config.visionMode}
            disabled={busy}
            onChange={e => {
              const mode = e.target.value as ComputerUseVisionMode;
              void update({ visionMode: mode }, '已更新屏幕感知模式。');
            }}
          >
            <option value="auto">自动混合（截图视觉 + 无障碍元素树，纯文本模型自动兼容）</option>
            <option value="vision">始终附带缩放截图 + 无障碍树</option>
            <option value="ax_only">仅无障碍树结构（不截屏、极速省流量）</option>
          </select>
        </Row>

        <Row label="单轮最多桌面操作步数">
          <input
            aria-label="单轮最多桌面操作步数"
            type="number"
            min={5}
            max={45}
            value={config.maxActionsPerTurn}
            disabled={busy}
            onChange={e => {
              const num = Number(e.target.value);
              if (Number.isFinite(num) && num >= 5 && num <= 45) {
                void update({ maxActionsPerTurn: num });
              }
            }}
          />
        </Row>

        <div className="row">
          <span className="row-label">自定义禁止接管应用</span>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, width: '100%' }}>
            <div style={{ display: 'flex', gap: 8 }}>
              <input
                type="text"
                placeholder="输入应用名，如 微信 / 企业微信 / Mail"
                value={newBlockedApp}
                onChange={e => setNewBlockedApp(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addBlockedApp();
                  }
                }}
              />
              <button type="button" className="secondary-btn" disabled={busy || !newBlockedApp.trim()} onClick={addBlockedApp}>
                添加
              </button>
            </div>
            {config.blockedApps.length > 0 && (
              <Actions>
                {config.blockedApps.map(name => (
                  <button
                    key={name}
                    type="button"
                    className="ghost small"
                    title="点击移除"
                    onClick={() => removeBlockedApp(name)}
                  >
                    {name} ×
                  </button>
                ))}
              </Actions>
            )}
          </div>
        </div>
      </div>

      <Disclosure summary="查看内置不可绕过的安全保护边界">
        <p className="quiet" style={{ marginTop: 6 }}>
          以下应用、密码输入框（<code>AXSecureTextField</code>）及银行/支付/登录页面受系统硬拦截保护，无论如何对话都不会被读取或点击：
        </p>
        <p className="quiet">{hardBlockedApps.join(' · ')}</p>
      </Disclosure>
    </Card>
  );
}
