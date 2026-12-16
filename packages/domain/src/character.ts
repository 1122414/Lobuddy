import type { Character, GrowthReview, ObservedOutcome } from '@lobuddy/contracts';
import { canObserveGrowth } from './growth-observation.js';
import { topicKey } from './growth-review.js';

type Day = Pick<GrowthReview,'turn_id'|'revision'|'topic'|'occurred_at'> & {outcome: ObservedOutcome};
type Manner = NonNullable<Character['manner']>;
type Interest = NonNullable<Character['interest']>;
const ways:Partial<Record<ObservedOutcome,Manner>> = {
  draft:'craft',alternatives:'explore',verified:'test',brief:'quiet',
};
function interestOf(day: Day):Interest | undefined {
  if (day.outcome === 'brief' || day.outcome === 'retry') return;
  const name = day.topic;
  if (/设计|排版|配色|海报|图标|插画|封面|剪辑|界面|布局|构图|\b(?:design|layout|poster|logo)\b/iu.test(name)) return 'drawing';
  if (/文章|论文|摘要|故事|简介|写作|文案|演讲|作文|周报|简历|\b(?:essay|draft|writing)\b/iu.test(name)) return 'writing';
  if (/代码|脚本|组件|接口|测试|程序|开发|模型|应用|原型|\b(?:app|script|code)\b/iu.test(name)) return 'making';
  if (/资料|规划|计划|报告|纪要|提案|整理|方案|清单|\b(?:plan|report|summary)\b/iu.test(name)) return 'collecting';
}

// One vote per active day. Earlier experiences retain a voice, but sustained
// new ones can change the outcome. A close split is an undecided preference.
function preference<T extends string>(days:Day[], value:(day:Day)=>T|undefined): T | null {
  const groups = new Map<T,{score:number;days:number;topics:Set<string>}>();
  for (const [index,row] of days.entries()) {
    const key = value(row);
    if (!key) continue;
    const group = groups.get(key) ?? {score:0,days:0,topics:new Set<string>()};
    group.score += 4 - Math.floor(index / 4);
    group.days++;
    group.topics.add(topicKey(row.topic));
    groups.set(key,group);
  }
  const [first,second] = [...groups].sort((a,b)=>b[1].score-a[1].score);
  if (!first || first[1].days < 3 || first[1].topics.size < 2 ||
    (second && first[1].score < second[1].score+3)) return null;
  return first[0];
}

export function characterFromDays(rows: Day[]):Character | null {
  const seen = new Set<string>(), days:Day[] = [];
  for (const row of rows) {
    const day = row.occurred_at.slice(0,10);
    if (seen.has(day) || !canObserveGrowth(row.topic)) continue;
    seen.add(day); days.push(row);
    if (days.length === 16) break;
  }
  const manner = preference(days,row=>ways[row.outcome]);
  const interest = preference(days,interestOf);
  return manner || interest ? {manner,interest} : null;
}

const voice:Record<Manner,string> = {
  craft:'你喜欢把细节做好，挑最值得改的一处，给个小样。',
  explore:'你喜欢试不同走法，留意一个不一样的选择，讲明取舍并说出你倾向哪一个。',
  test:'你相信先试一小步，提出能看见结果的小实验和判断依据。',
  quiet:'你习惯留白，用最少的话表明自己的判断，别追加追问或清单。',
};
const pastimes:Record<Interest,string> = {
  drawing:'你最近偏爱画小景，留意色彩与形状。',
  writing:'你最近喜欢写小故事，留意措辞和节奏。',
  making:'你最近喜欢动手做小玩意，留意结构和用途。',
  collecting:'你最近喜欢收集和整理小物，留意它们的联系。',
};
export function characterIntent(text:string): 'choice' | 'advice' | undefined {
  if (/(?:你|自己).{0,6}(?:想做|想试|想玩|偏爱|感兴趣|选什么|选哪个|更喜欢|喜欢什么|想干|有啥爱好|有什么爱好|想要什么|想去哪|想画|想写)|(?:想|要)一起做点什么|what (?:do|would) you (?:like|prefer|choose)/iu.test(text)) return 'choice';
  if (/你觉得|你怎么看|你会怎么|你会选|你的看法|给点想法|有何建议|有什么建议|帮我想想|有什么点子|你来定|怎么选|有啥想法|what do you think/iu.test(text)) return 'advice';
}

export function characterPrompt(character: Character, intent:'choice'|'advice'):string {
  const voiceText = character.manner ? voice[character.manner] : '';
  const preference = character.interest && intent === 'choice' ? pastimes[character.interest] : '';
  if (!voiceText && !preference) return '';
  return '\n伙伴自己的偏好（仅在相关时使用）：'+voiceText+preference+
    '有理由时可温和提出不同意见。默认一句话，服从此刻的具体要求，不给用户贴标签、不复述规则、不编造经历、不授权操作。\n';
}
