import { useEffect, useState } from 'react';
import type { SelfEvolutionProposal, SelfEvolutionView } from '../../../shared/desktop-protocol';
import { errorText, request } from '../api';
import { Actions, Card, Chip, Disclosure, Row } from './ui';

const STATUS_META: Record<SelfEvolutionProposal['status'], { label: string; tone: 'neutral' | 'success' | 'warning' | 'danger' }> = {
  draft: { label: '草稿修改中', tone: 'neutral' },
  testing: { label: '正在运行全量检查…', tone: 'warning' },
  ready_for_approval: { label: '已通过验证 · 待你审阅批准', tone: 'success' },
  failed: { label: '验证未通过', tone: 'danger' },
  applied: { label: '已合并并重编', tone: 'success' },
  rolled_back: { label: '已回滚', tone: 'warning' },
  rejected: { label: '已放弃清理', tone: 'neutral' },
};

function formatTime(epochSec: number): string {
  try {
    return new Date(epochSec * 1000).toLocaleString('zh-CN', {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export function SelfEvolutionSettings() {
  const [view, setView] = useState<SelfEvolutionView | null>(null);
  const [repoPath, setRepoPath] = useState('');
  const [maxFiles, setMaxFiles] = useState(8);
  const [maxDiffLines, setMaxDiffLines] = useState(500);
  const [busy, setBusy] = useState(false);
  const [busyProposalId, setBusyProposalId] = useState('');
  const [restartReady, setRestartReady] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const load = async () => {
    const data = await request('evolve.get', {});
    setView(data);
    setRepoPath(data.config.repo_path);
    setMaxFiles(data.config.max_changed_files);
    setMaxDiffLines(data.config.max_diff_lines);
    if (data.pending_health_proposal_id) setRestartReady(true);
  };

  useEffect(() => {
    let alive = true;
    void load().catch(err => { if (alive) setError(errorText(err)); });
    const stop = window.lobuddy?.subscribe(event => {
      if (event.kind === 'config.changed') {
        void load().catch(() => undefined);
      }
    });
    return () => { alive = false; stop?.(); };
  }, []);

  const saveConfig = async (enabledOverride?: boolean) => {
    setError('');
    setNotice('');
    const nextEnabled = enabledOverride !== undefined ? enabledOverride : Boolean(view?.config.enabled);
    if (nextEnabled && !repoPath.trim()) {
      setError('请先在下方填写本地 Lobuddy 源码仓库路径（例如 /Users/.../Lobuddy），再开启 L3 受治理自演进模式。');
      return;
    }
    setBusy(true);
    try {
      const updated = await request('evolve.configure', {
        enabled: nextEnabled,
        repo_path: repoPath.trim(),
        max_changed_files: Math.max(1, Math.min(30, Math.round(maxFiles || 8))),
        max_diff_lines: Math.max(50, Math.min(3000, Math.round(maxDiffLines || 500))),
      });
      setView(updated);
      if (nextEnabled && !updated.config.enabled) {
        setError(`无法启用自演进模式：${updated.repo_reason || '本地源码仓库路径无效'}`);
      } else {
        setNotice(updated.config.enabled
          ? 'L3 受治理自演进已开启。Lobuddy 只能在隔离 git worktree 修改非内核代码，并通过全量测试后等待你手动批准。'
          : 'L3 自演进设置已保存（当前为关闭状态）。');
      }
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const applyProposal = async (proposal: SelfEvolutionProposal) => {
    setBusyProposalId(proposal.id);
    setError('');
    setNotice('');
    try {
      const res = await request('evolve.apply', { proposal_id: proposal.id });
      await load();
      setRestartReady(res.restart_required);
      setNotice(`已合并提案「${proposal.title}」并完成重编（${res.applied_head.slice(0, 7)}），启动健康看门狗已布防。点击「立即重启生效」即可运行新版本；若启动失败将自动回滚。`);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusyProposalId('');
    }
  };

  const rollbackProposal = async (proposal: SelfEvolutionProposal) => {
    setBusyProposalId(proposal.id);
    setError('');
    setNotice('');
    try {
      const res = await request('evolve.rollback', { proposal_id: proposal.id });
      await load();
      setRestartReady(res.restart_required);
      setNotice(`已回滚至稳定版本 ${res.restored_head.slice(0, 7)} 并重编完成，请点击「立即重启生效」。`);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusyProposalId('');
    }
  };

  const discardProposal = async (proposal: SelfEvolutionProposal) => {
    setBusyProposalId(proposal.id);
    setError('');
    setNotice('');
    try {
      const updated = await request('evolve.discard', { proposal_id: proposal.id });
      setView(updated);
      setNotice(`已放弃提案「${proposal.title}」并清理隔离工作区。`);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusyProposalId('');
    }
  };

  if (!view) return null;

  return (
    <Card
      title="L3 受治理自演进（源码级进化）"
      description="允许 Lobuddy 在独立 Git Worktree 分支中提出并修改自身源码、运行全量契约与测试门禁（npm run check），最后由你亲自审阅 Diff 并决定是否合并重编。安全内核永久不可改，重启自带 15 秒健康看门狗与崩溃自动回滚。"
    >
      {error && <p className="error" role="alert">{error}</p>}
      {notice && <p className="notice-banner" role="status">{notice}</p>}

      <div className="rows">
        <Row label="开启 L3 受治理自演进模式">
          <div className="evolve-inline-toggle">
            <input
              type="checkbox"
              aria-label="开启 L3 受治理自演进模式"
              checked={view.config.enabled}
              disabled={busy}
              onChange={e => void saveConfig(e.target.checked)}
            />
            <Chip tone={view.config.enabled ? 'success' : 'neutral'}>
              {view.config.enabled ? '已启用（仅限隔离分支）' : '默认关闭'}
            </Chip>
          </div>
        </Row>

        <Row label="本地 Lobuddy 源码仓库路径">
          <div className="evolve-repo-field">
            <input
              type="text"
              aria-label="本地 Lobuddy 源码仓库路径"
              value={repoPath}
              placeholder="/Users/.../Lobuddy"
              onChange={e => setRepoPath(e.target.value)}
            />
            <Chip tone={view.repo_valid ? 'success' : 'warning'}>
              {view.repo_valid ? `有效仓库 · ${view.current_head ? view.current_head.slice(0, 7) : 'Git'}` : '未就绪'}
            </Chip>
          </div>
        </Row>
        {!view.repo_valid && view.repo_reason && (
          <p className="quiet" style={{ marginTop: -4 }}>{view.repo_reason}</p>
        )}

        <Row label="单次提案上限（文件数 / Diff 行数）">
          <div className="evolve-limits-row">
            <input
              type="number"
              min={1}
              max={30}
              aria-label="单次最多修改文件数"
              value={maxFiles}
              onChange={e => setMaxFiles(Number(e.target.value) || 8)}
              style={{ width: 76 }}
            />
            <span className="quiet">个文件 /</span>
            <input
              type="number"
              min={50}
              max={3000}
              step={50}
              aria-label="单次最多 Diff 行数"
              value={maxDiffLines}
              onChange={e => setMaxDiffLines(Number(e.target.value) || 500)}
              style={{ width: 92 }}
            />
            <span className="quiet">行 Diff</span>
          </div>
        </Row>
      </div>

      <Actions>
        <button type="button" className="secondary-btn" disabled={busy} onClick={() => void saveConfig()}>
          保存自演进配置
        </button>
        {restartReady && (
          <button type="button" className="primary" onClick={() => void window.lobuddy?.restart()}>
            立即重启以应用自演进版本
          </button>
        )}
      </Actions>

      <Disclosure className="evolve-kernel-box" summary={`不可变内核清单（${view.immutable_kernel.length} 条硬编码红线，AI 永不可改）`}>
        <ul className="evolve-kernel-list">
          {view.immutable_kernel.map(item => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </Disclosure>

      <div className="evolve-proposals-section">
        <div className="evolve-proposals-head">
          <h4>演进提案列表（{view.proposals.length}）</h4>
          <button type="button" className="secondary-btn small" disabled={busy} onClick={() => void load()}>
            刷新
          </button>
        </div>

        {view.proposals.length === 0 ? (
          <p className="quiet">暂无源码演进提案。开启上方开关后，可以直接在对话里提出功能改造需求，让 Lobuddy 先在隔离分支里写代码并跑通全量测试。</p>
        ) : (
          <div className="evolve-proposal-list">
            {view.proposals.map(proposal => {
              const meta = STATUS_META[proposal.status];
              const isBusy = busyProposalId === proposal.id;
              return (
                <div key={proposal.id} className="evolve-proposal-card">
                  <div className="evolve-proposal-top">
                    <div className="evolve-proposal-title">
                      <strong>{proposal.title}</strong>
                      <Chip tone={meta.tone}>{meta.label}</Chip>
                    </div>
                    <small className="quiet">
                      分支 `{proposal.branch}` · {proposal.changed_files.length} 个文件 · {proposal.diff_lines} 行 · {formatTime(proposal.updated_at)}
                    </small>
                  </div>

                  {proposal.rationale && <p className="evolve-proposal-rationale">{proposal.rationale}</p>}
                  {proposal.error && <p className="error">{proposal.error}</p>}

                  {proposal.changed_files.length > 0 && (
                    <div className="evolve-file-chips">
                      {proposal.changed_files.map(file => (
                        <code key={file} className="evolve-file-chip">{file}</code>
                      ))}
                    </div>
                  )}

                  {proposal.diff_preview && (
                    <Disclosure summary={`审阅完整代码 Diff（${proposal.diff_lines} 行）`}>
                      <pre className="evolve-code-block">{proposal.diff_preview}</pre>
                    </Disclosure>
                  )}

                  {proposal.check_summary && (
                    <Disclosure summary={proposal.check_passed ? '查看验证输出（npm run check 已通过）' : '查看验证失败日志'}>
                      <pre className="evolve-code-block">{proposal.check_summary}</pre>
                    </Disclosure>
                  )}

                  <Actions>
                    {proposal.status === 'ready_for_approval' && (
                      <button
                        type="button"
                        className="primary"
                        disabled={Boolean(busyProposalId)}
                        onClick={() => void applyProposal(proposal)}
                      >
                        {isBusy ? '正在合并并重编…' : '批准合并并重编'}
                      </button>
                    )}
                    {proposal.status === 'applied' && (
                      <>
                        <button
                          type="button"
                          className="primary"
                          onClick={() => void window.lobuddy?.restart()}
                        >
                          立即重启生效
                        </button>
                        <button
                          type="button"
                          className="secondary-btn"
                          disabled={Boolean(busyProposalId)}
                          onClick={() => void rollbackProposal(proposal)}
                        >
                          {isBusy ? '正在回滚并重编…' : '一键回滚上一版'}
                        </button>
                      </>
                    )}
                    {['draft', 'ready_for_approval', 'failed'].includes(proposal.status) && (
                      <button
                        type="button"
                        className="secondary-btn"
                        disabled={Boolean(busyProposalId)}
                        onClick={() => void discardProposal(proposal)}
                      >
                        放弃并清理分支
                      </button>
                    )}
                  </Actions>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </Card>
  );
}
