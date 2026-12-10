import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
  type Dirent,
} from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { promisify } from 'node:util';
import {
  SelfEvolutionApplyResultSchema,
  SelfEvolutionConfigPatchSchema,
  SelfEvolutionConfigSchema,
  SelfEvolutionProposalSchema,
  SelfEvolutionRollbackResultSchema,
  SelfEvolutionViewSchema,
  SelfEvolveToolArgumentsSchema,
  type SelfEvolutionApplyResult,
  type SelfEvolutionConfig,
  type SelfEvolutionConfigPatch,
  type SelfEvolutionProposal,
  type SelfEvolutionRollbackResult,
  type SelfEvolutionView,
} from '@lobuddy/contracts';
import type { Store } from '../storage/database.js';
import { Preferences } from '../storage/preferences.js';
import {
  assertPathMutable,
  assertPathReadable,
  IMMUTABLE_KERNEL_SUMMARY,
  resolveInsideRoot,
} from './policy.js';

const execFileAsync = promisify(execFile);

const CONFIG_KEY = 'self_evolution_config';
const PROPOSALS_KEY = 'self_evolution_proposals';
const HEALTH_MARKER_NAME = 'evolve-pending-health.json';
const MAX_PROPOSALS = 30;
const MAX_FILE_BYTES = 256 * 1024;
const SKIP_SEARCH_DIRS = new Set(['.git', 'node_modules', 'dist', 'dist-electron', 'release', '.local-upgrade', 'migration', 'reports']);

export interface PendingHealthMarker {
  proposalId: string;
  title: string;
  repoPath: string;
  previousHead: string;
  appliedHead: string;
  appliedAt: number;
  attempts: number;
}

export interface SelfEvolutionDeps {
  store: Store;
  dataDir: string;
  defaultRepoPath?: string;
  isLocked?: () => boolean;
  onChanged?: (scope: string) => void;
  /** Optional override for running verification & build commands in isolated tests. */
  runCommand?: (command: string, args: string[], cwd: string, signal?: AbortSignal) => Promise<{ stdout: string; stderr: string }>;
}

function defaultExec(command: string, args: string[], cwd: string, signal?: AbortSignal): Promise<{ stdout: string; stderr: string }> {
  const pathEnv = [
    process.env.PATH ?? '',
    '/opt/homebrew/bin',
    '/usr/local/bin',
    '/usr/bin',
    '/bin',
  ].filter(Boolean).join(':');
  return execFileAsync(command, args, {
    cwd,
    signal,
    timeout: 5 * 60 * 1000,
    maxBuffer: 8 * 1024 * 1024,
    env: { ...process.env, PATH: pathEnv },
  }).then(res => ({ stdout: String(res.stdout ?? ''), stderr: String(res.stderr ?? '') }));
}

function isValidLobuddyRepo(repoPath: string): { valid: boolean; reason: string } {
  const trimmed = repoPath.trim();
  if (!trimmed) return { valid: false, reason: '尚未配置本地源码仓库路径（打包版 .app 需绑定源码仓库路径后才可使用 L3 自演进）' };
  const resolved = resolve(trimmed);
  if (!existsSync(resolved) || !lstatSync(resolved).isDirectory()) {
    return { valid: false, reason: `目录不存在：${resolved}` };
  }
  if (!existsSync(join(resolved, '.git'))) {
    return { valid: false, reason: `目标目录不是 Git 仓库：${resolved}` };
  }
  const pkgPath = join(resolved, 'package.json');
  if (!existsSync(pkgPath)) {
    return { valid: false, reason: `缺少 package.json：${resolved}` };
  }
  try {
    const pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as { name?: string };
    if (pkg.name !== 'lobuddy') {
      return { valid: false, reason: `目标仓库 package.json name 为 "${pkg.name ?? ''}"，不是 Lobuddy 仓库` };
    }
  } catch {
    return { valid: false, reason: '无法解析目标仓库 package.json' };
  }
  return { valid: true, reason: '' };
}

export class SelfEvolutionService {
  private readonly prefs: Preferences;
  private readonly worktreesRoot: string;
  private readonly healthMarkerPath: string;
  private readonly execCmd: NonNullable<SelfEvolutionDeps['runCommand']>;

  constructor(private readonly deps: SelfEvolutionDeps) {
    this.prefs = new Preferences(deps.store);
    this.worktreesRoot = join(deps.dataDir, 'evolve-worktrees');
    this.healthMarkerPath = join(deps.dataDir, HEALTH_MARKER_NAME);
    this.execCmd = deps.runCommand ?? defaultExec;
  }

  config(): SelfEvolutionConfig {
    const raw = this.prefs.json(CONFIG_KEY);
    const parsed = SelfEvolutionConfigSchema.safeParse(raw);
    const base = parsed.success ? parsed.data : SelfEvolutionConfigSchema.parse({});
    if (!base.repo_path && this.deps.defaultRepoPath && isValidLobuddyRepo(this.deps.defaultRepoPath).valid) {
      return { ...base, repo_path: resolve(this.deps.defaultRepoPath) };
    }
    return base;
  }

  configure(patch: SelfEvolutionConfigPatch): SelfEvolutionView {
    const parsed = SelfEvolutionConfigPatchSchema.parse(patch);
    const current = this.config();
    const next = SelfEvolutionConfigSchema.parse({
      ...current,
      ...parsed,
      repo_path: parsed.repo_path !== undefined ? parsed.repo_path.trim() : current.repo_path,
    });
    const check = isValidLobuddyRepo(next.repo_path);
    const effectiveNext: SelfEvolutionConfig = next.enabled && !check.valid
      ? { ...next, enabled: false }
      : next;
    this.prefs.set(CONFIG_KEY, JSON.stringify(effectiveNext));
    this.deps.onChanged?.('evolve.configure');
    return this.viewSync();
  }

  proposals(): SelfEvolutionProposal[] {
    const raw = this.prefs.json(PROPOSALS_KEY);
    if (!Array.isArray(raw)) return [];
    const out: SelfEvolutionProposal[] = [];
    for (const item of raw) {
      const parsed = SelfEvolutionProposalSchema.safeParse(item);
      if (parsed.success) out.push(parsed.data);
    }
    return out.sort((a, b) => b.updated_at - a.updated_at).slice(0, MAX_PROPOSALS);
  }

  private saveProposals(list: SelfEvolutionProposal[]): void {
    const sorted = [...list].sort((a, b) => b.updated_at - a.updated_at).slice(0, MAX_PROPOSALS);
    this.prefs.set(PROPOSALS_KEY, JSON.stringify(sorted));
  }

  private upsertProposal(proposal: SelfEvolutionProposal): SelfEvolutionProposal {
    const validated = SelfEvolutionProposalSchema.parse(proposal);
    const existing = this.proposals().filter(item => item.id !== validated.id);
    this.saveProposals([validated, ...existing]);
    this.deps.onChanged?.('evolve.proposal');
    return validated;
  }

  private readHealthMarker(): PendingHealthMarker | null {
    if (!existsSync(this.healthMarkerPath)) return null;
    try {
      return JSON.parse(readFileSync(this.healthMarkerPath, 'utf8')) as PendingHealthMarker;
    } catch {
      return null;
    }
  }

  private async git(repoOrWorktree: string, args: string[], signal?: AbortSignal): Promise<string> {
    const { stdout } = await this.execCmd('git', args, repoOrWorktree, signal);
    return stdout;
  }

  async view(): Promise<SelfEvolutionView> {
    const cfg = this.config();
    const repoCheck = isValidLobuddyRepo(cfg.repo_path);
    let head = '';
    if (repoCheck.valid) {
      try {
        head = (await this.git(cfg.repo_path, ['rev-parse', 'HEAD'])).trim();
      } catch {
        head = '';
      }
    }
    const marker = this.readHealthMarker();
    return SelfEvolutionViewSchema.parse({
      config: cfg,
      repo_valid: repoCheck.valid,
      repo_reason: repoCheck.reason,
      current_head: head,
      immutable_kernel: [...IMMUTABLE_KERNEL_SUMMARY],
      proposals: this.proposals(),
      pending_health_proposal_id: marker?.proposalId ?? '',
    });
  }

  private viewSync(): SelfEvolutionView {
    const cfg = this.config();
    const repoCheck = isValidLobuddyRepo(cfg.repo_path);
    const marker = this.readHealthMarker();
    return SelfEvolutionViewSchema.parse({
      config: cfg,
      repo_valid: repoCheck.valid,
      repo_reason: repoCheck.reason,
      current_head: '',
      immutable_kernel: [...IMMUTABLE_KERNEL_SUMMARY],
      proposals: this.proposals(),
      pending_health_proposal_id: marker?.proposalId ?? '',
    });
  }

  private assertCanMutate(): SelfEvolutionConfig {
    if (this.deps.isLocked?.()) {
      throw Error('「L3 自演进」已被用户锁定，禁止助手修改源码');
    }
    const cfg = this.config();
    if (!cfg.enabled) {
      throw Error('L3 自演进模式尚未开启，请先由用户在「设置 → L3 受治理自演进」中手动启用');
    }
    const check = isValidLobuddyRepo(cfg.repo_path);
    if (!check.valid) throw Error(check.reason);
    return cfg;
  }

  private getMutableProposal(proposalId: string): SelfEvolutionProposal {
    const found = this.proposals().find(item => item.id === proposalId);
    if (!found) throw Error(`找不到自演进提案：${proposalId}`);
    if (!['draft', 'ready_for_approval', 'failed'].includes(found.status)) {
      throw Error(`该提案当前状态为 ${found.status}，不可继续编辑`);
    }
    if (!found.worktree_path || !existsSync(found.worktree_path)) {
      throw Error('该提案的隔离工作区已不存在，请重新创建提案');
    }
    return found;
  }

  private linkSharedDependencies(repoPath: string, worktreePath: string): void {
    for (const shared of ['node_modules', '.local-upgrade']) {
      const src = join(repoPath, shared);
      const dst = join(worktreePath, shared);
      if (existsSync(src) && !existsSync(dst)) {
        try {
          symlinkSync(src, dst, 'dir');
        } catch {
          /* Best-effort dependency symlink for fast isolated checks. */
        }
      }
    }
  }

  private unlinkSharedDependencies(worktreePath: string): void {
    for (const shared of ['node_modules', '.local-upgrade']) {
      const dst = join(worktreePath, shared);
      try {
        if (lstatSync(dst).isSymbolicLink()) unlinkSync(dst);
      } catch {
        /* Not present or already removed. */
      }
    }
  }

  private async cleanupWorktree(repoPath: string, worktreePath: string, branch: string): Promise<void> {
    if (worktreePath && existsSync(worktreePath)) {
      this.unlinkSharedDependencies(worktreePath);
      try {
        await this.git(repoPath, ['worktree', 'remove', '--force', worktreePath]);
      } catch {
        rmSync(worktreePath, { recursive: true, force: true });
        await this.git(repoPath, ['worktree', 'prune']).catch(() => undefined);
      }
    }
    if (branch) {
      await this.git(repoPath, ['branch', '-D', branch]).catch(() => undefined);
    }
  }

  private searchInRoot(rootDir: string, query: string): Array<{ path: string; line: number; text: string }> {
    const needle = query.trim().toLowerCase();
    if (!needle) return [];
    const results: Array<{ path: string; line: number; text: string }> = [];
    const walk = (dir: string) => {
      if (results.length >= 40) return;
      let entries: Dirent[];
      try {
        entries = readdirSync(dir, { withFileTypes: true, encoding: 'utf8' });
      } catch {
        return;
      }
      for (const entry of entries) {
        if (results.length >= 40) break;
        if (SKIP_SEARCH_DIRS.has(entry.name) || entry.name.startsWith('.env')) continue;
        const full = join(dir, entry.name);
        if (entry.isSymbolicLink()) continue;
        if (entry.isDirectory()) {
          walk(full);
          continue;
        }
        if (!/\.(?:ts|tsx|js|jsx|mjs|cjs|css|json|md)$/i.test(entry.name)) continue;
        const rel = relative(rootDir, full).replace(/\\/g, '/');
        if (rel === 'package-lock.json') continue;
        try {
          const stat = lstatSync(full);
          if (stat.size > MAX_FILE_BYTES) continue;
          const lines = readFileSync(full, 'utf8').split(/\r?\n/);
          for (let i = 0; i < lines.length; i++) {
            if (lines[i]!.toLowerCase().includes(needle)) {
              results.push({ path: rel, line: i + 1, text: lines[i]!.trim().slice(0, 180) });
              if (results.length >= 40) break;
            }
          }
        } catch {
          /* Skip unreadable file. */
        }
      }
    };
    walk(rootDir);
    return results;
  }

  private readBoundedFile(rootDir: string, rawPath: string, startLine = 1, maxLines = 140): { path: string; total_lines: number; start_line: number; end_line: number; content: string } {
    const rel = assertPathReadable(rawPath);
    const full = resolveInsideRoot(rootDir, rel);
    if (!existsSync(full)) throw Error(`文件不存在：${rel}`);
    const realRoot = realpathSync(rootDir);
    const realFile = realpathSync(full);
    if (!realFile.startsWith(realRoot + '/') && realFile !== realRoot) {
      throw Error('拒绝读取超出仓库边界的符号链接目标');
    }
    const stat = lstatSync(realFile);
    if (!stat.isFile() || stat.size > MAX_FILE_BYTES) throw Error('文件过大或不是常规文本文件');
    const lines = readFileSync(realFile, 'utf8').split(/\r?\n/);
    const start = Math.max(1, Math.min(startLine, Math.max(1, lines.length)));
    const end = Math.min(lines.length, start + Math.min(300, Math.max(1, maxLines)) - 1);
    const numbered = lines.slice(start - 1, end).map((line, idx) => `${start + idx}|${line}`).join('\n');
    return { path: rel, total_lines: lines.length, start_line: start, end_line: end, content: numbered };
  }

  private async refreshDiff(proposal: SelfEvolutionProposal, cfg: SelfEvolutionConfig): Promise<SelfEvolutionProposal> {
    this.unlinkSharedDependencies(proposal.worktree_path);
    try {
      const statusOut = await this.git(proposal.worktree_path, ['status', '--porcelain']);
      const changedFiles = statusOut
        .split(/\r?\n/)
        .map(line => line.trimEnd())
        .filter(Boolean)
        .map(line => line.slice(3).replace(/^"|"$/g, '').trim())
        .filter(Boolean);

      for (const file of changedFiles) {
        assertPathMutable(file);
      }
      if (changedFiles.length > cfg.max_changed_files) {
        throw Error(`单次自演进最多修改 ${cfg.max_changed_files} 个文件（当前 ${changedFiles.length} 个）`);
      }

      // Stage temporarily in worktree index only to include new untracked files in diff preview
      await this.git(proposal.worktree_path, ['add', '-N', '--', ...changedFiles]).catch(() => undefined);
      const diffOut = await this.git(proposal.worktree_path, ['diff', '--no-color']);
      const diffLines = diffOut ? diffOut.split(/\r?\n/).length : 0;
      if (diffLines > cfg.max_diff_lines) {
        throw Error(`单次自演进 Diff 行数超出上限（${diffLines} > ${cfg.max_diff_lines} 行），请拆分更小的迭代`);
      }

      return this.upsertProposal({
        ...proposal,
        changed_files: changedFiles.slice(0, 60),
        diff_lines: diffLines,
        diff_preview: diffOut.slice(0, 22_000),
        updated_at: Date.now() / 1000,
      });
    } finally {
      this.linkSharedDependencies(cfg.repo_path, proposal.worktree_path);
    }
  }

  async handleTool(rawArgs: unknown, signal?: AbortSignal): Promise<string> {
    const args = SelfEvolveToolArgumentsSchema.parse(rawArgs);

    if (args.action === 'status') {
      return JSON.stringify(await this.view());
    }

    const cfg = this.config();
    const repoCheck = isValidLobuddyRepo(cfg.repo_path);

    if (args.action === 'search_code') {
      if (!repoCheck.valid) throw Error(repoCheck.reason);
      if (!args.query?.trim()) throw Error('search_code 需要提供 query 关键词');
      const root = args.proposal_id
        ? (this.proposals().find(p => p.id === args.proposal_id)?.worktree_path || cfg.repo_path)
        : cfg.repo_path;
      const matches = this.searchInRoot(root, args.query);
      return JSON.stringify({ query: args.query, count: matches.length, matches });
    }

    if (args.action === 'read_file') {
      if (!repoCheck.valid) throw Error(repoCheck.reason);
      if (!args.path) throw Error('read_file 需要提供相对文件路径 path');
      const root = args.proposal_id
        ? (this.proposals().find(p => p.id === args.proposal_id)?.worktree_path || cfg.repo_path)
        : cfg.repo_path;
      return JSON.stringify(this.readBoundedFile(root, args.path, args.start_line ?? 1, args.max_lines ?? 140));
    }

    const activeCfg = this.assertCanMutate();

    if (args.action === 'create_proposal') {
      if (!args.title?.trim()) throw Error('create_proposal 需要提供提案标题 title');
      mkdirSync(this.worktreesRoot, { recursive: true, mode: 0o700 });
      const id = randomUUID();
      const shortId = id.slice(0, 8);
      const branch = `evolve/${shortId}`;
      const worktreePath = join(this.worktreesRoot, shortId);
      const baseHead = (await this.git(activeCfg.repo_path, ['rev-parse', 'HEAD'], signal)).trim();

      await this.git(activeCfg.repo_path, ['worktree', 'add', '-b', branch, worktreePath, baseHead], signal);
      this.linkSharedDependencies(activeCfg.repo_path, worktreePath);

      const now = Date.now() / 1000;
      const created = this.upsertProposal({
        id,
        title: args.title.trim(),
        rationale: (args.rationale ?? '').trim(),
        branch,
        base_head: baseHead,
        applied_head: '',
        worktree_path: worktreePath,
        status: 'draft',
        changed_files: [],
        diff_lines: 0,
        diff_preview: '',
        check_passed: false,
        check_summary: '',
        error: '',
        created_at: now,
        updated_at: now,
        applied_at: null,
        rolled_back_at: null,
      });
      return JSON.stringify({
        proposal_id: created.id,
        branch: created.branch,
        base_head: created.base_head,
        status: created.status,
        note: '已在隔离 git worktree 创建自演进分支，请修改代码并调用 action="run_check" 通过全量验证后，再由用户在设置中审阅 Diff 并点击批准。',
      });
    }

    if (!args.proposal_id) throw Error(`action="${args.action}" 需要提供 proposal_id`);

    if (args.action === 'discard') {
      const updated = await this.discardProposal(args.proposal_id);
      return JSON.stringify({ discarded: true, proposals: updated.proposals.length });
    }

    const proposal = this.getMutableProposal(args.proposal_id);

    if (args.action === 'write_file') {
      if (!args.path || args.content === undefined) throw Error('write_file 需要提供 path 和 content');
      const rel = assertPathMutable(args.path);
      const full = resolveInsideRoot(proposal.worktree_path, rel);
      mkdirSync(dirname(full), { recursive: true });
      writeFileSync(full, args.content, 'utf8');
      const refreshed = await this.refreshDiff({ ...proposal, status: 'draft', check_passed: false, check_summary: '', error: '' }, activeCfg);
      return JSON.stringify({
        written: rel,
        changed_files: refreshed.changed_files,
        diff_lines: refreshed.diff_lines,
      });
    }

    if (args.action === 'patch_file') {
      if (!args.path || args.old_string === undefined || args.new_string === undefined) {
        throw Error('patch_file 需要提供 path、old_string 和 new_string');
      }
      const rel = assertPathMutable(args.path);
      const full = resolveInsideRoot(proposal.worktree_path, rel);
      if (!existsSync(full)) throw Error(`文件不存在：${rel}`);
      const current = readFileSync(full, 'utf8');
      const idx = current.indexOf(args.old_string);
      if (idx === -1) throw Error(`在 ${rel} 中未找到匹配的 old_string，请先用 read_file 核对准确内容`);
      if (current.indexOf(args.old_string, idx + 1) !== -1) {
        throw Error(`old_string 在 ${rel} 中出现多次，请提供更多上下文确保唯一匹配`);
      }
      const next = current.slice(0, idx) + args.new_string + current.slice(idx + args.old_string.length);
      writeFileSync(full, next, 'utf8');
      const refreshed = await this.refreshDiff({ ...proposal, status: 'draft', check_passed: false, check_summary: '', error: '' }, activeCfg);
      return JSON.stringify({
        patched: rel,
        changed_files: refreshed.changed_files,
        diff_lines: refreshed.diff_lines,
      });
    }

    if (args.action === 'diff') {
      const refreshed = await this.refreshDiff(proposal, activeCfg);
      return JSON.stringify({
        proposal_id: refreshed.id,
        status: refreshed.status,
        changed_files: refreshed.changed_files,
        diff_lines: refreshed.diff_lines,
        diff_preview: refreshed.diff_preview.slice(0, 8000),
      });
    }

    if (args.action === 'run_check') {
      const refreshed = await this.refreshDiff(proposal, activeCfg);
      if (refreshed.changed_files.length === 0) {
        throw Error('当前提案尚无任何文件改动，无需运行检查');
      }
      this.upsertProposal({ ...refreshed, status: 'testing', error: '', updated_at: Date.now() / 1000 });
      try {
        const res = await this.execCmd('npm', ['run', 'check'], refreshed.worktree_path, signal);
        const tail = `${res.stdout}\n${res.stderr}`.trim().slice(-2000);
        const ready = this.upsertProposal({
          ...refreshed,
          status: 'ready_for_approval',
          check_passed: true,
          check_summary: tail || 'npm run check 全部通过',
          error: '',
          updated_at: Date.now() / 1000,
        });
        return JSON.stringify({
          proposal_id: ready.id,
          status: ready.status,
          check_passed: true,
          changed_files: ready.changed_files,
          diff_lines: ready.diff_lines,
          summary: '全部类型检查、契约与测试通过！请告知用户前往「设置 → L3 受治理自演进」审阅 Diff 并点击批准合并。',
        });
      } catch (err) {
        const errorObj = err as { stdout?: string; stderr?: string; message?: string };
        const combined = `${errorObj.stdout ?? ''}\n${errorObj.stderr ?? ''}\n${errorObj.message ?? ''}`.trim().slice(-2400);
        this.upsertProposal({
          ...refreshed,
          status: 'failed',
          check_passed: false,
          check_summary: combined,
          error: 'npm run check 未通过，请根据错误输出修复代码后重新验证',
          updated_at: Date.now() / 1000,
        });
        return JSON.stringify({
          proposal_id: refreshed.id,
          status: 'failed',
          check_passed: false,
          output_tail: combined,
        });
      }
    }

    throw Error(`不支持的自演进操作：${args.action}`);
  }

  /** Human-only RPC: apply a verified proposal to the main repo, build dist, and arm the startup watchdog. */
  async applyProposal(proposalId: string): Promise<SelfEvolutionApplyResult> {
    const cfg = this.config();
    const repoCheck = isValidLobuddyRepo(cfg.repo_path);
    if (!repoCheck.valid) throw Error(repoCheck.reason);

    const proposal = this.proposals().find(item => item.id === proposalId);
    if (!proposal) throw Error('找不到该自演进提案');
    if (proposal.status !== 'ready_for_approval' || !proposal.check_passed) {
      throw Error('仅允许应用已通过全量测试（ready_for_approval）的提案');
    }
    if (!proposal.worktree_path || !existsSync(proposal.worktree_path)) {
      throw Error('该提案的隔离工作区已缺失');
    }

    // Re-verify all changed files against Immutable Kernel right before apply
    const refreshed = await this.refreshDiff(proposal, cfg);
    for (const file of refreshed.changed_files) assertPathMutable(file);
    if (refreshed.changed_files.length === 0) throw Error('提案没有可合并的文件改动');

    // Ensure main repo has no conflicting uncommitted changes on any file touched by this proposal
    const mainStatus = await this.git(cfg.repo_path, ['status', '--porcelain']);
    const dirtyMainFiles = new Set(
      mainStatus.split(/\r?\n/).map(l => l.trimEnd()).filter(Boolean).map(l => l.slice(3).replace(/^"|"$/g, '').trim()),
    );
    const conflicts = refreshed.changed_files.filter(f => dirtyMainFiles.has(f));
    if (conflicts.length > 0) {
      throw Error(`主仓库以下文件有未提交修改，为防覆盖已中止合并：${conflicts.join('、')}`);
    }

    const previousHead = (await this.git(cfg.repo_path, ['rev-parse', 'HEAD'])).trim();

    // Commit cleanly inside the isolated worktree (with shared symlinks unlinked!)
    this.unlinkSharedDependencies(refreshed.worktree_path);
    await this.git(refreshed.worktree_path, ['add', '--', ...refreshed.changed_files]);
    await this.git(refreshed.worktree_path, [
      '-c', 'user.name=Lobuddy Self-Evolve',
      '-c', 'user.email=evolve@lobuddy.local',
      'commit', '-m', `evolve: ${refreshed.title}`,
    ]);
    const evolveCommit = (await this.git(refreshed.worktree_path, ['rev-parse', 'HEAD'])).trim();

    // Cherry-pick onto main repo HEAD
    try {
      await this.git(cfg.repo_path, ['cherry-pick', evolveCommit]);
    } catch (err) {
      await this.git(cfg.repo_path, ['cherry-pick', '--abort']).catch(() => undefined);
      throw Error(`合并到主仓库失败（存在冲突），已保持主仓库原样：${err instanceof Error ? err.message : '未知错误'}`);
    }

    const appliedHead = (await this.git(cfg.repo_path, ['rev-parse', 'HEAD'])).trim();

    // Rebuild packages, bridge and desktop so restarting runs the evolved build
    try {
      await this.execCmd('npm', ['run', 'build:packages'], cfg.repo_path);
      await this.execCmd('npm', ['run', '--workspace', '@lobuddy/dsh-bridge', 'build'], cfg.repo_path);
      await this.execCmd('npm', ['run', '--workspace', 'lobuddy-desktop', 'build'], cfg.repo_path);
    } catch (err) {
      await this.git(cfg.repo_path, ['reset', '--hard', previousHead]).catch(() => undefined);
      throw Error(`主仓库重编失败，已自动回滚到 ${previousHead.slice(0, 7)}：${err instanceof Error ? err.message : '未知错误'}`);
    }

    // Arm the 15-second startup health watchdog
    const marker: PendingHealthMarker = {
      proposalId: refreshed.id,
      title: refreshed.title,
      repoPath: cfg.repo_path,
      previousHead,
      appliedHead,
      appliedAt: Date.now(),
      attempts: 0,
    };
    writeFileSync(this.healthMarkerPath, JSON.stringify(marker, null, 2), { mode: 0o600 });

    await this.cleanupWorktree(cfg.repo_path, refreshed.worktree_path, refreshed.branch);

    const now = Date.now() / 1000;
    const saved = this.upsertProposal({
      ...refreshed,
      base_head: previousHead,
      applied_head: appliedHead,
      worktree_path: '',
      status: 'applied',
      applied_at: now,
      updated_at: now,
    });

    return SelfEvolutionApplyResultSchema.parse({
      applied: true,
      restart_required: true,
      previous_head: previousHead,
      applied_head: appliedHead,
      proposal: saved,
    });
  }

  /** Human-only RPC: roll back an applied evolution commit and rebuild the previous known-good version. */
  async rollbackProposal(proposalId: string): Promise<SelfEvolutionRollbackResult> {
    const cfg = this.config();
    const repoCheck = isValidLobuddyRepo(cfg.repo_path);
    if (!repoCheck.valid) throw Error(repoCheck.reason);

    const proposal = this.proposals().find(item => item.id === proposalId);
    if (!proposal) throw Error('找不到该自演进提案');
    if (proposal.status !== 'applied' || !proposal.base_head) {
      throw Error('仅支持回滚已应用的自演进提案');
    }

    const currentHead = (await this.git(cfg.repo_path, ['rev-parse', 'HEAD'])).trim();
    if (proposal.applied_head && currentHead !== proposal.applied_head) {
      throw Error(`主仓库 HEAD（${currentHead.slice(0, 7)}）已不是该提案提交（${proposal.applied_head.slice(0, 7)}），请手动用 Git 处理避免误回滚后续提交`);
    }

    await this.git(cfg.repo_path, ['reset', '--hard', proposal.base_head]);
    await this.execCmd('npm', ['run', 'build:packages'], cfg.repo_path);
    await this.execCmd('npm', ['run', '--workspace', '@lobuddy/dsh-bridge', 'build'], cfg.repo_path);
    await this.execCmd('npm', ['run', '--workspace', 'lobuddy-desktop', 'build'], cfg.repo_path);

    try { rmSync(this.healthMarkerPath, { force: true }); } catch { /* ignore */ }

    const now = Date.now() / 1000;
    const saved = this.upsertProposal({
      ...proposal,
      status: 'rolled_back',
      rolled_back_at: now,
      updated_at: now,
    });

    return SelfEvolutionRollbackResultSchema.parse({
      rolled_back: true,
      restart_required: true,
      restored_head: proposal.base_head,
      proposal: saved,
    });
  }

  async discardProposal(proposalId: string): Promise<SelfEvolutionView> {
    const cfg = this.config();
    const proposal = this.proposals().find(item => item.id === proposalId);
    if (!proposal) throw Error('找不到该自演进提案');
    if (proposal.status === 'applied') throw Error('已应用的提案请使用「回滚」而非「放弃」');

    if (cfg.repo_path && isValidLobuddyRepo(cfg.repo_path).valid) {
      await this.cleanupWorktree(cfg.repo_path, proposal.worktree_path, proposal.branch);
    }
    this.upsertProposal({
      ...proposal,
      worktree_path: '',
      status: 'rejected',
      updated_at: Date.now() / 1000,
    });
    return this.view();
  }
}
