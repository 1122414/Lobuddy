import { TaskResultsSchema } from './desktop-task.js';
import { z } from 'zod';
import { CompanionNoticeSchema } from './models.js';
import { unicodeString } from './values.js';
export const CompanionPolicyStateSchema = z.object({
  day: z.string().default(''), used: z.number().int().safe().default(0), last_shown: z.number().default(0),
  last_topic_id: z.string().default(''), cooldown_until: z.number().default(0), pending: z.string().default(''),
  pending_at: z.number().default(0), pending_expires: z.number().default(0), notice: CompanionNoticeSchema.nullable().default(null),
});
export const TopicChoiceSchema = z.object({ topic_id: z.string(), memory_id: z.string(), revision: z.string(), text: z.string() });
export type TopicChoice = z.infer<typeof TopicChoiceSchema>;
export const CompanionAcceptSchema = z.strictObject({ notice_id: unicodeString({ min: 1, max: 128 }),
  session_id: unicodeString({ max: 128 }).default('') });
export const CompanionHandoffSchema = z.strictObject({
  notice_id: z.string().min(1), session_id: z.string().min(1), message_id: z.string().min(1),
  source_id: z.string(), revision: z.string(), project_id: z.string(),
  status: z.enum(['active','revoking','revoked']), accepted_at: z.number().finite(),
});
export type CompanionHandoff = z.infer<typeof CompanionHandoffSchema>;
export const InvitationDraftSchema = z.strictObject({ source_id: z.string(), quote: unicodeString({ min: 1, max: 60 }),
  opening: z.enum(['你之前说', '我还记得你说', '想到你之前说的']),
  closing: z.enum(['想接着聊时，我在。', '不用急着决定。', '先陪你待一会儿。', '我们可以慢慢来。']),
});
export const InvitationBodySchema = InvitationDraftSchema.omit({ source_id: true, quote: true }).extend({
  start: z.number().int().safe().min(0), length: z.number().int().safe().min(1).max(60),
});
export const CompanionChatterRequestSchema = z.strictObject({
  kind: z.enum(['app_peek', 'stroll', 'idle_musing', 'typing_milestone', 'rest_reminder']),
  app_name: unicodeString({ max: 60, min: 0 }).optional(),
  typing_count: z.number().int().nonnegative().max(1_000_000).optional(),
  continuous_minutes: z.number().int().nonnegative().max(1440).optional(),
  recent_lines: z.array(unicodeString({ max: 120 })).max(5).default([]),
});
export type CompanionChatterRequest = z.infer<typeof CompanionChatterRequestSchema>;
export const CompanionChatterResponseSchema = z.strictObject({
  text: unicodeString({ min: 1, max: 120 }),
  source: z.enum(['ai', 'local']),
});
export type CompanionChatterResponse = z.infer<typeof CompanionChatterResponseSchema>;

// Only the counters needed for local inference cross this boundary. Strip window/tab
// titles, key counts and any fields added to the desktop journal in the future.
const seconds = z.number().int().nonnegative().max(90_000);
export const JournalEvidenceSchema = z.object({
  taskResults:TaskResultsSchema.optional(),
  day: z.iso.date(),
  activeSeconds: seconds,
  hourlySeconds: z.array(seconds.max(7200)).length(24),
  apps: z.array(z.object({ name: z.string().max(256), category: z.string().max(32), seconds })).max(512),
  websites: z.array(z.object({ host: z.string().max(255), seconds })).max(4096),
});
export type JournalEvidence = z.infer<typeof JournalEvidenceSchema>;
export const JournalPolicySchema = z.object({
  enabled: z.boolean(), trackApps: z.boolean(), trackWebsites: z.boolean(),
  trackTyping: z.boolean().optional(),
  learnFromActivity: z.boolean().default(true),
  taskAwareness: z.boolean().optional(),
  ignoreThrough: z.iso.date().optional(),
});
export type JournalPolicy = z.infer<typeof JournalPolicySchema>;

// No tool, prompt or peer consumes this local, read-only projection.
export const MilestoneSchema = z.strictObject({
  kind:z.enum(['week','month','gold','focus']),
  day:z.iso.date(),
});
export const MilestonesSchema = z.strictObject({
  timeline:z.array(MilestoneSchema).max(4),
  night:z.boolean(),
});
export type Milestones = z.infer<typeof MilestonesSchema>;

export const ButlerDailyNarrativeRequestSchema = z.strictObject({
  day: z.iso.date(),
  active_minutes: z.number().int().nonnegative().max(1440),
  typing_keystrokes: z.number().int().nonnegative().max(2_000_000),
  peak_kpm: z.number().int().nonnegative().max(2000).default(0),
  peak_hour: z.number().int().min(-1).max(23).default(-1),
  focus_minutes: z.number().int().nonnegative().max(1440).default(0),
  chat_sessions: z.number().int().nonnegative().max(500).default(0),
  top_apps: z.array(z.strictObject({
    name: unicodeString({ min: 1, max: 60 }),
    category: unicodeString({ min: 1, max: 30 }),
    minutes: z.number().int().nonnegative().max(1440),
    keystrokes: z.number().int().nonnegative().max(2_000_000).default(0),
  })).max(12).default([]),
  top_websites: z.array(z.strictObject({
    host: unicodeString({ min: 1, max: 120 }),
    title: unicodeString({ max: 120 }).default(''),
    minutes: z.number().int().nonnegative().max(1440),
  })).max(12).default([]),
  highlights: z.array(unicodeString({ min: 1, max: 160 })).max(10).default([]),
  open_loops: z.array(unicodeString({ min: 1, max: 160 })).max(10).default([]),
});
export type ButlerDailyNarrativeRequest = z.infer<typeof ButlerDailyNarrativeRequestSchema>;
// Only the service can supply interest material. Never accept it on a renderer request.
export const DailyBriefingsSchema = z.array(z.strictObject({
  title: unicodeString({ min: 1, max: 80 }),
  source: unicodeString({ min: 1, max: 32 }),
})).max(5);
export const ButlerDailyNarrativeResponseSchema = z.strictObject({
  briefings: DailyBriefingsSchema.optional(),
  headline: unicodeString({ min: 1, max: 160 }),
  summary: unicodeString({ min: 1, max: 600 }),
  insights: z.array(unicodeString({ min: 1, max: 180 })).max(6),
  tomorrow_suggestions: z.array(unicodeString({ min: 1, max: 180 })).max(6),
  closing_note: unicodeString({ min: 1, max: 160 }),
  pet_name: unicodeString({ min: 1, max: 40 }),
  source: z.enum(['ai', 'local']),
});
export type ButlerDailyNarrativeResponse = z.infer<typeof ButlerDailyNarrativeResponseSchema>;
