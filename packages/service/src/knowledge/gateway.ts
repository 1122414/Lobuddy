import { VisitDaysSchema, VisitHistoryRequestSchema, type VisitHistoryRequest, type VisitHistory } from '@lobuddy/contracts';
import { StampsSchema, AlbumRequestSchema, type AlbumRequest, type Album, MemoryItemSchema, ConversationSummarySchema, GrowthReviewSchema, GrowthReferenceSchema, ObservedOutcomeSchema, localTimestamp,
  type MemoryItem, type ConversationSummary, type GrowthReview } from '@lobuddy/contracts';
import { sanitizeMemory, SECRETS, stableIdentity, privateGrowthText, topicKey, validGrowthTopic } from '@lobuddy/domain';
import { Preferences } from '../storage/preferences.js';
import { MemoryRepository } from '../storage/memory.js';
import { randomUUID } from 'node:crypto';

export class MemoryWriteGateway {
  onChange?: () => void;
  constructor(readonly repository: MemoryRepository, private readonly refresh: () => void = () => {}) {}
  private save(input: MemoryItem): MemoryItem {
    const value = this.repository.save(MemoryItemSchema.parse({ ...input, title: sanitizeMemory(input.title),
      content: sanitizeMemory(input.content), updated_at: localTimestamp() }));
    this.onChange?.(); this.refresh(); return value;
  }
  private manual(input: MemoryItem): MemoryItem {
    const content = sanitizeMemory(input.content);
    if (!content || [...content].length > 2000) throw new Error('记忆内容长度无效');
    return MemoryItemSchema.parse({ ...input, title: sanitizeMemory(input.title), content, source: 'manual',
      confidence: 1, priority: 100, updated_at: localTimestamp() });
  }
  saveManual(input: MemoryItem, record?: () => void): MemoryItem {
    const [value] = this.repository.saveBatch([this.manual(input)],record);
    this.onChange?.(); this.refresh(); return value!;
  }
  saveProfile(cards: MemoryItem[], remove: string[], record: () => void): void {
    this.repository.saveBatch(cards.map(item => this.manual(item)),record,remove);
    this.onChange?.(); this.refresh();
  }
  // Keep the transcript visible, but never re-learn an assistant's own journal
  // interpretation as independent evidence or retrieve it through history search.
  bindJournal(session:string, turn:string, context:string): void {
    const store = this.repository.store, key = 'journal:session:'+session;
    const prior = store.connection.prepare('SELECT value FROM knowledge_state WHERE name=?').get(key);
    if (!prior && !context) return;
    const next = context && stableIdentity(context);
    store.transaction(() => {
      if (prior && prior.value !== next) {
        store.run("DELETE FROM engine_session WHERE session_id=? AND lane='foreground'",session);
        store.run('DELETE FROM knowledge_state WHERE name=?',key);
      }
      if (next) {
        store.run('INSERT OR REPLACE INTO knowledge_state VALUES(?,?)',key,next);
        store.run('INSERT OR IGNORE INTO relationship_barrier VALUES(?,?)',turn+'-reply',localTimestamp());
      }
    });
  }
  releaseJournalSession(session:string):void {
    this.repository.store.run('DELETE FROM knowledge_state WHERE name=?','journal:session:'+session);
  }
  revokeJournal(forgetThrough?:string,tasksOnly = false): void {
    const store = this.repository.store;
    store.transaction(() => {
      store.run("DELETE FROM engine_session WHERE lane='foreground' AND 'journal:session:' || session_id IN (SELECT name FROM knowledge_state WHERE name GLOB 'journal:session:*')");
      store.run("DELETE FROM knowledge_state WHERE name GLOB 'journal:session:*'");
      if (forgetThrough) store.run('INSERT OR REPLACE INTO knowledge_state VALUES(?,?)',
        tasksOnly ? 'journal:tasks-forgotten' : 'journal:forgotten',forgetThrough);
    });
  }
  // Local dates are deliberately absent from FTS, prompts, user profiles and peer messages.
  visit(request:VisitHistoryRequest,learning:boolean):VisitHistory {
    const change=VisitHistoryRequestSchema.parse(request);
    const settings=new Preferences(this.repository.store);
    const key='visit.history';
    const read=()=>settings.get(key)===undefined ? [] : VisitDaysSchema.parse(settings.json(key));
    if (change.op==='read' || change.op==='keep' && !learning) return {learning,days:read()};
    return this.repository.store.transaction(()=>{
      const days=read(), {nickname}=change;
      const day=localTimestamp().slice(0,10);
      if (change.op==='keep' && days.some(d=>d.nickname===nickname && d.day===day)) return {learning,days};
      const next=change.op==='forget' ? days.filter(d=>d.nickname!==nickname) : [{nickname,day},...days].slice(0,60);
      settings.set(key,JSON.stringify(VisitDaysSchema.parse(next)));
      return {learning,days:next};
    });
  }
  // Per-device souvenirs have no conversation, project, peer identity, FTS or engine association.
  courtyard(request: AlbumRequest, learning: boolean): Album {
    const change = AlbumRequestSchema.parse(request);
    const settings = new Preferences(this.repository.store);
    const key = 'courtyard.album';
    const read = () => settings.get(key) === undefined ? [] : StampsSchema.parse(settings.json(key));
    if (change.op === 'read' || change.op === 'keep' && !learning) return {learning,items:read()};
    return this.repository.store.transaction(() => {
      const items = read(), item = change.item;
      const index = items.findIndex(s => s.piece === item.piece && s.detail === item.detail && s.with === item.with);
      const previous = items[index], day = localTimestamp().slice(0,10);
      if (change.op === 'forget' ? !previous : previous && previous.latest >= day) return {learning,items};
      if (previous) items.splice(index,1);
      if (change.op === 'keep') items.unshift({...item,first:previous?.first ?? day,latest:day,days:(previous?.days ?? 0)+1});
      settings.set(key,JSON.stringify(StampsSchema.parse(items)));
      return {learning,items};
    });
  }
  // Reviews are not general-purpose memories. Keep private notes out of FTS and workspace projections.
  saveGrowth(input: GrowthReview, anchorId?: string, originId?: string): void {
    const value = GrowthReviewSchema.parse(input);
    const key = topicKey(value.topic);
    if (!validGrowthTopic(key) || privateGrowthText(value.topic) || privateGrowthText(value.note)) {
      throw new Error('复盘包含无效话题或敏感信息');
    }
    const { turn_id,revision,project_id,occurred_at,topic,outcome,note } = value;
    const observed = ObservedOutcomeSchema.safeParse(outcome).success;
    if (observed && (note || revision !== 1) || anchorId !== undefined &&
      (!observed || anchorId === turn_id || !GrowthReferenceSchema.safeParse({turn_id:anchorId}).success)) {
      throw new Error('无效的相处记录来源');
    }
    this.repository.store.transaction(() => {
      if (originId !== undefined && (!anchorId || !['finished','shelved'].includes(outcome) ||
        !this.repository.store.connection.prepare(`SELECT 1 FROM growth_review WHERE turn_id=? AND origin_id IS NULL
          AND project_id=? AND topic_key=? AND occurred_at<=? AND revision=1
          AND outcome IN ('pending','chosen','draft','alternatives','retry')`).get(originId,project_id,key,occurred_at))) {
        throw new Error('接续来源已失效');
      }
      const result = this.repository.store.run(`INSERT INTO growth_review
        (turn_id,reply_id,revision,project_id,occurred_at,topic,topic_key,outcome,note,anchor_id,anchor_reply,origin_id)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(turn_id) DO UPDATE SET revision=excluded.revision,
        project_id=excluded.project_id,occurred_at=excluded.occurred_at,
        topic=excluded.topic, topic_key=excluded.topic_key, outcome=excluded.outcome, note=excluded.note,
        anchor_id=excluded.anchor_id,anchor_reply=excluded.anchor_reply,origin_id=excluded.origin_id
        WHERE growth_review.revision=excluded.revision-1`,
        turn_id,`${turn_id}-reply`,revision,project_id,occurred_at,topic,key,outcome,note,anchorId ?? null,anchorId ? anchorId + '-reply' : null,originId ?? null);
      if (!result.changes) throw Error('复盘已经更新，请重新打开');
      if (revision > 1) this.repository.store.run('DELETE FROM growth_review WHERE origin_id=?',turn_id);
    });
  }
  forgetGrowth(turnId: string, revision: number): boolean {
    // Retain only the source link and version so a stale open editor cannot silently recreate a note.
    return this.repository.store.transaction(() => {
      const forgotten = this.repository.store.run(`UPDATE growth_review SET revision=revision+1,project_id='',occurred_at='',topic='',topic_key='',outcome='',note='',
        anchor_id=NULL,anchor_reply=NULL,origin_id=NULL
        WHERE turn_id=? AND revision=? AND topic_key<>''`,turnId,revision).changes > 0;
      if (forgotten) this.repository.store.run('DELETE FROM growth_review WHERE origin_id=?',turnId);
      return forgotten;
    });
  }
  retireGrowthSource(id: string): void {
    this.repository.store.run('DELETE FROM growth_review WHERE turn_id=? OR reply_id=? OR anchor_id=? OR anchor_reply=?',id,id,id,id);
  }
  saveKnowledgeArchive(input: {
    id: string;
    title: string;
    content: string;
    sessionId?: string | null;
    messageId?: string | null;
  }): MemoryItem {
    if (SECRETS.test(`${input.title}\n${input.content}`)) throw new Error('归档资料包含敏感凭据，已拒绝写入');
    const title = sanitizeMemory(input.title);
    const content = sanitizeMemory(input.content);
    if (!title || !content || [...content].length > 2000) throw new Error('归档资料内容长度无效');
    const existing = this.repository.get(input.id);
    return this.save(MemoryItemSchema.parse({
      ...(existing ?? { id: input.id }),
      memory_type: 'episodic_memory',
      scope: 'global',
      title,
      content,
      source: 'knowledge_archive',
      source_session_id: input.sessionId ?? existing?.source_session_id ?? null,
      source_message_id: input.messageId ?? existing?.source_message_id ?? null,
      confidence: 0.95,
      importance: 0.82,
      priority: 76,
      status: 'active',
      expires_at: null,
    }));
  }
  saveRelationship(input: MemoryItem): MemoryItem {
    if (!input.content || [...input.content].length > 1000 || sanitizeMemory(input.content) !== input.content) {
      throw new Error('相处记忆内容无效');
    }
    return this.save({ ...input, source: 'relationship' });
  }
  delete(id: string, record?: () => void): boolean {
    const result = this.repository.delete(id,record); this.onChange?.(); this.refresh(); return result;
  }
  saveSummary(input: ConversationSummary): ConversationSummary {
    return this.repository.saveSummary(ConversationSummarySchema.parse({ ...input, content: sanitizeMemory(input.content) }));
  }
  saveAdmitted(input: MemoryItem): MemoryItem { return this.save(input); }
  importLegacy(items: MemoryItem[], record: () => void): void {
    this.repository.saveBatch(items.map(input => MemoryItemSchema.parse({ ...input,
      title: sanitizeMemory(input.title), content: sanitizeMemory(input.content) })),record);
    // No projection writes until the complete import and its replay marker are durable.
    this.onChange?.(); this.refresh();
  }
  refreshProjection(): void { this.refresh(); }
  identity(name: string, sessionId: string, sourceId: string): MemoryItem {
    const content = sanitizeMemory(`My name is ${name}.`);
    const records = this.repository.list('system_profile', 'active', undefined, 100);
    const existing = records.find(item => item.content.includes(content) || content.includes(item.content));
    if (existing) return this.save({ ...existing, source: 'strong_signal', source_session_id: sessionId,
      source_message_id: sourceId, confidence: Math.max(existing.confidence, 0.95), importance: Math.max(existing.importance, 0.9) });
    for (const item of records) if (item.title === 'Identity' && item.source === 'strong_signal') this.repository.updateStatus(item.id, 'deprecated');
    return this.save(MemoryItemSchema.parse({ id: randomUUID(), memory_type: 'system_profile', title: 'Identity', content,
      source: 'strong_signal', source_session_id: sessionId, source_message_id: sourceId, confidence: 0.95, importance: 0.9, priority: 96 }));
  }
  recordExperience(eventId: string, title: string, content: string, sessionId?: string): MemoryItem {
    const id = stableIdentity(`experience:${eventId}`), existing = this.repository.get(id);
    if (existing) return existing;
    const expiry = new Date(); expiry.setDate(expiry.getDate() + 90);
    return this.save(MemoryItemSchema.parse({ id, memory_type: 'episodic_memory', title, content,
      source: 'app_event', source_session_id: sessionId ?? null, source_message_id: eventId,
      confidence: 1, importance: 0.4, priority: 40, expires_at: expiry.toISOString() }));
  }
}
