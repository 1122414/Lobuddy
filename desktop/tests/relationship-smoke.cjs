const { offlineOptions, openHouse } = require('./isolated-desktop.cjs');
const { _electron: electron } = require('playwright');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const assert = require('node:assert/strict');

(async () => {
  const temp = mkdtempSync(join(tmpdir(), 'lobuddy-e1-ui-'));
  let app;
  try {
    await (await import('./fixtures.mjs')).seedFixture('relationship',temp);
    app = await electron.launch(await offlineOptions(temp));
    const page = await openHouse(app);
    await page.getByRole('button', { name: '陪伴记忆', exact: true }).click();
    await page.getByText(/相处记忆与待确认理解/).click();
    const panel = page.getByRole('region', { name: '她记住的我' });
    await panel.getByRole('button', { name: '请叫我小满。' }).click();
    await panel.getByLabel('修正相处记忆').fill('以后请叫我小雨。');
    await panel.getByRole('button', { name: '保存修正' }).click();
    await panel.getByRole('button', { name: '以后请叫我小雨。' }).click();
    await panel.getByText('来源消息', { exact: true }).click();
    await panel.getByText('请叫我小满。', { exact: false }).last().waitFor();
    await panel.getByLabel('同时删除 Lobuddy 中的来源聊天').check();
    await panel.getByRole('button', { name: '忘记这件事' }).click();
    await panel.getByText('还没有相处记忆。聊过的原文和已经记住的事情是分开的。', { exact: true }).waitFor();
    const history = await page.evaluate(() => window.lobuddy.request('session.history', { session_id: 'fixture' }, crypto.randomUUID()));
    assert.equal(history.length, 0);
    await panel.getByLabel('允许从相处中学习').uncheck();
    const policy = await page.evaluate(() => window.lobuddy.request('relationship.policy', {}, crypto.randomUUID()));
    assert.equal(policy.enabled, false);
    console.log('PASS E1: source-backed relation, correction, forget with source deletion, disable via real UI');
  } finally { if (app) await app.close(); rmSync(temp, { recursive: true, force: true }); }
})().catch(error => { console.error(error); process.exitCode = 1; });
