import type { Store } from '../storage/database.js';
import { type RuntimeSettings } from '@lobuddy/contracts';
import { NotificationRepository } from '../storage/notifications.js';
import { NotificationDecisions } from './decisions.js';
import { TaskCoordinator } from '../tasks/coordinator.js';
import type { createCompanionServices } from '../companion-service.js';
import type { JevClient } from '../engine/jev.js';
export class LocalScheduler {
  readonly notifications: NotificationRepository;
  readonly decisions: NotificationDecisions;
  suspended = false;
  private closed = false;
  private timer?: ReturnType<typeof setInterval>;
  private pending?: Promise<void>;
  private readonly startedAt = Date.now();
  voiceActive = () => false;
  stopVoice = async () => {};
  onIdleTick?: () => Promise<unknown>;
  onPower?: (suspended: boolean) => void;
  constructor(store: Store, readonly tasks: TaskCoordinator,readonly companion: Awaited<ReturnType<typeof createCompanionServices>>,
    readonly settings: () => RuntimeSettings,credentials: () => { key: string; secrets: string[] },client?: JevClient) {
    this.notifications = new NotificationRepository(store);
    this.notifications.valid = notice => !companion.dialogue.blocked(notice.text,false);
    this.decisions = new NotificationDecisions(store,settings,this.notifications,() => this.quiet(),credentials,client);
    this.notifications.eligible = notice => this.decisions.allowed(notice);
  }
  quiet(): boolean {
    return this.closed || this.suspended || this.companion.focus.active || this.companion.companionship.policy.do_not_disturb ||
      this.voiceActive() || this.tasks.activeStates().some(state => state.lane === 'foreground') || this.companion.companionship.engaged;
  }
  start(): void {
    if (this.closed || this.timer) return;
    this.timer = setInterval(() => { void this.tick().catch(() => {}); },1000); this.timer.unref();
  }
  tick(): Promise<void> {
    return this.pending ??= this.run().finally(() => { this.pending = undefined; });
  }
  private async run(): Promise<void> {
    if (this.closed || this.suspended) return;
    this.decisions.poll();
    if (this.quiet() || this.tasks.busy || this.companion.learning.view().state === 'running') return;
    if (this.onIdleTick && Date.now() - this.startedAt >= 30_000) {
      void this.onIdleTick().catch(() => {});
    }
  }
  async power(suspended: boolean): Promise<void> {
    this.suspended = suspended;
    this.companion.delivery.suspended = suspended;
    if (suspended) this.companion.delivery.hide();
    this.companion.discovery.power(suspended);
    this.onPower?.(suspended);
    if (suspended) {
      await this.decisions.stop(); await this.stopVoice();
      for (const state of this.tasks.activeStates()) await this.tasks.cancel(state.turn_id);
      await this.pending;
    }
  }
  async close(): Promise<void> {
    this.closed = true; if (this.timer) clearInterval(this.timer);
    this.onPower?.(true);
    await this.decisions.stop(true); await this.pending;
  }
}
