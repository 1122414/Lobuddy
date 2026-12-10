const test = require('node:test');
const assert = require('node:assert/strict');
const { mkdtempSync, writeFileSync, existsSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { EvolveWatchdog, EVOLVE_HEALTH_MARKER } = require('../dist-electron/desktop/electron/evolve-watchdog');

function writeMarker(dataDir, overrides = {}) {
  const marker = {
    proposalId: 'prop-1',
    title: 'Test evolution',
    repoPath: '/tmp/fake-repo',
    previousHead: 'abc1234',
    appliedHead: 'def5678',
    appliedAt: Date.now(),
    attempts: 0,
    ...overrides,
  };
  writeFileSync(join(dataDir, EVOLVE_HEALTH_MARKER), JSON.stringify(marker, null, 2));
  return marker;
}

test('EvolveWatchdog clears marker when handshake succeeds and stays connected through grace window', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'lobuddy-wd-ok-'));
  const calls = [];
  try {
    writeMarker(dataDir);
    const wd = new EvolveWatchdog({
      dataDir,
      handshakeTimeoutMs: 200,
      stableGraceMs: 40,
      execCmd: async (cmd, args) => { calls.push(`${cmd} ${args.join(' ')}`); return { stdout: '', stderr: '' }; },
    });
    assert.equal(await wd.beginBoot(), null);
    assert.equal(wd.readMarker().attempts, 1);
    const outcome = await wd.monitorStartup(Promise.resolve(), () => true);
    assert.equal(outcome, null);
    assert.equal(existsSync(join(dataDir, EVOLVE_HEALTH_MARKER)), false);
    assert.equal(calls.length, 0);
  } finally {
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('EvolveWatchdog auto-rolls back and rebuilds when service handshake fails or times out', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'lobuddy-wd-fail-'));
  const calls = [];
  try {
    writeMarker(dataDir);
    const wd = new EvolveWatchdog({
      dataDir,
      handshakeTimeoutMs: 50,
      stableGraceMs: 30,
      execCmd: async (cmd, args) => { calls.push(`${cmd} ${args.join(' ')}`); return { stdout: '', stderr: '' }; },
    });
    assert.equal(await wd.beginBoot(), null);
    const outcome = await wd.monitorStartup(new Promise(() => {}), () => false);
    assert.ok(outcome);
    assert.equal(outcome.rolledBack, true);
    assert.equal(calls[0], 'git reset --hard abc1234');
    assert.equal(calls.length, 4);
    assert.equal(existsSync(join(dataDir, EVOLVE_HEALTH_MARKER)), false);
  } finally {
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('EvolveWatchdog immediately rolls back on beginBoot if a prior evolved boot hard-crashed (attempts >= 1)', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'lobuddy-wd-crash-'));
  const calls = [];
  try {
    writeMarker(dataDir, { attempts: 1 });
    const wd = new EvolveWatchdog({
      dataDir,
      execCmd: async (cmd, args) => { calls.push(`${cmd} ${args.join(' ')}`); return { stdout: '', stderr: '' }; },
    });
    const outcome = await wd.beginBoot();
    assert.ok(outcome);
    assert.equal(outcome.rolledBack, true);
    assert.equal(calls[0], 'git reset --hard abc1234');
    assert.equal(existsSync(join(dataDir, EVOLVE_HEALTH_MARKER)), false);
  } finally {
    rmSync(dataDir, { recursive: true, force: true });
  }
});
