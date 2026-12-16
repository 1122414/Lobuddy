import type { DatabaseSync } from 'node:sqlite';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { lstat } from 'node:fs/promises';
import * as contract from '@lobuddy/contracts';
import { checkpoint, closingReply, localDayDelta, mentionsTopic, privateGrowthText, revisit, topicKey, validGrowthTopic, verifiedWork } from '@lobuddy/domain';
import { Store, StorageError } from './database.js';
import { atomicPrivateWrite, readPrivate } from './files.js';
import { parseStoredJson } from './json.js';
import { followsReply } from './chat.js';

const JSON_COLUMNS: Record<string, Record<string, { parse(value: unknown): unknown }>> = {
  service_turn: { request_json: contract.TurnSendSchema, state_json: contract.TurnStateSchema },
  service_event: { event_json: contract.ServiceEventSchema },
  delegation: { body: contract.DelegationViewSchema }, delegation_revision: { body: contract.DelegationViewSchema },
  delegation_run: { body: contract.DelegationRunSchema }, delegation_request: { result: contract.JsonValueSchema },
  delegation_checkpoint: { body: contract.JsonRecordSchema, sources: contract.JsonRecordSchema },
  dialogue_boundary: { body: contract.QuietBoundarySchema }, dialogue_state: { body: contract.DialogueStateSchema },
  dialogue_invitation: { body: contract.JsonRecordSchema }, jev_decision: { body: contract.JevDecisionSchema },
  notification: { body: contract.NotificationViewSchema }, personal_project: { body: contract.ProjectViewSchema },
  project_source: { body: contract.SourceViewSchema }, pet_state: { personality_json: contract.PetPersonalitySchema },
  workflow_version: { body: contract.WorkflowDefinitionSchema, evidence: contract.JsonStringListSchema, evaluation: contract.JsonRecordSchema },
  relationship: { source_ids: contract.JsonStringListSchema }, relationship_revision: { value: contract.RelationViewSchema },
  task_acceptance: { body: contract.OutcomeSchema }, task_effect: { body: contract.JsonValueSchema },
  learning_job: { result: contract.JsonRecordSchema }, skill_candidate: { metadata: contract.JsonRecordSchema },
  skill_candidate_revision: { body: contract.SkillCandidateSchema },
  hitl_approval_log: { affected_paths_json: contract.JsonStringListSchema, risk_tags_json: contract.JsonStringListSchema },
  migration_record: { detail_json: contract.JsonRecordSchema }, turn_settlement: { progress_json: contract.JsonRecordSchema },
  user_themes: { colors_json: contract.JsonRecordSchema },
};
export function validateStoredJson(db: DatabaseSync): void {
  const tables = new Set(db.prepare("SELECT name FROM sqlite_schema WHERE type='table'").all().map(row => String(row.name)));
  if (tables.has('companion_handoff')) for (const row of db.prepare('SELECT * FROM companion_handoff').iterate()) {
    if (!contract.CompanionHandoffSchema.safeParse(row).success) throw new StorageError('资料记录校验失败：companion_handoff');
  }
  if (tables.has('app_settings')) {
    const album = db.prepare("SELECT value FROM app_settings WHERE key='courtyard.album'").get();
    if (album) {
      try { contract.StampsSchema.parse(parseStoredJson(String(album.value))); }
      catch { throw new StorageError('小院收藏校验失败'); }
    }
  }
  if (tables.has('growth_review')) validateReviews(db);
  for (const [table, fields] of Object.entries(JSON_COLUMNS)) {
    if (!tables.has(table)) continue;
    for (const row of db.prepare(`SELECT * FROM "${table}"`).iterate()) {
      for (const [field, schema] of Object.entries(fields)) {
        if (row[field] === null || row[field] === undefined) continue;
        try { schema.parse(parseStoredJson(String(row[field]))); }
        catch { throw new StorageError(`资料记录校验失败：${table}.${field}；未覆盖原库`); }
      }
      if ('body' in fields && 'id' in row && typeof row.body === 'string') {
        const body: unknown = JSON.parse(row.body);
        if (body && typeof body === 'object' && !Array.isArray(body) && 'id' in body && body.id !== row.id) {
          throw new StorageError(`资料 ID 与正文不一致：${table}`);
        }
      }
    }
  }
}

function validateReviews(db: DatabaseSync): void {
  const rows = db.prepare(`SELECT r.*,q.session_id AS session,q.content AS question,q.created_at AS original_date,q.image_path AS image,a.content AS answer,s.state_json
    FROM growth_review r LEFT JOIN chat_message q ON q.id=r.turn_id AND q.role='user'
    LEFT JOIN chat_message a ON a.id=r.reply_id AND a.session_id=q.session_id AND a.role='assistant'
    LEFT JOIN service_turn s ON s.turn_id=r.turn_id`);
  const anchor = db.prepare(`SELECT s.state_json,q.content AS question,q.created_at AS created,a.content AS answer
    FROM service_turn s JOIN chat_message q ON q.id=s.turn_id AND q.role='user'
    JOIN chat_message a ON a.id=q.id||'-reply' AND a.session_id=q.session_id AND a.role='assistant'
    WHERE s.turn_id=? AND q.session_id=?`);
  for (const {reply_id,topic_key,session,question,image,answer,original_date,state_json,anchor_id,anchor_reply,origin_id,...row} of rows.iterate()) {
    const invalid = new StorageError('资料记录校验失败：growth_review');
    if (reply_id !== `${row.turn_id}-reply` || typeof question !== 'string' || typeof answer !== 'string') throw invalid;
    if (topic_key === '') {
      // A forgotten entry retains its version only until the underlying chat is deleted.
      if (anchor_id != null || anchor_reply != null || origin_id != null || !contract.GrowthForgetSchema.safeParse({turn_id:row.turn_id,revision:row.revision}).success ||
        [row.topic,row.outcome,row.note,row.project_id,row.occurred_at].some(value => value !== '')) throw invalid;
      continue;
    }
    const review = contract.GrowthReviewSchema.safeParse(row);
    if (!review.success || typeof state_json !== 'string') throw invalid;
    const turn = contract.TurnStateSchema.safeParse(parseStoredJson(state_json));
    const { topic,note,turn_id,project_id,outcome,revision,occurred_at } = review.data;
    const observed = contract.ObservedOutcomeSchema.safeParse(outcome).success;
    if (occurred_at !== original_date || (observed && (note || revision !== 1 || anchor_id === undefined))) throw invalid;
    if (outcome === 'verified') {
      const result = db.prepare('SELECT body FROM task_acceptance WHERE turn_id=?').get(turn_id);
      if (typeof result?.body !== 'string') throw invalid;
      const receipt = contract.OutcomeSchema.safeParse(parseStoredJson(result.body));
      if (!receipt.success || receipt.data.turn_id !== turn_id || !verifiedWork(receipt.data)) throw invalid;
    }
    let subject = question, anchorTime = '';
    if (anchor_id != null || anchor_reply != null) {
      if (!observed || outcome === 'verified' || typeof anchor_id !== 'string' || anchor_reply !== anchor_id+'-reply' ||
        !followsReply(db,turn_id,anchor_id)) throw invalid;
      const prior = anchor.get(anchor_id,session!);
      if (typeof prior?.question !== 'string' || typeof prior.state_json !== 'string') throw invalid;
      const source = contract.TurnStateSchema.safeParse(parseStoredJson(prior.state_json));
      if (!source.success || source.data.turn_id !== anchor_id || source.data.session_id !== session ||
        source.data.project_id !== project_id || source.data.lane !== 'foreground' || source.data.delegation_id ||
        source.data.status !== 'completed' || source.data.input_text !== prior.question || source.data.output_text !== prior.answer) throw invalid;
      subject = prior.question;
      anchorTime = String(prior.created);
    }
    if (origin_id != null) {
      const intent = revisit(subject);
      if (!intent || !anchor_id || typeof origin_id !== 'string' || origin_id === turn_id ||
        closingReply(question) !== outcome || (intent === 'named' && !mentionsTopic(topicKey(subject),topicKey(topic)))) throw invalid;
      const parent = db.prepare(`SELECT topic,outcome,occurred_at FROM growth_review WHERE turn_id=? AND origin_id IS NULL
        AND revision=1 AND project_id=? AND topic_key=? AND occurred_at<=?`).get(origin_id,project_id,topic_key!,occurred_at);
      if (!parent || parent.topic !== topic || !['pending','chosen','draft','alternatives','retry'].includes(String(parent.outcome))) throw invalid;
      const age = localDayDelta(anchorTime,String(parent.occurred_at));
      if (!Number.isFinite(age) || age < 0 || anchorTime > occurred_at ||
        (intent !== 'named' && age > 30) || (subject.includes('昨天') && age !== 1)) throw invalid;
      subject = topic;
    } else if (contract.WorkStageSchema.safeParse(outcome).success) {
      const mark = checkpoint(question);
      if (origin_id === undefined || anchor_id || mark?.topic !== topic || mark.outcome !== outcome) throw invalid;
    }
    if (!turn.success || turn.data.turn_id !== turn_id || turn.data.session_id !== session || turn.data.project_id !== project_id ||
      (observed && (image || null) !== (turn.data.image_id || null)) ||
      turn.data.lane !== 'foreground' || turn.data.delegation_id || turn.data.status !== 'completed' ||
      turn.data.input_text !== question || turn.data.output_text !== answer || privateGrowthText(topic) || privateGrowthText(note) ||
      topic_key !== topicKey(topic) || !validGrowthTopic(topic_key) || !mentionsTopic(topicKey(subject),topic_key)) throw invalid;
  }
}
const RECOVERY_REASON = '从旧版导入，需核对已有执行结果；未自动重放。';
export function recoverImportedWork(store: Store): void {
  const record = (kind: string, id: string) => store.run('INSERT OR IGNORE INTO ts_recovery(kind,entity_id,reason) VALUES(?,?,?)', kind, id, RECOVERY_REASON);
  for (const row of store.connection.prepare('SELECT turn_id,state_json FROM service_turn').all()) {
    const state = contract.TurnStateSchema.parse(JSON.parse(String(row.state_json)));
    if (['queued', 'running'].includes(state.status)) {
      state.status = 'interrupted'; state.error = RECOVERY_REASON;
      store.run('UPDATE service_turn SET state_json=? WHERE turn_id=?', JSON.stringify(state), String(row.turn_id));
      record('turn', state.turn_id);
    }
  }
  for (const row of store.connection.prepare('SELECT id,body FROM delegation').all()) {
    const state = contract.DelegationViewSchema.parse(JSON.parse(String(row.body)));
    // Keep authorization and immutable revisions as evidence; require an explicit recovery action.
    if (['scheduled', 'ready', 'running', 'waiting_user', 'waiting_event'].includes(state.status)) {
      state.status = 'needs_review'; state.reason = RECOVERY_REASON;
      store.run('UPDATE delegation SET body=? WHERE id=?', JSON.stringify(state), state.id); record('delegation', state.id);
    }
  }
  for (const row of store.connection.prepare('SELECT id,body FROM delegation_run').all()) {
    const state = contract.DelegationRunSchema.parse(JSON.parse(String(row.body)));
    if (['reserved', 'running'].includes(state.status)) {
      state.status = 'interrupted'; state.verdict = 'unknown'; state.reason = RECOVERY_REASON;
      store.run('UPDATE delegation_run SET body=? WHERE id=?', JSON.stringify(state), state.id); record('delegation-run', state.id);
    }
  }
  for (const row of store.connection.prepare("SELECT id FROM learning_job WHERE status='running'").all()) record('learning', String(row.id));
  store.run("UPDATE learning_job SET status='interrupted',error=? WHERE status='running'", RECOVERY_REASON);
  // Native DSH session files and old approvals remain evidence, not automatically resumable authority.
  for (const row of store.connection.prepare('SELECT engine_id FROM engine_session').all()) record('engine', String(row.engine_id));
}
function remap(path: string, oldRoot: string, newRoot: string): string {
  const absolute = isAbsolute(path) ? path : resolve(dirname(oldRoot), path);
  const suffix = relative(resolve(oldRoot), absolute);
  if (!suffix || suffix === '..' || suffix.startsWith(`..${sep}`) || isAbsolute(suffix)) throw new StorageError('资料资源超出已备份目录');
  return join(newRoot, suffix);
}
export async function relocateReferences(store: Store, manifest: contract.BackupManifest, stage: string, destination: string): Promise<void> {
  for (const row of store.connection.prepare('SELECT id,path,content FROM skill_record').all()) {
    const path = remap(String(row.path), manifest.source_workspace, join(destination, 'workspace'));
    const suffix = relative(join(destination, 'workspace'), path);
    if (!suffix.startsWith(`skills${sep}`)) throw new StorageError('旧技能路径不属于技能目录');
    let content = String(row.content);
    if (!content) content = (await readPrivate(join(stage, 'workspace', suffix), 256000)).toString('utf8');
    store.run('UPDATE skill_record SET path=?,content=? WHERE id=?', path, content, String(row.id));
  }
  for (const [table, field] of [['user_themes', 'source_image_path'], ['chat_message', 'image_path']] as const) {
    for (const row of store.connection.prepare(`SELECT id,"${field}" AS path FROM "${table}" WHERE "${field}" IS NOT NULL`).all()) {
      const path = String(row.path);
      if (!path || /^[a-f0-9]{64}$/.test(path)) continue;
      const replacement = remap(path, manifest.source_data, join(destination, 'data'));
      store.run(`UPDATE "${table}" SET "${field}"=? WHERE id=?`, replacement, String(row.id));
    }
  }
  const appearance = join(stage, 'data/pet_appearance.json');
  try { await lstat(appearance); } catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return; throw error; }
  const value = contract.JsonRecordSchema.parse(JSON.parse((await readPrivate(appearance)).toString()));
  if (typeof value.custom_asset_path === 'string' && value.custom_asset_path) {
    value.custom_asset_path = remap(value.custom_asset_path, manifest.source_data, join(destination, 'data'));
    await atomicPrivateWrite(appearance, Buffer.from(JSON.stringify(value)));
  }
}
