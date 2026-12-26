const assert = require('node:assert/strict');
const { writeFileSync, readFileSync, existsSync } = require('node:fs');
const { join } = require('node:path');
const { setTimeout:delay } = require('node:timers/promises');

module.exports = async function checkCapsuleApprovals({ app, surface, root, snap, toolPlan }) {
  const page = await surface(app,'manage');
  const quick = await surface(app,'quick');
  const pet = await surface(app,'pet');
  const call = (method, params) => page.evaluate(([method,params]) =>
    window.lobuddy.request(method,params,crypto.randomUUID()), [method,params]);
  const marker = join(root,'mcp-calls');
  const server = join(root,'isolated-mcp.cjs');
  writeFileSync(server,`
    const {createInterface} = require('node:readline');
    const {appendFileSync} = require('node:fs');
    createInterface({input: process.stdin}).on('line',line => {
      const {id, method, params}=JSON.parse(line);
      if (id === undefined) return;
      const result = method === 'initialize' ? {protocolVersion:'2024-11-05',capabilities:{tools:{}},serverInfo:{name:'test',version:'1'}}
        : method === 'tools/list' ? {tools:[{name:'write_marker',inputSchema:{type:'object'}}]}
        : {content:[{type:'text',text:'SYNTHETIC_PLUGIN_OK'}]};
      if (method === 'tools/call' && params.name === 'write_marker') appendFileSync(process.argv[2],'x');
      console.log(JSON.stringify({jsonrpc:'2.0',id,result}));
    });
  `,{mode:0o600});
  await call('plugin.mcp.save',{ id:'isolated',name:'本机测试插件',enabled:true,command:process.execPath,
    args:[server,marker],timeout_seconds:10,require_approval:'always' });
  await page.evaluate(() => window.lobuddy.computerUseConfigure({enabled:true,approvalMode:'step',visionMode:'ax_only'}));
  const observations = () => app.evaluate(() => globalThis.petFirstObservations);
  const receipts = () => existsSync(marker) ? readFileSync(marker,'utf8') : '';
  const errors = [];
  quick.on('pageerror',error => errors.push(error.name));
  for (const kind of ['desktop','plugin']) {
    for (const allow of [false,true]) {
      const desktop = kind === 'desktop';
      const label = '审批校验 ' + kind + ' ' + Number(allow);
      toolPlan.request = { label, name:desktop ? 'lobuddy_computer_use' : 'lobuddy_mcp_call',
        args:desktop ? {action:'observe',reason:'模拟观察'} : {action:'call_tool',server_id:'isolated',tool_name:'write_marker',arguments:{}} };
      const before = [await observations(), receipts()];
      await pet.evaluate(() => window.lobuddy.windowAction('chat'));
      const input = quick.getByRole('textbox',{name:'消息',exact:true});
      await input.fill(label);
      await input.press('Enter');
      const dialog = quick.getByRole('dialog');
      await dialog.getByText(desktop ? /模拟观察/ : /isolated\.write_marker/).waitFor({timeout:10000});
      await quick.locator('[data-layout="reader"]').waitFor();
      assert.deepEqual([await observations(), receipts()],before);
      const approvals = await call('approval.list',{});
      assert.equal(approvals.length,1);
      const attempt = win => win.evaluate(id=>window.lobuddy.request('approval.resolve',
        {approval_id:id,approved:true},crypto.randomUUID()),approvals[0].approval_id);
      await assert.rejects(attempt(pet));
      if (!allow && !desktop) {
        // A hidden renderer must retain no authority to accept the outstanding write.
        await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()
          .find(w=>w.webContents.getURL().endsWith('surface=quick')).emit('blur'));
        await assert.rejects(attempt(quick));
        assert.equal((await call('approval.list',{})).length,1);
        assert.equal(receipts(),before[1]);
        await pet.evaluate(()=>window.lobuddy.windowAction('chat'));
      }
      await quick.waitForFunction(()=>innerHeight===490 && document.querySelector('dialog[open]'));
      assert.ok(await dialog.evaluate(el => {
        const box=el.getBoundingClientRect();
        return box.height <= innerHeight && box.width <= innerWidth &&
          Math.abs(box.left+box.right-innerWidth) < 2 &&
          Math.abs(box.top+box.bottom-innerHeight) < 2 && el.querySelector('button') === document.activeElement;
      }));
      if (!allow) await snap(quick,'approval-'+kind);
      if (!allow && desktop) await quick.keyboard.press('Escape');
      else await dialog.getByRole('button',{name:allow ? '允许本次' : '拒绝',exact:true}).click();
      await dialog.waitFor({state:'hidden'});
      const until = Date.now()+12000;
      let task;
      do {
        task = (await call('task.list',{})).find(value => value.input_text === label);
        if (task && !['running','queued'].includes(task.status)) break;
        await delay(60);
      } while (Date.now()<until);
      assert.equal(task?.status,'completed');
      assert.equal((await call('approval.list',{})).length,0);
      assert.equal(await observations(),before[0] + Number(allow && desktop));
      assert.equal(receipts(),before[1] + (allow && !desktop ? 'x' : ''));
      assert.equal(toolPlan.request,null);
      if (allow) assert.ok(toolPlan.received.has(kind));
      await quick.evaluate(() => window.lobuddy.windowAction('hide'));
    }
  }
  assert.deepEqual(errors,[]);
  console.log('PASS real DSH and capsule approvals, rejected and approved once per simulated desktop / local stdio MCP');
};
