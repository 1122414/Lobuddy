import { z } from 'zod';
import { MemoryItemSchema } from './models.js';
import { unicodeString } from './values.js';

const text = (max: number, min = 1) => unicodeString({ min, max });

export const WatchSourceKindSchema = z.enum(['rss_atom', 'web_search', 'github_releases', 'media_lens_profile']);
export type WatchSourceKind = z.infer<typeof WatchSourceKindSchema>;

export const WatchSourceSchema = z.strictObject({
  kind: WatchSourceKindSchema,
  target: text(512),
  label: text(80, 0).default(''),
}).refine(value => {
  if (value.kind === 'rss_atom') return /^https?:\/\//i.test(value.target);
  if (value.kind === 'github_releases') return /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(value.target);
  return value.target.trim().length > 0;
}, '关注来源地址格式无效');
export type WatchSource = z.infer<typeof WatchSourceSchema>;

export const WatchItemSchema = z.strictObject({
  id: text(128),
  title: text(80),
  domain: text(40, 0).default('通用'),
  keywords: z.array(text(40)).max(8).default([]),
  sources: z.array(WatchSourceSchema).min(1).max(6),
  enabled: z.boolean().default(true),
  created_at: z.number().finite(),
  updated_at: z.number().finite(),
});
export type WatchItem = z.infer<typeof WatchItemSchema>;

export const WatchSaveSchema = z.strictObject({
  id: text(128, 0).default(''),
  title: text(80),
  domain: text(40, 0).default('通用'),
  keywords: z.array(text(40)).max(8).default([]),
  sources: z.array(WatchSourceSchema).min(1).max(6),
  enabled: z.boolean().default(true),
});
export type WatchSave = z.infer<typeof WatchSaveSchema>;

export const WatchReferenceSchema = z.strictObject({
  watch_id: text(128),
});

export const WatchRefreshSchema = z.strictObject({
  watch_id: text(128, 0).default(''),
});

export const BriefingCardStatusSchema = z.enum(['unread', 'saved', 'dismissed']);
export type BriefingCardStatus = z.infer<typeof BriefingCardStatusSchema>;

export const BriefingCardSchema = z.strictObject({
  id: text(128),
  watch_id: text(128),
  watch_title: text(80, 0).default(''),
  source_kind: WatchSourceKindSchema,
  source_label: text(120, 0).default(''),
  title: text(200),
  summary: text(1800, 0).default(''),
  url: text(2048, 0).default(''),
  published_at: z.number().finite(),
  fetched_at: z.number().finite(),
  status: BriefingCardStatusSchema.default('unread'),
  relevance_score: z.number().finite().default(0),
});
export type BriefingCard = z.infer<typeof BriefingCardSchema>;

export const BriefingFeedListSchema = z.strictObject({
  watch_id: text(128, 0).default(''),
  status: z.enum(['all', 'unread', 'saved']).default('all'),
  limit: z.number().int().min(1).max(100).default(30),
});

export const BriefingFeedbackSchema = z.strictObject({
  card_id: text(128),
  action: z.enum(['open', 'save', 'dismiss', 'unread']),
});

export const FeedSourcePreferenceSchema = z.strictObject({
  key: text(160),
  label: text(120),
  score: z.number().min(-10).max(20).default(0),
  opens: z.number().int().nonnegative().default(0),
  saves: z.number().int().nonnegative().default(0),
  dismissals: z.number().int().nonnegative().default(0),
  consecutive_dismissals: z.number().int().nonnegative().default(0),
  muted_until: z.number().finite().nullable().default(null),
  updated_at: z.number().finite().default(0),
});
export type FeedSourcePreference = z.infer<typeof FeedSourcePreferenceSchema>;

export const BriefingPreferencesSchema = z.strictObject({
  daily_limit: z.number().int().min(1).max(100).default(15),
  sources: z.array(FeedSourcePreferenceSchema).max(100).default([]),
});
export type BriefingPreferences = z.infer<typeof BriefingPreferencesSchema>;

export const BriefingPreferencesConfigureSchema = z.strictObject({
  daily_limit: z.number().int().min(1).max(100),
});
export type BriefingPreferencesConfigure = z.infer<typeof BriefingPreferencesConfigureSchema>;

export const BriefingPreferencesResetSchema = z.strictObject({
  key: text(160, 0).default(''),
});

export const WatchRefreshResultSchema = z.strictObject({
  refreshed: z.number().int().nonnegative(),
  added: z.number().int().nonnegative(),
  skipped: z.number().int().nonnegative(),
  deduplicated: z.number().int().nonnegative().default(0),
  muted_skipped: z.number().int().nonnegative().default(0),
  errors: z.array(z.strictObject({ watch_id: text(128), source: text(200), reason: text(200) })).max(30),
});
export type WatchRefreshResult = z.infer<typeof WatchRefreshResultSchema>;

export const ActivityReviewRequestSchema = z.strictObject({
  window_days: z.number().int().min(1).max(30).default(7),
});
export type ActivityReviewRequest = z.infer<typeof ActivityReviewRequestSchema>;

export const ActivityReviewItemSchema = z.strictObject({
  kind: z.enum(['session', 'focus', 'delegation', 'care', 'memory', 'project']),
  title: text(160),
  detail: text(400, 0).default(''),
  at: z.number().finite().nullable().default(null),
});
export type ActivityReviewItem = z.infer<typeof ActivityReviewItemSchema>;

export const ActivityReviewSchema = z.strictObject({
  window_days: z.number().int().min(1).max(30),
  generated_at: z.number().finite(),
  headline: text(240),
  stats: z.strictObject({
    sessions: z.number().int().nonnegative(),
    user_messages: z.number().int().nonnegative(),
    focus_sessions: z.number().int().nonnegative(),
    focus_minutes: z.number().int().nonnegative(),
    completed_delegations: z.number().int().nonnegative(),
    pending_delegations: z.number().int().nonnegative(),
    active_care: z.number().int().nonnegative(),
    new_memories: z.number().int().nonnegative(),
  }),
  highlights: z.array(ActivityReviewItemSchema).max(20),
  open_loops: z.array(ActivityReviewItemSchema).max(20),
  recent_projects: z.array(z.strictObject({ id: text(128), name: text(120), goal: text(240, 0).default('') })).max(10),
  privacy_note: text(240),
});
export type ActivityReview = z.infer<typeof ActivityReviewSchema>;

export const MediaLensConfigSchema = z.strictObject({
  enabled: z.boolean().default(false),
  command: text(256, 0).default('media-lens-mcp'),
  args: z.array(text(256)).max(16).default([]),
  timeout_seconds: z.number().int().min(5).max(120).default(30),
});
export type MediaLensConfig = z.infer<typeof MediaLensConfigSchema>;

export const MediaLensHealthSchema = z.strictObject({
  enabled: z.boolean(),
  available: z.boolean(),
  status: z.enum(['disabled', 'ready', 'unavailable']),
  message: text(300),
  checked_at: z.number().finite(),
  tools: z.array(text(80)).max(30).default([]),
});
export type MediaLensHealth = z.infer<typeof MediaLensHealthSchema>;

export const WatchlistToolArgumentsSchema = z.strictObject({
  action: z.enum(['list', 'save', 'delete', 'refresh']),
  watch_id: text(128, 0).optional(),
  title: text(80).optional(),
  domain: text(40, 0).optional(),
  keywords: z.array(text(40)).max(8).optional(),
  sources: z.array(WatchSourceSchema).min(1).max(6).optional(),
  enabled: z.boolean().optional(),
});
export type WatchlistToolArguments = z.infer<typeof WatchlistToolArgumentsSchema>;

export const MediaInspectArgumentsSchema = z.strictObject({
  action: z.enum(['list_profile', 'analyze', 'get_moment', 'resolve', 'get_task', 'get_result', 'get_transcript']),
  target: text(512),
  limit: z.number().int().min(1).max(10).default(5),
  timestamp_seconds: z.number().min(0).max(86400).optional(),
});
export type MediaInspectArguments = z.infer<typeof MediaInspectArgumentsSchema>;

export const ExternalMcpApprovalModeSchema = z.enum(['writes_only', 'always', 'never']);
export type ExternalMcpApprovalMode = z.infer<typeof ExternalMcpApprovalModeSchema>;

export const ExternalMcpServerSchema = z.strictObject({
  id: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,47}$/, '插件 ID 需使用小写字母、数字、下划线或连字符'),
  name: text(80),
  enabled: z.boolean().default(false),
  command: text(256),
  args: z.array(text(256)).max(24).default([]),
  timeout_seconds: z.number().int().min(5).max(120).default(45),
  require_approval: ExternalMcpApprovalModeSchema.default('writes_only'),
  notes: text(200, 0).default(''),
});
export type ExternalMcpServer = z.infer<typeof ExternalMcpServerSchema>;

export const ExternalMcpToolInfoSchema = z.strictObject({
  name: text(120),
  description: text(240, 0).default(''),
});
export type ExternalMcpToolInfo = z.infer<typeof ExternalMcpToolInfoSchema>;

export const ExternalMcpHealthSchema = z.strictObject({
  id: text(64),
  enabled: z.boolean(),
  available: z.boolean(),
  status: z.enum(['disabled', 'ready', 'unavailable']),
  message: text(300),
  checked_at: z.number().finite(),
  tools: z.array(ExternalMcpToolInfoSchema).max(60).default([]),
});
export type ExternalMcpHealth = z.infer<typeof ExternalMcpHealthSchema>;

export const ExternalMcpListViewSchema = z.strictObject({
  servers: z.array(ExternalMcpServerSchema).max(20).default([]),
  health: z.record(z.string(), ExternalMcpHealthSchema).default({}),
});
export type ExternalMcpListView = z.infer<typeof ExternalMcpListViewSchema>;

export const ExternalMcpRefSchema = z.strictObject({
  id: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,47}$/),
});

export const McpCallToolArgumentsSchema = z.strictObject({
  action: z.enum(['list_servers', 'list_tools', 'call_tool']),
  server_id: text(64, 0).default(''),
  tool_name: text(120, 0).default(''),
  arguments: z.record(z.string(), z.unknown()).default({}),
});
export type McpCallToolArguments = z.infer<typeof McpCallToolArgumentsSchema>;

export const DelegationManageToolArgumentsSchema = z.strictObject({
  action: z.enum(['list', 'create', 'edit', 'pause', 'resume', 'cancel']),
  delegation_id: text(128, 0).optional(),
  goal: text(2000).optional(),
  kind: z.enum(['reminder', 'source-digest', 'organize-files']).optional(),
  local_time: text(32, 0).optional(),
  delay_minutes: z.number().int().min(1).max(43200).optional(),
  timezone: text(64).optional(),
  event: z.enum(['app_returned', 'focus_finished']).optional(),
  repeat_frequency: z.enum(['once', 'daily', 'weekly']).optional(),
  repeat_weekdays: z.array(z.number().int().min(0).max(6)).max(7).optional(),
  sources: z.array(text(512)).max(6).optional(),
  auto_confirm: z.boolean().default(false),
  reason: text(300, 0).default(''),
});
export type DelegationManageToolArguments = z.infer<typeof DelegationManageToolArgumentsSchema>;

export const KnowledgeArchiveRequestSchema = z.strictObject({
  card_id: text(128, 0).optional(),
  title: text(120),
  summary: text(1600),
  url: text(2048, 0).optional(),
  source_label: text(120, 0).optional(),
});
export type KnowledgeArchiveRequest = z.infer<typeof KnowledgeArchiveRequestSchema>;

export const KnowledgeArchiveResultSchema = z.strictObject({
  memory: MemoryItemSchema,
  archived_path: text(256),
  deduplicated: z.boolean(),
});
export type KnowledgeArchiveResult = z.infer<typeof KnowledgeArchiveResultSchema>;
