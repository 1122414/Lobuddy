import { GuideResultSchema, type GuideResult, type TurnState } from '@lobuddy/contracts';
import type { ComputerUseDriver } from '../tools/computer-use.js';
import type { Approvals } from './approvals.js';

const answer:Record<GuideResult,string> = {
  shown:'我把位置圈出来了。', missing:'没找到这个控件，换个更完整的名称试试。',
  ambiguous:'有几个同名控件，我没法确定是哪一个。', blocked:'这个窗口受保护，我就不看了。',
  stopped:'已停止指路。', changed:'窗口变了，我先停在这里。', unavailable:'请先在「桌面操作」里开启辅助功能。',
  busy:'桌面正在执行其他任务。', timeout:'没有看到目标窗口，指路已结束。',
};

// Local guide turns do not open a model session, expose agent tools, or
// authorize the existing action executor. Only a fixed result can flow back.
export async function guideReply(state:TurnState,targets:string[],driver:ComputerUseDriver|undefined,
  approvals:Approvals,timeout:number,signal:AbortSignal,active:()=>boolean):Promise<string> {
  if (state.lane !== 'foreground' || state.image_id) return '请在前台用文字或语音指路。';
  if (!targets.length) return '告诉我控件的名字就好，比如「导出」。';
  if (!driver?.guide) return answer.unavailable;
  try {
    const status = await driver.status();
    if (!active()) return answer.stopped;
    if (!status.config.enabled || !status.permissions.platformSupported || !status.permissions.accessibility) return answer.unavailable;
    const approved = await approvals.request(state,'lobuddy_guide','只指路 · '+targets.join(' → '),
      '本机读取前台控件。切回目标窗口，Esc 退出。',timeout,signal,active);
    if (!approved || !active()) return answer.stopped;
    const result = GuideResultSchema.parse(await driver.guide({id:state.turn_id,targets},signal));
    return active() ? answer[result] : answer.stopped;
  } catch { return signal.aborted ? answer.stopped : '指路暂时不可用。'; }
}
