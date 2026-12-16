import { z } from 'zod';

// Nothing from a peer can become prose, a profile, or a model instruction.
export const KeepsakeSchema = z.strictObject({
  piece: z.enum(['garden','painting','boat','kite']),
  detail: z.enum(['sun','moon','star','petal']),
  with: z.enum(['neighbor','visitor']),
});
export type Keepsake = z.infer<typeof KeepsakeSchema>;
const StampSchema = KeepsakeSchema.extend({
  first: z.iso.date(), latest: z.iso.date(), days: z.int().positive().max(4_000_000),
}).refine(s => s.first <= s.latest && s.days <= 1 + (Date.parse(s.latest) - Date.parse(s.first)) / 86_400_000);
export const StampsSchema = z.array(StampSchema).max(32)
  .refine(items => new Set(items.map(s => [s.piece,s.detail,s.with].join('/'))).size === items.length);
export const AlbumRequestSchema = z.discriminatedUnion('op',[
  z.strictObject({op:z.literal('read')}),
  z.strictObject({op:z.literal('keep'),item:KeepsakeSchema}),
  z.strictObject({op:z.literal('forget'),item:KeepsakeSchema}),
]);
export const AlbumSchema = z.strictObject({learning:z.boolean(),items:StampsSchema});
export type AlbumRequest = z.infer<typeof AlbumRequestSchema>;
export type Album = z.infer<typeof AlbumSchema>;
