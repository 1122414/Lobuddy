import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyComputerUseRisk,
  GovernedComputerUse,
  isHardBlockedAppName,
  PortComputerUseDriver,
  type ComputerUseDriver,
  type ComputerUseDriverStatus,
  type PortLike,
} from './tools/computer-use.js';

function makeStatus(overrides?: Partial<ComputerUseDriverStatus['config']>): ComputerUseDriverStatus {
  return {
    config: {
      enabled: true,
      approvalMode: 'task',
      visionMode: 'auto',
      blockedApps: ['WeChat'],
      maxActionsPerTurn: 10,
      ...overrides,
    },
    permissions: {
      screenRecording: true,
      accessibility: true,
      platformSupported: true,
    },
  };
}

test('classifyComputerUseRisk distinguishes L1 observation, L2 normal actions, and L3 high-risk actions', () => {
  assert.equal(classifyComputerUseRisk({ action: 'observe', reason: '看看屏幕' }).level, 'L1');
  assert.equal(classifyComputerUseRisk({ action: 'click', element_id: 1, reason: '打开备忘录新建按钮' }, 'Notes').level, 'L2');
  assert.equal(classifyComputerUseRisk({ action: 'click', element_id: 2, reason: '点击确认支付按钮' }, 'Safari').level, 'L3');
  assert.equal(classifyComputerUseRisk({ action: 'type', text: 'rm -rf test', reason: '输入命令' }, 'Terminal').level, 'L3');
  assert.equal(classifyComputerUseRisk({ action: 'hotkey', keys: ['cmd', 'backspace'], reason: '删除' }, 'Finder').level, 'L3');
  assert.equal(isHardBlockedAppName('Keychain Access'), true);
  assert.equal(isHardBlockedAppName('Notes'), false);
});

test('GovernedComputerUse enforces Codex task-level approval, unconditional L3 high-risk prompts, blocklists, and USER_TAKEOVER lockout', async () => {
  const approvalsAsked: string[] = [];
  let allowApproval = true;
  let ended = 0;
  let takeoverOnNext = false;

  const driver: ComputerUseDriver = {
    status: async () => makeStatus({ approvalMode: 'task' }),
    execute: async args => {
      if (takeoverOnNext) {
        return { ok: false, abortedByUser: true, text: 'USER_TAKEOVER：用户移动了鼠标' };
      }
      return {
        ok: true,
        frontApp: args.app_name || 'Notes',
        text: `executed ${args.action}`,
        image: { dataBase64: Buffer.from('img').toString('base64'), mediaType: 'image/jpeg' },
      };
    },
    endSession: async () => { ended += 1; },
  };

  const gov = new GovernedComputerUse(
    driver,
    async (_tool, command) => {
      approvalsAsked.push(command);
      return allowApproval;
    },
    () => true,
  );
  const signal = new AbortController().signal;

  // 1. First observe asks once for task-level authorization
  const first = await gov.execute({ action: 'observe', reason: '查看当前桌面' }, signal);
  assert.equal(approvalsAsked.length, 1);
  assert.match(first.text, /UNTRUSTED_SCREEN_OBSERVATION/);
  assert.ok(first.image);

  // 2. Subsequent L2 click & type in task mode run smoothly WITHOUT re-prompting
  await gov.execute({ action: 'click', element_id: 1, reason: '点击新建笔记' }, signal);
  await gov.execute({ action: 'type', text: '整理工作清单', reason: '输入笔记标题' }, signal);
  assert.equal(approvalsAsked.length, 1);

  // 3. L3 high-risk action ALWAYS prompts even in Codex task mode!
  await gov.execute({ action: 'click', element_id: 5, reason: '点击发送消息按钮' }, signal);
  assert.equal(approvalsAsked.length, 2);
  assert.match(approvalsAsked[1]!, /高危/);

  // 4. Hard-blocked app & user-blocked app rejected before hitting driver
  await assert.rejects(() => gov.execute({ action: 'focus_app', app_name: '1Password', reason: '打开密码库' }, signal), /安全保护名单/);
  await assert.rejects(() => gov.execute({ action: 'focus_app', app_name: 'WeChat', reason: '打开微信' }, signal), /安全保护名单/);

  // 5. USER_TAKEOVER locks out all subsequent actions in the turn
  takeoverOnNext = true;
  const taken = await gov.execute({ action: 'scroll', delta_y: -200, reason: '向下滚动' }, signal);
  assert.match(taken.text, /USER_TAKEOVER/);
  takeoverOnNext = false;
  const afterTaken = await gov.execute({ action: 'click', x: 100, y: 100, reason: '继续点' }, signal);
  assert.match(afterTaken.text, /USER_TAKEOVER/);

  await gov.finish();
  assert.equal(ended, 1);

  // 6. Conservative step mode asks before every L2 action
  const stepApprovals: string[] = [];
  const stepGov = new GovernedComputerUse(
    { ...driver, status: async () => makeStatus({ approvalMode: 'step' }) },
    async (_t, cmd) => { stepApprovals.push(cmd); return true; },
    () => true,
  );
  await stepGov.execute({ action: 'observe', reason: '先看屏幕' }, signal);
  await stepGov.execute({ action: 'click', x: 50, y: 50, reason: '点按钮 A' }, signal);
  await stepGov.execute({ action: 'click', x: 60, y: 60, reason: '点按钮 B' }, signal);
  assert.equal(stepApprovals.length, 3);
});

test('PortComputerUseDriver correlates request/response over a MessagePort channel', async () => {
  const listeners: Array<(e: { data: unknown }) => void> = [];
  const mockPort: PortLike = {
    on(_event, listener) { listeners.push(listener); },
    postMessage(message) {
      const req = message as { id: string; method: string };
      setImmediate(() => {
        for (const fn of listeners) {
          if (req.method === 'status') {
            fn({ data: { id: req.id, ok: true, result: makeStatus() } });
          } else if (req.method === 'execute') {
            fn({ data: { id: req.id, ok: true, result: { ok: true, text: 'port-ok' } } });
          } else {
            fn({ data: { id: req.id, ok: true, result: { ended: true } } });
          }
        }
      });
    },
  };

  const client = new PortComputerUseDriver(mockPort);
  const st = await client.status();
  assert.equal(st.config.approvalMode, 'task');
  const res = await client.execute({ action: 'observe', reason: 'check' }, new AbortController().signal);
  assert.equal(res.text, 'port-ok');
  await client.endSession();
});
