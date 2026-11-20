import { randomUUID } from 'node:crypto';
import { Temporal } from '@js-temporal/polyfill';
import {
  DelegationManageToolArgumentsSchema,
  DelegationSpecSchema,
  type DelegationSpec,
  type DelegationView,
  type TurnState,
} from '@lobuddy/contracts';
import { resolveWallTime } from '@lobuddy/domain';
import type { DelegationService } from '../tasks/delegations.js';
import type { ApproveFn } from '../tools/configure.js';

function formatLocalHHMM(epochSeconds: number, timezone: string): string {
  const zdt = Temporal.Instant.fromEpochMilliseconds(Math.trunc(epochSeconds * 1000)).toZonedDateTimeISO(timezone);
  return `${String(zdt.hour).padStart(2, '0')}:${String(zdt.minute).padStart(2, '0')}`;
}

function normalizeLocalTime(raw: string): string {
  const trimmed = raw.trim().replace(' ', 'T');
  // Strip seconds if provided (ScheduleResolveSchema expects YYYY-MM-DDTHH:MM)
  return /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})(?::\d{2})?$/.test(trimmed)
    ? trimmed.slice(0, 16)
    : trimmed;
}

export class DelegationToolService {
  constructor(
    private readonly delegations: DelegationService,
    private readonly options: {
      defaultTimezone?: () => string;
      clock?: () => number;
      onChanged?: (scope: string) => void;
    } = {},
  ) {}

  private now(): number {
    return this.options.clock ? this.options.clock() : Math.floor(Date.now() / 1000);
  }

  private timezone(override?: string): string {
    return override?.trim() || this.options.defaultTimezone?.() || 'Asia/Shanghai';
  }

  async handle(
    rawInput: unknown,
    state: TurnState,
    approve: ApproveFn,
    signal: AbortSignal,
    active: () => boolean,
  ): Promise<string> {
    if (signal.aborted || !active()) throw Error('委托管理已取消');
    const args = DelegationManageToolArgumentsSchema.parse(rawInput);

    if (args.action === 'list') {
      const items = this.delegations.repo.list().slice(0, 20).map(item => ({
        id: item.id,
        revision: item.revision,
        status: item.status,
        goal: item.spec.goal,
        kind: item.spec.kind,
        wait: item.spec.wait,
        repeat: item.spec.repeat,
      }));
      return JSON.stringify({ delegations: items });
    }

    if (args.action === 'create') {
      if (!args.goal?.trim()) throw Error('创建委托需要提供明确的目标 goal');
      const tz = this.timezone(args.timezone);
      const kind = args.kind ?? 'reminder';
      const now = this.now();

      let wait: DelegationSpec['wait'];
      if (args.event) {
        wait = { kind: 'event', at: null, timezone: tz, event: args.event, subject_id: '' };
      } else if (args.local_time) {
        const at = resolveWallTime(normalizeLocalTime(args.local_time), tz);
        wait = { kind: 'time', at, timezone: tz, event: '', subject_id: '' };
      } else if (args.delay_minutes) {
        // Align to whole minute boundary so repeat rules pass local.second === 0 validation
        const rawAt = now + args.delay_minutes * 60;
        const at = Math.ceil(rawAt / 60) * 60;
        wait = { kind: 'time', at, timezone: tz, event: '', subject_id: '' };
      } else {
        wait = { kind: 'user', at: null, timezone: tz, event: '', subject_id: '' };
      }

      const repeatFreq = args.repeat_frequency ?? 'once';
      let repeat: DelegationSpec['repeat'] = {
        frequency: 'once',
        local_time: '',
        weekdays: [],
        end_at: null,
        catch_up: true,
      };
      if (repeatFreq !== 'once') {
        if (wait.kind !== 'time' || !wait.at) throw Error('重复委托必须提供具体的执行时间（local_time 或 delay_minutes）');
        const hhmm = formatLocalHHMM(wait.at, tz);
        const weekdays = repeatFreq === 'weekly'
          ? (args.repeat_weekdays?.length ? args.repeat_weekdays : [Temporal.Instant.fromEpochMilliseconds(Math.trunc(wait.at * 1000)).toZonedDateTimeISO(tz).dayOfWeek - 1])
          : [];
        repeat = {
          frequency: repeatFreq,
          local_time: hhmm,
          weekdays,
          end_at: null,
          catch_up: true,
        };
      }

      const criteria = kind === 'reminder'
        ? ['通知按规则投递（不代表已读）']
        : kind === 'organize-files'
          ? ['副本数量和内容校验通过，原文件保留']
          : ['资料来源覆盖且引用可追溯'];

      const spec = DelegationSpecSchema.parse({
        goal: args.goal,
        kind,
        session_id: state.session_id,
        source_message_id: state.turn_id,
        project_id: state.project_id,
        sources: args.sources ?? [],
        criteria,
        wait,
        repeat,
      });

      let view: DelegationView = this.delegations.repo.create(randomUUID(), spec);
      let confirmed = false;

      if (args.auto_confirm && kind === 'reminder' && wait.kind !== 'user') {
        const timeDesc = wait.kind === 'time' && wait.at
          ? new Date(wait.at * 1000).toLocaleString('zh-CN', { timeZone: tz })
          : `事件触发（${wait.event}）`;
        const repeatDesc = repeat.frequency === 'daily'
          ? `每日 ${repeat.local_time}`
          : repeat.frequency === 'weekly'
            ? `每周 ${repeat.local_time}`
            : '单次';
        const preview = `定时提醒：${spec.goal}\n时间：${timeDesc}（${repeatDesc}）`;
        const approved = await approve(
          'lobuddy_delegation_manage',
          preview,
          args.reason || '确认按此时间安排定时提醒并启用调度',
        );
        if (approved && !signal.aborted && active()) {
          const baseAnchor = Math.max(now, wait.at ?? now);
          const expiresAt = baseAnchor + 30 * 86400;
          view = await this.delegations.change(randomUUID(), 'confirm', {
            delegation_id: view.id,
            revision: view.revision,
            expires_at: expiresAt,
          });
          confirmed = true;
        }
      }

      this.options.onChanged?.('delegation.create');
      return JSON.stringify({
        created: true,
        confirmed,
        delegation: {
          id: view.id,
          revision: view.revision,
          status: view.status,
          goal: view.spec.goal,
          wait: view.spec.wait,
          repeat: view.spec.repeat,
        },
      });
    }

    if (!args.delegation_id) throw Error('请提供要操作的 delegation_id');
    const existing = this.delegations.repo.get(args.delegation_id);

    if (args.action === 'edit') {
      const tz = this.timezone(args.timezone || existing.spec.wait.timezone);
      const now = this.now();
      let nextWait = existing.spec.wait;
      if (args.event) {
        nextWait = { kind: 'event', at: null, timezone: tz, event: args.event, subject_id: '' };
      } else if (args.local_time) {
        nextWait = { kind: 'time', at: resolveWallTime(normalizeLocalTime(args.local_time), tz), timezone: tz, event: '', subject_id: '' };
      } else if (args.delay_minutes) {
        const rawAt = now + args.delay_minutes * 60;
        const at = Math.ceil(rawAt / 60) * 60;
        nextWait = { kind: 'time', at, timezone: tz, event: '', subject_id: '' };
      }

      let nextRepeat = existing.spec.repeat;
      if (args.repeat_frequency === 'once') {
        nextRepeat = { frequency: 'once', local_time: '', weekdays: [], end_at: null, catch_up: true };
      } else if (args.repeat_frequency === 'daily' || args.repeat_frequency === 'weekly') {
        if (nextWait.kind !== 'time' || !nextWait.at) throw Error('重复委托需要明确的触发时间');
        const hhmm = formatLocalHHMM(nextWait.at, tz);
        nextRepeat = {
          frequency: args.repeat_frequency,
          local_time: hhmm,
          weekdays: args.repeat_frequency === 'weekly'
            ? (args.repeat_weekdays?.length ? args.repeat_weekdays : [Temporal.Instant.fromEpochMilliseconds(Math.trunc(nextWait.at * 1000)).toZonedDateTimeISO(tz).dayOfWeek - 1])
            : [],
          end_at: null,
          catch_up: true,
        };
      }

      const nextSpec = DelegationSpecSchema.parse({
        ...existing.spec,
        ...(args.goal ? { goal: args.goal } : {}),
        ...(args.sources ? { sources: args.sources } : {}),
        wait: nextWait,
        repeat: nextRepeat,
      });
      const updated = await this.delegations.change(randomUUID(), 'edit', {
        delegation_id: existing.id,
        revision: existing.revision,
        spec: nextSpec,
      });
      this.options.onChanged?.('delegation.edit');
      return JSON.stringify({
        updated: true,
        delegation: {
          id: updated.id,
          revision: updated.revision,
          status: updated.status,
          goal: updated.spec.goal,
          wait: updated.spec.wait,
          repeat: updated.spec.repeat,
        },
      });
    }

    const updated = await this.delegations.change(randomUUID(), args.action, {
      delegation_id: existing.id,
      revision: existing.revision,
    });
    this.options.onChanged?.(`delegation.${args.action}`);
    return JSON.stringify({
      changed: true,
      action: args.action,
      delegation: {
        id: updated.id,
        revision: updated.revision,
        status: updated.status,
        goal: updated.spec.goal,
      },
    });
  }
}
