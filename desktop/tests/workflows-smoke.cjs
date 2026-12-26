const { offlineOptions, openHouse } = require('./isolated-desktop.cjs');
const { _electron: electron } = require('playwright');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const assert = require('node:assert/strict');

(async () => {
  const temp = mkdtempSync(join(tmpdir(), 'lobuddy-e4-ui-'));
  let app;
  try {
    await (await import('./fixtures.mjs')).seedFixture('workflows',temp);
    app = await electron.launch(await offlineOptions(temp));
    const page = await openHouse(app);
    await page.getByRole('button', { name: '陪伴记忆', exact: true }).click();
    await page.getByRole('tab', { name: '她的能力' }).click();
    await page.getByText(/工作方式与自动进化记录/).click();
    const panel=page.getByRole('region',{name:'工作流与进化'});
    await panel.getByText('对话上下文 · probation · 当前使用',{exact:true}).click();
    await panel.getByRole('button',{name:'否定这次改变并回退'}).click();
    await panel.getByText('对话上下文 · rolled_back',{exact:true}).waitFor();
    await panel.getByText('运行受控办事场景',{exact:true}).click();
    await panel.getByLabel('整理输入目录').fill('input');
    await panel.getByLabel('整理输出目录').fill('output');
    await panel.getByRole('button',{name:'预览分类副本'}).click();
    await page.getByRole('dialog').waitFor();
    await page.getByRole('button',{name:'允许本次'}).click();
    await page.getByRole('button', { name: '今日手账', exact: true }).click();
    await page.getByRole('tab', { name: '任务进度' }).click();
    await page.getByText('结果已验证',{exact:true}).waitFor();
    console.log('PASS E4 UI: evidence/diff rollback and user-dispatched DAG copy with approval');
  } finally { if (app) await app.close(); rmSync(temp, { recursive: true, force: true }); }
})().catch(error => { console.error(error); process.exitCode = 1; });
