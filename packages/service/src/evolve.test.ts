import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { Store } from './storage/database.js';
import { assertPathMutable, assertPathReadable } from './evolve/policy.js';
import { SelfEvolutionService } from './evolve/service.js';

function initTempLobuddyRepo(): string {
  const dir = mkdtempSync(join(tmpdir(), 'lobuddy-evolve-repo-'));
  mkdirSync(join(dir, 'desktop/src/components'), { recursive: true });
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'lobuddy', version: '0.5.0' }, null, 2));
  writeFileSync(join(dir, 'desktop/src/components/Sample.tsx'), 'export const label = "v1";\n');
  execFileSync('git', ['init', '-b', 'main'], { cwd: dir });
  execFileSync('git', ['config', 'user.name', 'Test User'], { cwd: dir });
  execFileSync('git', ['config', 'user.email', 'test@lobuddy.local'], { cwd: dir });
  execFileSync('git', ['add', '.'], { cwd: dir });
  execFileSync('git', ['commit', '-m', 'init'], { cwd: dir });
  return dir;
}

test('immutable kernel policy strictly blocks security, governance, credentials, and verifier paths', () => {
  const forbidden = [
    '.env',
    '.env.local',
    'credentials.json',
    'desktop/electron/credential-vault.ts',
    'desktop/electron/evolve-watchdog.ts',
    'packages/service/src/evolve/policy.ts',
    'packages/service/src/evolve/service.ts',
    'packages/service/src/tools/governed.ts',
    'packages/service/src/tools/configure.ts',
    'packages/service/src/tasks/approvals.ts',
    'packages/service/src/knowledge/gateway.ts',
    'scripts/ts/verify-source.mjs',
    'packages/contracts/src/contracts.test.ts',
    'migration/baseline/schema.sql',
    'AGENTS.md',
    'package-lock.json',
    '../escape.ts',
    '/etc/passwd',
  ];
  for (const path of forbidden) {
    assert.throws(() => assertPathMutable(path), `Expected ${path} to be blocked`);
  }
  assert.throws(() => assertPathReadable('.env'));
  assert.throws(() => assertPathReadable('credentials.json'));
  assert.equal(assertPathMutable('desktop/src/components/Sample.tsx'), 'desktop/src/components/Sample.tsx');
});

test('SelfEvolutionService runs full isolated git worktree, test gate, human apply, watchdog marker, and rollback lifecycle', async () => {
  const repoDir = initTempLobuddyRepo();
  const dataDir = mkdtempSync(join(tmpdir(), 'lobuddy-evolve-data-'));
  const store = new Store(join(dataDir, 'lobuddy.db'), { create: true });

  let locked = false;
  let shouldPassCheck = false;
  const buildCommands: string[] = [];

  try {
    const svc = new SelfEvolutionService({
      store,
      dataDir,
      defaultRepoPath: repoDir,
      isLocked: () => locked,
      runCommand: async (command, args, cwd) => {
        if (command === 'npm') {
          if (args[0] === 'run' && args[1] === 'check') {
            if (!shouldPassCheck) {
              const err = Object.assign(Error('Simulated check failure'), { stderr: 'TS2322 simulated error' });
              throw err;
            }
            return { stdout: 'ALL CHECKS PASSED', stderr: '' };
          }
          buildCommands.push(`${command} ${args.join(' ')}`);
          return { stdout: 'BUILD OK', stderr: '' };
        }
        const out = execFileSync(command, args, { cwd, encoding: 'utf8' });
        return { stdout: out, stderr: '' };
      },
    });

    // 1. Disabled by default -> cannot create proposal
    await assert.rejects(
      () => svc.handleTool({ action: 'create_proposal', title: '未启用测试' }),
      /尚未开启/,
    );

    // 1.5 Attempting to enable with an empty/invalid repo_path returns repo_valid=false cleanly without throwing
    const invalidView = svc.configure({ enabled: true, repo_path: '/nonexistent/lobuddy-repo' });
    assert.equal(invalidView.config.enabled, false);
    assert.equal(invalidView.repo_valid, false);
    assert.ok(invalidView.repo_reason.length > 0);

    // 2. Enable opt-in mode, then test user lock
    const enabledView = svc.configure({ enabled: true, repo_path: repoDir });
    assert.equal(enabledView.config.enabled, true);
    assert.equal(enabledView.repo_valid, true);

    locked = true;
    await assert.rejects(
      () => svc.handleTool({ action: 'create_proposal', title: '锁定测试' }),
      /已被用户锁定/,
    );
    locked = false;

    // 3. Create proposal in isolated worktree
    const created = JSON.parse(await svc.handleTool({
      action: 'create_proposal',
      title: '升级 Sample 文案为 v2',
      rationale: '验证隔离 worktree 修改与验证门禁',
    })) as { proposal_id: string; branch: string; base_head: string };
    assert.ok(created.proposal_id);
    assert.ok(created.branch.startsWith('evolve/'));

    // 4. Attempting to edit immutable kernel inside worktree is blocked
    await assert.rejects(
      () => svc.handleTool({
        action: 'write_file',
        proposal_id: created.proposal_id,
        path: 'packages/service/src/evolve/policy.ts',
        content: '// hacked',
      }),
      /不可变内核/,
    );

    // 5. Patch allowed file inside worktree -> main repo remains untouched!
    const patched = JSON.parse(await svc.handleTool({
      action: 'patch_file',
      proposal_id: created.proposal_id,
      path: 'desktop/src/components/Sample.tsx',
      old_string: 'export const label = "v1";',
      new_string: 'export const label = "v2";',
    })) as { patched: string; changed_files: string[]; diff_lines: number };
    assert.deepEqual(patched.changed_files, ['desktop/src/components/Sample.tsx']);
    assert.ok(patched.diff_lines > 0);
    assert.equal(readFileSync(join(repoDir, 'desktop/src/components/Sample.tsx'), 'utf8'), 'export const label = "v1";\n');

    // 6. Failing check keeps proposal blocked from apply
    const failCheck = JSON.parse(await svc.handleTool({ action: 'run_check', proposal_id: created.proposal_id })) as { status: string; check_passed: boolean };
    assert.equal(failCheck.status, 'failed');
    assert.equal(failCheck.check_passed, false);
    await assert.rejects(() => svc.applyProposal(created.proposal_id), /已通过全量测试/);

    // 7. Passing check transitions to ready_for_approval
    shouldPassCheck = true;
    const passCheck = JSON.parse(await svc.handleTool({ action: 'run_check', proposal_id: created.proposal_id })) as { status: string; check_passed: boolean };
    assert.equal(passCheck.status, 'ready_for_approval');
    assert.equal(passCheck.check_passed, true);

    // 8. Human approves -> merges to main repo, runs 3 builds, arms health watchdog marker, cleans worktree
    const applied = await svc.applyProposal(created.proposal_id);
    assert.equal(applied.applied, true);
    assert.equal(applied.restart_required, true);
    assert.equal(applied.previous_head, created.base_head);
    assert.notEqual(applied.applied_head, created.base_head);
    assert.equal(readFileSync(join(repoDir, 'desktop/src/components/Sample.tsx'), 'utf8'), 'export const label = "v2";\n');
    assert.equal(buildCommands.length, 3);
    assert.equal(existsSync(join(dataDir, 'evolve-pending-health.json')), true);

    // 9. Human clicks rollback -> restores previous HEAD, rebuilds, clears health marker
    const rolledBack = await svc.rollbackProposal(created.proposal_id);
    assert.equal(rolledBack.rolled_back, true);
    assert.equal(rolledBack.restored_head, created.base_head);
    assert.equal(readFileSync(join(repoDir, 'desktop/src/components/Sample.tsx'), 'utf8'), 'export const label = "v1";\n');
    assert.equal(existsSync(join(dataDir, 'evolve-pending-health.json')), false);
    assert.equal(rolledBack.proposal.status, 'rolled_back');
  } finally {
    store.close();
    rmSync(repoDir, { recursive: true, force: true });
    rmSync(dataDir, { recursive: true, force: true });
  }
});
