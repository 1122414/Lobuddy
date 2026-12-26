const { offlineOptions, openHouse } = require('./isolated-desktop.cjs');
const { _electron: electron } = require('playwright');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const assert = require('node:assert/strict');

(async () => {
  const temp = mkdtempSync(join(tmpdir(), 'lobuddy-e2-ui-'));
  let app;
  try {
    await (await import('./fixtures.mjs')).seedFixture('topics',temp);
    app = await electron.launch(await offlineOptions(temp));
    const page = await openHouse(app);
    await page.getByRole('button', { name: '陪伴记忆', exact: true }).click();
    await page.getByText(/共同经历与主动话题冷却管理/).click();
    const panel = page.getByRole('region', { name: '相处话题' });
    await panel.getByText('不再主动提起', { exact: true }).waitFor();
    await panel.getByRole('button', { name: '允许再次主动聊' }).click();
    await panel.getByRole('button', { name: '允许再次主动聊' }).waitFor({ state: 'hidden' });
    const topics = await page.evaluate(() => window.lobuddy.request('companionship.topics', {}, crypto.randomUUID()));
    assert.equal(topics[0].blocked, false);
    await page.getByRole('button', { name: '变更与成长', exact: true }).click();
    await page.getByText(/^历程徽章/).waitFor();
    await page.getByText('暂无通过结果验证的技能记录', { exact: true }).waitFor();
    assert.equal(await page.getByText('尚未解锁', { exact: true }).count(), 0);
    console.log('PASS E2: grounded experience, persistent topic feedback/unblock, honest progress UI');
  } finally { if (app) await app.close(); rmSync(temp, { recursive: true, force: true }); }
})().catch(error => { console.error(error); process.exitCode = 1; });
