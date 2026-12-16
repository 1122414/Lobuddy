import { z } from 'zod';
import { dateTimeString, trimUserText, unicodeString } from './values.js';

// Old reviews retain their original meaning. Observations are evidence of an action,
// never a claim that the user learned something or was satisfied.
const ReportedOutcome = z.enum(['stuck','hinted','independent','delivered','heard','challenged']);
export const WorkStageSchema = z.enum(['pending','chosen','finished','shelved']);
export type WorkStage = z.infer<typeof WorkStageSchema>;
export const ObservedOutcomeSchema = z.enum(['draft','retry','alternatives','verified','brief',...WorkStageSchema.options]);
export type ObservedOutcome = z.infer<typeof ObservedOutcomeSchema>;
export const GrowthOutcomeSchema = z.enum([...ReportedOutcome.options,...ObservedOutcomeSchema.options]);
export type GrowthOutcome = z.infer<typeof GrowthOutcomeSchema>;
export const GrowthApproachSchema = z.enum(['guide','hint','review','deliver','listen','counterpoint',
  'inspect','diagnose','compare','report','concise','resume','retain','close','pause']);
export type GrowthApproach = z.infer<typeof GrowthApproachSchema>;

const revision = z.number().int().safe().nonnegative();
const field = (min: number, max: number) => unicodeString({min,max})
  .refine(value => value === trimUserText(value) && !/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(value));
export const GrowthReferenceSchema = z.strictObject({ turn_id: field(1,128) });
export const GrowthForgetSchema = GrowthReferenceSchema.extend({ revision: revision.positive() });
export const GrowthSaveSchema = GrowthReferenceSchema.extend({
  revision, topic:field(2,32), outcome:ReportedOutcome, note:field(0,160).default(''),
});
export type GrowthSave = z.infer<typeof GrowthSaveSchema>;
export const GrowthReviewSchema = GrowthSaveSchema.extend({
  revision:revision.positive(), outcome:GrowthOutcomeSchema, occurred_at:dateTimeString(), project_id:unicodeString({ max:128 }),
});
export type GrowthReview = z.infer<typeof GrowthReviewSchema>;
export const GrowthHabitSchema = z.strictObject({
  outcome:GrowthOutcomeSchema.exclude(['stuck','retry',...WorkStageSchema.options]),
  description:field(1,100),
  days_considered:z.number().int().min(3).max(5),
  sources:z.array(GrowthReferenceSchema.extend({day:z.iso.date(),revision:revision.positive()})).min(3).max(5),
}).refine(value => value.sources.length <= value.days_considered &&
  new Set(value.sources.map(s => s.turn_id)).size === value.sources.length &&
  value.sources.every((row,i,sources) => i === 0 || row.day < sources[i - 1]!.day));
export type GrowthHabit = z.infer<typeof GrowthHabitSchema>;
export const GrowthEntrySchema = GrowthReviewSchema.extend({
  project_name:unicodeString({ max:200 }), approach:GrowthApproachSchema,
  previous_approach:GrowthApproachSchema.nullable(), latest:z.boolean(),
  habit:GrowthHabitSchema.nullable(),
});
export type GrowthEntry = z.infer<typeof GrowthEntrySchema>;
export const GrowthEditorSchema = z.strictObject({
  revision, project_name:unicodeString({ max:200 }), question_excerpt:unicodeString({ max:200 }),
  suggested_topic:field(0,32), enabled:z.boolean(), entry:GrowthEntrySchema.nullable(),
});
export type GrowthEditor = z.infer<typeof GrowthEditorSchema>;
export const CharacterQuerySchema = z.strictObject({ session_id:field(1,128).optional() });
export const CharacterSchema = z.strictObject({
  manner:z.enum(['craft','explore','test','quiet']).nullable(),
  interest:z.enum(['drawing','writing','making','collecting']).nullable(),
}).refine(value => Boolean(value.manner || value.interest));
export type Character = z.infer<typeof CharacterSchema>;

export const GrowthListSchema = z.strictObject({
  offset:z.number().int().safe().nonnegative().default(0), limit:z.number().int().min(1).max(50).default(12),
});
export const GrowthPageSchema = z.strictObject({
  entries:z.array(GrowthEntrySchema).max(50), has_more:z.boolean(), enabled:z.boolean(),
});
export type GrowthPage = z.infer<typeof GrowthPageSchema>;
export const GrowthSaveResultSchema = z.discriminatedUnion('ok',[
  z.strictObject({ok:z.literal(true),entry:GrowthEntrySchema}),
  z.strictObject({ok:z.literal(false),reason:z.enum(['source','topic','sensitive','conflict','disabled'])}),
]);
export type GrowthSaveResult = z.infer<typeof GrowthSaveResultSchema>;
