import {
  ModelPricingEntrySchema,
  ModelPricingPatchSchema,
  ModelPricingViewSchema,
  PricingTimeRuleSchema,
  type ModelPricingEntry,
  type ModelPricingPatch,
  type ModelPricingView,
  type PricingTimeRule,
} from '@lobuddy/contracts';
import type { Store } from '../storage/database.js';
import { Preferences } from '../storage/preferences.js';

const PRICING_OVERRIDES_KEY = 'model_pricing_overrides';

/** Statutory Chinese public holidays (2025-2026) for holiday/off-peak pricing rules. */
const CN_STATUTORY_HOLIDAYS = new Set<string>([
  // 2025
  '2025-01-01',
  '2025-01-28', '2025-01-29', '2025-01-30', '2025-01-31', '2025-02-01', '2025-02-02', '2025-02-03', '2025-02-04',
  '2025-04-04', '2025-04-05', '2025-04-06',
  '2025-05-01', '2025-05-02', '2025-05-03', '2025-05-04', '2025-05-05',
  '2025-05-31', '2025-06-01', '2025-06-02',
  '2025-10-01', '2025-10-02', '2025-10-03', '2025-10-04', '2025-10-05', '2025-10-06', '2025-10-07', '2025-10-08',
  // 2026
  '2026-01-01', '2026-01-02', '2026-01-03',
  '2026-02-15', '2026-02-16', '2026-02-17', '2026-02-18', '2026-02-19', '2026-02-20', '2026-02-21', '2026-02-22', '2026-02-23',
  '2026-04-04', '2026-04-05', '2026-04-06',
  '2026-05-01', '2026-05-02', '2026-05-03', '2026-05-04', '2026-05-05',
  '2026-06-19', '2026-06-20', '2026-06-21',
  '2026-09-25', '2026-09-26', '2026-09-27',
  '2026-10-01', '2026-10-02', '2026-10-03', '2026-10-04', '2026-10-05', '2026-10-06', '2026-10-07',
]);

export const DEEPSEEK_OFFPEAK_HALF_PRICE_RULES: readonly PricingTimeRule[] = [
  PricingTimeRuleSchema.parse({ label: '周末与节假日半价', days: 'weekend_or_holiday', start_time: '00:00', end_time: '24:00', multiplier: 0.5 }),
  PricingTimeRuleSchema.parse({ label: '工作日早间闲时半价', days: 'workday', start_time: '00:00', end_time: '09:00', multiplier: 0.5 }),
  PricingTimeRuleSchema.parse({ label: '工作日午休闲时半价', days: 'workday', start_time: '12:00', end_time: '14:00', multiplier: 0.5 }),
  PricingTimeRuleSchema.parse({ label: '工作日晚间闲时半价', days: 'workday', start_time: '18:00', end_time: '24:00', multiplier: 0.5 }),
];

export interface BuiltinModelPreset {
  pattern: string;
  label: string;
  input_per_million_cny: number;
  cache_read_per_million_cny: number;
  output_per_million_cny: number;
  time_rules?: readonly PricingTimeRule[];
}

export interface UsageCallEntry {
  input_tokens: number;
  uncached_input_tokens: number;
  cached_tokens: number;
  output_tokens: number;
  created_at: string;
}

/**
 * Built-in CNY per 1M tokens reference pricing (approximate public API list prices).
 * Users or Lobuddy can override any model's base rates and time-of-use rules at any time.
 */
export const BUILTIN_MODEL_PRICING: readonly BuiltinModelPreset[] = [
  { pattern: 'deepseek-v4.1-flash', label: 'DeepSeek V4.1 Flash（含闲时半价）', input_per_million_cny: 2.0, cache_read_per_million_cny: 0.04, output_per_million_cny: 8.0, time_rules: DEEPSEEK_OFFPEAK_HALF_PRICE_RULES },
  { pattern: 'deepseek-chat', label: 'DeepSeek Chat (V3)', input_per_million_cny: 2.0, cache_read_per_million_cny: 0.2, output_per_million_cny: 3.0 },
  { pattern: 'deepseek-reasoner', label: 'DeepSeek Reasoner (R1/V3.2)', input_per_million_cny: 2.0, cache_read_per_million_cny: 0.2, output_per_million_cny: 3.0 },
  { pattern: 'deepseek-v3', label: 'DeepSeek V3', input_per_million_cny: 2.0, cache_read_per_million_cny: 0.2, output_per_million_cny: 3.0 },
  { pattern: 'deepseek-r1', label: 'DeepSeek R1', input_per_million_cny: 4.0, cache_read_per_million_cny: 1.0, output_per_million_cny: 16.0 },
  { pattern: 'gpt-4.1-nano', label: 'OpenAI GPT-4.1 nano', input_per_million_cny: 0.72, cache_read_per_million_cny: 0.18, output_per_million_cny: 2.88 },
  { pattern: 'gpt-4.1-mini', label: 'OpenAI GPT-4.1 mini', input_per_million_cny: 2.88, cache_read_per_million_cny: 0.72, output_per_million_cny: 11.52 },
  { pattern: 'gpt-4.1', label: 'OpenAI GPT-4.1', input_per_million_cny: 14.4, cache_read_per_million_cny: 3.6, output_per_million_cny: 57.6 },
  { pattern: 'gpt-4o-mini', label: 'OpenAI GPT-4o mini', input_per_million_cny: 1.08, cache_read_per_million_cny: 0.54, output_per_million_cny: 4.32 },
  { pattern: 'gpt-4o', label: 'OpenAI GPT-4o', input_per_million_cny: 18.0, cache_read_per_million_cny: 9.0, output_per_million_cny: 72.0 },
  { pattern: 'gpt-5-mini', label: 'OpenAI GPT-5 mini', input_per_million_cny: 1.8, cache_read_per_million_cny: 0.18, output_per_million_cny: 14.4 },
  { pattern: 'gpt-5', label: 'OpenAI GPT-5', input_per_million_cny: 9.0, cache_read_per_million_cny: 0.9, output_per_million_cny: 72.0 },
  { pattern: 'claude-3-5-haiku', label: 'Claude 3.5 Haiku', input_per_million_cny: 5.76, cache_read_per_million_cny: 0.58, output_per_million_cny: 28.8 },
  { pattern: 'claude-haiku', label: 'Claude Haiku', input_per_million_cny: 7.2, cache_read_per_million_cny: 0.72, output_per_million_cny: 36.0 },
  { pattern: 'claude-sonnet', label: 'Claude Sonnet', input_per_million_cny: 21.6, cache_read_per_million_cny: 2.16, output_per_million_cny: 108.0 },
  { pattern: 'claude-3-7-sonnet', label: 'Claude 3.7 Sonnet', input_per_million_cny: 21.6, cache_read_per_million_cny: 2.16, output_per_million_cny: 108.0 },
  { pattern: 'claude-3-5-sonnet', label: 'Claude 3.5 Sonnet', input_per_million_cny: 21.6, cache_read_per_million_cny: 2.16, output_per_million_cny: 108.0 },
  { pattern: 'claude-opus', label: 'Claude Opus', input_per_million_cny: 108.0, cache_read_per_million_cny: 10.8, output_per_million_cny: 540.0 },
  { pattern: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash', input_per_million_cny: 2.16, cache_read_per_million_cny: 0.54, output_per_million_cny: 18.0 },
  { pattern: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro', input_per_million_cny: 9.0, cache_read_per_million_cny: 2.25, output_per_million_cny: 72.0 },
  { pattern: 'qwen-max', label: '通义千问 Qwen-Max', input_per_million_cny: 2.4, cache_read_per_million_cny: 0.48, output_per_million_cny: 9.6 },
  { pattern: 'qwen-plus', label: '通义千问 Qwen-Plus', input_per_million_cny: 0.8, cache_read_per_million_cny: 0.16, output_per_million_cny: 2.0 },
  { pattern: 'qwen-turbo', label: '通义千问 Qwen-Turbo', input_per_million_cny: 0.3, cache_read_per_million_cny: 0.06, output_per_million_cny: 0.6 },
  { pattern: 'qwen3', label: '通义千问 Qwen3', input_per_million_cny: 0.8, cache_read_per_million_cny: 0.16, output_per_million_cny: 2.4 },
  { pattern: 'glm-4', label: '智谱 GLM-4', input_per_million_cny: 1.0, cache_read_per_million_cny: 0.2, output_per_million_cny: 4.0 },
  { pattern: 'kimi', label: 'Moonshot Kimi', input_per_million_cny: 4.0, cache_read_per_million_cny: 1.0, output_per_million_cny: 16.0 },
  { pattern: 'moonshot', label: 'Moonshot Kimi', input_per_million_cny: 4.0, cache_read_per_million_cny: 1.0, output_per_million_cny: 16.0 },
  { pattern: 'doubao', label: '豆包 Doubao', input_per_million_cny: 0.8, cache_read_per_million_cny: 0.16, output_per_million_cny: 2.0 },
  { pattern: 'minimax', label: 'MiniMax', input_per_million_cny: 2.1, cache_read_per_million_cny: 0.21, output_per_million_cny: 8.4 },
];

export function normalizeModelKey(model: string): string {
  return model.trim().toLowerCase();
}

function parseMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}

/** Extract local YYYY-MM-DD, day-of-week (0=Sun..6=Sat), and minute-of-day from localTimestamp or Date. */
function parseLocalMoment(value: string | Date): { dayStr: string; dow: number; minuteOfDay: number } {
  if (value instanceof Date) {
    const dayStr = `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`;
    return { dayStr, dow: value.getDay(), minuteOfDay: value.getHours() * 60 + value.getMinutes() };
  }
  const trimmed = value.trim();
  // UTC ISO timestamps (ending in Z) must convert to local wall-clock time via Date.
  if (trimmed.endsWith('Z') || trimmed.endsWith('z')) {
    const parsed = new Date(trimmed);
    if (!Number.isNaN(parsed.getTime())) return parseLocalMoment(parsed);
  }
  // Format from localTimestamp(): YYYY-MM-DDTHH:mm:ss+08:00
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(trimmed);
  if (m) {
    const year = Number(m[1]);
    const month = Number(m[2]);
    const day = Number(m[3]);
    const hour = Number(m[4]);
    const minute = Number(m[5]);
    const dow = new Date(year, month - 1, day).getDay();
    return { dayStr: `${m[1]}-${m[2]}-${m[3]}`, dow, minuteOfDay: hour * 60 + minute };
  }
  const fallback = new Date(value);
  if (!Number.isNaN(fallback.getTime())) return parseLocalMoment(fallback);
  return parseLocalMoment(new Date());
}

export function isTimeRuleMatched(rule: PricingTimeRule, moment: string | Date): boolean {
  const { dayStr, dow, minuteOfDay } = parseLocalMoment(moment);
  const isWeekend = dow === 0 || dow === 6;
  const isHoliday = CN_STATUTORY_HOLIDAYS.has(dayStr);

  if (rule.days === 'weekend' && !isWeekend) return false;
  if (rule.days === 'holiday' && !isHoliday) return false;
  if (rule.days === 'weekend_or_holiday' && !(isWeekend || isHoliday)) return false;
  if (rule.days === 'workday' && (isWeekend || isHoliday)) return false;

  const start = parseMinutes(rule.start_time);
  const end = parseMinutes(rule.end_time);
  if (start === 0 && end >= 1440) return true;
  if (start < end) {
    return minuteOfDay >= start && minuteOfDay < end;
  }
  // Overnight wrap (e.g. 18:00 -> 09:00)
  return minuteOfDay >= start || minuteOfDay < end;
}

export interface EffectiveRates {
  input_per_million_cny: number;
  cache_read_per_million_cny: number;
  output_per_million_cny: number;
  matchedRule: PricingTimeRule | null;
  multiplier: number | null;
}

export function resolveEffectiveRates(pricing: ModelPricingEntry, moment: string | Date): EffectiveRates {
  for (const rule of pricing.time_rules ?? []) {
    if (!isTimeRuleMatched(rule, moment)) continue;
    const mult = rule.multiplier ?? 1;
    const input = rule.input_per_million_cny !== undefined
      ? rule.input_per_million_cny
      : pricing.input_per_million_cny * mult;
    const cacheRead = rule.cache_read_per_million_cny !== undefined
      ? rule.cache_read_per_million_cny
      : pricing.cache_read_per_million_cny * mult;
    const output = rule.output_per_million_cny !== undefined
      ? rule.output_per_million_cny
      : pricing.output_per_million_cny * mult;
    const effectiveMult = rule.multiplier !== undefined
      ? rule.multiplier
      : (pricing.input_per_million_cny > 0 ? Number((input / pricing.input_per_million_cny).toFixed(3)) : null);
    return {
      input_per_million_cny: input,
      cache_read_per_million_cny: cacheRead,
      output_per_million_cny: output,
      matchedRule: rule,
      multiplier: effectiveMult,
    };
  }
  return {
    input_per_million_cny: pricing.input_per_million_cny,
    cache_read_per_million_cny: pricing.cache_read_per_million_cny,
    output_per_million_cny: pricing.output_per_million_cny,
    matchedRule: null,
    multiplier: null,
  };
}

export function matchBuiltinPricing(model: string): ModelPricingEntry | null {
  const key = normalizeModelKey(model);
  if (!key) return null;
  const tail = key.includes('/') ? key.slice(key.lastIndexOf('/') + 1) : key;
  for (const preset of BUILTIN_MODEL_PRICING) {
    if (key === preset.pattern || tail === preset.pattern || key.includes(preset.pattern) || tail.includes(preset.pattern)) {
      return ModelPricingEntrySchema.parse({
        input_per_million_cny: preset.input_per_million_cny,
        cache_read_per_million_cny: preset.cache_read_per_million_cny,
        output_per_million_cny: preset.output_per_million_cny,
        source: 'builtin',
        note: preset.label,
        time_rules: preset.time_rules ? [...preset.time_rules] : [],
      });
    }
  }
  return null;
}

export function calculateCostCny(
  usage: { uncached_input_tokens: number; cached_tokens: number; output_tokens: number },
  pricing: ModelPricingEntry | null,
  moment?: string | Date,
): number | null {
  if (!pricing) return null;
  const rates = moment ? resolveEffectiveRates(pricing, moment) : {
    input_per_million_cny: pricing.input_per_million_cny,
    cache_read_per_million_cny: pricing.cache_read_per_million_cny,
    output_per_million_cny: pricing.output_per_million_cny,
  };
  const raw =
    (usage.uncached_input_tokens * rates.input_per_million_cny
      + usage.cached_tokens * rates.cache_read_per_million_cny
      + usage.output_tokens * rates.output_per_million_cny) / 1_000_000;
  return Number(Math.max(0, raw).toFixed(6));
}

export function calculateTodayUsageCost(
  entries: readonly UsageCallEntry[],
  pricing: ModelPricingEntry | null,
  nowDate = new Date(),
): {
  cost_cny: number | null;
  offpeak_savings_cny: number;
  active_rule_label: string;
  active_multiplier: number | null;
} {
  if (!pricing) {
    return { cost_cny: null, offpeak_savings_cny: 0, active_rule_label: '', active_multiplier: null };
  }
  const active = resolveEffectiveRates(pricing, nowDate);
  let totalActual = 0;
  let totalBase = 0;
  for (const entry of entries) {
    const base =
      (entry.uncached_input_tokens * pricing.input_per_million_cny
        + entry.cached_tokens * pricing.cache_read_per_million_cny
        + entry.output_tokens * pricing.output_per_million_cny) / 1_000_000;
    const rates = resolveEffectiveRates(pricing, entry.created_at);
    const actual =
      (entry.uncached_input_tokens * rates.input_per_million_cny
        + entry.cached_tokens * rates.cache_read_per_million_cny
        + entry.output_tokens * rates.output_per_million_cny) / 1_000_000;
    totalBase += Math.max(0, base);
    totalActual += Math.max(0, actual);
  }
  return {
    cost_cny: Number(totalActual.toFixed(6)),
    offpeak_savings_cny: Number(Math.max(0, totalBase - totalActual).toFixed(6)),
    active_rule_label: active.matchedRule?.label ?? '',
    active_multiplier: active.multiplier,
  };
}

export class PricingService {
  private readonly prefs: Preferences;

  constructor(store: Store) {
    this.prefs = new Preferences(store);
  }

  overrides(): Record<string, ModelPricingEntry> {
    const raw = this.prefs.json(PRICING_OVERRIDES_KEY);
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    const out: Record<string, ModelPricingEntry> = {};
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
      const key = normalizeModelKey(k);
      if (!key) continue;
      const parsed = ModelPricingEntrySchema.safeParse(v);
      if (parsed.success) out[key] = parsed.data;
    }
    return out;
  }

  private saveOverrides(overrides: Record<string, ModelPricingEntry>): void {
    this.prefs.set(PRICING_OVERRIDES_KEY, JSON.stringify(overrides));
  }

  resolve(model: string): ModelPricingEntry | null {
    const key = normalizeModelKey(model);
    const overrides = this.overrides();
    if (key && overrides[key]) return overrides[key]!;
    if (key) {
      const tail = key.includes('/') ? key.slice(key.lastIndexOf('/') + 1) : key;
      if (overrides[tail]) return overrides[tail]!;
    }
    if (overrides['*']) return overrides['*']!;
    return matchBuiltinPricing(model);
  }

  set(
    activeModel: string,
    rawPatch: ModelPricingPatch,
    source: 'user' | 'assistant' = 'user',
  ): { targetModel: string; previous: ModelPricingEntry | null; next: ModelPricingEntry | null; view: ModelPricingView } {
    const patch = ModelPricingPatchSchema.parse(rawPatch);
    const targetModel = normalizeModelKey(patch.model || activeModel);
    if (!targetModel) throw Error('未指定需要定价的模型名称');

    const overrides = this.overrides();
    const previous = overrides[targetModel] ?? this.resolve(targetModel);

    if (patch.reset) {
      delete overrides[targetModel];
      this.saveOverrides(overrides);
      const next = this.resolve(targetModel);
      return { targetModel, previous, next, view: this.view(activeModel) };
    }

    const entry = ModelPricingEntrySchema.parse({
      input_per_million_cny: patch.input_per_million_cny,
      cache_read_per_million_cny: patch.cache_read_per_million_cny,
      output_per_million_cny: patch.output_per_million_cny,
      source,
      note: patch.note || (source === 'assistant' ? 'Lobuddy 填写' : '用户自定义'),
      time_rules: patch.time_rules !== undefined ? patch.time_rules : (previous?.time_rules ?? []),
    });
    overrides[targetModel] = entry;
    this.saveOverrides(overrides);
    return { targetModel, previous, next: entry, view: this.view(activeModel) };
  }

  restoreOverride(modelKey: string, previousOverride: ModelPricingEntry | null): void {
    const key = normalizeModelKey(modelKey);
    if (!key) return;
    const overrides = this.overrides();
    if (previousOverride) overrides[key] = ModelPricingEntrySchema.parse(previousOverride);
    else delete overrides[key];
    this.saveOverrides(overrides);
  }

  view(activeModel: string): ModelPricingView {
    return ModelPricingViewSchema.parse({
      active_model: activeModel,
      active_pricing: this.resolve(activeModel),
      overrides: this.overrides(),
      presets: BUILTIN_MODEL_PRICING.map(p => ({
        pattern: p.pattern,
        label: p.label,
        input_per_million_cny: p.input_per_million_cny,
        cache_read_per_million_cny: p.cache_read_per_million_cny,
        output_per_million_cny: p.output_per_million_cny,
        time_rules: p.time_rules ? [...p.time_rules] : [],
      })),
    });
  }
}
