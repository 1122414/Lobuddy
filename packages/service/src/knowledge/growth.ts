import { GrowthReviewSchema, GrowthOutcomeSchema, type GrowthReview, type GrowthEditor,
  type GrowthSave, type GrowthSaveResult, type GrowthEntry, type GrowthPage, type TurnState } from '@lobuddy/contracts';
import { codepointSlice, growthApproach, growthGuidance, growthHabit, mentionsTopic, privateGrowthText, topicKey, useGrowthDefault, validGrowthTopic } from '@lobuddy/domain';
import type { CompanionDialogue } from '../companion/dialogue.js';
import type { TurnRepository } from '../storage/turns.js';
import type { Handlers } from '../rpc-server.js';
import { RpcFault } from '../fault.js';

const FIELDS = 'r.turn_id,r.revision,r.project_id,r.occurred_at,r.topic,r.outcome,r.note';
const VISIBLE = `r.topic_key<>'' AND NOT EXISTS
  (SELECT 1 FROM relationship_barrier b WHERE b.source_id IN (r.turn_id,r.reply_id))`;
const NEWEST = 'ORDER BY r.occurred_at DESC, r.turn_id DESC';
const Signal = GrowthReviewSchema.pick({turn_id:true,revision:true,outcome:true,occurred_at:true});
const SIGNAL_FIELDS = 'r.turn_id,r.revision,r.outcome,r.occurred_at';

export class GrowthService {
  private readonly inUse = new Map<string, { turnId: string; revision: number }[]>();
  constructor(private readonly dialogue: CompanionDialogue,private readonly turns: TurnRepository) {}
  private get db() { return this.dialogue.store.connection; }
  private get relationship() { return this.dialogue.relationship; }
  private get enabled(): boolean { return this.relationship.enabled && this.dialogue.learning.enabled(); }

  handlers(): Handlers {
    return {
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
      question.content !== turn.input_text || answer.content !== turn.output_text) return null;
    return { text:question.content, occurred_at:question.created_at, project_id:turn.project_id };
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
      AND (r.occurred_at,r.turn_id)<(?,?) ${NEWEST} LIMIT 2`).all(project_id,key,occurred_at,turn_id)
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

  settled(turnId: string): void { this.inUse.delete(turnId); }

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

  context(state: TurnState): string {
    if (state.lane !== 'foreground' || state.delegation_id || !this.enabled || !useGrowthDefault(state.input_text)) return '';
    const mode = this.dialogue.state(state.session_id)?.mode;
    if (mode === 'listening' || mode === 'quiet' || this.dialogue.blocked(state.input_text,Boolean(state.project_id))) return '';
    if (state.project_id && this.dialogue.projects.repo.project(state.project_id).status !== 'active') return '';
    const key = this.match(state.input_text,state.project_id);
    if (!key) return '';
    const [latest,previous] = this.db.prepare(`SELECT ${SIGNAL_FIELDS} FROM growth_review r
      WHERE r.project_id=? AND r.topic_key=? AND ${VISIBLE} ${NEWEST} LIMIT 2`)
      .all(state.project_id,key).map(row => Signal.parse(row));
    if (!latest) return '';
    const approach = growthApproach(latest.outcome,previous?.outcome);
    const habit = this.habit(state.project_id,key,latest);
    const used = new Map(habit?.sources.map(row => [row.turn_id,row.revision]));
    used.set(latest.turn_id,latest.revision);
    if (latest.outcome === 'independent' && previous) used.set(previous.turn_id,previous.revision);
    this.inUse.set(state.turn_id,[...used].map(([turnId,revision]) => ({turnId,revision})));
    const style = habit ? `在上述方式下，沿用你作为伙伴逐渐养成的习惯「${habit.description}」不要额外加任务，也不主动回顾来历。` : '';
    // Only fixed guidance crosses the model boundary. The user's private note and label stay in the local database.
    return `\n共同成长（仅供本轮参考）：${growthGuidance[approach]}${style}本轮明确要求和相处边界优先，不推断长期能力，不改变工具权限。\n`;
  }
}
