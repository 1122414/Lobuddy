import type { TaskFocus,TaskResult,TaskSignal } from '../../shared/desktop-protocol';
import { localDayKey } from './typing-tracker';

type Sample = {signal:TaskSignal;scope:string;at:number};
type Attempt = {key:string;started:number;last:number;ready:boolean;guided:boolean;terminal?:TaskResult['last'];since?:number};
export type RecentResult = {focus:TaskFocus;result:TaskResult['last'];at:number};

export function operation(signal:TaskSignal):TaskFocus | undefined {
  const {app,kind,subject} = signal;
  if (kind !== '测试' && kind !== '构建' && kind !== '导出') return;
  return {app,kind,...(subject ? {subject} : {})};
}

const keyOf = (scope:string,focus:TaskFocus) => [scope,focus.app,focus.kind,focus.subject].join('/');

// Both the running state and terminal state must persist across independent
// probes. An idle gap, a different task or a new day breaks the sequence.
export class TaskOutcomes {
  private run?:Attempt;
  private guide?:{key:string;at:number};
  private recent?:{key:string;value:RecentResult;last:number};
  private assistedUntil = 0;

  reset() {
    this.run = this.guide = this.recent = undefined;
  }

  automated(at:number) {
    this.reset();
    this.assistedUntil = at+60_000;
  }

  pointed(scope:string,focus:TaskFocus,at:number) {
    if (!scope) return;
    const key = keyOf(scope,focus);
    this.guide={key,at};
    if (this.run?.key === key && !this.run.terminal) this.run.guided = true;
  }

  latest(now:number) {
    const recent = this.recent;
    if (recent && now>=recent.last && now-recent.last<=6000 && now-recent.value.at<90_000 &&
        localDayKey(now)===localDayKey(recent.value.at)) return recent.value;
  }

  observe({signal,scope,at}:Sample):TaskResult|undefined {
    const focus = operation(signal);
    if (!scope || !focus || signal.web || signal.source!=='ax' || signal.phase==='visible' || at<this.assistedUntil) {
      this.run = this.recent = undefined;
      return;
    }
    const key = keyOf(scope,focus), day = localDayKey(at);
    const continuous = (last:number) => at>=last && at-last<=8000 && localDayKey(last)===day;
    if (this.recent?.key===key && this.recent.value.result===signal.phase && continuous(this.recent.last)) {
      this.recent.last=at;
    } else this.recent=undefined;
    if (this.run && (key!==this.run.key || !continuous(this.run.last) || at-this.run.started>30*60_000)) this.run=undefined;
    if (signal.phase==='running') {
      if (!this.run || this.run.terminal) {
        const mark = this.guide;
        const guided = Boolean(mark && mark.key===key && localDayKey(mark.at)===day && at>=mark.at && at-mark.at<=120_000);
        this.run = {key,started:at,last:at,ready:false,guided};
      } else {
        this.run.last=at;
        if (at-this.run.started >= 1200) this.run.ready=true;
      }
      return;
    }
    const run = this.run;
    if (!run?.ready || (run.terminal && run.terminal!==signal.phase)) { this.run=undefined; return; }
    run.last=at;
    if (!run.terminal) { run.terminal=signal.phase; run.since=at; return; }
    if (run.since===undefined || at-run.since < 1200) return;
    this.run = this.guide = undefined;
    this.recent={key,last:at,value:{focus,at,result:signal.phase}};
    return {...focus,last:signal.phase,hadFailure:signal.phase==='failed',guided:run.guided};
  }
}
