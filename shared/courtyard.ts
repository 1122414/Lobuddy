import { z } from 'zod';
import type { Album, Keepsake } from './desktop-protocol';

const SeatSchema = z.union([z.literal(0),z.literal(1),z.literal(2),z.literal(3)]);
const PieceSchema = z.enum(['garden','painting','boat','kite'] satisfies Keepsake['piece'][]);
const DetailSchema = z.enum(['sun','moon','star','petal'] satisfies Keepsake['detail'][]);
const ScopeSchema = z.enum(['device','lan']);
export type Seat = z.infer<typeof SeatSchema>;
export type Piece = z.infer<typeof PieceSchema>;
export type Detail = z.infer<typeof DetailSchema>;
export type Scope = z.infer<typeof ScopeSchema>;

const pair = {lead:SeatSchema,friend:SeatSchema};
const project = {...pair,piece:PieceSchema};
const result = {...project,detail:DetailSchema,countered:z.boolean()};
const MomentSchema = z.discriminatedUnion('kind',[
  z.strictObject({kind:z.literal('rest')}),
  z.strictObject({kind:z.literal('wave'),actor:SeatSchema}),
  z.strictObject({kind:z.literal('think'),...pair}),
  z.strictObject({kind:z.literal('offer'),...project}),
  z.strictObject({kind:z.literal('counter'),...project}),
  z.strictObject({kind:z.literal('answer'),...result}),
  z.strictObject({kind:z.literal('make'),...result}),
  z.strictObject({kind:z.literal('finish'),...result}),
]);
export type Moment = z.infer<typeof MomentSchema>;
const Seats = z.array(SeatSchema).max(4).refine(a=>new Set(a).size===a.length);
export const SceneSchema = z.strictObject({
  members:Seats,paused:Seats,moment:MomentSchema,
}).refine(({members,paused,moment}) => {
  const active = (seat:Seat) => members.includes(seat) && !paused.includes(seat);
  if (!members.includes(0) || paused.some(seat=>!members.includes(seat))) return false;
  if (moment.kind === 'rest') return true;
  if (moment.kind === 'wave') return active(moment.actor);
  return active(moment.lead) && active(moment.friend) && moment.lead !== moment.friend;
});
export type Scene = z.infer<typeof SceneSchema>;

// Only the host coordinates the scene. A guest can speak for its own seat only.
export const HostFrame = z.strictObject({seat:SeatSchema,scene:SceneSchema})
  .refine(f=>f.seat!==0 && f.scene.members.includes(f.seat));
const Wave = z.strictObject({op:z.literal('wave')});
const Pause = z.strictObject({op:z.literal('pause'),paused:z.boolean()});
export const GuestFrame = z.discriminatedUnion('op',[
  Wave, Pause,
  z.strictObject({op:z.literal('offer'),piece:PieceSchema}),
  z.strictObject({op:z.literal('counter'),piece:PieceSchema}),
  z.strictObject({op:z.literal('answer'),detail:DetailSchema}),
]);
export type Gesture = z.infer<typeof GuestFrame>;
export const TicketSchema = z.string().regex(/^LBY1\.[A-Za-z0-9_-]{51}$/);
export const CourtyardCommandSchema = z.discriminatedUnion('op',[
  z.strictObject({op:z.literal('read')}),
  z.strictObject({op:z.literal('neighbor')}),
  z.strictObject({op:z.literal('invite'),scope:ScopeSchema}),
  z.strictObject({op:z.literal('copy')}),
  z.strictObject({op:z.literal('revoke')}),
  z.strictObject({op:z.literal('join'),scope:ScopeSchema,code:TicketSchema}),
  z.strictObject({op:z.literal('leave')}),
  z.strictObject({op:z.literal('forget'),item:z.strictObject({
    piece:PieceSchema,detail:DetailSchema,with:z.enum(['neighbor','visitor']),
  })}),
  Wave, Pause,
]);
export type CourtyardCommand = z.infer<typeof CourtyardCommandSchema>;
export type CourtyardView = {
  revision:number; role:'home'|'neighbor'|'host'|'guest'; seat:Seat; scope:Scope;
  scene:Scene; ends:number; invitationEnds:number; album:Album | null;
  notice:'expired'|'lost'|'closed'|null;
};
