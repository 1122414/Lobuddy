import type { Character,TaskFocus,TaskResult,TaskSupport } from '@lobuddy/contracts';
import { localDayDelta } from './continuity.js';
import type { ActivityDay } from './journal.js';

export const taskKey = (focus:TaskFocus) => [focus.app,focus.kind,focus.subject].join('/');
const name = (focus:TaskFocus) => focus.app+' 里的'+(focus.subject ?? '')+focus.kind;
export function resultFact(value:TaskResult) {
  const result = value.last === 'failed' ? '出现失败提示' : value.hadFailure ? '先出现失败提示，后来显示通过' :
    value.kind === '导出' ? '显示完成' : '显示通过';
  return name(value)+result+(value.guided ? '，这一步我圈过位置' : '')+'。';
}

type Style = 'guided'|'recovered'|'brief'|'step';
type Row = {date:string; result:TaskResult};
function style(result:TaskResult):Style {
  return result.last === 'failed' ? 'step' : result.guided ? 'guided' : result.hadFailure ? 'recovered' : 'brief';
}

function consensus(rows:Row[]) {
  // The newest contradictory outcome suspends the prior behavior immediately.
  if (rows.length < 3) return;
  const current = style(rows[0]!.result);
  const count = rows.filter(item=>style(item.result)===current).length;
  if (count >= 3 && count > rows.length/2) return {current,count};
}

export type TaskReflection = {
  focus:TaskFocus; support:TaskSupport; observation:string; behavior:string;
};

function groupDays(days:ActivityDay[],filter?:TaskFocus) {
  const grouped = new Map<string,Row[]>();
  const sorted = [...new Map(days.map(entry=>[entry.day,entry])).values()].sort((a,b)=>b.day.localeCompare(a.day));
  for (const day of sorted) for (const result of day.taskResults ?? []) {
    const key = taskKey(result);
    if (filter && key !== taskKey(filter)) continue;
    if (!grouped.has(key)) grouped.set(key,[]);
    grouped.get(key)!.push({date:day.day,result});
  }
  return grouped.values();
}

// Local companionship only. A pattern in a single workflow never becomes a
// general manner. Apps exposing the same operation count as one topic.
export function taskManner(days:ActivityDay[],today:string,allowed:(text:string)=>boolean):Character['manner'] {
  const topics = new Set<string>();
  let manner:Character['manner'] = null;
  for (const rows of groupDays(days)) {
    const current = rows.filter(row=>{
      const age = localDayDelta(today,row.date);
      return age>=0 && age<35;
    });
    const match = consensus(current);
    if (!match || match.current==='guided') continue;
    const result = current[0]!.result;
    if (!allowed(resultFact(result))) continue;
    const candidate = match.current==='step' ? 'test' : 'quiet';
    if (manner && manner!==candidate) return null;
    topics.add([result.kind,result.subject].join('/'));
    manner = candidate;
  }
  return topics.size>=2 ? manner : null;
}

// Exact app, operation and subject match. A person can be adept at exporting
// stills and still need guidance when exporting audio in the very same editor.
export function reflectTasks(days:ActivityDay[],today:string,filter?:TaskFocus):TaskReflection | undefined {
  for (const rows of groupDays(days,filter)) {
    const within = (min:number,max:number) => rows.filter(row=>{
      const age = localDayDelta(today,row.date);
      return age>=min && age<max;
    });
    const recent = within(0,7), match = consensus(recent);
    if (!match) continue;
    const {app,kind,subject} = recent[0]!.result;
    const focus:TaskFocus = {app,kind,...(subject ? {subject} : {})};
    const {current,count} = match;
    const earlier = consensus(within(7,35)), year = consensus(within(358,373));
    const old = earlier ?? year;
    const when = earlier ? '前阵子' : '去年这时候';
    const change = old?.current === 'guided' && current === 'brief' ? when+'我常给你圈位置，' :
      old?.current === 'step' && ['brief','recovered'].includes(current) ? when+'还常遇到报错，' : '';
    const outcome = kind === '导出' ? '显示完成' : '显示通过';
    const detail = {
      brief:`我没指路，${name(focus)}就${outcome}了。`,
      step:`${name(focus)}出现了失败提示。`,
      recovered:`${name(focus)}先报错，后来又${outcome}了。`,
      guided:`我给你圈过${name(focus)}的位置，后来也看到了成功提示。`,
    }[current];
    const behavior = {
      brief:'下次我会把熟悉的步骤说短些。',
      step:'再碰到时，我会先给一个能核对的步骤。',
      recovered:'我会多等一会儿，给你留出再试的时间。',
      guided:'再问起这一步，我会先指出位置。',
    }[current];
    return {focus,support:current==='step' ? 'step' : current==='brief' || current==='recovered' ? 'brief' : 'normal',
      observation:`${change}近一周有 ${count} 天，${detail}`,behavior};
  }
}
