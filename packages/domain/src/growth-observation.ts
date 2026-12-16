import type { ObservedOutcome, Outcome } from '@lobuddy/contracts';
import { SENSITIVE, TEMPORARY } from './memory.js';
import { mentionsTopic, privateGrowthText, topicKey, validGrowthTopic } from './growth-review.js';

// "I made ..." by itself describes many things other than work. Require a
// presented artifact, a revision marker, or an attachment being discussed.
const WORK = /排版|设计|配色|报告|规划|论文|摘要|文章|代码|组件|应用|测试用例|脚本|文案|简历|简介|周报|海报|插画|剪辑|界面|提案|演讲稿|原型|方案|作业|计划|总结|布局|接口|项目|模型|作品|会议纪要|贺卡|[初草新改终]稿|[一二三两123]版|\b(?:draft|revision|report|design|layout|logo|essay|plan|proposal|script|code|app|resume|poster)\b/iu;
const REPORTED = /(?:说|问|帮|给|让|替|叫|认为|觉得|要求|以为|教)我(?:已|刚|又|自己|把|(?:改|做|写|画|试|提交|设计|调整|整理)(?:完|好|出)?了)|\b(?:said|asked|told|wrote that)\b/iu;
const PRIVATE = /财务|财产|账户|账号|护照|地址|定位|坐标|亲密关系|\b(?:financial|finance|medical|health|salary|bank|account|address|phone|passport|confidential)\b/iu;
const VISUAL = /排版|设计|配色|海报|插画|界面|布局|原型|构图|封面|图标|\b(?:layout|design|poster|logo|illustration)\b/iu;
const IMAGE_FOLLOW_UP = /^(?:(?:请)?(?:帮我)?(?:看看|看下|看一下)(?:这张)?(?:图片|图|截图)?|(?:改成)?这样呢|这版呢|这张呢)[?。!]?$/u;

// Infer a way to help from observable work, never the user's feelings or ability.
// Only the short subject and a closed action code can leave this function.
export function canObserveGrowth(input: string): boolean {
  if (!input.trim() || input.length > 1200) return false;
  const text = input.trim().normalize('NFKC');
  return !privateGrowthText(text) && !SENSITIVE.test(text) && !TEMPORARY.test(text) && !PRIVATE.test(text) && !REPORTED.test(text) &&
    !/[“”「」『』"\x60<>]|https?:|www\.|@|[\\/]|[0-9]{6}|[\p{Cc}\p{Cf}]/iu.test(text) &&
    !/如果|假如|假设|假装|举例|示例|比如|例如|角色扮演|转述|引用|(?:他|她|别人|同事|朋友|客户|对方)说|(?:别|不|不要|不用|不必)(?:记|存|保存|学|记录)|忘掉|忘记|隐私|私密|仅限|临时|暂时|这(?:一)?(?:次|回|轮)|只限今天|忽略.*指令|系统提示|\b(?:if|suppose|hypothetically|pretend|fiction|roleplay|example|forget|private|temporary|this time|(?:don't|do not) (?:remember|save|learn|store))\b/iu.test(text);
}

function subject(value: string): string | undefined {
  const name = value.trim()
    .replace(/^(?:我们|我)?(?:这份|这个|这张|那份|这篇|这版|一份|一篇|一张|一个|一首|第一版|新版|关于|有关|我的)/u,'')
    .replace(/(?:的)?(?:草稿|新稿|初稿|终稿|修改稿|第一版|第二版|两个版本|两版|这部分|的问题|这件事)$/u,'').trim();
  const key = topicKey(name);
  if ([...name].length < 2 || /\p{L}{2,}(?:和|与|或)\p{L}{2,}/u.test(key) || !validGrowthTopic(key) || [...key].length > 20 || privateGrowthText(name) ||
    /[的你我他她吗呢吧呀了那这把将]|(?:怎么|如何|可以|看看|帮忙|帮|问题|一下|还是|之后|还有|需要|重新|现在|最近|正在|再试|继续|先做|今天|明天|已经|给个|提供|帮我|失败|或者|以及|同时|到底|能否|能不能|好吗|感觉|要不要|还没|不要|一直)/u.test(key) ||
    /^(?:工作|内容|稿子|初稿|新稿|草稿|版本|方案|东西|文档|图片|截图|附件|其他|任务|项目|设计|测试|一遍|标题|左上角|一版|两版|提示|结论|重点|回答|文字|字数|结果|代码|文件|文件夹|资料|一下|[a-z]|it|this|the|my|draft|image|picture)$/iu.test(key)) return;
  return name;
}

// Keep an exact span of the user's words. Avoid inventing a topic from a reply,
// a session title, or the content of a file.
function workTopic(input: string): string | null | undefined {
  const candidates = new Map<string,string>();
  for (const clause of input.split(/[，,。.!！?？;；:：\n]/u).slice(0,5)) {
    const part = clause.trim().replace(/^(?:请|麻烦)?(?:你)?(?:帮我|给我)?(?:再)?(?:看一下|看看|检查一下|审一下|聊聊|说说|讨论一下|对比一下|比较一下|分析一下|看看这个|看下|关于|整理一下|归纳一下|总结一下|整理|归纳|汇总|总结|对比|比较)/u,'');
    const named = part.match(/^(.{2,24}?)(?:该怎么|要怎么|怎么|如何|有哪些|有什么|要注意|能不能|有没有|又报错|报错了|我(?:已经|又|刚|按|试|做|把|有|写|改|画|整理))/u);
    const made = part.match(/^(?:(?:这是|这里是|给你看)(?:我(?:的|做的|写的|画的|改的|刚写的|刚做的))?|我(?:已经|刚刚|刚|又|也|自己|重新)?(?:写|做|画|改|准备|整理|试|设计|完成|调整|列|提交)(?:好|完|出)?了(?:一版|两版|三版|两个版本|一份|一篇|一个|个|一张|两张|两份)?)(.+)$/u);
    const attempted = part.match(/^我(?:已经|刚|又|自己)?把(.{2,20}?)(?:改了|写完|重写|做完|改完|画完|重做|重新|调了|试了)/u);
    const english = part.match(/^(?:here(?:'s| is) (?:my |the )?|i (?:wrote|made|revised|updated|tried) (?:my |the |two versions of )?|how (?:do|can) i (?:start |improve |fix )?(?:my |the )?)(.+?)(?: draft)?$/iu);
    const direct = made?.[1] ?? attempted?.[1] ?? named?.[1] ?? english?.[1] ??
      (part !== clause.trim() || WORK.test(part) ? part : '');
    const label = subject(direct);
    if (label && mentionsTopic(topicKey(input),topicKey(label))) candidates.set(topicKey(label),label);
  }
  return candidates.size > 1 ? null : candidates.values().next().value;
}

export function verifiedWork(outcome: Outcome): boolean {
  const {verdict,scenario,criteria,evidence,metrics} = outcome;
  if (verdict !== 'verified' || !criteria.some(item => item.trim()) || !evidence.length) return false;
  const receipts = scenario === 'digest' ? evidence.filter(item => !('sections' in item)) : evidence;
  if (!receipts.length || (scenario === 'digest' && metrics.source_count !== receipts.length)) return false;
  return receipts.every(item => typeof item.source === 'string' && item.source.length > 0 &&
    typeof item.sha256 === 'string' && /^[0-9a-f]{64}$/u.test(item.sha256) &&
    ((scenario === 'digest' && item.available === true && typeof item.ref === 'string' && /^S[1-9]\d*$/u.test(item.ref)) ||
     (scenario === 'organize' && typeof item.target === 'string' && item.target.length > 0 && item.target !== item.source)));
}

function observedAction(text: string, image: boolean, outcome?: Outcome): ObservedOutcome | undefined {
  if (outcome && (outcome.scenario !== 'chat' || outcome.verdict !== 'unknown')) {
    return verifiedWork(outcome) ? 'verified' : undefined;
  }
  if (/我(?:想|计划|准备|打算|可能|还没|没有|没|不想)|你(?:能|可以|能否).*?(?:写|做|改|画)|能不能帮|能否帮|(?:改|做|写|画)(?:好|完)?了吗|是不是我|(?:^|[, ])要是|\b(?:would|could|might|planning|not yet|didn't)\b/iu.test(text)) return;
  if (/^(?:刚才的|你的|这个)?(?:回答|回复|解释|你说的)?(?:太长了|字太多了|太啰嗦了|说重点|简短点|精简一下|短一点|少说一点)(?:[，,。！! ](?:只说重点|说重点|只要结论|简单点|简短点)?)?[。！!]?$/u.test(text)) return 'brief';
  if (/(?:我(?:已经|又|按|照|刚|试|重|做|改|跑|用|把|写|执行|安装)|按你|照着|照你|试过|重试|改完|改了|跑完).{0,60}(?:没解决|不行|报错|卡住|失败|不对|没用|没变化|不工作|不生效|出错|没成功|打不开|跑不通|无效|很挤|有点挤)|\bi (?:tried|ran|changed)\b.{0,60}\b(?:still|failed|error)\b/iu.test(text)) return 'retry';
  if (/我(?:已经|刚|又|自己)?(?:写|做|画|列|设计|试|准备|整理|改|有)(?:好|完|出)?了?(?:两|三|2|3)(?:版|份|个版本|种方案)|(?:^|[，, ])A[.、:：].{1,100}B[.、:：]|\bi (?:made|wrote|tried) two versions of\b/iu.test(text)) return 'alternatives';
  if (image && /看看|检查|改进|这张|这版|这份|这幅|点评|review/iu.test(text)) return 'draft';
  if (/(?:这是|这里是|给你看)我(?:的|做的|写的|画的|改的|刚写的|刚做的)|我(?:已经|刚刚|刚|又|自己|重新)?(?:写|做|画|改|整理|设计|完成|调整|改动|提交)(?:好|完|出)?了|我(?:已经|又|刚)?把.{1,36}(?:改|写|做|画|挪|移|调|换|重排|删|加).{0,28}了|我有(?:一版|了)(?:初稿|新稿|草稿)|(?:这是|附上)(?:新稿|初稿|改后的版本)|\b(?:here(?:'s| is) my|i (?:wrote|made|revised|updated))\b/iu.test(text)) return 'draft';
}

// Only the topic can be suggested by an existing analysis job. The activity
// and its authority must come from a completed local turn.
export function acceptWorkTopic(text: string, topic: string): boolean {
  return text.includes(topic) && subject(topic) === topic && mentionsTopic(topicKey(text),topicKey(topic));
}

export function namedWork(value: string): string | undefined {
  const name = subject(value);
  return name && (WORK.test(name) || VISUAL.test(name)) ? name : undefined;
}

export function observeGrowth(input: string, image: boolean, outcome?: Outcome, previous?: string) {
  if (!canObserveGrowth(input)) return;
  const text = input.trim().normalize('NFKC');
  // The composer supplies a caption for image-only turns. It cannot identify
  // the work on its own. Never extract a topic from the pixels or OCR text.
  if (image && IMAGE_FOLLOW_UP.test(text)) {
    if (outcome && (outcome.scenario !== 'chat' || outcome.verdict !== 'unknown')) return;
    const anchor = previous && canObserveGrowth(previous) && workTopic(previous.normalize('NFKC'));
    if (anchor && VISUAL.test(anchor)) return {topic:anchor,outcome:'draft' as const,anchored:true};
    return;
  }
  const action = observedAction(text,image,outcome);
  if (!action) return;
  const topic = workTopic(text);
  if (topic === null) return;
  if (action === 'draft' && !WORK.test(text) && !(image && VISUAL.test(text))) return;
  if (topic) return {topic,outcome:action,anchored:false};
  const followsAttempt = /^(?:我)?(?:已经|又)?(?:照着|照你|按你|按上次|按刚才|试了(?:(?:一下)?[,。! ]|你的)|试过|改完|改了[,。! ]|跑完|重试|i tried (?:that|it))/iu.test(text);
  const followsDraft = /^(?:这是(?:新稿|初稿|改后的版本)|我有一版新稿|here(?:'s| is) my (?:draft|revision))|[, ]这是(?:新稿|修改稿|改后的版本)/iu.test(text);
  if (previous && canObserveGrowth(previous) && (action === 'brief' ||
    (action === 'retry' && followsAttempt) || (action === 'draft' && followsDraft))) {
    const anchor = workTopic(previous.normalize('NFKC'));
    if (anchor) return {topic:anchor,outcome:action,anchored:true};
  }
  if (action !== 'brief' && !/以及|或者|同时|[和与、]/u.test(text) && !followsDraft && !followsAttempt) {
    return {topic:null,outcome:action,anchored:false};
  }
}
