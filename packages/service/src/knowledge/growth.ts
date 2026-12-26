import { localTimestamp, ObservedOutcomeSchema, WorkStageSchema, GrowthReviewSchema, GrowthOutcomeSchema, type Character, type GrowthReview, type GrowthEditor,
  type GrowthSave, type GrowthSaveResult, type GrowthEntry, type GrowthPage, type TurnState, type Outcome, type ObservedOutcome } from '@lobuddy/contracts';
import { characterFromDays, characterIntent, characterPrompt, localDayDelta, acceptWorkTopic, canObserveGrowth, checkpoint, closingReply, codepointSlice, growthApproach, growthGuidance, growthHabit, mentionsTopic, observeGrowth,
  privateGrowthText, topicKey, useGrowthDefault, validGrowthTopic } from '@lobuddy/domain';
import type { CompanionDialogue } from '../companion/dialogue.js';
import type { TurnRepository } from '../storage/turns.js';
import { followsReply } from '../storage/chat.js';
import type { Handlers } from '../rpc-server.js';
import { RpcFault } from '../fault.js';
import { Continuity, recentWindow, growthVisible as VISIBLE, type WorkOrigin } from './continuity.js';

const FIELDS = 'r.turn_id,r.revision,r.project_id,r.occurred_at,r.topic,r.outcome,r.note';
const NEWEST = 'ORDER BY r.occurred_at DESC, r.rowid DESC';
const Signal = GrowthReviewSchema.pick({turn_id:true,revision:true,outcome:true,occurred_at:true});
const CharacterDay = Signal.extend({topic:GrowthReviewSchema.shape.topic,outcome:ObservedOutcomeSchema});
const SIGNAL_FIELDS = 'r.turn_id,r.revision,r.outcome,r.occurred_at';

export class GrowthService {
  private readonly inUse = new Map<string, { turnId: string; revision: number }[]>();
  private readonly observing = new Set<string>();
  private readonly last = new Map<string,{id:string; origin?:WorkOrigin}>();
  private readonly resuming = new Map<string,WorkOrigin>();
  private readonly continuity: Continuity;
  private readonly pending = new Map<string,ObservedOutcome>();
  constructor(private readonly dialogue: CompanionDialogue,private readonly turns: TurnRepository) {
    this.continuity = new Continuity(dialogue.store);
  }
  private get db() { return this.dialogue.store.connection; }
  private get relationship() { return this.dialogue.relationship; }
  private get enabled(): boolean { return this.relationship.enabled && this.dialogue.learning.enabled(); }

  portrait(sessionId?: string,localManner?:()=>Character['manner']) {
    const project = sessionId ? this.dialogue.projects.repo.selection(sessionId).project_id : '';
    if (!this.enabled || (project && this.dialogue.projects.repo.project(project).status !== 'active')) return null;
    const portrait = this.character(project).portrait;
    // Project and peer conversations never inherit the private desktop fallback.
    if (project || portrait?.manner || !localManner) return portrait;
    const manner = localManner();
    return manner ? {manner,interest:portrait?.interest ?? null} : portrait;
  }

  handlers(localManner?:()=>Character['manner']): Handlers {
    return {
      'visit.history': p => this.relationship.gateway.visit(p,this.enabled),
      'courtyard.album': p => this.relationship.gateway.courtyard(p,this.enabled),
      'growth.character': p => this.portrait(p.session_id,localManner),
      'growth.get': p => this.editor(p.turn_id),
      'growth.save': p => this.save(p),
      'growth.list': p => this.list(p.offset,p.limit),
      'growth.forget': p => {
        if (this.revision(p.turn_id) !== p.revision) return {forgotten:false};
        this.relationship.invalidate(true);
        return {forgotten:this.relationship.gateway.forgetGrowth(p.turn_id,p.revision)};
      },
    };
  }

  private revision(turnId: string): number {
    return Number(this.db.prepare('SELECT revision FROM growth_review WHERE turn_id=?').get(turnId)?.revision ?? 0);
  }

  private projectName(id: string): string {
    return id ? this.dialogue.projects.repo.project(id).name : '';
  }

  private source(id: string) {
    let turn: TurnState;
    try { turn = this.turns.get(id); }
    catch (error) {
      if (error instanceof RpcFault && error.code === 'invalid_request') return null;
      throw error;
    }
    if (turn.turn_id !== id || turn.lane !== 'foreground' || turn.status !== 'completed' || turn.delegation_id) return null;
    const [question,answer] = this.relationship.sources([id,`${id}-reply`]);
    if (question?.role !== 'user' || answer?.role !== 'assistant' || !question.content.trim() || !answer.content.trim() ||
      question.session_id !== turn.session_id || answer.session_id !== turn.session_id ||
      (question.image_path || null) !== (turn.image_id || null) ||
      question.content !== turn.input_text || answer.content !== turn.output_text) return null;
    return { text:question.content, occurred_at:question.created_at, project_id:turn.project_id, session_id:turn.session_id };
  }

  private editor(turnId: string): GrowthEditor | null {
    const source = this.source(turnId);
    if (!source) return null;
    const row = this.db.prepare(`SELECT ${FIELDS} FROM growth_review r WHERE r.turn_id=? AND ${VISIBLE}`).get(turnId);
    const key = !row && this.enabled ? this.match(source.text,source.project_id) : '';
    const suggestion = key && this.db.prepare(`SELECT r.topic FROM growth_review r WHERE r.project_id=?
      AND r.topic_key=? AND ${VISIBLE} ${NEWEST} LIMIT 1`).get(source.project_id,key);
    return { revision:this.revision(turnId), project_name:this.projectName(source.project_id), enabled:this.enabled,
      question_excerpt:privateGrowthText(source.text) ? '' : codepointSlice(source.text,200),
      suggested_topic:suggestion ? String(suggestion.topic) : '',
      entry:row ? this.entry(GrowthReviewSchema.parse(row)) : null };
  }

  private save(input: GrowthSave): GrowthSaveResult {
    if (!this.enabled) return {ok:false,reason:'disabled'};
    const source = this.source(input.turn_id);
    if (!source) return {ok:false,reason:'source'};
    if (this.revision(input.turn_id) !== input.revision) return {ok:false,reason:'conflict'};
    if (privateGrowthText(input.topic) || privateGrowthText(input.note)) return {ok:false,reason:'sensitive'};
    const key = topicKey(input.topic);
    if (!validGrowthTopic(key) || !mentionsTopic(topicKey(source.text),key)) return {ok:false,reason:'topic'};
    const review = GrowthReviewSchema.parse({...input, occurred_at:source.occurred_at,
      project_id:source.project_id, revision:input.revision + 1});
    // A first report adds guidance for future turns. Only corrections retire prior context.
    if (input.revision > 0) this.relationship.invalidate(true);
    this.relationship.gateway.saveGrowth(review);
    this.continuity.changed(review.project_id);
    return {ok:true,entry:this.entry(review)};
  }

  private list(offset: number, limit: number): GrowthPage {
    const rows = this.db.prepare(`SELECT ${FIELDS} FROM growth_review r WHERE ${VISIBLE}
      ${NEWEST} LIMIT ? OFFSET ?`).all(limit + 1,offset);
    return { entries:rows.slice(0,limit).map(row => this.entry(GrowthReviewSchema.parse(row))),
      has_more:rows.length > limit, enabled:this.enabled };
  }

  // Calculate the decision at the original point in time. Editing an old entry must not move it to today.
  private entry(review: GrowthReview): GrowthEntry {
    const { project_id,topic,occurred_at,turn_id,outcome } = review;
    const key = topicKey(topic);
    const from = `FROM growth_review r WHERE r.project_id=? AND r.topic_key=? AND ${VISIBLE}`;
    const latest = this.db.prepare(`SELECT r.turn_id ${from} ${NEWEST} LIMIT 1`).get(project_id,key);
    const [previous,earlier] = this.db.prepare(`SELECT r.outcome ${from}
      AND (r.occurred_at,r.rowid)<(?,(SELECT rowid FROM growth_review WHERE turn_id=?)) ${NEWEST} LIMIT 2`).all(project_id,key,occurred_at,turn_id)
      .map(row => GrowthOutcomeSchema.parse(row.outcome));
    const current = latest?.turn_id === turn_id;
    return { ...review, project_name:this.projectName(project_id), latest:current,
      habit:current ? this.habit(project_id,key,review) : null,
      approach:growthApproach(outcome,previous),
      previous_approach:previous ? growthApproach(previous,earlier) : null };
  }

  private habit(project: string, key: string, latest: Pick<GrowthReview,'turn_id'|'revision'|'outcome'|'occurred_at'>) {
    // Jump between dates with the topic index, even if one day has thousands of turns.
    const before = this.db.prepare(`SELECT ${SIGNAL_FIELDS} FROM growth_review r
      WHERE r.project_id=? AND r.topic_key=? AND r.occurred_at<? AND ${VISIBLE} ${NEWEST} LIMIT 1`);
    const days = [latest];
    while (days.length < 5) {
      const row = before.get(project,key,days.at(-1)!.occurred_at.slice(0,10));
      if (!row) break;
      days.push(Signal.parse(row));
    }
    return growthHabit(days);
  }

  beforeSessionDelete(sessionId: string): void {
    if (this.db.prepare(`SELECT 1 FROM growth_review r JOIN chat_message m ON m.id=r.turn_id
      WHERE m.session_id=? AND r.topic_key<>'' LIMIT 1`).get(sessionId)) this.relationship.invalidate(true);
  }

  stale(turnId: string): boolean {
    return this.inUse.get(turnId)?.some(source => this.revision(source.turnId) !== source.revision) ?? false;
  }

  resetObservation(): void {
    this.last.clear(); this.observing.clear(); this.pending.clear(); this.resuming.clear(); this.continuity.reset();
  }
  reflect(): void { if (this.enabled) this.continuity.idle(); }

  topicRequest(id: string) {
    const outcome = this.pending.get(id);
    if (!outcome) return;
    return { id, accept: (topic: string) => {
      if (this.pending.get(id) !== outcome) return;
      this.pending.delete(id);
      const source = this.source(id);
      if (!source || this.revision(id) || !this.allowed(this.turns.get(id)) || !canObserveGrowth(source.text) ||
        !acceptWorkTopic(source.text,topic) || this.dialogue.blocked(topic,Boolean(source.project_id))) return;
      this.relationship.gateway.saveGrowth({turn_id:id,project_id:source.project_id,occurred_at:source.occurred_at,
        revision:1,topic,outcome,note:''});
      this.continuity.changed(source.project_id);
    }};
  }

  allowed(state: TurnState): boolean {
    if (state.lane !== 'foreground' || state.delegation_id || !this.enabled) return false;
    const mode = this.dialogue.state(state.session_id)?.mode;
    return mode !== 'listening' && mode !== 'quiet' && !this.dialogue.blocked(state.input_text,Boolean(state.project_id)) &&
      (!state.project_id || this.dialogue.projects.repo.project(state.project_id).status === 'active');
  }

  begin(state: TurnState): void {
    if (this.allowed(state) && canObserveGrowth(state.input_text)) this.observing.add(state.turn_id);
  }

  // Only a directly adjacent exchange from the same uninterrupted learning
  // period may supply a missing subject. Never mine old chats at startup.
  private adjacent(state: TurnState, id: string) {
    if (!followsReply(this.db,state.turn_id,id)) return;
    const prior = this.source(id);
    if (prior?.session_id !== state.session_id || prior.project_id !== state.project_id ||
      this.dialogue.blocked(prior.text,Boolean(state.project_id))) return;
    return prior.text;
  }

  settled(state: TurnState, result: Outcome): void {
    const {turn_id,session_id,project_id} = state;
    this.inUse.delete(turn_id);
    const origin = this.resuming.get(turn_id);
    this.resuming.delete(turn_id);
    const previous = this.last.get(session_id);
    this.last.delete(session_id);
    if (!this.observing.delete(turn_id) || state.status !== 'completed' || result.verdict === 'failed' ||
      result.turn_id !== turn_id || !this.allowed(state) || this.revision(turn_id)) return;
    const source = this.source(turn_id);
    if (!source || source.project_id !== project_id || source.session_id !== session_id) return;
    const prior = previous && this.adjacent(state,previous.id);
    const ordinary = result.scenario === 'chat' && result.verdict === 'unknown';
    const closing = ordinary && prior && previous?.origin && closingReply(source.text);
    if (closing && !this.continuity.stillOpen(project_id,previous!.origin!)) return;
    const mark = ordinary && checkpoint(source.text);
    const action = closing ? {topic:previous.origin!.topic,outcome:closing,anchored:true} :
      mark ? {topic:mark.topic,outcome:mark.outcome,anchored:false} :
      observeGrowth(source.text,Boolean(state.image_id),result,prior);
    if (action?.topic === null) {
      this.pending.set(turn_id,action.outcome);
      if (this.pending.size > 64) this.pending.delete(this.pending.keys().next().value!);
    } else if (action && !this.dialogue.blocked(action.topic,Boolean(project_id))) {
      this.relationship.gateway.saveGrowth({
        turn_id, project_id, occurred_at:source.occurred_at, revision:1, topic:action.topic, outcome:action.outcome, note:'',
      },action.anchored ? previous?.id : undefined,closing ? previous?.origin?.turn_id : undefined);
      this.continuity.changed(project_id);
    }
    this.last.set(session_id,{id:turn_id,origin});
    if (this.last.size > 64) this.last.delete(this.last.keys().next().value!);
  }

  private match(text: string, projectId: string): string {
    const input = topicKey(text);
    // Consider every matching topic, even if the last review was years ago. Avoid guessing between unrelated topics.
    const keys = this.db.prepare(`SELECT DISTINCT r.topic_key FROM growth_review r
      WHERE r.project_id=? AND instr(?,r.topic_key)>0 AND ${VISIBLE} ORDER BY length(r.topic_key) DESC`)
      .all(projectId,input).map(row => String(row.topic_key))
      .filter(key => validGrowthTopic(key) && mentionsTopic(input,key));
    const key = keys[0];
    if (!key || keys.some(other => !key.includes(other))) return '';
    return key;
  }

  private character(project:string) {
    // Index seeks cap the evidence at 16 dates, including for a very busy project.
    const before = this.db.prepare(`SELECT ${SIGNAL_FIELDS},r.topic FROM growth_review r
      WHERE r.project_id=? AND r.occurred_at<? AND r.outcome IN ('draft','alternatives','verified','brief','chosen','pending')
      AND ${VISIBLE} ${NEWEST} LIMIT 1`);
    let until = localTimestamp().slice(0,10)+'Z';
    const days = [];
    const boundaries = this.dialogue.boundaries().filter(b=>b.active);
    for (let i=0;i<16;i++) {
      const row = before.get(project,until);
      if (!row) break;
      const day = CharacterDay.parse(row);
      until = day.occurred_at.slice(0,10);
      if (localDayDelta(localTimestamp(),until) > 1096) break;
      if (boundaries.some(b => day.topic.includes(b.subject) || b.subject === '工作' && project)) continue;
      days.push(day);
    }
    return {portrait:characterFromDays(days),days};
  }

  context(state:TurnState):string {
    if (!this.allowed(state) || !useGrowthDefault(state.input_text) || !canObserveGrowth(state.input_text)) return '';
    if (checkpoint(state.input_text) || closingReply(state.input_text)) return '';
    const work = this.workContext(state);
    const intent = characterIntent(state.input_text);
    if (!intent || work || state.image_id || observeGrowth(state.input_text,false)) return work;
    const {portrait,days} = this.character(state.project_id);
    if (!portrait) return '';
    const prompt = characterPrompt(portrait,intent);
    if (prompt) this.inUse.set(state.turn_id,days.map(row=>({turnId:row.turn_id,revision:row.revision})));
    return prompt;
  }

  private workContext(state: TurnState): string {
    const matched = this.match(state.input_text,state.project_id);
    const recall = this.continuity.recall(state,matched,text => this.dialogue.blocked(text,Boolean(state.project_id)));
    const key = recall?.key ?? matched;
    if (!key) return '';
    const [latest,previous] = this.db.prepare(`SELECT ${SIGNAL_FIELDS} FROM growth_review r
      WHERE r.project_id=? AND r.topic_key=? AND ${VISIBLE} ${NEWEST} LIMIT 2`)
      .all(state.project_id,key).map(row => Signal.parse(row));
    if (!latest) return '';
    if (!recall && WorkStageSchema.safeParse(latest.outcome).success &&
      (localDayDelta(localTimestamp(),latest.occurred_at) > recentWindow || latest.outcome === 'shelved' || latest.outcome === 'finished')) return '';
    // When the user brings new work or hits a problem, do not steer them back
    // to yesterday's pattern. Persist a change only after this turn succeeds.
    const current = observeGrowth(state.input_text,Boolean(state.image_id));
    if (current && current.outcome !== latest.outcome) return '';
    const approach = growthApproach(latest.outcome,previous?.outcome);
    const habit = this.habit(state.project_id,key,latest);
    const used = new Map(habit?.sources.map(row => [row.turn_id,row.revision]));
    const lesson = this.continuity.lesson(state.project_id,key,latest.turn_id);
    if (lesson) used.set(lesson.turnId,lesson.revision);
    for (const ref of recall?.sources ?? []) used.set(ref.turnId,ref.revision);
    if (recall?.origin) this.resuming.set(state.turn_id,recall.origin);
    used.set(latest.turn_id,latest.revision);
    if (latest.outcome === 'independent' && previous) used.set(previous.turn_id,previous.revision);
    this.inUse.set(state.turn_id,[...used].map(([turnId,revision]) => ({turnId,revision})));
    const style = habit ? `在上述方式下，沿用你作为伙伴逐渐养成的习惯「${habit.description}」不要额外加任务，也不主动回顾来历。` : '';
    // Private notes never enter the prompt. Only an explicit resumption can add a work excerpt.
    return (recall?.context ?? '') + `\n共同成长（仅供本轮参考）：${growthGuidance[approach]}${lesson?.text ?? ''}${style}优先满足当下要求和相处边界。直接照做，不复述规则、不索取评价、不推断能力、不改变权限。\n`;
  }
}
