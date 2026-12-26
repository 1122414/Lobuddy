import { z } from 'zod';
import { VisitNameSchema, VisitNoteSchema, safeVisitText } from '@lobuddy/contracts/visit';

export const VisitModeSchema=z.enum(['device','lan','relay']);
export const VisitTicketSchema=z.string().regex(/^LBV1\.(?:[A-Za-z0-9_-]{51}|\d{6}\.[A-Za-z0-9_-]{43})$/);
export const VisitSeatSchema=z.int().min(0).max(0x7fffffff);
const identity={nickname:VisitNameSchema,preset:z.enum(['tide','classic'])};
const motion={
  activity:z.enum(['idle','typing','focus','music','sleepy','away']),
  typingTier:z.union([z.literal(0),z.literal(1),z.literal(2),z.literal(3),z.literal(4)]),
  keyPulse:z.boolean(),
};
const anonymous=(m:{activity:string;typingTier:number;keyPulse:boolean})=>
  m.activity==='typing' || !m.keyPulse && m.typingTier===0;
export const MotionSchema=z.strictObject(motion).refine(anonymous);
export const MemberSchema=z.strictObject({seatId:VisitSeatSchema,...identity,...motion}).refine(anonymous);
const hello=z.strictObject({op:z.literal('hello'),...identity});
const tick=z.strictObject({op:z.literal('motion'),...motion}).refine(anonymous);
const alive=z.strictObject({op:z.literal('alive')});

const simple=z.enum(['poke','paper_plane','offer_coffee']);
const gesture=z.discriminatedUnion('kind',[
  z.strictObject({kind:simple}),
  z.strictObject({kind:z.literal('short_note'),text:VisitNoteSchema}),
]);
const target={to:VisitSeatSchema,gesture};
const send=z.strictObject({op:z.literal('send'),...target});
const event=z.strictObject({op:z.literal('event'),from:VisitSeatSchema,...target}).refine(e=>e.from!==e.to);
// Only the coordinator assigns seats. A guest never supplies an actor ID.
export const GuestFrameSchema=z.discriminatedUnion('op',[hello,tick,send,alive]);
export const HostFrameSchema=z.discriminatedUnion('op',[
  z.strictObject({op:z.literal('roster'),seatId:VisitSeatSchema.positive(),members:z.array(MemberSchema).max(3)})
    .refine(r=>new Set(r.members.map(m=>m.seatId)).size===r.members.length &&
      r.members.every(m=>m.seatId!==r.seatId && m.activity!=='away')),
  event,alive,
]);

// Desktop-only commands. Optional local history, timeouts and room access
// never enter a peer frame. Only the local composer may shorten a draft.
const draft=z.string().max(240).refine(safeVisitText)
  .transform(text=>[...text.trim()].slice(0,15).join('').trimEnd()).pipe(VisitNoteSchema);
const entry={...identity,mode:VisitModeSchema,remember:z.boolean().default(false),
  minutes:z.union([z.literal(15),z.literal(30),z.literal(60),z.literal(120)]).default(120)};
export const VisitCommandSchema=z.discriminatedUnion('op',[
  z.strictObject({op:z.literal('read')}),
  z.strictObject({op:z.literal('host'),...entry}),
  z.strictObject({op:z.literal('join'),...entry,code:VisitTicketSchema}),
  z.strictObject({op:z.literal('invite')}),
  z.strictObject({op:z.literal('copy')}),
  z.strictObject({op:z.literal('revoke')}),
  z.strictObject({op:z.literal('leave')}),
  z.strictObject({op:z.literal('stealth'),enabled:z.boolean()}),
  z.strictObject({op:z.literal('mute'),enabled:z.boolean()}),
  z.strictObject({op:z.literal('compose'),to:VisitSeatSchema}),
  z.strictObject({op:z.literal('send'),to:VisitSeatSchema,gesture:z.discriminatedUnion('kind',[
    z.strictObject({kind:simple}),
    z.strictObject({kind:z.literal('short_note'),text:draft}),
  ])}),
]);
export const VisitViewSchema=z.strictObject({
  revision:z.int().nonnegative(),
  role:z.enum(['home','host','guest']),
  mode:VisitModeSchema,seatId:VisitSeatSchema,
  stealth:z.boolean(),muted:z.boolean(),relayReady:z.boolean(),connected:z.boolean(),canInvite:z.boolean(),
  ends:z.int().nonnegative(),invitationEnds:z.int().nonnegative(),room:z.string().regex(/^(\d{6})?$/),
  members:z.array(MemberSchema).max(3),
  notice:z.enum(['lost','expired','locked','timeout','closed']).nullable(),
});
export type VisitMode=z.infer<typeof VisitModeSchema>;
export type VisitMotion=z.infer<typeof MotionSchema>;
export type VisitMember=z.infer<typeof MemberSchema>;
export type VisitEvent=z.infer<typeof event>;
export type VisitGesture=z.infer<typeof gesture>;
export type VisitView=z.infer<typeof VisitViewSchema>;
export type VisitCommand=z.input<typeof VisitCommandSchema>;
export type VisitEntry=Extract<z.output<typeof VisitCommandSchema>,{op:'host'|'join'}>;
export type VisitHistoryCommand={op:'read'}|{op:'forget';nickname:string};

// Local presentation only. Timing, coordinates and animation IDs are never
// admitted on the wire. The pet cannot read a room ticket or visit history.
export interface VisitLayout { direction:1|-1; step:number; scale:number; soloWidth:number }
export interface VisitStage {
  members:VisitMember[];
  seatId:number;
  muted:boolean;
  layout:VisitLayout;
}
export interface VisitEffect extends VisitEvent { started:number }
