import { PetStateSchema, PetProgressEventSchema, ObservedUsageSchema, ProgressOverviewSchema, NotificationViewSchema, localTimestamp,
  type TurnState, type ServiceEvent, type PetProgressEvent } from '@lobuddy/contracts';
import { ABILITIES, availableAbilities, difficulty, requiredExp, rewardCompletion } from '@lobuddy/domain';
import { Store } from './database.js';
import { PetRepository } from './pet.js';
import { TurnRepository } from './turns.js';
import { OutcomeRepository } from './outcomes.js';
import { parseStoredJson } from './json.js';
import { DelegationRepository } from './delegations.js';
import { NotificationRepository } from './notifications.js';

export class RuntimeLedger {
  readonly outcomes: OutcomeRepository;
  private readonly pet: PetRepository;
  constructor(private readonly store: Store, private readonly turns: TurnRepository) {
    this.outcomes = new OutcomeRepository(store); this.pet = new PetRepository(store);
  }
  usage(state: TurnState, sequence: number, input: unknown): void {
    const value = ObservedUsageSchema.parse(input), cached = value.cacheReadTokens + value.cacheWriteTokens;
    if (!Number.isSafeInteger(cached) || !Number.isSafeInteger(value.inputTokens + cached)) throw Error('用量溢出');
    this.store.run('INSERT OR IGNORE INTO model_usage VALUES(?,?,?,?,?,?,?)', state.turn_id, sequence, state.session_id,
      value.inputTokens + cached, value.outputTokens, cached, localTimestamp());
  }
  auxiliaryUsage(analysisId: string, source: string, input: unknown): boolean {
    const value = ObservedUsageSchema.parse(input), cached = value.cacheReadTokens + value.cacheWriteTokens;
    if (!Number.isSafeInteger(cached) || !Number.isSafeInteger(value.inputTokens + cached)) throw Error('用量溢出');
    const cleanSource = source.trim().slice(0, 48) || 'analysis';
    const res = this.store.run(
      'INSERT OR IGNORE INTO model_usage VALUES(?,?,?,?,?,?,?)',
      `aux:${analysisId}`,
      1,
      `aux:${cleanSource}`,
      value.inputTokens + cached,
      value.outputTokens,
      cached,
      localTimestamp(),
    );
    return Number(res.changes ?? 0) > 0;
  }
  recordSkillUse(state: TurnState, skillId: string): void { this.store.run('INSERT OR IGNORE INTO skill_use VALUES(?,?)', state.task_id, skillId); }
  finish(state: TurnState, fault?: () => void): { progress: PetProgressEvent; events: ServiceEvent[] } {
    if (['queued', 'running'].includes(state.status)) throw Error('任务尚未结束');
    return this.store.transaction(() => {
      const prior = this.store.connection.prepare('SELECT progress_json,status FROM turn_settlement WHERE task_id=?').get(state.task_id);
      const resume = Boolean(prior && state.run_id && prior.status !== 'completed' &&
        new DelegationRepository(this.store).run(state.run_id).status === 'running');
      if (prior && !resume) return { progress: PetProgressEventSchema.parse(parseStoredJson(String(prior.progress_json))), events: [] };
      this.turns.save(state); this.turns.saveReply(state);
      let pet = this.pet.get() ?? PetStateSchema.parse({});
      let progress = PetProgressEventSchema.parse({ current_exp: pet.exp, required_exp: requiredExp(pet.level) });
      const task = difficulty(state.input_text), now = localTimestamp();
      const status = state.status === 'completed' ? 'success' : state.status === 'interrupted' ? 'cancelled' : state.status;
      const existed = this.store.connection.prepare('SELECT id,status FROM task_record WHERE id=?').get(state.task_id);
      this.store.run(`INSERT OR IGNORE INTO task_record(id,input_text,task_type,status,difficulty,reward_exp,created_at,finished_at)
        VALUES(?,?,'general',?,?,?,?,?)`, state.task_id, state.input_text, status, task.difficulty, task.reward, now, now);
      this.store.run('INSERT OR IGNORE INTO task_result(task_id,success,raw_result,summary,error_message,created_at) VALUES(?,?,?,?,?,?)',
        state.task_id, Number(state.status === 'completed'), state.output_text, state.output_text, state.error, now);
      if (resume) {
        this.store.run('UPDATE task_record SET status=?,finished_at=? WHERE id=?',status,now,state.task_id);
        this.store.run('UPDATE task_result SET success=?,raw_result=?,summary=?,error_message=? WHERE task_id=?',Number(state.status === 'completed'),state.output_text,state.output_text,state.error,state.task_id);
      }
      if (state.status === 'completed' && (!existed || resume && existed.status !== 'success')) {
        ({ pet, progress } = rewardCompletion(pet, state.input_text));
        const count = Number(this.store.connection.prepare("SELECT count(*) n FROM task_record WHERE status='success'").get()!.n);
        for (const ability of availableAbilities(pet, count)) if (this.store.run('INSERT OR IGNORE INTO unlocked_abilities VALUES(?,?)', ability.id, now).changes) {
          progress.unlocked_abilities.push([ability.id, ability.name]);
        }
      }
      this.pet.save(pet);
      const outcome = this.outcomes.finishTurn(state.turn_id, state.status);
      new DelegationRepository(this.store).settleWithinTransaction(state.turn_id,state.status as 'completed' | 'failed' | 'cancelled' | 'interrupted',outcome.verdict,outcome.reason);
      this.store.run(`INSERT INTO turn_settlement VALUES(?,?,?,?,?) ON CONFLICT(task_id) DO UPDATE SET
        status=excluded.status,progress_json=excluded.progress_json,created_at=excluded.created_at`, state.task_id, state.turn_id, state.status, JSON.stringify(progress), now);
      if (state.lane === 'background') new NotificationRepository(this.store).settle(NotificationViewSchema.parse({
        id: 'task-' + state.turn_id,reason: 'task_result',source_id: state.turn_id,delegation_id: state.delegation_id,
        text: [...state.input_text].slice(0,80).join('') + '：' + outcome.reason,planned_at: Date.now() / 1000,created_at: Date.now() / 1000,
      }));
      // Ordinary dialogue can retain historical EXP but never counts as verified skill success.
      const events = [this.turns.event(state, 'task.outcome', { ...outcome }),
        this.turns.event(state, 'progress.changed', { ...progress }),
        this.turns.event(state, `turn.${state.status}`, { status: state.status, error: state.error })];
      fault?.(); return { progress, events };
    });
  }
  recover(): void {
    this.turns.interruptUnfinished();
    const missing = this.store.connection.prepare(`SELECT t.turn_id FROM service_turn t LEFT JOIN turn_settlement s ON s.turn_id=t.turn_id WHERE s.turn_id IS NULL`).all();
    for (const row of missing) this.finish(this.turns.get(String(row.turn_id)));
  }
  summary() {
    const usage = this.store.connection.prepare(`SELECT COALESCE(SUM(input_tokens),0) AS input, COALESCE(SUM(output_tokens),0) AS output,
      COALESCE(SUM(cached_tokens),0) AS cached,COUNT(*) AS calls FROM model_usage`).get();
    const completed = this.store.connection.prepare("SELECT count(*) n FROM task_record WHERE status='success'").get()!.n;
    const unlocked = new Map(this.store.connection.prepare('SELECT * FROM unlocked_abilities').all().map(row => [row.ability_id, row.unlocked_at]));
    return ProgressOverviewSchema.parse({ completed_tasks: completed, usage, pet: this.pet.getOrCreate(),
      abilities: ABILITIES.map(ability => ({ ...ability, unlocked_at: unlocked.get(ability.id) ?? null })) });
  }
  todayUsageEntries(nowDate = new Date()) {
    const day = `${nowDate.getFullYear()}-${String(nowDate.getMonth() + 1).padStart(2, '0')}-${String(nowDate.getDate()).padStart(2, '0')}`;
    const rows = this.store.connection.prepare(
      `SELECT input_tokens, output_tokens, cached_tokens, created_at
       FROM model_usage
       WHERE substr(created_at, 1, 10) = ?
       ORDER BY created_at ASC`,
    ).all(day) as Array<{ input_tokens: number; output_tokens: number; cached_tokens: number; created_at: string }>;
    return rows.map(row => {
      const input_tokens = Number(row.input_tokens ?? 0);
      const cached_tokens = Math.min(input_tokens, Number(row.cached_tokens ?? 0));
      return {
        input_tokens,
        uncached_input_tokens: Math.max(0, input_tokens - cached_tokens),
        cached_tokens,
        output_tokens: Number(row.output_tokens ?? 0),
        created_at: String(row.created_at ?? ''),
      };
    });
  }
  todayUsage(nowDate = new Date()) {
    const day = `${nowDate.getFullYear()}-${String(nowDate.getMonth() + 1).padStart(2, '0')}-${String(nowDate.getDate()).padStart(2, '0')}`;
    const row = this.store.connection.prepare(
      `SELECT COALESCE(SUM(input_tokens),0) AS input_tokens,
              COALESCE(SUM(output_tokens),0) AS output_tokens,
              COALESCE(SUM(cached_tokens),0) AS cached_tokens,
              COUNT(*) AS calls
       FROM model_usage
       WHERE substr(created_at, 1, 10) = ?`,
    ).get(day) as { input_tokens: number; output_tokens: number; cached_tokens: number; calls: number };
    const input_tokens = Number(row?.input_tokens ?? 0);
    const output_tokens = Number(row?.output_tokens ?? 0);
    const cached_tokens = Math.min(input_tokens, Number(row?.cached_tokens ?? 0));
    const uncached_input_tokens = Math.max(0, input_tokens - cached_tokens);
    const total_tokens = input_tokens + output_tokens;
    const cache_hit_rate = input_tokens > 0 ? Number((cached_tokens / input_tokens).toFixed(4)) : 0;
    return {
      day,
      input_tokens,
      uncached_input_tokens,
      cached_tokens,
      output_tokens,
      total_tokens,
      cache_hit_rate,
      calls: Number(row?.calls ?? 0),
    };
  }
}
