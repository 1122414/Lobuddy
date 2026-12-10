import { z } from 'zod';
import { unicodeString } from './values.js';
import { ConfigureArgumentsSchema, SettingsReadArgumentsSchema } from './configure.js';
import { ActivityReviewRequestSchema, DelegationManageToolArgumentsSchema, KnowledgeArchiveRequestSchema, McpCallToolArgumentsSchema, MediaInspectArgumentsSchema, WatchlistToolArgumentsSchema } from './butler.js';
import { SelfEvolveToolArgumentsSchema } from './evolve.js';
const text = (max: number, min = 1) => unicodeString({ min, max });
export const FileArgumentsSchema = z.strictObject({ path: text(4096), content: text(100000, 0).nullable().default(null) });
export const SearchArgumentsSchema = z.strictObject({ query: text(200), scope: z.enum(['current_session','all_sessions']).default('current_session') });
export const OrganizeArgumentsSchema = z.strictObject({ source: text(4096), output: text(4096), preview_id: text(128, 0).default('') });
export const DigestArgumentsSchema = z.strictObject({ sources: z.array(text(4096)).min(1).max(6), reuse_local_sources: z.boolean().default(false) });
export const MemoryArgumentsSchema = z.strictObject({ memory_type: z.enum(['user_profile','project_memory','episodic_memory','procedural_memory']),
  title: text(100, 0), content: text(2000), confidence: z.number().min(0).max(1) });
export const ComputerUseArgumentsSchema = z.strictObject({
  action: z.enum(['observe', 'focus_app', 'open_url', 'click', 'double_click', 'right_click', 'move', 'drag', 'scroll', 'type', 'hotkey', 'wait']),
  target: z.enum(['screen', 'front_window']).optional(),
  app_name: text(120).optional(),
  url: text(2048).optional(),
  element_id: z.number().int().min(1).max(120).optional(),
  x: z.number().finite().min(0).max(10000).optional(),
  y: z.number().finite().min(0).max(10000).optional(),
  to_x: z.number().finite().min(0).max(10000).optional(),
  to_y: z.number().finite().min(0).max(10000).optional(),
  delta_x: z.number().finite().min(-2000).max(2000).optional(),
  delta_y: z.number().finite().min(-2000).max(2000).optional(),
  text: text(2000).optional(),
  keys: z.array(text(24)).min(1).max(5).optional(),
  wait_ms: z.number().int().min(100).max(5000).optional(),
  reason: text(120, 0).default(''),
});
const request = <N extends string, S extends z.ZodType>(name: N, args: S) => z.strictObject({ callId: text(128), name: z.literal(name), arguments: args });
export const ToolRequestSchema = z.discriminatedUnion('name', [
  request('lobuddy_read_file', FileArgumentsSchema), request('lobuddy_write_file', FileArgumentsSchema),
  request('lobuddy_local_open', FileArgumentsSchema), request('lobuddy_local_resolve', SearchArgumentsSchema),
  request('lobuddy_session_search', SearchArgumentsSchema), request('lobuddy_memory_propose', MemoryArgumentsSchema),
  request('lobuddy_knowledge_archive', KnowledgeArchiveRequestSchema),
  request('lobuddy_skill_read', z.strictObject({ skill_id: text(128) })),
  request('lobuddy_exec', z.strictObject({ command: text(4000) })), request('lobuddy_web_fetch', z.strictObject({ url: text(4096) })),
  request('lobuddy_web_search', SearchArgumentsSchema), request('lobuddy_organize', OrganizeArgumentsSchema), request('lobuddy_digest', DigestArgumentsSchema),
  request('lobuddy_settings_read', SettingsReadArgumentsSchema), request('lobuddy_configure', ConfigureArgumentsSchema),
  request('lobuddy_watchlist_manage', WatchlistToolArgumentsSchema), request('lobuddy_activity_review', ActivityReviewRequestSchema),
  request('lobuddy_media_inspect', MediaInspectArgumentsSchema), request('lobuddy_delegation_manage', DelegationManageToolArgumentsSchema),
  request('lobuddy_mcp_call', McpCallToolArgumentsSchema),
  request('lobuddy_computer_use', ComputerUseArgumentsSchema),
  request('lobuddy_self_evolve', SelfEvolveToolArgumentsSchema),
]);
export type ToolRequest = z.infer<typeof ToolRequestSchema>;
export type OrganizeArguments = z.infer<typeof OrganizeArgumentsSchema>;
export type DigestArguments = z.infer<typeof DigestArgumentsSchema>;
export type ComputerUseArguments = z.infer<typeof ComputerUseArgumentsSchema>;
