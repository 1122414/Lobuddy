// Retired 2D implementation. Kept offline for compatibility tests only.
// No window, IPC or listener instantiates it. The reusable channel lives in courtyard-link.ts.
import type { Album, Character, Keepsake } from '../../shared/desktop-protocol';
import type { Detail, Moment, Piece, Scene, Seat } from '../../shared/courtyard';

const projects:Piece[] = ['garden','painting','boat','kite'];
const details:Detail[] = ['sun','moon','star','petal'];
const interests = {drawing:'painting',writing:'boat',making:'kite',collecting:'garden'} as const;
const styles = {craft:'petal',explore:'star',test:'sun',quiet:'moon'} as const;
export type Proposal = Extract<Moment,{kind:'think'|'offer'|'counter'}>;
export const actorFor = (m:Proposal) => m.kind==='offer' ? m.friend : m.lead;

export function decide(prompt:Proposal, character:Character|null, history:Album['items'], seed:number) {
  // Either partner may set the direction. Limit negotiation to one alternative.
  // Vary familiar collaborations and try an uncollected pairing before repeating one.
  if (prompt.kind==='think') {
    const favorite = character?.interest && interests[character.interest];
    const choices = projects.filter(p=>p!==history[0]?.piece);
    const piece = favorite && choices.includes(favorite) ? favorite : choices[seed%choices.length];
    return {op:'offer',piece} as const;
  }
  const tried = history.filter(s=>s.piece===prompt.piece);
  if (prompt.kind==='offer' && character?.interest) {
    const idea = interests[character.interest];
    const wantsChange = character.manner==='explore' || tried.length>=2 || history[0]?.piece===prompt.piece;
    if (idea!==prompt.piece && wantsChange && history[0]?.piece!==idea) return {op:'counter',piece:idea} as const;
  }
  const favorite = character?.manner && styles[character.manner];
  const unseen = details.filter(d=>!tried.some(s=>s.detail===d));
  const detail = !unseen.length ? tried.at(-1)!.detail : favorite && unseen.includes(favorite) ? favorite : unseen[seed%unseen.length];
  return {op:'answer',detail} as const;
}

export function nextPair(scene:Scene,after?:Seat,round=0):Moment {
  const available = scene.members.filter(s=>!scene.paused.includes(s));
  if (available.length<2) return {kind:'rest'};
  const start = after===undefined ? 0 : (available.indexOf(after)+1)%available.length;
  const distance = 1 + Math.floor(round/available.length)%(available.length-1);
  return {kind:'think',lead:available[start],friend:available[(start+distance)%available.length]};
}

// A server's finish frame alone never authorizes writing a local keepsake.
export class Participation {
  private expected?:{step:'offer'|'counter'|'answer'|'make'|'finish';lead:Seat;friend:Seat;piece:Piece;countered:boolean;detail?:Detail};
  reset() { this.expected = undefined; }
  choose(moment:Proposal,gesture:ReturnType<typeof decide>) {
    const {lead,friend} = moment;
    this.reset();
    if (moment.kind==='think' && gesture.op==='offer') this.expected = {lead,friend,step:'offer',piece:gesture.piece,countered:false};
    if (moment.kind==='offer' && gesture.op==='counter') this.expected = {lead,friend,step:'counter',piece:gesture.piece,countered:true};
    if (moment.kind!=='think' && gesture.op==='answer') this.expected = {lead,friend,step:'answer',piece:moment.piece,detail:gesture.detail,countered:moment.kind==='counter'};
  }
  observe(me:Seat,m:Moment,origin:Keepsake['with']):Keepsake|undefined {
    const step = this.expected;
    this.reset();
    if (!step || !('piece' in m) || step.step!==m.kind || (me!==m.lead && me!==m.friend) ||
        step.lead!==m.lead || step.friend!==m.friend || step.piece!==m.piece ||
        'countered' in m && step.countered!==m.countered ||
        step.detail && (!('detail' in m) || m.detail!==step.detail)) return;
    if (m.kind==='finish') return {piece:m.piece,detail:m.detail,with:origin};
    if (m.kind==='offer' || m.kind==='counter') this.expected = {...step,step:'answer'};
    else this.expected = {...step,detail:m.detail,step:m.kind==='answer' ? 'make' : 'finish'};
  }
}
