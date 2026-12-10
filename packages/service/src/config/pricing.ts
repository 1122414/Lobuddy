import {
  ModelPricingEntrySchema,
  ModelPricingPatchSchema,
  ModelPricingViewSchema,
  type ModelPricingEntry,
  type ModelPricingPatch,
  type ModelPricingView,
} from '@lobuddy/contracts';
import type { Store } from '../storage/database.js';
import { Preferences } from '../storage/preferences.js';

const PRICING_OVERRIDES_KEY = 'model_pricing_overrides';

export interface BuiltinModelPreset {
  pattern: string;
  label: string;
  input_per_million_cny: number;
  cache_read_per_million_cny: number;
  output_per_million_cny: number;
}

/**
 * Built-in CNY per 1M tokens reference pricing (approximate public API list prices).
 * Users or Lobuddy can override any model's pricing at any time.
 */
export const BUILTIN_MODEL_PRICING: readonly BuiltinModelPreset[] = [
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
      });
    }
  }
  return null;
}

export function calculateCostCny(
  usage: { uncached_input_tokens: number; cached_tokens: number; output_tokens: number },
  pricing: ModelPricingEntry | null,
): number | null {
  if (!pricing) return null;
  const raw =
    (usage.uncached_input_tokens * pricing.input_per_million_cny
      + usage.cached_tokens * pricing.cache_read_per_million_cny
      + usage.output_tokens * pricing.output_per_million_cny) / 1_000_000;
  return Number(Math.max(0, raw).toFixed(6));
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
      presets: BUILTIN_MODEL_PRICING.map(p => ({ ...p })),
    });
  }
}
