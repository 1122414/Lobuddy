import { useEffect, useState } from 'react';
import type { AiConfigLocks, AiLockGroup, ModelPricingView, UsageToday } from '../../../shared/desktop-protocol';
import { errorText, request } from '../api';
import { Actions, Card, Chip, Row } from './ui';

const LOCK_GROUPS: Array<{ id: AiLockGroup; label: string; desc: string }> = [
  { id: 'identity', label: '称呼与伙伴名', desc: '禁止助手修改用户称呼和伙伴名字' },
  { id: 'appearance', label: '主题与桌宠外观', desc: '禁止助手修改光影主题、桌宠缩放/透明度/闲逛与聊天界面显示' },
  { id: 'briefing', label: '简报上限与关注列表', desc: '禁止助手修改每日简报上限、兴趣发现或增删关注项' },
  { id: 'pricing', label: '模型人民币单价', desc: '禁止助手自动填写或改动模型价格表' },
  { id: 'companionship', label: '主动陪伴与关心时段', desc: '禁止助手修改免打扰、主动频率与关心时段' },
  { id: 'focus', label: '专注计时设置', desc: '禁止助手启停专注或修改专注/休息时长' },
  { id: 'model_and_tools', label: '模型地址、工具与后台预算', desc: '禁止助手修改模型名称/地址、工具次数上限、记忆策略与后台学习额度' },
];

function formatTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(n);
}

function formatCny(cost: number | null): string {
  if (cost === null) return '未定价';
  if (cost === 0) return '¥0.00';
  if (cost < 0.01) return `¥${cost.toFixed(4)}`;
  if (cost < 10) return `¥${cost.toFixed(2)}`;
  return `¥${cost.toFixed(1)}`;
}

export function PricingAndLocksSettings() {
  const [usage, setUsage] = useState<UsageToday | null>(null);
  const [pricing, setPricing] = useState<ModelPricingView | null>(null);
  const [locks, setLocks] = useState<AiConfigLocks>({ locked_groups: [], locked_fields: [] });
  const [dailyBriefingLimit, setDailyBriefingLimit] = useState<number>(15);

  const [inputPrice, setInputPrice] = useState('');
  const [cachePrice, setCachePrice] = useState('');
  const [outputPrice, setOutputPrice] = useState('');
  const [priceNote, setPriceNote] = useState('');

  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const loadAll = async () => {
    const [u, p, l, bp] = await Promise.all([
      request('usage.today', {}),
      request('config.pricing.get', {}),
      request('config.locks.get', {}),
      request('briefing.preferences.get', {}),
    ]);
    setUsage(u);
    setPricing(p);
    setLocks(l);
    setDailyBriefingLimit(bp.daily_limit);
    const active = p.active_pricing;
    setInputPrice(active ? String(active.input_per_million_cny) : '');
    setCachePrice(active ? String(active.cache_read_per_million_cny) : '');
    setOutputPrice(active ? String(active.output_per_million_cny) : '');
    setPriceNote(active?.note ?? '');
  };

  useEffect(() => {
    let alive = true;
    void loadAll().catch(err => { if (alive) setError(errorText(err)); });
    const stop = window.lobuddy?.subscribe(event => {
      if (event.kind === 'config.changed' || event.kind === 'turn.completed' || event.kind === 'progress.changed') {
        void loadAll().catch(() => undefined);
      }
    });
    return () => { alive = false; stop?.(); };
  }, []);

  const savePricing = async (reset = false) => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const inp = reset ? 0 : Number(inputPrice);
      const cache = reset ? 0 : Number(cachePrice || '0');
      const out = reset ? 0 : Number(outputPrice);
      if (!reset && (!Number.isFinite(inp) || inp < 0 || !Number.isFinite(cache) || cache < 0 || !Number.isFinite(out) || out < 0)) {
        throw Error('请填写大于或等于 0 的人民币单价数字');
      }
      await request('config.pricing.set', {
        model: pricing?.active_model || undefined,
        input_per_million_cny: inp,
        cache_read_per_million_cny: cache,
        output_per_million_cny: out,
        note: priceNote.trim(),
        ...(reset ? { reset: true } : {}),
      });
      await loadAll();
      setNotice(reset ? '已恢复该模型的内置参考价格。' : '模型价格已保存，今日人民币折算已实时更新。');
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const saveBriefingLimit = async (nextLimit: number) => {
    const safe = Math.max(1, Math.min(100, Math.round(nextLimit)));
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const saved = await request('briefing.preferences.configure', { daily_limit: safe });
      setDailyBriefingLimit(saved.daily_limit);
      setNotice(`每日简报上限已更新为 ${saved.daily_limit} 条。`);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const toggleLock = async (group: AiLockGroup) => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const has = locks.locked_groups.includes(group);
      const nextGroups = has
        ? locks.locked_groups.filter(item => item !== group)
        : [...locks.locked_groups, group];
      const saved = await request('config.locks.set', {
        locked_groups: nextGroups,
        locked_fields: locks.locked_fields,
      });
      setLocks(saved);
      setNotice(has ? '已解除该项保护锁，Lobuddy 现在可按需调整。' : '已锁定该项配置，Lobuddy 将无法修改。');
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const hitPct = usage && usage.input_tokens > 0 ? `${Math.round(usage.cache_hit_rate * 100)}%` : '0%';
  const activeModel = pricing?.active_model || usage?.model || '未配置模型';
  const hasCustomOverride = Boolean(pricing?.overrides[activeModel.trim().toLowerCase()]);

  return (
    <>
      {error && <p className="error" role="alert">{error}</p>}
      {notice && <p className="notice-banner" role="status">{notice}</p>}

      <Card
        title="今日 Token 消耗与模型人民币定价"
        description="按当前模型单价实时折算人民币，并展示 Prompt 缓存命中情况。你可以手动指定价格，也可以直接在对话中让 Lobuddy 帮你查价并自动填入。"
      >
        {usage && (
          <div className="usage-summary-grid">
            <div className="usage-stat-box">
              <span className="usage-stat-label">今日折合</span>
              <strong className="usage-stat-value accent">{formatCny(usage.cost_cny)}</strong>
              <small>{activeModel}</small>
            </div>
            <div className="usage-stat-box">
              <span className="usage-stat-label">今日总 Token</span>
              <strong className="usage-stat-value">{formatTokens(usage.total_tokens)}</strong>
              <small>{usage.calls} 次模型调用</small>
            </div>
            <div className="usage-stat-box">
              <span className="usage-stat-label">缓存命中</span>
              <strong className="usage-stat-value">{hitPct}</strong>
              <small>命中 {formatTokens(usage.cached_tokens)} / 未命中 {formatTokens(usage.uncached_input_tokens)}</small>
            </div>
            <div className="usage-stat-box">
              <span className="usage-stat-label">输出 Token</span>
              <strong className="usage-stat-value">{formatTokens(usage.output_tokens)}</strong>
              <small>{usage.pricing ? (usage.pricing.source === 'assistant' ? '来源：Lobuddy 填写' : usage.pricing.source === 'user' ? '来源：用户自定义' : `内置参考 · ${usage.pricing.note || activeModel}`) : '暂未配置单价'}</small>
            </div>
          </div>
        )}

        <div className="rows" style={{ marginTop: 12 }}>
          <Row label="未命中输入单价（元 / 百万 Token）">
            <input
              type="number"
              min={0}
              step="0.01"
              aria-label="未命中输入单价"
              value={inputPrice}
              placeholder="例如 2.0"
              onChange={e => setInputPrice(e.target.value)}
            />
          </Row>
          <Row label="缓存命中单价（元 / 百万 Token）">
            <input
              type="number"
              min={0}
              step="0.01"
              aria-label="缓存命中单价"
              value={cachePrice}
              placeholder="例如 0.2"
              onChange={e => setCachePrice(e.target.value)}
            />
          </Row>
          <Row label="输出单价（元 / 百万 Token）">
            <input
              type="number"
              min={0}
              step="0.01"
              aria-label="输出单价"
              value={outputPrice}
              placeholder="例如 3.0"
              onChange={e => setOutputPrice(e.target.value)}
            />
          </Row>
          <Row label="价格备注（可选）">
            <input
              type="text"
              maxLength={120}
              aria-label="价格备注"
              value={priceNote}
              placeholder="例如：DeepSeek 官方价 / 中转站折扣价"
              onChange={e => setPriceNote(e.target.value)}
            />
          </Row>
        </div>

        <Actions>
          <button type="button" className="primary" disabled={busy || !activeModel} onClick={() => void savePricing(false)}>
            保存模型单价
          </button>
          {hasCustomOverride && (
            <button type="button" className="secondary-btn" disabled={busy} onClick={() => void savePricing(true)}>
              恢复内置参考价
            </button>
          )}
        </Actions>
      </Card>

      <Card
        title="每日关注简报数量上限"
        description="限制每天抓取并展示的关注速报条数，避免信息流刷屏；跨关注主题会均衡轮询挑选最新高分动态。"
      >
        <Row label="每日最多简报条数（1–100）">
          <div className="briefing-limit-controls">
            {[5, 10, 15, 20, 30].map(preset => (
              <button
                key={preset}
                type="button"
                className={dailyBriefingLimit === preset ? 'primary small' : 'secondary-btn small'}
                disabled={busy}
                onClick={() => void saveBriefingLimit(preset)}
              >
                {preset} 条
              </button>
            ))}
            <input
              type="number"
              min={1}
              max={100}
              aria-label="自定义每日简报上限"
              value={dailyBriefingLimit}
              onChange={e => setDailyBriefingLimit(Number(e.target.value) || 1)}
              onBlur={() => void saveBriefingLimit(dailyBriefingLimit)}
              style={{ width: 72 }}
            />
          </div>
        </Row>
      </Card>

      <Card
        title="Lobuddy 系统掌控与保护锁"
        description="默认允许 Lobuddy 自主读取和调整常规系统配置（主题、桌宠、简报上限、模型价格、陪伴与专注等，所有修改均记录日志并支持一键撤销）。勾选下方保护锁即可禁止 Lobuddy 修改对应区域；API 密钥、钥匙串与安全权限始终受底层保护。"
      >
        <div className="rows">
          {LOCK_GROUPS.map(group => {
            const locked = locks.locked_groups.includes(group.id);
            return (
              <div key={group.id} className="row lock-group-row">
                <div className="lock-group-info">
                  <div className="lock-group-head">
                    <span className="row-label">{group.label}</span>
                    <Chip tone={locked ? 'warning' : 'success'}>{locked ? '已锁定 · 禁止 AI 修改' : '允许 AI 自主调整'}</Chip>
                  </div>
                  <small className="quiet">{group.desc}</small>
                </div>
                <input
                  type="checkbox"
                  aria-label={`锁定 ${group.label}`}
                  checked={locked}
                  disabled={busy}
                  onChange={() => void toggleLock(group.id)}
                />
              </div>
            );
          })}
        </div>
      </Card>
    </>
  );
}
