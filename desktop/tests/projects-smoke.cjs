const { offlineOptions, openHouse } = require('./isolated-desktop.cjs');
const { _electron: electron } = require('playwright');
const assert = require('node:assert/strict');
const { mkdtempSync, mkdirSync, writeFileSync, rmSync } = require('node:fs');
const { join } = require('node:path');
const { tmpdir } = require('node:os');

(async () => {
  const temp = mkdtempSync(join(tmpdir(), 'lobuddy-projects-'));
  mkdirSync(join(temp, 'workspace'));
  writeFileSync(join(temp, 'workspace/note.txt'), '决定：保留来源。\n待办：继续完善个人助手。');
  const options = await offlineOptions(temp);
  const launch = () => electron.launch(options);
  let app;
  try {
    app = await launch(); let page = await openHouse(app);
    const call = (method, params, identity = crypto.randomUUID()) => page.evaluate(([method, params, identity]) => window.lobuddy.request(method, params, identity), [method, params, identity]);
    await call('learning.configure', { enabled: false });
    await page.getByRole('button', { name: '陪伴记忆', exact: true }).click();
    await page.getByRole('tab', { name: '项目空间' }).click();
    await page.getByRole('button',{name:'新建项目'}).click();
    await page.getByLabel('项目名称', { exact: true }).fill('资料项目');
    await page.getByLabel('项目目标与背景', { exact: true }).fill('下次回来接续决定');
    await page.getByRole('button', { name: '建立项目', exact: true }).click();
    await page.getByLabel('项目状态').waitFor();
    const project = (await call('project.list', {}))[0];
    await page.getByRole('button',{name:/分享材料/}).click();
    await page.getByLabel('分享标题').fill('上次的决定');
    await page.getByLabel('内容用途').selectOption('decision');
    await page.getByLabel('分享内容').fill('决定：先完成提醒，再做项目回顾。');
    await page.getByRole('button', { name: '确认分享到「资料项目」', exact: true }).click();
    await page.getByText('决定：先完成提醒，再做项目回顾。', { exact: true }).waitFor();
    const source = (await call('source.list', {}))[0];
    assert.equal(source.project_id, project.id);
    await page.getByRole('button', { name: '纠正', exact: true }).click();
    await page.getByLabel('纠正后的内容').fill('决定：先检查来源有效性。');
    await page.getByRole('button', { name: '保存纠正', exact: true }).click();
    await page.getByText('决定：先检查来源有效性。', { exact: true }).waitFor();
    await page.getByRole('button',{name:/分享材料/}).click();
    await page.getByLabel('分享标题').fill('文件分享');
    await page.getByLabel('分享方式').selectOption('file');
    await app.evaluate(({ dialog }, path) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] }); }, join(temp, 'workspace/note.txt'));
    await page.getByRole('button', { name: '选择文件并分享', exact: true }).click();
    await page.getByRole('heading', { name: '文件分享', exact: true }).waitFor();
    await assert.rejects(call('source.import_file', { kind: 'file', title: 'forged', locator: '/etc/passwd', project_id: project.id }), /native/);
    await app.close(); app = await launch(); page = await openHouse(app);
    const session = (await call('session.list', {}))[0] || await call('session.create', {});
    await call('project.bind', { session_id: session.id, project_id: project.id, revision: 0 });
    assert.equal((await call('project.selection', { session_id: session.id })).project_id, project.id);
    await page.getByRole('button', { name: '陪伴记忆', exact: true }).click();
    await page.getByRole('tab', { name: '项目空间' }).click();
    await page.getByRole('heading', {name:'资料项目',exact:true}).click();
    await page.getByText('决定：先检查来源有效性。', { exact: true }).waitFor();
    const current = (await call('source.list', {})).find(item => item.id === source.id);
    await call('source.forget', { source_id: source.id, revision: current.revision });
    assert.equal((await call('source.list', {})).find(item => item.id === source.id).text, '');
    assert.equal((await call('project.get', { project_id: project.id })).sources.length, 2);
    console.log('PASS: native project/share/correction/file-picker boundary/restart/binding/forgetting');
  } finally {
    if (app) { await app.evaluate(({ dialog }) => { dialog.showMessageBox = async () => ({ response: 0 }); }).catch(() => {}); await app.close(); }
    rmSync(temp, { recursive: true, force: true });
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
