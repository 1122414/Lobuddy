import { z } from 'zod';
import { unicodeString } from './values.js';
import { WatchSourceKindSchema } from './butler.js';

const text = (max: number, min = 0) => unicodeString({ min, max });

export const PersonaPresetSchema = z.enum(['banter', 'buddy', 'calm']);
export type PersonaPreset = z.infer<typeof PersonaPresetSchema>;

export const ScheduleRhythmSchema = z.enum(['early', 'regular', 'night_owl']);
export type ScheduleRhythm = z.infer<typeof ScheduleRhythmSchema>;

export const CheckinRhythmSchema = z.enum(['quiet', 'twice_daily', 'casual']);
export type CheckinRhythm = z.infer<typeof CheckinRhythmSchema>;

export const CompanionProfileSchema = z.strictObject({
  completed: z.boolean().default(false),
  dismissed: z.boolean().default(false),
  persona_preset: PersonaPresetSchema.default('buddy'),
  persona_note: text(200).default(''),
  user_focus: z.array(unicodeString({ min: 1, max: 40 })).max(8).default([]),
  user_bio: text(300).default(''),
  schedule_rhythm: ScheduleRhythmSchema.default('regular'),
  checkin_rhythm: CheckinRhythmSchema.default('casual'),
  short_casual_chat: z.boolean().default(true),
  updated_at: text(64).default(''),
});
export type CompanionProfile = z.infer<typeof CompanionProfileSchema>;

export const OnboardingWatchSeedSchema = z.strictObject({
  title: unicodeString({ min: 1, max: 80 }),
  domain: text(40).default('通用'),
  kind: WatchSourceKindSchema,
  target: unicodeString({ min: 1, max: 512 }),
  keywords: z.array(unicodeString({ min: 1, max: 40 })).max(6).default([]),
});
export type OnboardingWatchSeed = z.infer<typeof OnboardingWatchSeedSchema>;

export const OnboardingSaveSchema = z.strictObject({
  completed: z.boolean().default(true),
  dismissed: z.boolean().default(false),
  pet_name: unicodeString({ min: 1, max: 32 }).optional(),
  user_name: text(32).optional(),
  persona_preset: PersonaPresetSchema.default('buddy'),
  persona_note: text(200).default(''),
  user_focus: z.array(unicodeString({ min: 1, max: 40 })).max(8).default([]),
  user_bio: text(300).default(''),
  schedule_rhythm: ScheduleRhythmSchema.default('regular'),
  checkin_rhythm: CheckinRhythmSchema.default('casual'),
  short_casual_chat: z.boolean().default(true),
  watch_seeds: z.array(OnboardingWatchSeedSchema).max(6).default([]),
});
export type OnboardingSave = z.infer<typeof OnboardingSaveSchema>;

export const OnboardingViewSchema = z.strictObject({
  profile: CompanionProfileSchema,
  pet_name: z.string(),
  user_name: z.string(),
  watchlist_count: z.number().int().nonnegative(),
});
export type OnboardingView = z.infer<typeof OnboardingViewSchema>;
