import { z } from 'zod';
import { unicodeString } from './values.js';

const text = (max: number, min = 1) => unicodeString({ min, max });
const JsonValueSchema = z.json();

export const AtmosphereIdSchema = z.enum(['golden', 'snow', 'mirror', 'afterglow', 'galaxy']);
export type AtmosphereId = z.infer<typeof AtmosphereIdSchema>;

export const UiThemePreferencesSchema = z.strictObject({
  atmosphere_id: AtmosphereIdSchema.default('galaxy'),
  intensity: z.number().min(0).max(1).default(0.8),
});
export type UiThemePreferences = z.infer<typeof UiThemePreferencesSchema>;

export const UiThemePatchSchema = z.strictObject({
  atmosphere_id: AtmosphereIdSchema.optional(),
  intensity: z.number().min(0).max(1).optional(),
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

export const SettingsReadArgumentsSchema = z.strictObject({
  scope: z.enum(['all', 'appearance', 'companionship', 'focus', 'care', 'discovery', 'settings']).default('all'),
});
export type SettingsReadArguments = z.infer<typeof SettingsReadArgumentsSchema>;

export const ConfigureChangesSchema = z.strictObject({
  // Tier 1: Low-risk instant live apply
  atmosphere_id: AtmosphereIdSchema.optional(),
  theme_intensity: z.number().min(0).max(1).optional(),
  pet_sprite: z.enum(['skadi-v2', 'skadi', 'custom']).optional(),
  pet_scale: z.number().min(0.5).max(2).optional(),
  pet_opacity: z.number().min(0.3).max(1).optional(),
  pet_always_on_top: z.boolean().optional(),
  pet_roam_enabled: z.boolean().optional(),
  pet_typing_companion_enabled: z.boolean().optional(),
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
