import { readCompanionProfile } from './onboarding.js';
import { MemoryItemSchema, LiveTaskSchema, type LiveTask, localTimestamp, type TaskFocus, type TaskSupport, type TurnState } from '@lobuddy/contracts';
import { milestoneDays, projectMilestones, stableIdentity, type FocusDay, taskManner, canObserveGrowth, characterIntent, characterPrompt, useGrowthDefault, asksAboutDesktop, describeLiveTask, resultFact, reflectTasks, dayFacts, journalQuestion, localDayDelta, reflectJournal, type ActivityDay, type JournalQuestion } from '@lobuddy/domain';
import type { ComputerUseDriver } from '../tools/computer-use.js';
import type { CompanionDialogue } from '../companion/dialogue.js';
import { dateBefore, JournalSource, type SourcePolicy } from './journal-source.js';

const datePattern = /^\d{4}-\d{2}-\d{2}$/u;
function validDay(day:string) {
  return datePattern.test(day) && Number.isFinite(Date.parse(day)) && dateBefore(day,0) === day;
}

type Question = { intent:JournalQuestion; day?:string; week?:'last'|'this' };
function question(text:string,today:string,previous?:Question):Question | undefined {
  const intent = journalQuestion(text);
  if (!intent) {
    if (!previous) return;
    if (/^(?:那|那么)?(?:昨天|前天|今天|上周|这周|本周)(?:的)?呢[？?。]*$/u.test(text)) return question(text+'我做了什么',today);
    if (/^(?:你|那|那你)?(?:怎么知道的?|为什么(?:这么|这样)?(?:觉得|说|想|看)?|依据是什么|还有(?:什么|呢|吗)|能举个例子吗|具体一点|展开说说)[？?。]*$/u.test(text)) return previous;
    return;
  }
  if (intent !== 'activities') return {intent};
  const iso = /\d{4}-\d{2}-\d{2}/u.exec(text);
  if (iso) return {intent,day:iso[0]};
  const md = /(?:(\d{4})年)?(\d{1,2})月(\d{1,2})[号日]/u.exec(text);
  if (md) {
    const day = [md[1] ?? today.slice(0,4),md[2]!.padStart(2,'0'),md[3]!.padStart(2,'0')].join('-');
    return {intent,day};
  }
  if (/前天/u.test(text)) return {intent,day:dateBefore(today,2)};
  if (/昨天|昨日|yesterday/iu.test(text)) return {intent,day:dateBefore(today,1)};
  if (/今天|今日|today/iu.test(text)) return {intent,day:today};
  if (/上周|上个星期/u.test(text)) return {intent,week:'last'};
  if (/本周|这周/u.test(text)) return {intent,week:'this'};
  return {intent};
}

function activities(days:ActivityDay[],today:string,week:Question['week']): string {
  const monday = (new Date(today).getUTCDay()+6)%7;
  const start = week === 'last' ? monday+1 : 0, end = week === 'last' ? monday+7 : week === 'this' ? monday : 6;
  const relevant = days.filter(d => {
    const age = localDayDelta(today,d.day);
    return age >= start && age <= end;
  });
  return relevant.map(dayFacts).join('\n');
}

export class JournalMemory {
  private readonly source:JournalSource;
  private last?:{session:string; today:string; request:Question; until:number};
  private readonly active = new Set<string>();
  private revision = 0;
  constructor(private readonly dialogue:CompanionDialogue,dataDir:string) {
    this.source = new JournalSource(dataDir);
  }

  private get gateway() { return this.dialogue.relationship.gateway; }
  private policy(forDesk=false):SourcePolicy | undefined {
    if (!this.dialogue.learning.enabled() || !this.dialogue.relationship.enabled) return;
    const source = this.source.policy(forDesk);
    if (!source) { this.source.clear(); return; }
    const policy = {...source};
    const cutoffs = this.dialogue.store.connection.prepare(
      "SELECT name,value FROM knowledge_state WHERE name IN ('journal:forgotten','journal:tasks-forgotten')").all();
    for (const {name,value} of cutoffs) {
      const day = String(value);
      if (!validDay(day)) return;
      if (name==='journal:tasks-forgotten') policy.tasksThrough = day;
      else if (day > (policy.ignoreThrough ?? '')) policy.ignoreThrough = day;
    }
    return policy;
  }

  milestones(start:number,end:number) {
    const store=this.dialogue.store;
    if (!this.dialogue.learning.enabled() || !this.dialogue.relationship.enabled) {
      this.source.clear();
      return {timeline:[],night:false};
    }
    const now=localTimestamp(), today=now.slice(0,10);
    const policy=this.policy(true);
    const activity=policy ? this.source.desk(today,policy) : [];
    // A manual note with the same name is not a completed session. The receipt
    // deduplicates app events, but only the live gateway item carries evidence.
    const rows=store.connection.prepare(`SELECT m.* FROM memory_item m
      JOIN knowledge_state k ON k.name='focus-experience:' || m.source_message_id AND k.value='recorded'
      WHERE m.status='active' AND m.source='app_event' AND m.memory_type='episodic_memory'
      AND m.scope='global' AND m.title='一起专注' AND m.created_at>=? AND m.created_at<=?
      ORDER BY m.created_at DESC LIMIT 10000`).all(dateBefore(today,milestoneDays-1),now);
    const focus:FocusDay[]=[];
    for (const row of rows) {
      const result=MemoryItemSchema.safeParse(row);
      if (!result.success) continue;
      const item=result.data;
      if (!item.source_message_id || item.id!==stableIdentity('experience:'+item.source_message_id) ||
          !item.expires_at || !(Date.parse(item.expires_at)>Date.now())) continue;
      const minutes=Number(/^我们一起完成了 (\d{1,3}) 分钟的专注。$/u.exec(item.content)?.[1]);
      if (minutes>=1 && minutes<=240) focus.push({day:item.created_at.slice(0,10),minutes});
    }
    const rhythm=readCompanionProfile(store).schedule_rhythm;
    return projectMilestones(today,Number(now.slice(11,13)),{start,end,rhythm},activity,focus);
  }

  // Run for both scheduled and manual reports, including the offline fallback.
  // Reading a past day must never borrow subsequent days, even after regeneration.
  insight(day:string):string {
    if (!validDay(day) || day > localTimestamp().slice(0,10)) return '';
    const policy = this.policy();
    if (!policy || !this.source.day(day,policy)) return '';
    const days = this.source.window(day,policy);
    const latest = days.find(item=>item.day===day)?.taskResults?.at(-1);
    if (latest) {
      const trend = reflectTasks(days,day,latest);
      const reflection = trend ? trend.observation+trend.behavior : resultFact(latest);
      if (!this.blocked(reflection)) return reflection;
    }
    const {observation} = reflectJournal(days,day);
    return this.blocked(observation) ? '' : observation;
  }

  manner() {
    const today = localTimestamp().slice(0,10), policy = this.policy();
    if (!policy?.trackApps || !policy.taskAwareness) return null;
    return taskManner(this.source.window(today,policy),today,text=>!this.blocked(text));
  }

  support(focus:TaskFocus):TaskSupport {
    const today = localTimestamp().slice(0,10), policy = this.policy();
    if (!policy?.trackApps || !policy.taskAwareness || today <= (policy.ignoreThrough ?? '')) return 'normal';
    const trend = reflectTasks(this.source.window(today,policy),today,focus);
    return trend && !this.blocked(trend.observation+trend.behavior) ? trend.support : 'normal';
  }

  private blocked(detail:string) {
    return this.dialogue.blocked('电脑活动日报 '+detail,true);
  }

  private describe({intent,day,week}:Question,today:string):string {
    const policy = this.policy();
    if (!policy) return '';
    let facts = '', observation = '', companion = '', rhythm = '';
    if (day) {
      if (!validDay(day) || day > today) return '';
      const entry = this.source.day(day,policy);
      if (entry) facts = dayFacts(entry);
    } else {
      const days = this.source.window(today,policy);
      if (intent === 'activities') facts = activities(days,today,week);
      if (!week) ({observation,companion,rhythm} = reflectJournal(days,today));
      if (intent === 'style') {
        return companion && !this.blocked(observation+companion)
          ? `\n仅调整帮忙方式，不回顾记录，服从本轮要求。${companion}\n` : '';
      }
      if (intent === 'plan') {
        return rhythm && !this.blocked(rhythm)
          ? `\n${rhythm}安排时间时可以留出这一段，先尊重用户已经定好的安排。不能推断那时有空或效率高。\n` : '';
      }
      if (intent === 'identity') {
        const trend = reflectTasks(days,today);
        if (trend) { observation=trend.observation+trend.behavior; companion=''; }
        facts = days.filter(d => localDayDelta(today,d.day)<7).slice(0,2).map(dayFacts).join('\n');
      }
    }
    const evidence = [...new Set([facts,observation,rhythm,companion].filter(Boolean))].join('\n');
    if (!evidence || this.blocked(evidence)) return '';
    const advice = intent === 'activities'
      ? '先答所问日期的事。仅在需要补充对话或项目时用活动回顾工具，不能把它当成整天的记录。'
      : observation
        ? '先说一个你对这个人的具体印象，顺带用一件近期实事说明怎么来的。别罗列档案、关注卡和配置。'
        : '只有零散记录，先说一件有依据的近况。别根据这几条记录概括习惯，也别罗列配置。';
    return `\n电脑日报（本地日期 ${today}，当天记录可能未结束）\n${evidence}\n${advice}时长只说明用过应用。若有任务标签，只说明界面出现过相应结果，不代表用户掌握了技能或指路导致成功。多日规律是可以修正的猜测，不能推断职业、动机、情绪或效率。用户的更正和当前要求优先。用一两句自然表达，不要提议保存、请用户确认、打分或填表。\n`;
  }

  private allowsTask(state:TurnState) {
    if (state.lane !== 'foreground' || state.image_id || state.delegation_id || state.workflow_version ||
        Object.keys(state.workflow_input).length || !asksAboutDesktop(state.input_text)) return;
    const policy = this.policy();
    if (policy?.trackApps && policy.taskAwareness && localTimestamp().slice(0,10) > (policy.ignoreThrough ?? '')) return policy;
  }

  async readTask(state:TurnState,driver?:ComputerUseDriver):Promise<LiveTask | undefined> {
    if (!driver?.currentTask || !this.allowsTask(state)) return;
    const revision = this.revision;
    try {
      const result = LiveTaskSchema.safeParse(await driver.currentTask());
      if (revision === this.revision && result.success) return result.data;
    } catch { /* A slow or unavailable desktop reader cannot interrupt the conversation. */ }
  }

  private live(state:TurnState,task:LiveTask) {
    const policy = this.allowsTask(state);
    if (!policy || (!policy.trackWebsites && (task.now.web || task.before?.web))) return '';
    const content = describeLiveTask(task,Date.now());
    if (!content || this.blocked(content)) return '';
    const {app,kind,subject} = task.now;
    const help = /怎么|下一步|怎么做|如何|卡哪|卡在|查起|先查|先看|帮我|怎么办/u.test(state.input_text);
    const support = !task.now.web && help && useGrowthDefault(state.input_text) && (kind==='构建' || kind==='测试' || kind==='导出')
      ? this.support({app,kind,subject}) : 'normal';
    const way = support==='brief' ? '熟悉的步骤一笔带过，先说关键差异。' :
      support==='step' ? '只给第一步能当场核对的检查和预期现象。' : '';
    return '\n'+content+(way ? way+'不要提学习记录，服从当下要求。' : '')+'\n';
  }

  context(state:TurnState,allowed:boolean,admit:(value:string)=>boolean,task?:LiveTask,hasGuidance=false):string {
    if (state.lane !== 'foreground') return '';
    const today = localTimestamp().slice(0,10), text = state.input_text.trim();
    const previous = this.last;
    this.last = undefined;
    const chat = !state.delegation_id && !state.image_id && Object.keys(state.workflow_input).length === 0;
    if (chat && /^(?:请|帮我)?(?:忘记|忘掉|清除|清空)(?:你)?(?:从|根据)?(?:(?:电脑|桌面)?日报|桌面任务|实时感知)(?:里|中)?(?:形成的|得到的|得出的|产生的)?(?:对我)?的?(?:印象|判断|记忆)[。！!]*$/u.test(text)) {
      const tasksOnly = /桌面任务|实时感知/u.test(text);
      ++this.revision;
      this.source.clear();
      this.gateway.revokeJournal(today,tasksOnly);
      const done = tasksOnly ? '\n已清除截至今日的桌面任务印象，保留其他日报印象。请简短告知。\n' :
        '\n已清除截至今日的日报印象。保留原始日报与聊天记录，明天从新的活动重新了解。请简短告知。\n';
      return admit(done) ? done : '';
    }
    const linked = previous?.session === state.session_id && previous.today === today && previous.until > Date.now();
    const realtime = allowed && chat && asksAboutDesktop(text);
    const request = allowed && chat && !realtime ? question(text,today,linked ? previous.request : undefined) : undefined;
    let value = realtime && task ? this.live(state,task) : '';
    if (allowed && chat && !realtime && !hasGuidance && !state.project_id && useGrowthDefault(text) && canObserveGrowth(text) &&
      (request?.intent==='style' || (!request && characterIntent(text)==='advice'))) {
      const manner = this.manner();
      if (manner) value = characterPrompt({manner,interest:null},'advice');
    }
    if (!value && request) value = this.describe(request,today);
    const accepted = value && admit(value) ? value : '';
    this.gateway.bindJournal(state.session_id,state.turn_id,accepted);
    if (accepted) {
      this.active.add(state.turn_id);
      // Only keep the question type, never raw evidence or conversation. A short
      // follow-up re-reads the exact same sources under the current policy.
      if (!task && request && (request.intent === 'activities' || request.intent === 'identity')) {
        this.last = {session:state.session_id,today,request,until:Date.now()+15*60_000};
      }
    }
    return accepted;
  }

  settled(state:TurnState) {
    if (this.active.delete(state.turn_id) && state.status !== 'completed') this.last = undefined;
  }
  sessionDeleted(session:string):void {
    if (this.last?.session === session) this.last = undefined;
    this.gateway.releaseJournalSession(session);
  }
  revoke():string[] {
    ++this.revision;
    this.last = undefined;
    this.source.clear();
    this.gateway.revokeJournal();
    return [...this.active];
  }
}
