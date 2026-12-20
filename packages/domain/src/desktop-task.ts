import { TaskAppSchema, type LiveTask, type TaskApp, type TaskSignal } from '@lobuddy/contracts';
import { canObserveGrowth } from './growth-observation.js';
import { journalApp, journalSite, supportsTaskResult } from './journal.js';

export const TASK_FRESH_MS = 45_000;

export function taskApplication(name:string,host?:string):TaskApp | undefined {
  const label = host ? journalSite(host) : journalApp(name,'')?.label;
  return TaskAppSchema.safeParse(label).data;
}

const subjects: [NonNullable<TaskSignal['subject']>,RegExp][] = [
  ['语音',/语音|转写|麦克风|回声|voice|speech|microphone|\b(?:tts|asr|vad)\b/iu],
  ['界面布局',/布局|样式|侧栏|弹窗|layout|\.css\b|\.tsx\b|stylesheet/iu],
  ['桌面交互',/桌面|鼠标|控件|光标|desktop|overlay|accessibility/iu],
  ['记忆',/记忆|memory|journal|日报|knowledge/iu],['性能',/性能|延迟|卡顿|latency|profiling|benchmark/iu],
  ['模型',/推理|模型|embedding|\bllm\b|inference/iu],['打包发布',/打包|发版|部署|deploy|release|package\.json/iu],
  ['版本管理',/分支|版本控制|pull request|merge request|\bgit\b/iu],['网络',/连接超时|网络|network|websocket|ECONN/iu],
  ['数据存储',/数据库|迁移|sqlite|storage|database/iu],['视频',/视频|video|\.mp4\b|\.mov\b/iu],
  ['音频',/音频|audio|\.wav\b|\.mp3\b/iu],['图片',/图像|图片|\.png\b|\.jpe?g\b/iu],
];

const operations = [
  ['测试',/^(?:测试(?:运行)?失败|[1-9]\d* (?:tests? )?failed|tests? failed|fail\s+[1-9]\d*|test suite failed)/iu,
    /^(?:测试(?:全部)?通过|全部测试通过|all tests? passed|tests? passed|[1-9]\d* tests? passed|测试成功)/iu,
    /^(?:正在(?:重新)?(?:运行)?测试|测试运行中|running (?:all )?tests?|testing[.…])/iu],
  ['构建',/^(?:编译失败|构建失败|build failed|compilation failed)/iu,
    /^(?:编译成功|构建成功|build (?:succeeded|successful)|compiled successfully)/iu,
    /^(?:正在(?:构建|编译)|构建中|building(?:[.…]| project)|compiling[.…])/iu],
  ['导出',/^(?:导出失败|export failed)/iu,/^(?:导出(?:完成|成功)|export (?:completed|successful|succeeded))/iu,
    /^(?:正在导出|导出中|exporting(?:[.…]|\s+\d))/iu],
] as const;

function status(lines:readonly string[]) {
  const found = new Map<string,{kind:typeof operations[number][0];phase:'passed'|'failed'|'running'}>();
  for (const raw of lines) {
    const line = raw.trim().replace(/^[✔✖✓✗ℹ❌✅\s]+/u,'');
    if (/[?"'“「？]|(?:如果|假设|可能|模拟|示例|例子|不是|尚未|不会|并未|怎么办|怎么做)|\b(?:example|would|not|simulated)\b/iu.test(line)) continue;
    for (const [kind,failure,passed,running] of operations) {
      const matches = (pattern:RegExp) => {
        const match = pattern.exec(line);
        if (!match) return false;
        // Native badges have a short tail (duration, count or progress). Free
        // prose such as "Tests failed last week" is not a live result.
        const tail = line.slice(match[0].length).trim();
        if (!tail || /^[….！!。,，·]+$/u.test(tail)) return true;
        if (/^[:：,，]?\s*(?:点击)?(?:查看日志|查看详情|查看|重试|再试一次|retry|view details|show log)$/iu.test(tail)) return true;
        const counts = tail.replace(/(?<![a-z])(?:ms|sec|seconds?|minutes?|min|s|m|h|in|of|tests?|passed|skipped|failed)(?![a-z])|耗时|用时|毫秒|秒|分钟|个|项|通过|失败|跳过/giu,'');
        return /^[\s.…:：，,()（）·!%/+\d-]+$/u.test(counts) && /\d/u.test(counts);
      };
      const phase = matches(failure) ? 'failed' : matches(running) ? 'running' :
        matches(passed) && !/(?:[1-9]\d* (?:tests? )?failed|未通过|失败|取消|取消了|cancelled|aborted)/iu.test(line) ? 'passed' : undefined;
      if (phase) found.set(kind+phase,{kind,phase});
    }
  }
  // Log history and split panes can contain contradictory results.
  return found.size === 1 ? [...found.values()][0] : undefined;
}

export function inferTask(app:TaskApp,web:boolean,title:string,labels:readonly string[],ocr:readonly string[]=[]):TaskSignal {
  const group = journalApp(app,'')?.group;
  const dev = group === '开发' || group === '终端';
  const subject = subjects.find(([,pattern]) => pattern.test(title))?.[0];
  const visible = [title,...labels].join('\n');
  const base = {app,web,...(subject ? {subject} : {})};
  const result = (lines:readonly string[]) => {
    const match = status(lines);
    if (match && supportsTaskResult(app,match.kind)) return match;
  };
  // A webpage, PR description or document may quote a log verbatim.
  const primary = !web && result(labels);
  if (primary) return {...base,...primary,source:'ax'};
  const additional = !web && ocr.length && result([...labels,...ocr]);
  if (additional) return {...base,...additional,source:'ocr'};
  const kind: TaskSignal['kind'] =
    /^(?:设置|偏好设置|settings|preferences)(?:$|[ \-–—])/iu.test(title) ? '设置' :
    dev && /pull request|merge request|代码审阅|files changed|review changes|查看更改/iu.test(visible) ? '代码审阅' :
    dev && /调试控制台|断点|debug console|breakpoint|stack trace|traceback|exception|error TS\d/iu.test(visible) ? '调试' :
    dev && /\.(?:tsx?|jsx?|mjs|cjs|rs|swift|cpp|java|go|css|html|vue|json|py)\b/iu.test(title) ? '编辑代码' :
    /导出设置|导出选项|export settings|export options/iu.test(visible) ? '导出' :
    group === '查资料' || (web && /(?:documentation|文档|wiki|issues? #)/iu.test(title)) ? '查资料' :
    group === '笔记' ? '记录笔记' : group === '设计' ? '界面设计' : group === '文档' ? '处理文档' :
    group === '剪辑' ? '剪辑' : group === '游戏' ? '游戏' : '应用';
  return {...base,kind,phase:'visible',source:kind === '应用' || !labels.length ? 'window' : 'ax'};
}

export function asksAboutDesktop(input:string):boolean {
  const text = input.trim();
  return canObserveGrowth(text) && !/昨天|前天|明天|上周|不要看|不用看|别看|不要读|别读|不要用|别用/u.test(text) &&
    /(?:现在|刚才|刚刚|此刻|这会儿|眼下|正在|眼前).{0,12}(?:做什么|干了什么|干了啥|做了什么|做了啥|在做|在干|在忙|在看|干嘛|弄什么|卡在|卡哪|什么任务|在用|屏幕|桌面|窗口|任务进度|进展|进度|报错)|我(?:在干什么|在干嘛|在忙什么|卡在哪|刚做了什么)|(?:当前|这个|我的|看下|看看|看一下|分析下|看见|看到).{0,4}(?:屏幕|窗口|桌面|界面|报错)|(?:这里|这一步|这步|这儿|这个错误|这个报错|接下来).{0,6}(?:怎么|该点|卡住|下一步)|(?:测试|构建|编译|导出)(?:现在|刚才|刚刚)?(?:过了|通过了|成功了|好了|有结果了|失败了|完成了)(?:吗|没)|what am i doing|on my screen|current window|what just happened/iu.test(text);
}

export function taskLabel(signal:TaskSignal):string {
  const action = signal.kind === '应用' ? '' : signal.kind;
  const state = {visible:'',running:'进行中',failed:'显示失败',passed:'显示成功'}[signal.phase];
  return [signal.app,signal.subject,action+state].filter(Boolean).join(' · ');
}

export function describeLiveTask(task:LiveTask,now:number):string {
  const age = now-task.seenAt;
  if (age < 0 || age > TASK_FRESH_MS) return '';
  const before = task.before ? `${task.sameWindow ? '同一窗口此前' : '此前另一个窗口'}出现「${taskLabel(task.before)}」，` : '';
  return `本地近期任务线索，${before}${age < 6000 ? '刚刚' : '不到一分钟前'}看到「${taskLabel(task.now)}」。只说明界面迹象，不能认定用户做完了什么或看到了具体文件内容。先简短回答，信息不足就说明范围。只有用户明确要求查看画面细节才按审批流程观察，不能凭线索操作。`;
}
