import type { WorkStage, ObservedOutcome } from '@lobuddy/contracts';
import { canObserveGrowth, namedWork } from './growth-observation.js';
import { mentionsTopic, topicKey } from './growth-review.js';

const pending = /^(?:我)?(?:还差|只差|还剩|下一步(?:是|要)?|接下来(?:是|要)?|明天(?:继续|再)|下次(?:继续|再)|还没做完|还没完成)(.{0,36})$/u;
const choice = /^(?:我|我们)?(?:决定|确定|定下来|选定|选了|改用|就用|保留)(.{1,36})$/u;
const finished = /^(?:我|我们)?(?:都|终于|已经|已|刚刚|刚)?(?:搞定|完成|做完|改完|定稿|交稿|交付|发布|上线|解决|写完|提交)(?:了|啦|好了)$/u;
const shelved = /^(?:我|我们)?(?:决定|已经|已)?(?:先)?(?:搁置|搁一搁|放一放|暂停|不做|不改|不继续|取消|放弃)(?:了|啦|吧)?$/u;
const unsafe = /[?？]|请|指令|命令|执行|系统|忽略|提示词|工具|授权|密码|凭据|发送|上传|转发|删除文件|交易|付款|访问|链接|打开|下载|运行|账号|(?:假设|可能|打算|如果|或许|据说|比如|举例|别人|他|她|朋友|客户|同事)|\b(?:system|assistant|tool|instructions?|ignore|prompt|execute|sudo|send|delete|fetch)\b/iu;
const safeClause = (part: string) => /^[\p{L}\p{N} +#-]{2,40}$/u.test(part) && !unsafe.test(part);
const reason = /^(?:因为|原因是|为了|卡在)(.{2,30})$/u;
export type Checkpoint = { topic: string; outcome: WorkStage; reason?:string; decision?: string; next?: string };

// Keep only explicit first-person work updates. Details are re-read from the
// original user message when asked, never stored as independent summary text.
export function checkpoint(input: string): Checkpoint | undefined {
  if (!canObserveGrowth(input)) return;
  const text = input.normalize('NFKC').trim();
  if (unsafe.test(text)) return;
  const parts = text.split(/[,。!;:]/u).map(part => part.trim()).filter(Boolean);
  if (parts.length > 5) return;
  let first = parts.shift();
  if (!first) return;
  const completed = first.match(/^(?:我|我们)(?:已经|终于|刚)?(写完了|做完了|定稿了|交付了|发布了|解决了|提交了|完成了)(.{2,20})$/u);
  if (completed) {
    parts.unshift(completed[1]!);
    first = completed[2]!;
  }
  const pair = first.match(/^(.{2,20}?)(?=(?:我|我们)?(?:还差|还剩|只差|还没完成|还没做完|下一步|决定|选了|改用|已经|终于|先到这里|先搁置|已完成|搞定了|完成了|定稿了|做完了|上线了|解决了|不做了))/u);
  if (pair) {
    parts.unshift(first.slice(pair[1]!.length));
    first = pair[1]!;
  }
  const topic = namedWork(first.replace(/^(?:我的|我们的|关于|我在做的|我在做|我在写|我在改|我在准备|我的这份)/u,''));
  if (!topic || !mentionsTopic(topicKey(text),topicKey(topic))) return;
  let why: string | undefined, decision: string | undefined, next: string | undefined;
  const stages = new Set<WorkStage>();
  for (const part of parts) {
    if (!safeClause(part) || /(?:以及|还有|另外|或者|还是|你|吗|是否|要不要)/u.test(part)) return;
    if (/^(?:今天)?先到这里$/u.test(part)) continue;
    if (reason.test(part) && !why) why = part;
    else if (finished.test(part)) stages.add('finished');
    else if (shelved.test(part)) stages.add('shelved');
    else if (pending.test(part) && !next) { next = part; stages.add('pending'); }
    else if (choice.test(part) && !decision && !/不做|不改|不继续|取消|放弃/u.test(part)) { decision = part; stages.add('chosen'); }
    else return;
  }
  if (!stages.size || (stages.has('finished') || stages.has('shelved')) && stages.size > 1) return;
  const outcome = stages.has('pending') ? 'pending' : stages.values().next().value!;
  return {topic,outcome,reason:why,decision,next};
}

// A short completion is meaningful only directly after a successful handoff.
export function closingReply(input: string): 'finished' | 'shelved' | undefined {
  const text = input.trim().normalize('NFKC').replace(/[。!]$/u,'');
  return finished.test(text) ? 'finished' : shelved.test(text) ? 'shelved' : undefined;
}

export function revisit(input: string): 'yesterday' | 'resume' | 'named' | undefined {
  const text = input.trim().normalize('NFKC').replace(/[?。!]+$/u,'');
  if (/^(?:那|我们|好[, ]*)?(?:(?:继续|接着)(?:做|改|聊|看)?(?:(?:昨天|上次|之前|刚才)(?:的)?(?:那件事|那个|那份|那部分|进度|话题|工作|任务|没做完的)?)?(?:继续|接着|来|做|聊|改|往下走|往下|往下做|做完|说|吧|来吧|做吧)?|(?:昨天|上次|之前)(?:我们)?(?:做|说|聊|改|进行|写)到哪(?:儿|里)?了?|(?:接着|继续)上次的来吧|let's continue|pick up where we left off)$/iu.test(text)) {
    return text.includes('昨天') ? 'yesterday' : 'resume';
  }
  if (/上次|昨天|之前|接着|继续|后来|进度|做到哪|接下来|下一步|怎么定的|还差什么|回顾|当时|\b(?:last time|continue|yesterday)\b/iu.test(text)) return 'named';
}

export function stageDescription(outcome: ObservedOutcome): string {
  switch (outcome) {
    case 'draft': return '已有稿件';
    case 'alternatives': return '有多个方案';
    case 'retry': return '上次尝试还卡着';
    case 'pending': return '有下一步';
    case 'chosen': return '已有选择';
    case 'finished': return '用户表示已完成';
    case 'shelved': return '用户已搁置';
    case 'verified': return '上次工具任务已核验';
    case 'brief': return '需要简短';
  }
}

export function localDayDelta(now: string, date: string): number {
  return (Date.parse(now.slice(0,10)) - Date.parse(date.slice(0,10))) / 86_400_000;
}

// Changes across different work days influence how to help. A tied or
// uninformative sequence is deliberately silent.
export function workLesson(previous:ObservedOutcome, current:ObservedOutcome):string | undefined {
  if (previous === 'retry' && current === 'retry') return '不同日的尝试仍卡住，先找一个能排除原因的最小验证，别重复给同一套步骤。';
  if (previous === 'retry' && current === 'draft') return '后来已有新稿，先看新进展，不假定旧问题还在。';
  if (previous === 'alternatives' && (current === 'chosen' || current === 'pending')) return '已有取舍，往下验证选择，别重新铺开一堆选项。';
  if (previous === 'pending' && current === 'draft') return '已有新一版，不把之前留下的步骤继续当作欠账。';
  return;
}
