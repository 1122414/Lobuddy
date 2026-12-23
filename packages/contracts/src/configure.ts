import { z } from 'zod';
import { unicodeString } from './values.js';

const text = (max: number, min = 1) => unicodeString({ min, max });
const JsonValueSchema = z.json();

export const AtmosphereIdSchema = z.enum(['paper', 'golden', 'snow', 'mirror', 'afterglow', 'galaxy']);
export type AtmosphereId = z.infer<typeof AtmosphereIdSchema>;

export const UiThemePreferencesSchema = z.strictObject({
  atmosphere_id: AtmosphereIdSchema.default('paper'),
  intensity: z.number().min(0).max(1).default(0.8),
  bg_opacity: z.number().min(0).max(1).default(0.72),
});
export type UiThemePreferences = z.infer<typeof UiThemePreferencesSchema>;

export const UiThemePatchSchema = z.strictObject({
  atmosphere_id: AtmosphereIdSchema.optional(),
  intensity: z.number().min(0).max(1).optional(),
  bg_opacity: z.number().min(0).max(1).optional(),
});
export type UiThemePatch = z.infer<typeof UiThemePatchSchema>;

export const ConfigChangeDiffSchema = z.strictObject({
  field: text(80),
  label: text(120),
  before: JsonValueSchema,
  after: JsonValueSchema,
});
export type ConfigChangeDiff = z.infer<typeof ConfigChangeDiffSchema>;

export const ConfigChangeRecordSchema = z.strictObject({
  id: text(128),
  session_id: text(128, 0).default(''),
  turn_id: text(128, 0).default(''),
  tier: z.union([z.literal(1), z.literal(2)]),
  summary: text(300),
  reason: text(300, 0).default(''),
  changes: z.array(ConfigChangeDiffSchema).max(40),
  created_at: z.number().finite(),
  reverted_at: z.number().finite().nullable().default(null),
  revertible: z.boolean().default(true),
});
export type ConfigChangeRecord = z.infer<typeof ConfigChangeRecordSchema>;

export const ConfigChangesListSchema = z.strictObject({
  session_id: text(128, 0).default(''),
  limit: z.number().int().min(1).max(100).default(30),
});

export const ConfigRevertSchema = z.strictObject({
  change_id: text(128),
});

export const PricingTimeRuleDaysSchema = z.enum([
  'all',
  'workday',
  'weekend',
  'holiday',
  'weekend_or_holiday',
]);
export type PricingTimeRuleDays = z.infer<typeof PricingTimeRuleDaysSchema>;

const HHMM_RE = /^(?:[01]\d|2[0-3]):[0-5]\d$|^24:00$/;

export const PricingTimeRuleSchema = z.strictObject({
  label: text(60, 0).default('分时优惠'),
  days: PricingTimeRuleDaysSchema.default('all'),
  start_time: z.string().regex(HHMM_RE, '开始时间格式须为 HH:MM（如 00:30 或 18:00）').default('00:00'),
  end_time: z.string().regex(HHMM_RE, '结束时间格式须为 HH:MM（如 08:30 或 24:00）').default('24:00'),
  multiplier: z.number().finite().min(0).max(10).optional(),
  input_per_million_cny: z.number().finite().min(0).max(100_000).optional(),
  cache_read_per_million_cny: z.number().finite().min(0).max(100_000).optional(),
  output_per_million_cny: z.number().finite().min(0).max(100_000).optional(),
}).refine(
  rule => rule.multiplier !== undefined
    || rule.input_per_million_cny !== undefined
    || rule.cache_read_per_million_cny !== undefined
    || rule.output_per_million_cny !== undefined,
  '分时规则至少需要提供折扣倍率 multiplier 或自定义单价',
);
export type PricingTimeRule = z.infer<typeof PricingTimeRuleSchema>;

export const ModelPricingEntrySchema = z.strictObject({
  input_per_million_cny: z.number().finite().min(0).max(100_000),
  cache_read_per_million_cny: z.number().finite().min(0).max(100_000),
  output_per_million_cny: z.number().finite().min(0).max(100_000),
  source: z.enum(['builtin', 'user', 'assistant']).default('user'),
  note: text(120, 0).default(''),
  time_rules: z.array(PricingTimeRuleSchema).max(16).default([]),
});
export type ModelPricingEntry = z.infer<typeof ModelPricingEntrySchema>;

export const ModelPricingPatchSchema = z.strictObject({
  model: text(128, 0).optional(),
  input_per_million_cny: z.number().finite().min(0).max(100_000),
  cache_read_per_million_cny: z.number().finite().min(0).max(100_000),
  output_per_million_cny: z.number().finite().min(0).max(100_000),
  note: text(120, 0).default(''),
  time_rules: z.array(PricingTimeRuleSchema).max(16).optional(),
  reset: z.boolean().optional(),
});
export type ModelPricingPatch = z.infer<typeof ModelPricingPatchSchema>;

export const ModelPricingViewSchema = z.strictObject({
  active_model: text(128, 0),
  active_pricing: ModelPricingEntrySchema.nullable(),
  overrides: z.record(z.string(), ModelPricingEntrySchema),
  presets: z.array(z.strictObject({
    pattern: text(80),
    label: text(120),
    input_per_million_cny: z.number().finite().min(0),
    cache_read_per_million_cny: z.number().finite().min(0),
    output_per_million_cny: z.number().finite().min(0),
    time_rules: z.array(PricingTimeRuleSchema).max(16).default([]),
  })),
});
export type ModelPricingView = z.infer<typeof ModelPricingViewSchema>;

export const UsageTodaySchema = z.strictObject({
  day: text(20),
  model: text(128, 0),
  input_tokens: z.number().int().nonnegative(),
  uncached_input_tokens: z.number().int().nonnegative(),
  cached_tokens: z.number().int().nonnegative(),
  output_tokens: z.number().int().nonnegative(),
  total_tokens: z.number().int().nonnegative(),
  cache_hit_rate: z.number().min(0).max(1),
  calls: z.number().int().nonnegative(),
  cost_cny: z.number().finite().nonnegative().nullable(),
  offpeak_savings_cny: z.number().finite().nonnegative().default(0),
  active_rule_label: text(80, 0).default(''),
  active_multiplier: z.number().finite().min(0).max(10).nullable().default(null),
  pricing: ModelPricingEntrySchema.nullable(),
});
export type UsageToday = z.infer<typeof UsageTodaySchema>;

export const AiLockGroupSchema = z.enum([
  'identity',
  'appearance',
  'briefing',
  'pricing',
  'companionship',
  'focus',
  'model_and_tools',
  'self_evolution',
]);
export type AiLockGroup = z.infer<typeof AiLockGroupSchema>;

export const AiConfigLocksSchema = z.strictObject({
  locked_groups: z.array(AiLockGroupSchema).max(16).default([]),
  locked_fields: z.array(text(80)).max(64).default([]),
});
export type AiConfigLocks = z.infer<typeof AiConfigLocksSchema>;

export const SettingsReadArgumentsSchema = z.strictObject({
  scope: z.enum(['all', 'appearance', 'companionship', 'focus', 'care', 'discovery', 'settings', 'briefing', 'pricing', 'usage', 'locks']).default('all'),
});
export type SettingsReadArguments = z.infer<typeof SettingsReadArgumentsSchema>;

export const ConfigureChangesSchema = z.strictObject({
  // Tier 1: Low-risk instant live apply (broad system autonomy unless user-locked)
  atmosphere_id: AtmosphereIdSchema.optional(),
  theme_intensity: z.number().min(0).max(1).optional(),
  bg_opacity: z.number().min(0).max(1).optional(),
  pet_sprite: z.enum(['skadi-v2', 'skadi', 'custom']).optional(),
  pet_scale: z.number().min(0.5).max(2).optional(),
  pet_opacity: z.number().min(0.3).max(1).optional(),
  pet_always_on_top: z.boolean().optional(),
  pet_roam_enabled: z.boolean().optional(),
  pet_typing_companion_enabled: z.boolean().optional(),
  pet_click_feedback_enabled: z.boolean().optional(),
  pet_clock_enabled: z.boolean().optional(),
  pet_clock_show_seconds: z.boolean().optional(),
  pet_exp_bar_enabled: z.boolean().optional(),
  pet_idle_after_minutes: z.number().int().min(1).max(120).optional(),
  pet_sleepy_start_hour: z.number().int().min(0).max(23).optional(),
  pet_sleepy_end_hour: z.number().int().min(0).max(23).optional(),
  daily_greeting_enabled: z.boolean().optional(),
  chat_message_time_enabled: z.boolean().optional(),
  chat_time_divider_enabled: z.boolean().optional(),
  conversation_timeline_enabled: z.boolean().optional(),
  user_name: text(60, 0).optional(),
  pet_name: text(60).optional(),
  companionship_enabled: z.boolean().optional(),
  do_not_disturb: z.boolean().optional(),
  daily_limit: z.number().int().min(0).max(10).optional(),
  interval_minutes: z.number().int().min(1).max(1440).optional(),
  ignore_minutes: z.number().int().min(1).max(10080).optional(),
  care_enabled: z.boolean().optional(),
  care_start_hour: z.number().int().min(0).max(23).optional(),
  care_end_hour: z.number().int().min(1).max(24).optional(),
  focus_action: z.enum(['start', 'pause', 'resume', 'stop']).optional(),
  focus_minutes: z.number().int().min(1).max(240).optional(),
  focus_default_minutes: z.number().int().min(1).max(240).optional(),
  focus_break_minutes: z.number().int().min(1).max(60).optional(),
  discovery_enabled: z.boolean().optional(),
  discovery_interests: z.array(text(40)).max(6).optional(),
  discovery_repositories: z.array(text(120)).max(3).optional(),
  briefing_daily_limit: z.number().int().min(1).max(100).optional(),
  model_pricing: z.strictObject({
    model: text(128, 0).optional(),
    input_per_million_cny: z.number().finite().min(0).max(100_000),
    cache_read_per_million_cny: z.number().finite().min(0).max(100_000),
    output_per_million_cny: z.number().finite().min(0).max(100_000),
    note: text(120, 0).default(''),
    time_rules: z.array(PricingTimeRuleSchema).max(16).optional(),
  }).optional(),
  task_timeout: z.number().int().min(15).max(600).optional(),
  execution_max_tool_calls_per_task: z.number().int().min(5).max(100).optional(),
  execution_max_tool_result_chars: z.number().int().min(500).max(12000).optional(),
  skill_auto_candidate_enabled: z.boolean().optional(),
  memory_profile_inject_enabled: z.boolean().optional(),
  memory_gateway_min_confidence: z.number().min(0.5).max(1).optional(),
  // Tier 2: Medium-risk (requires explicit HITL approval)
  llm_model: text(128).optional(),
  llm_base_url: text(512).refine(value => /^https?:\/\//i.test(value), '模型服务地址必须使用 http 或 https').optional(),
  execution_local_tools_enabled: z.boolean().optional(),
  memory_session_search_enabled: z.boolean().optional(),
  memory_session_search_default_scope: z.enum(['current_session', 'all_sessions']).optional(),
  jev_mode: z.enum(['off', 'shadow', 'active']).optional(),
  learning_daily_calls: z.number().int().min(0).max(500).optional(),
  learning_daily_input_tokens: z.number().int().min(0).max(5_000_000).optional(),
  learning_daily_output_tokens: z.number().int().min(0).max(1_000_000).optional(),
});
export type ConfigureChanges = z.infer<typeof ConfigureChangesSchema>;

export const ConfigureArgumentsSchema = z.strictObject({
  changes: ConfigureChangesSchema,
  reason: text(300, 0).default(''),
});
export type ConfigureArguments = z.infer<typeof ConfigureArgumentsSchema>;
