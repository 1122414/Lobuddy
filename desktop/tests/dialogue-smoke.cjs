const { offlineOptions, openHouse } = require('./isolated-desktop.cjs');
const { _electron: electron } = require('playwright');
const assert = require('node:assert/strict');
const { mkdtempSync, mkdirSync, writeFileSync, rmSync } = require('node:fs');
const { join } = require('node:path');
const { tmpdir } = require('node:os');

(async () => {
  const temp = mkdtempSync(join(tmpdir(), 'lobuddy-dialogue-'));
  mkdirSync(join(temp, 'workspace'));
  writeFileSync(join(temp, 'workspace/note.txt'), '决定：保留来源。\n待办：继续完善个人助手。');
  const options = await offlineOptions(temp);
  const launch = () => electron.launch(options);
  let app;
  try {
    app = await launch(); let page = await openHouse(app);
    const call = (method, params, identity = crypto.randomUUID()) => page.evaluate(([method, params, identity]) => window.lobuddy.request(method, params, identity), [method, params, identity]);
    await call('learning.configure', { enabled: false });
    const session = (await call('session.list', {}))[0] || await call('session.create', {});
    await page.getByRole('button', { name: '桌宠与感官', exact: true }).click();
    await page.getByRole('tab', { name: '桌面感知与陪伴' }).click();
    await page.getByRole('heading', {name:'现在怎样陪你',exact:true}).waitFor();
    await call('turn.send', {session_id:session.id,text:'我今天有点累，先听我讲就好',workflow_id:'source-digest',workflow_input:{sources:['note.txt']}});
    await page.getByText('先听你讲，少问一些', {exact:true}).waitFor({timeout:7000});
    await call('turn.send', {session_id:session.id,text:'今天不想聊工作',workflow_id:'source-digest',workflow_input:{sources:['note.txt']}});
    await page.getByText('尊重当前的话题边界', {exact:true}).waitFor({timeout:7000});
    const dialogue = await call('dialogue.get', {session_id:session.id});
    assert.equal(dialogue.boundaries.length,1);
    await call('dialogue.boundary.remove', {boundary_id:dialogue.boundaries[0].id});
    await page.getByRole('button', {name:'可以再聊这个了',exact:true}).waitFor({state:'detached',timeout:7000});
    console.log('PASS: open companionship panel follows natural listening and quiet phrasing plus boundary removal from other clients');
  } finally {
    if (app) { await app.evaluate(({ dialog }) => { dialog.showMessageBox = async () => ({ response: 0 }); }).catch(() => {}); await app.close(); }
    rmSync(temp, { recursive: true, force: true });
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
