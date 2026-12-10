import { execFile } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
export const EVOLVE_HEALTH_MARKER = 'evolve-pending-health.json';

export interface EvolvePendingHealth {
  proposalId: string;
  title: string;
  repoPath: string;
  previousHead: string;
  appliedHead: string;
  appliedAt: number;
  attempts: number;
}

export type WatchdogExec = (command: string, args: string[], cwd: string) => Promise<{ stdout: string; stderr: string }>;

function defaultWatchdogExec(command: string, args: string[], cwd: string): Promise<{ stdout: string; stderr: string }> {
  const pathEnv = [
    process.env.PATH ?? '',
    '/opt/homebrew/bin',
    '/usr/local/bin',
    '/usr/bin',
    '/bin',
  ].filter(Boolean).join(':');
  return execFileAsync(command, args, {
    cwd,
    timeout: 4 * 60 * 1000,
    maxBuffer: 8 * 1024 * 1024,
    env: { ...process.env, PATH: pathEnv },
  }).then(res => ({ stdout: String(res.stdout ?? ''), stderr: String(res.stderr ?? '') }));
}

export interface WatchdogRollbackOutcome {
  rolledBack: boolean;
  reason: string;
  marker?: EvolvePendingHealth;
  error?: string;
}

export class EvolveWatchdog {
  private readonly markerPath: string;
  private readonly execCmd: WatchdogExec;
  private readonly handshakeTimeoutMs: number;
  private readonly stableGraceMs: number;
  private activeMarker: EvolvePendingHealth | null = null;

  constructor(options: {
    dataDir: string;
    execCmd?: WatchdogExec;
    handshakeTimeoutMs?: number;
    stableGraceMs?: number;
  }) {
    this.markerPath = join(options.dataDir, EVOLVE_HEALTH_MARKER);
    this.execCmd = options.execCmd ?? defaultWatchdogExec;
    this.handshakeTimeoutMs = options.handshakeTimeoutMs ?? 15_000;
    this.stableGraceMs = options.stableGraceMs ?? 8_000;
  }

  readMarker(): EvolvePendingHealth | null {
    if (!existsSync(this.markerPath)) return null;
    try {
      const parsed = JSON.parse(readFileSync(this.markerPath, 'utf8')) as Partial<EvolvePendingHealth>;
      if (!parsed.repoPath || !parsed.previousHead || !parsed.proposalId) return null;
      return {
        proposalId: String(parsed.proposalId),
        title: String(parsed.title ?? ''),
        repoPath: String(parsed.repoPath),
        previousHead: String(parsed.previousHead),
        appliedHead: String(parsed.appliedHead ?? ''),
        appliedAt: Number(parsed.appliedAt ?? Date.now()),
        attempts: Number(parsed.attempts ?? 0),
      };
    } catch {
      return null;
    }
  }

  clearMarker(): void {
    this.activeMarker = null;
    try { rmSync(this.markerPath, { force: true }); } catch { /* ignore */ }
  }

  private async performRollback(marker: EvolvePendingHealth, reason: string): Promise<WatchdogRollbackOutcome> {
    try {
      await this.execCmd('git', ['reset', '--hard', marker.previousHead], marker.repoPath);
      await this.execCmd('npm', ['run', 'build:packages'], marker.repoPath);
      await this.execCmd('npm', ['run', '--workspace', '@lobuddy/dsh-bridge', 'build'], marker.repoPath);
      await this.execCmd('npm', ['run', '--workspace', 'lobuddy-desktop', 'build'], marker.repoPath);
      this.clearMarker();
      return { rolledBack: true, reason, marker };
    } catch (err) {
      this.clearMarker();
      return {
        rolledBack: false,
        reason,
        marker,
        error: err instanceof Error ? err.message : '自动回滚命令执行失败',
      };
    }
  }

  /**
   * Called at early app startup before starting business service.
   * If a prior evolved launch crashed before clearing the marker (attempts >= 1), rolls back immediately.
   * Otherwise increments attempts on disk to guard against a hard crash during this boot.
   */
  async beginBoot(): Promise<WatchdogRollbackOutcome | null> {
    const marker = this.readMarker();
    if (!marker) return null;

    if (marker.attempts >= 1) {
      return this.performRollback(marker, '上次自演进启动未能通过健康检查（疑似崩溃退出），已自动回滚至上一稳定版本。');
    }

    const updated: EvolvePendingHealth = { ...marker, attempts: marker.attempts + 1 };
    this.activeMarker = updated;
    writeFileSync(this.markerPath, JSON.stringify(updated, null, 2), { mode: 0o600 });
    return null;
  }

  /**
   * Monitors service handshake (15s timeout) and post-handshake stability (8s grace window).
   * Clears marker on healthy startup, or triggers automatic git reset + rebuild rollback on failure.
   */
  async monitorStartup(
    handshake: Promise<unknown>,
    isConnected: () => boolean,
  ): Promise<WatchdogRollbackOutcome | null> {
    const marker = this.activeMarker ?? this.readMarker();
    if (!marker) return null;

    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        handshake,
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(Error('启动握手超时')), this.handshakeTimeoutMs);
        }),
      ]);
    } catch (err) {
      return this.performRollback(
        marker,
        `自演进后 15 秒内后台服务握手失败（${err instanceof Error ? err.message : '未知错误'}），已自动回滚。`,
      );
    } finally {
      if (timer) clearTimeout(timer);
    }

    await new Promise<void>(resolve => setTimeout(resolve, this.stableGraceMs));
    if (!isConnected()) {
      return this.performRollback(marker, '自演进后服务连接在观察期内异常断开，已自动回滚至上一稳定版本。');
    }

    this.clearMarker();
    return null;
  }
}
