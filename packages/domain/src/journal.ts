import { resultFact } from './task-reflection.js';
import type { JournalEvidence, JournalPolicy, TaskResult } from '@lobuddy/contracts';
import { canObserveGrowth } from './growth-observation.js';
import { useGrowthDefault } from './growth-review.js';
import { localDayDelta } from './continuity.js';

// An observed application is evidence of time spent with a tool. It does not
// identify an open document, an accomplishment, a mood or a profession.
const groups = {
  开发: ['Codex','Cursor','VS Code','Xcode','IntelliJ IDEA','WebStorm','PyCharm','Android Studio','Zed','Windsurf','GitHub','GitLab','Docker','Postman','Antigravity','TRAE','Claude Code'],
  终端: ['终端','iTerm2','Warp','Ghostty'],
  笔记: ['Obsidian','Notion','Typora','备忘录','语雀','Bear','Craft'],
  设计: ['Figma','Sketch','Blender','Photoshop','Illustrator','Canva'],
  剪辑: ['剪映','Final Cut Pro','DaVinci Resolve','Premiere Pro'],
  文档: ['Pages','Word','Excel','PowerPoint','Keynote','Numbers','WPS'],
  查资料: ['arXiv','MDN','Stack Overflow','维基百科','Google Scholar','Hacker News','Hugging Face','Zotero'],
  AI对话: ['ChatGPT','Claude','DeepSeek','Gemini','豆包'],
  沟通: ['微信','飞书','钉钉','Slack','Discord','Zoom','Teams','邮件'],
  游戏: ['明日方舟','Steam','PRTS'],
  影音: ['哔哩哔哩','YouTube','Spotify','网易云音乐','音乐','播客','IINA','Netflix'],
  浏览: ['Safari','Chrome','Edge','Arc','Firefox','Brave','Dia'],
} as const;
type Group = keyof typeof groups;
const apps = new Map<string,Group>();
for (const key of Object.keys(groups) as Group[]) for (const label of groups[key]) apps.set(label,key);
const aliases = new Map(Object.entries({
  Code:'VS Code', 'Visual Studio Code':'VS Code', 'Google Chrome':'Chrome', 'Microsoft Edge':'Edge',
  'Microsoft Word':'Word','Microsoft Excel':'Excel','Microsoft PowerPoint':'PowerPoint', 'Microsoft Teams':'Teams',
  Terminal:'终端', iTerm:'iTerm2', Notes:'备忘录', Mail:'邮件', WeChat:'微信', Feishu:'飞书', Music:'音乐',
  'Adobe Photoshop':'Photoshop', 'Adobe Illustrator':'Illustrator', '剪映专业版':'剪映', 'WPS Office':'WPS',
}));
const sites = new Map(Object.entries({
  'github.com':'GitHub','gitlab.com':'GitLab','developer.mozilla.org':'MDN','stackoverflow.com':'Stack Overflow',
  'figma.com':'Figma','notion.so':'Notion','yuque.com':'语雀','arxiv.org':'arXiv','scholar.google.com':'Google Scholar',
  'chatgpt.com':'ChatGPT','claude.ai':'Claude','chat.deepseek.com':'DeepSeek','gemini.google.com':'Gemini',
  'bilibili.com':'哔哩哔哩','youtube.com':'YouTube','prts.wiki':'PRTS','ak.hypergryph.com':'明日方舟',
  'news.ycombinator.com':'Hacker News','huggingface.co':'Hugging Face','zh.wikipedia.org':'维基百科','en.wikipedia.org':'维基百科',
}));
const categories = new Map<string,Group>([['编程开发','开发'],['沟通协作','沟通'],['浏览调研','浏览'],
  ['效率写作','文档'],['影音娱乐','影音']]);

export function journalApp(name:string,category:string) {
  const label = aliases.get(name) ?? name;
  const group = apps.get(label) ?? categories.get(category);
  if (group) return {label:apps.has(label) ? label : category,group};
}

export function journalSite(host:string) {
  return sites.get(host.toLowerCase().replace(/^www\./u,''));
}

export function supportsTaskResult(app:string,kind:TaskResult['kind']) {
  const group = journalApp(app,'')?.group;
  return group==='开发' || group==='终端' || (kind==='导出' && (group==='剪辑' || group==='设计' || group==='文档'));
}

type Activity = { label:string; group:Group; seconds:number };
export type ActivityDay = { day:string; taskResults?:TaskResult[]; activities:Activity[]; period:string; unclassifiedSeconds:number };
export function activityDay(raw:JournalEvidence, policy:JournalPolicy): ActivityDay | undefined {
  if (!policy.enabled || !policy.learnFromActivity || raw.day <= (policy.ignoreThrough ?? '') || raw.activeSeconds < 60) return;
  const items = new Map<string,Activity>();
  const record = (label:string,group:Group,seconds:number) => {
    items.set(label,{label,group,seconds:seconds + (items.get(label)?.seconds ?? 0)});
  };
  const total = (rows:{seconds:number}[]) => rows.reduce((sum,item) => sum+item.seconds,0);
  if ((policy.trackApps && total(raw.apps) > raw.activeSeconds) || (policy.trackWebsites && total(raw.websites) > raw.activeSeconds)) return;

  // A website and its browser share the same time. Attribute recognized site
  // minutes once and keep the remainder as generic browsing, never as one tab.
  let browser = 0;
  if (policy.trackApps) for (const app of raw.apps) {
    const known = journalApp(app.name,app.category);
    if (known?.group === '浏览') browser += app.seconds;
    else if (known) record(known.label,known.group,app.seconds);
  }
  let web = 0;
  if (policy.trackWebsites) for (const site of raw.websites) {
    const label = journalSite(site.host);
    if (!label) continue;
    record(label,apps.get(label)!,site.seconds);
    web += site.seconds;
  }
  if (browser > web) record('网页浏览','浏览',browser-web);
  const activities = [...items.values()].filter(a => a.seconds >= 60).sort((a,b) => b.seconds - a.seconds);
  const unclassifiedSeconds = raw.activeSeconds - total(activities);
  if (!activities.length || unclassifiedSeconds < 0) return;
  const peak = Math.max(...raw.hourlySeconds);
  const hour = raw.hourlySeconds.indexOf(peak);
  const period = !policy.trackApps || peak < 900 || raw.hourlySeconds.lastIndexOf(peak) !== hour ||
    raw.hourlySeconds.reduce((sum,n) => sum+n,0) !== raw.activeSeconds ? '' :
    hour < 6 ? '凌晨' : hour < 12 ? '上午' : hour < 18 ? '下午' : '晚上';
  const taskResults = policy.taskAwareness && policy.trackApps ? raw.taskResults?.filter(item=>
    supportsTaskResult(item.app,item.kind) && raw.apps.some(app=>app.seconds>=10 && journalApp(app.name,app.category)?.label === item.app)) : undefined;
  return { day:raw.day,activities:activities.slice(0,6),period,unclassifiedSeconds,
    ...(taskResults?.length ? {taskResults} : {}) };
}

function duration(seconds:number):string {
  const minutes = Math.round(seconds / 60), hours = Math.floor(minutes / 60);
  return [hours ? `${hours} 小时` : '',minutes%60 ? `${minutes%60} 分钟` : ''].filter(Boolean).join(' ');
}
export function dayFacts(day:ActivityDay): string {
  const result = day.taskResults?.at(-1);
  return day.day + ' ' + day.activities.slice(0,3).map(a => `${a.label}约 ${duration(a.seconds)}`).join('、') + (result ? '。'+resultFact(result) : '');
}

// One vote per calendar day, so an hour of samples or a regenerated report
// cannot manufacture a pattern. Require a majority as well as three dates.
function majority(keys:string[]): string {
  const counts = new Map<string,number>();
  for (const key of keys) if (key) counts.set(key,(counts.get(key) ?? 0)+1);
  return [...counts].find(([,n]) => n >= 3 && n > keys.length / 2)?.[0] ?? '';
}
const lead = (d:ActivityDay) => {
  const [first,second] = d.activities;
  return first && first.seconds >= 1200 && first.seconds > Math.max(d.unclassifiedSeconds,second?.seconds ?? 0) * 1.1 ? first : undefined;
};
function focus(days:ActivityDay[]) {
  const group = majority(days.map(d => lead(d)?.group ?? '')) as Group | '';
  if (!group) return;
  const hits = days.filter(d => lead(d)?.group === group);
  const tool = majority(days.map(d => lead(d)?.group === group ? lead(d)!.label : ''));
  return {group,label:tool || group+'类工具',count:tool ? hits.filter(d => lead(d)!.label === tool).length : hits.length};
}

function pairedNotes(days:ActivityDay[]) {
  return days.filter(day => {
    const seen = (group:Group) => day.activities.slice(0,2).some(a => a.group === group && a.seconds >= 900);
    return seen('笔记') && (seen('开发') || seen('设计') || seen('剪辑'));
  });
}

// Aggregate only combinations actually seen together on the same dates. Two
// individually popular tools need not have been used on the same day.
function designAndCode(days:ActivityDay[]) {
  const pairs = days.map(d => {
    const top = d.activities.slice(0,2).filter(a=>a.seconds >= 900 && a.seconds > d.unclassifiedSeconds);
    const design = top.find(a=>a.group === '设计'), code = top.find(a=>a.group === '开发');
    return design && code ? design.label+' 和 '+code.label : '';
  });
  const label = majority(pairs);
  if (label) return `近一周有 ${pairs.filter(p=>p === label).length} 天，${label} 都排在前两位。感觉你最近常在兼顾设计和实现。`;
}

const impressions:Partial<Record<Group,string>> = {
  开发:'你的重心好像在开发上。',设计:'看起来你最近花了不少心思在设计上。',剪辑:'看起来你这阵子常跟剪辑工具打交道。',
  笔记:'看起来笔记是你最近经常用到的一样工具。',查资料:'我猜你这阵子常在查资料。',文档:'最近你似乎常和文档打交道。',
};

export type JournalReflection = { observation:string; companion:string; rhythm:string };
export function reflectJournal(days:ActivityDay[], asOf:string): JournalReflection {
  const empty = { observation:'',companion:'',rhythm:'' };
  const byDay = new Map(days.map(day => [day.day,day]));
  const within = (min:number,max:number) => [...byDay.values()].filter(d => {
    const age = localDayDelta(asOf,d.day);
    return age >= min && age < max;
  }).sort((a,b) => b.day.localeCompare(a.day));
  const recent = within(0,7);
  if (recent.length < 3) return empty;
  const period = majority(recent.map(d => d.period));
  const peakCount = recent.filter(d => d.period === period).length;
  const previousPeriod = majority(within(7,14).map(d => d.period));
  const rhythm = period ? `${previousPeriod && previousPeriod !== period ? '前一周常在'+previousPeriod+'，' : ''}近一周有 ${peakCount} 天，电脑最活跃的一小时在${period}。` : '';
  const current = focus(recent);
  const notes = pairedNotes(recent);
  const paired = notes.length >= 3 && notes.length > recent.length / 2;
  const design = designAndCode(recent);
  const companion = design ? '聊方案时，可以给一幅简单示意图，再附上对应的实现思路。' : paired
    ? '帮忙梳理时，可以把结论收成一两句方便留在笔记里的话。'
    : current?.group === '设计' ? '聊方案时，可以先让你直观看到一个样子。'
    : current?.group === '开发' ? '聊实现时，可以先给一个能试的小例子。'
    : current?.group === '查资料' ? '聊新发现时，可以把原始出处放在结论旁。' : '';
  let observation = design ?? '';
  if (current && !observation) {
    const earlier = within(7,14), prior = focus(earlier);
    const month = focus(within(14,35)), year = focus(within(358,373));
    const past = prior ?? month ?? year;
    const when = prior ? '前一周' : month ? '前阵子' : '去年这时候';
    if (past && past.label !== current.label) {
      const books = (days:ActivityDay[]) => majority(days.map(d => d.activities.find(a=>a.group==='笔记' && a.seconds >= 900)?.label ?? ''));
      const book = paired && prior && books(notes);
      const shift = past.group === '设计' && current.group === '开发' ? '重心好像从设计移到了开发。'
        : past.group === '开发' && current.group === '设计' ? '这阵子你似乎把更多心思放在设计上了。' : '';
      observation = `${when}常见你用 ${past.label}，近一周有 ${current.count} 天花了不少时间在 ${current.label} 上。${shift}`;
      if (book && book === books(pairedNotes(earlier))) {
        observation = `前一周常见你用 ${past.label}，这几天更常见的是 ${current.label}。两周里你都常用 ${book}，我猜你挺在意把思路留下来。`;
      }
    } else if (year?.group === current.group && year.label === current.label) {
      observation = `去年这时候就常见你用 ${current.label}，最近一周它又有 ${current.count} 天排在前面。`;
    }
  }
  if (!observation && paired) {
    const pair = notes.map(day => day.activities.filter(a => a.seconds >= 900));
    const work = majority(pair.map(items => items.find(a => ['开发','设计','剪辑'].includes(a.group))!.label));
    const book = majority(pair.map(items => items.find(a => a.group === '笔记')!.label));
    const both = pair.filter(items => [work,book].every(label => items.some(a => a.label === label))).length;
    observation = both >= 3
      ? `近一周有 ${both} 天，你都花了不少时间在 ${work} 和 ${book} 上。`
      : `近一周有 ${notes.length} 天，你把创作和笔记工具都用上了。`;
    observation += '我猜你挺在意把过程中的想法留下来。';
  }
  if (!observation && current) {
    let weeks = 1;
    while (weeks < 5 && focus(within(7*weeks,7*(weeks+1)))?.label === current.label) weeks++;
    const fact = weeks > 1
      ? `连续 ${weeks} 周，每周至少有 3 天，${current.label} 都是你用得最久的工具。`
      : `近一周有 ${current.count} 天，你在 ${current.label} 上花的时间最多。`;
    observation = fact + (impressions[current.group] ?? '');
  }
  return {observation:observation || rhythm,companion,rhythm};
}

export type JournalQuestion = 'identity' | 'activities' | 'plan' | 'style';
const exclude = /别(?:再)?(?:提|用|看|参考)|不(?:要|用|许|想).{0,8}(?:日报|电脑|记录|分析我|提|使用)|只(?:看|用|根据|聊).{0,8}(?:聊天|对话)|发给|转发|代发|写一封|公开|给别人|发布|翻译|搜(?:索|一下)|联网|查一下/u;
const date = /[今昨前]天|[今昨]日|这几天|这周|上周|本周|最近|近期|近来|上个星期|这段时间|平时|每天|电脑上|日报|\d{1,2}月\d{1,2}[号日]|\d{4}-\d{2}-\d{2}/u;
const activity = /(?:做|干|看|用|玩|忙|折腾)(?:过|了|的|些|了些|过些|的是)?(?:什么|哪些|啥|些啥|多久|多少|事情)|干嘛|忙不忙|最常用|使用时长|活跃时段|时间分配|作息|工作节奏|电脑活动|电脑.{0,5}(?:记录|事情)|时间.{0,6}(?:花在|去哪|用在)/u;
const recap = /(?:总结|回顾|复盘|盘点|分析|看看).{0,12}(?:日报|电脑活动|习惯|作息|我的一天|近况)|(?:总结|回顾|复盘|盘点)(?:一下)?我?(?:[今昨前]天|这几天|这周|上周|本周|最近|这段时间)(?:的?(?:工作|活动|情况|时间|一天))?[吧呢吗。！？?]*$/u;
const personal = /(?:对我|关于我|我的|有关我)(?:这个人)?(?:现在|目前|最近)?(?:还|已经)?(?:有了?|的)?(?:什么样的?|什么|哪些|多少|多深|怎样的?|几种|几个|有些|些什么|最初|第一|总体|多大)?(?:新的?|更深的?|一些|初步的?)?(?:印象|了解|看法|观点|认识|记忆|评价|判断|理解|画像|认知)|我(?:在你眼里|给你).{0,8}(?:怎么样|什么|印象)|我(?:到底|究竟|平时)?是(?:个|一个)?(?:什么样|怎样|哪种|怎么样)/u;
const recall = /你(?:现在|还|都|到底|究竟|真的)?(?:了解|认识|怎么看|如何看待|如何评价|怎么评价|怎么形容|怎么描述)我(?:这个人)?(?:多少|多深|吗|呢|了|$|[？?，。])|你(?:现在|还|都|到底|究竟)?(?:知道|记得|记住|了解)(?:了|着)?(?:多少|哪些|什么)?(?:关于)?我(?:的?(?:事|些?什么|啥|多少|哪些|东西)|吗|了|$|[？?，。])|你觉得我(?:这个人)?(?:怎么样|如何)|你(?:记得|印象中|眼中|眼里)的我(?:$|[？?，。])/u;
const change = /我(?:这个人)?(?:最近|这几天|近来|这阵子|这段时间|这周|平时|现在|跟以前比)?(?:有什么|有哪些|有啥|有没有|有什么样的)(?:新|新的)?(?:变化|习惯|特点)|(?:感觉|发现)我(?:最近|这几天|近来|这阵子|这段时间)?变了/u;
const planning = /帮我.{0,8}(?:排一下|安排|规划|计划).{0,6}(?:明天|今天|这周|下周|时间|日程|一天)|(?:明天|今天|我的一天).{0,6}怎么安排|(?:我|什么|哪个|哪段).{0,6}(?:几点|时候|时间|时段).{0,6}(?:适合|专注|工作|活跃)|根据我的(?:节奏|习惯)/u;
export function journalQuestion(text:string): JournalQuestion | undefined {
  if (!canObserveGrowth(text) || exclude.test(text)) return;
  if (planning.test(text)) return 'plan';
  if (/(?:要|想|打算|应该|可以|能|准备|需要)(?:再|先)?(?:做|干|用|玩|看|忙|折腾)(?:什么|啥|嘛|哪些)/u.test(text)) return;
  if (recap.test(text) || (date.test(text) && activity.test(text)) ||
    /我.{0,6}(?:在忙什么|忙些啥|都在忙|电脑使用|工作习惯|工作节奏|常用什么|使用习惯|作息)|what (?:did i|have i|was i) (?:do|been doing|working on)|my (?:activity|habits|routine)|recap my/iu.test(text)) return 'activities';
  if (personal.test(text) || recall.test(text) || change.test(text) ||
    /what (?:do you (?:know|remember|think) (?:about|of) me|am i like)|describe me/iu.test(text)) return 'identity';
  if (useGrowthDefault(text) && /帮我(?:理一理|理理|梳理|捋一捋|捋捋|整理一下).{0,8}(?:思路|想法|笔记|方案|结论)|这个(?:功能|方案|设计|想法).{0,6}怎么(?:做|实现|验证|落地)/u.test(text)) return 'style';
  return;
}
