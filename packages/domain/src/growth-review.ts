import type { GrowthApproach, GrowthHabit, GrowthOutcome, GrowthReview } from '@lobuddy/contracts';
import { casefold, sanitizeMemory, SECRETS } from './memory.js';

export function topicKey(value: string): string {
  return casefold(value.normalize('NFKC')).replace(/\s+/gu,' ').trim();
}

export function validGrowthTopic(key: string): boolean {
  return [...key].length >= 2 && [...key].length <= 32 && /\p{L}/u.test(key) &&
    /^[\p{L}\p{N}][\p{L}\p{M}\p{N} +#._-]*$/u.test(key);
}

export function privateGrowthText(text: string): boolean {
  const normalized = text.normalize('NFKC');
  return SECRETS.test(normalized) || sanitizeMemory(normalized) !== normalized ||
    /\b(?:sk|tvly|ghp|gho|xox[baprs])[-_][A-Za-z0-9_-]{16,}/iu.test(normalized);
}

// Match the wording the user chose. "Go" can match 学Go but must not match Google.
export function mentionsTopic(text: string, key: string): boolean {
  if (!key) return false;
  const word = /[a-z0-9_]/u;
  for (let start = text.indexOf(key); start !== -1; start = text.indexOf(key,start + 1)) {
    if (word.test(key[0]!) && word.test(text[start - 1] ?? '')) continue;
    if (word.test(key.at(-1)!) && word.test(text[start + key.length] ?? '')) continue;
    return true;
  }
  return false;
}

// The current request wins. Do not turn an exception into a new long-lived preference.
export function useGrowthDefault(text: string): boolean {
  return !/这(?:一)?(?:次|回|轮)|本次|暂时|直接|先听|别(?:再|帮|给|教|说|问|提)|不要|不用|不想|只(?:要|给|想|需)|给我(?:答案|结论|提示|建议)|一步步|一步一步|让我自己|先让我|我先试|帮我(?:完成|做完|写完)|\b(?:just|this time|instead|listen|no hints?|step by step|give me (?:a hint|the answer))\b/iu.test(text);
}

export function growthApproach(latest: GrowthOutcome, previous?: GrowthOutcome): GrowthApproach {
  switch (latest) {
    case 'stuck': return 'guide';
    case 'hinted': return 'hint';
    case 'independent': return previous === 'independent' ? 'review' : 'hint';
    case 'delivered': return 'deliver';
    case 'heard': return 'listen';
    case 'challenged': return 'counterpoint';
  }
}

const habits: Record<GrowthHabit['outcome'],string> = {
  hinted: '我习惯把要点收成一句线索，说到你能接着想就停。',
  independent: '我会先想一个你自己能用的判断标准，把最后的判断留给你。',
  delivered: '我习惯把抽象的建议写成一个能直接用的小例子。',
  heard: '我习惯先接住你最在意的那句话，不急着往下问。',
  challenged: '我会多找一个反例，看看眼前的想法在哪儿可能不成立。',
};

// Newest first. Only the final report on each date counts. A habit describes the
// companion's manner, while the latest experience decides how much help to give.
type Signal = Pick<GrowthReview,'turn_id'|'revision'|'occurred_at'|'outcome'>;
export function growthHabit(reviews: readonly Signal[]): GrowthHabit | null {
  const latest = reviews[0]?.outcome;
  if (!latest || latest === 'stuck') return null;
  const days = new Map<string,Signal>();
  for (const row of reviews) {
    const date = row.occurred_at.slice(0,10);
    if (!days.has(date)) days.set(date,row);
    if (days.size === 5) break;
  }
  for (const outcome of new Set([...days.values()].map(row => row.outcome))) {
    if (outcome === 'stuck' || (latest === 'heard' && outcome !== 'heard')) continue;
    const sources = [...days].filter(([,row]) => row.outcome === outcome)
      .map(([day,{turn_id,revision}]) => ({day,turn_id,revision}));
    if (sources.length >= 3) {
      return { outcome, description:habits[outcome], days_considered:days.size, sources };
    }
  }
  return null;
}

export const growthGuidance: Record<GrowthApproach,string> = {
  guide: '上回仍然卡住。需要帮忙时，先拆开最难的一步，给一个能马上试的小例子。',
  hint: '上回用户能继续往下做。需要帮忙时，先给一条关键线索，留出自己尝试的空间。',
  review: '用户连续两次反馈自己解决了。先让对方试，给一个自检方法或帮忙检查已有尝试，不抢着做完。',
  deliver: '上回直接完成对用户有帮助。优先给可用的结果，再简短说明关键取舍，不擅自执行操作。',
  listen: '上回倾听有帮助。先接住对方说的话，留点空白，不急着提建议或连续追问。',
  counterpoint: '上回不同角度有帮助。讨论时给一个有根据的不同观点，说明理由，不为了反对而反对。',
};
