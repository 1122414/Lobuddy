import { useState } from 'react';
import type { ConfigChangeRecord, JsonValue } from '../../../shared/desktop-protocol';
import { errorText, request } from '../api';
import { Icon } from './Icon';

function formatValue(value: JsonValue): string {
  if (typeof value === 'boolean') return value ? '开启' : '关闭';
  if (Array.isArray(value)) return value.length ? value.map(item => String(item)).join('、') : '空';
  if (value === null || value === '') return '未设置';
  return String(value);
}

export function ConfigReceiptCard({
  record,
  onReverted,
}: {
  record: ConfigChangeRecord;
  onReverted: (updated: ConfigChangeRecord) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const reverted = record.reverted_at !== null || !record.revertible;

  const revert = async () => {
    setBusy(true);
    setError('');
    try {
      const result = await request('config.revert', { change_id: record.id });
      onReverted(result.record);
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  };

  return (
    <aside
      className={reverted ? 'config-receipt-card reverted' : 'config-receipt-card'}
      aria-label={`配置变更回执：${record.summary}`}
    >
      <div className="config-receipt-head">
        <div className="config-receipt-title">
          <Icon name="settings" size={14} />
          <strong>{reverted ? '已撤销配置变更' : '已通过对话更新设置'}</strong>
          <span className={`config-receipt-badge tier-${record.tier}`}>
            {reverted ? '已撤销' : record.tier === 2 ? '已审批' : '即时生效'}
          </span>
        </div>
        {!reverted && (
          <button
            type="button"
            className="config-receipt-undo"
            disabled={busy}
            onClick={() => void revert()}
          >
            {busy ? '撤销中…' : '一键撤销'}
          </button>
        )}
      </div>

      {record.changes.length > 0 ? (
        <ul className="config-receipt-diffs">
          {record.changes.map(diff => (
            <li key={`${record.id}-${diff.field}`} className="config-receipt-diff">
              <span className="config-receipt-label">{diff.label}</span>
              <span className="config-receipt-arrow">
                <del>{formatValue(diff.before)}</del>
                <span aria-hidden="true">→</span>
                <strong>{formatValue(diff.after)}</strong>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="config-receipt-summary">{record.summary}</p>
      )}

      {error && <small className="config-receipt-error" role="alert">{error}</small>}
    </aside>
  );
}
