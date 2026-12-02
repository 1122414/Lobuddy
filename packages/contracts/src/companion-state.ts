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
  kind: z.enum(['app_peek', 'stroll', 'idle_musing', 'typing_milestone']),
  app_name: unicodeString({ max: 60, min: 0 }).optional(),
  typing_count: z.number().int().nonnegative().max(1_000_000).optional(),
  recent_lines: z.array(unicodeString({ max: 120 })).max(5).default([]),
});
export type CompanionChatterRequest = z.infer<typeof CompanionChatterRequestSchema>;
export const CompanionChatterResponseSchema = z.strictObject({
  text: unicodeString({ min: 1, max: 120 }),
  source: z.enum(['ai', 'local']),
});
export type CompanionChatterResponse = z.infer<typeof CompanionChatterResponseSchema>;
