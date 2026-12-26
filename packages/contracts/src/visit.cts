import { z } from 'zod';

// Check the whole draft before shortening it. Compatibility normalization
// catches full-width punctuation. Invisible separators must never split a key.
export function safeVisitText(value:string) {
  if (!value.trim() || value.length>240 || /[\p{C}\p{Zl}\p{Zp}\u034f]/u.test(value)) return false;
  const text=value.normalize('NFKC').replace(/[\s\p{M}]/gu,'');
  return !!text && !/(?:LB[YV]\d|sk[-_]|gh[pousr]_|github_pat|glpat-|xox[a-z]-|AKIA|ASIA|eyJ[\w-]+\.|bearer|token|api[-_]?key|secret|password|passwd|privatekey|密码|密钥|口令|私钥|验证码|助记词|银行卡|身份证|住址|手机号|色情|赌博|去死|自杀|傻逼|操你|https?:|www\.|[a-z0-9-]+\.[a-z]{2,}|[\d_-]{6}|(?=[a-z0-9_-]*\d)(?=[a-z0-9_-]*[a-z])[a-z0-9_-]{12,}|[@:/\\<>=])/iu.test(text);
}
export const VisitNameSchema=z.string().max(32).refine(s=>s===s.trim() && [...s].length<=16 && safeVisitText(s));
export const VisitNoteSchema=z.string().max(30).refine(s=>s===s.trim() && [...s].length<=15 && safeVisitText(s));
export const VisitDaysSchema=z.array(z.strictObject({nickname:VisitNameSchema,day:z.iso.date()})).max(60)
  .refine(days=>new Set(days.map(d=>d.day+'/'+d.nickname)).size===days.length);
export const VisitHistoryRequestSchema=z.discriminatedUnion('op',[
  z.strictObject({op:z.literal('read')}),
  z.strictObject({op:z.literal('keep'),nickname:VisitNameSchema}),
  z.strictObject({op:z.literal('forget'),nickname:VisitNameSchema}),
]);
export const VisitHistorySchema=z.strictObject({learning:z.boolean(),days:VisitDaysSchema});
export type VisitHistoryRequest=z.infer<typeof VisitHistoryRequestSchema>;
export type VisitHistory=z.infer<typeof VisitHistorySchema>;
