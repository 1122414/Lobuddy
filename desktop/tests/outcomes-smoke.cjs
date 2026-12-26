const { offlineOptions, openHouse } = require('./isolated-desktop.cjs');
const { _electron: electron } = require('playwright');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const assert = require('node:assert/strict');

(async () => {
  const temp = mkdtempSync(join(tmpdir(), 'lobuddy-e3-ui-'));
  let app;
  try {
    await (await import('./fixtures.mjs')).seedFixture('outcomes',temp);
    app = await electron.launch(await offlineOptions(temp));
    const page = await openHouse(app);
    await page.getByRole('button', { name: '今日手账', exact: true }).click();
    await page.getByRole('tab', { name: '任务进度' }).click();
    await page.getByText('执行结束', {exact: true}).waitFor();
    await page.getByText('结果已验证', {exact: true}).click();
    await page.getByText('副本数量与 SHA-256 一致', {exact: true}).waitFor();
    await page.getByText('已验证1份测试副本', {exact: true}).waitFor();
    console.log('PASS E3 UI: execution status separated from result, criteria and evidence visible');
  } finally { if (app) await app.close(); rmSync(temp, { recursive: true, force: true }); }
})().catch(error => { console.error(error); process.exitCode = 1; });
