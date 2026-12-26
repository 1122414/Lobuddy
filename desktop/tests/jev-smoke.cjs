const { offlineOptions, openHouse } = require('./isolated-desktop.cjs');
// Native Electron + TypeScript; isolated records, no model requests or microphone.
const { _electron: electron } = require('playwright');
const assert = require('node:assert/strict');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');

(async () => {
  const temporary = mkdtempSync(join(tmpdir(), 'lobuddy-jev-ui-'));
  const options = await offlineOptions(temporary);
  options.env.JEV_MODE = 'off';
  await (await import('./fixtures.mjs')).seedFixture('jev',temporary);
  options.env.LLM_MODEL='synthetic-model';
  let application;
  const errors = [];
  try {
    application = await electron.launch(options);
    const page = await openHouse(application);
    page.setDefaultTimeout(20000);
    page.on('pageerror', error => errors.push(error.message));
    assert.equal((await page.evaluate(()=>window.lobuddy.request('service.health',{},crypto.randomUUID()))).model_configured,false,'Stored empty model must override environment fallback');
    await page.getByRole('button', { name: '设置', exact: true }).click();
    await page.getByRole('button', {name:'高级能力'}).click();
    await page.getByRole('button', {name:/模型与搜索/}).click();
    await page.getByRole('button', { name: '设置TypeSafe Jev凭据', exact: true }).waitFor();
    await page.getByRole('button', {name:/Jev 与运行参数/}).click();
    await page.getByLabel('Jev 模式', { exact: true }).waitFor();
    assert.equal(await page.getByLabel('Jev 模式').inputValue(), 'off');
    await page.getByLabel('Jev 模式').selectOption('shadow');
    await page.waitForFunction(() => !document.querySelector('select[aria-label="Jev 模式"]').disabled);
    const status = await page.evaluate(() => window.lobuddy.request('jev.status', {}, crypto.randomUUID()));
    assert.equal(status.mode, 'shadow');
    const settings = await page.evaluate(() => window.lobuddy.request('settings.get', {}, crypto.randomUUID()));
    assert.equal('typesafe_api_key' in settings.values, false);
    assert.equal(settings.credentials.llm_api_key,true,'A saved key is present even before choosing a model');
    assert.equal(JSON.stringify(settings).includes('synthetic-not-used'), false);
    await page.getByLabel('Jev 模式').selectOption('off');
    await page.waitForFunction(() => !document.querySelector('select[aria-label="Jev 模式"]').disabled);
    await page.reload();
    await page.locator('.connection .connected').waitFor();
    await page.getByRole('button', { name: '设置', exact: true }).click();
    await page.getByRole('button', {name:'高级能力'}).click();
    await page.getByRole('button', {name:/Jev 与运行参数/}).click();
    assert.equal(await page.getByLabel('Jev 模式').inputValue(), 'off');
    await page.getByRole('button', {name:'今日手账',exact:true}).click();
    await page.getByRole('tab', { name: '通知', exact: true }).click();
    await page.getByText('合成演示资料已完成', { exact: true }).waitFor();
    await page.getByText('Jev 提示判断 · 仅观察', { exact: true }).click();
    await page.getByText('内容重复，仅留收件箱（合成演示）', { exact: true }).waitFor();
    assert.deepEqual(errors, []);
    console.log('PASS: Jev settings, live mode, reload persistence, opaque key and decision evidence');
  } finally {
    if (application) await application.close();
    rmSync(temporary, { recursive: true, force: true });
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
