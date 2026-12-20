import { createHash } from 'node:crypto';
import type { LiveTask, TaskApp, TaskSignal } from '@lobuddy/contracts' with { 'resolution-mode': 'import' };
import { isAppBlocked, isSecureElement, type AxWindow, type ComputerObservation } from './computer-use';
import type { TaskFocus,TaskResult } from '../../shared/desktop-protocol';
import { TaskOutcomes } from './task-outcomes';
import { readFrontApplication, type FrontApplication as Front } from './front-application';
import { AxReader } from './ax-reader';

const browser = /^(?:Safari(?:浏览器)?|Google Chrome|Arc|Microsoft Edge|Brave Browser|Chromium|Firefox|Dia)$/iu;
const confidential = /登录|身份验证|付款|支付|银行卡|银行|密码|钥匙串|无痕|隐私浏览|私密浏览|验证码|密钥|令牌|(?:^|\W)(?:login|sign[ -]?in|password|private browsing|incognito|checkout|wallet|billing|keychain|vault|secret|authentication|token|\.env)(?:$|\W)/iu;
const secret = /(?:\b(?:sk|ghp|gho|xox[baprs])-[\w-]{12,}|bearer\s+\S{10,}|\b\d{13,19}\b)/iu;
const isPrivate = (value:string) => confidential.test(value) || secret.test(value);

type Tab = {host:string;url:string;title:string};
export type TaskFrame = {
  signal:TaskSignal; scope:string; pid:number; at:number;
};
interface Options {
  allowed: () => boolean;
  onResult?:(value:TaskResult,at:number)=>void;
  blockedApps: () => readonly string[];
  tab: (name:string) => Promise<Tab | undefined>;
  front?: (expectedPid?:number) => Promise<Front>;
  inspect?: (pid:number) => Promise<AxWindow | undefined>;
  now?: () => number;
}

export function isBrowser(name:string) { return browser.test(name) || /(?:Chrome|Chromium|Browser|Safari|Firefox|Opera|Vivaldi|Brave|浏览器)/iu.test(name); }

export function validWindow(view:AxWindow) {
  const box = view.windowBounds;
  return box && Number.isFinite(box.x+box.y+box.width+box.height) && box.width>0 && box.height>0 &&
    !isPrivate(view.windowTitle ?? '') && !view.elements.some(el => isSecureElement(el) || isPrivate(el.title));
}

function visibleLabels(view:AxWindow) {
  const box = view.windowBounds!;
  return view.elements.filter(el => el.role === 'AXStaticText' &&
    el.cx >= box.x && el.cy >= box.y && el.cx < box.x+box.width && el.cy < box.y+box.height)
    .map(el => el.title).slice(0,70);
}

export class TaskObserver {
  private readonly reader = new AxReader();
  private readonly outcomes = new TaskOutcomes();
  private readonly front;
  private readonly now;
  private timer?: ReturnType<typeof setInterval>;
  private generation = 0;
  private running?: Promise<void>;
  private current?: TaskFrame;
  private previous?: TaskFrame;
  private readonly salt = crypto.randomUUID();

  constructor(private readonly options:Options) {
    this.front = options.front ?? readFrontApplication;
    this.now = options.now ?? Date.now;
  }

  start() {
    if (this.timer) return;
    this.timer = setInterval(() => { void this.sample(); },2500);
    this.timer.unref();
    void this.sample();
  }

  private clear() {
    this.outcomes.reset();
    this.current = this.previous = undefined;
  }

  reset() {
    ++this.generation;
    this.clear();
    this.reader.close();
  }

  close() {
    clearInterval(this.timer);
    this.timer = undefined;
    this.reset();
  }

  private fresh(frame:TaskFrame,limit:number) {
    const age = this.now()-frame.at;
    return age >= 0 && age <= limit && new Date(this.now()).toDateString() === new Date(frame.at).toDateString();
  }

  private scope(pid:number,app:TaskApp,title:string,url?:string) {
    if (!title.trim()) return '';
    return createHash('sha256').update(JSON.stringify([this.salt,pid,app,title,url])).digest('hex');
  }

  pointed(pid:number,title:string,focus:TaskFocus) {
    if (this.options.allowed()) this.outcomes.pointed(this.scope(pid,focus.app,title),focus,this.now());
  }

  recentResult() {
    if (this.options.allowed()) return this.outcomes.latest(this.now());
  }

  automated() {
    this.reset();
    this.outcomes.automated(this.now());
  }

  private accept(frame:TaskFrame,passive:boolean) {
    const prior = this.current;
    if (prior && !this.fresh(prior,45_000)) this.clear();
    else if (prior && frame.scope === prior.scope && prior.signal.source === 'ocr' && frame.signal.source !== 'ocr' &&
      frame.signal.phase === 'visible' && this.fresh(prior,8000)) return;
    else if (prior && (frame.scope !== prior.scope || JSON.stringify(frame.signal) !== JSON.stringify(prior.signal))) this.previous = prior;
    this.current = frame;
    const outcome = passive && this.outcomes.observe(frame);
    if (outcome) this.options.onResult?.(outcome,frame.at);
  }

  sample() {
    if (!this.options.allowed()) {
      if (this.current || this.running) this.reset();
      return Promise.resolve();
    }
    if (this.running) return this.running;
    const epoch = this.generation;
    this.running = this.collect(epoch).catch(() => { if (epoch === this.generation) this.clear(); })
      .finally(() => { this.running = undefined; });
    return this.running;
  }

  private async collect(epoch:number) {
    const active = () => epoch === this.generation && this.options.allowed();
    const reject = () => { if (epoch === this.generation) this.clear(); };
    const front = await this.front();
    if (!active() || !front.name || front.pid <= 0 || isAppBlocked(front.name,this.options.blockedApps()) ||
        isAppBlocked(front.bundleId ?? '',this.options.blockedApps())) return reject();
    // Opening quick chat should not replace the last external task with Lobuddy.
    if (front.pid === process.pid) {
      this.outcomes.reset();
      if (this.current && !this.fresh(this.current,45_000)) this.clear();
      return;
    }
    const {taskApplication,inferTask} = await import('@lobuddy/domain');
    if (!active()) return reject();
    const web = Boolean(front.handlesWebUrls) || isBrowser(front.name);
    const tab = web ? await this.options.tab(front.name) : undefined;
    const app = web && !tab ? undefined : taskApplication(front.name,tab?.host);
    if (!active() || !app || (tab && isPrivate(tab.title)) || isAppBlocked(app,this.options.blockedApps())) return reject();
    const view = await (this.options.inspect ? this.options.inspect(front.pid) : this.reader.read(front.pid));
    if (!active() || !view || !validWindow(view)) return reject();
    if (tab && (await this.options.tab(front.name))?.url !== tab.url) return reject();
    const check = await this.front(front.pid);
    if (!active() || check.pid !== front.pid || check.name !== front.name) return reject();
    this.record(app,view,front.pid,tab,inferTask);
  }

  private record(app:TaskApp,view:AxWindow,pid:number,tab:Tab|undefined,
    infer:typeof import('@lobuddy/domain',{with:{'resolution-mode':'import'}}).inferTask,ocr?:string[]) {
    const title = tab?.title || view.windowTitle || '';
    // A process-local fingerprint prevents matching two documents across a switch.
    const token = this.scope(pid,app,title,tab?.url);
    const signal = infer(app,Boolean(tab),title,visibleLabels(view),ocr);
    this.accept({signal,scope:token,pid,at:this.now()},ocr===undefined);
  }

  // Only re-use OCR already produced by a user-approved observation. The
  // sampling loop cannot request a screen capture, tool execution or a model.
  async observed(obs:ComputerObservation,pid:number) {
    if (!this.options.allowed() || !obs.ocrLines?.length || !validWindow(obs) ||
      isAppBlocked(obs.frontApp,this.options.blockedApps()) || isBrowser(obs.frontApp)) return;
    const epoch = this.generation;
    const {taskApplication,inferTask} = await import('@lobuddy/domain');
    const app = taskApplication(obs.frontApp);
    if (!app || isAppBlocked(app,this.options.blockedApps()) || pid <= 0 || pid === process.pid) return;
    const check = await this.front(pid);
    if (check.pid !== pid || check.name !== obs.frontApp || check.handlesWebUrls ||
        isAppBlocked(check.bundleId ?? '',this.options.blockedApps()) || !this.options.allowed() || epoch !== this.generation) return;
    const box = obs.windowBounds!;
    const lines = obs.ocrLines.filter(line => line.cx >= box.x && line.cy >= box.y &&
      line.cx < box.x+box.width && line.cy < box.y+box.height).slice(0,80).map(line => line.text.slice(0,120));
    if (lines.some(isPrivate)) return;
    this.record(app,obs,pid,undefined,inferTask,lines);
  }

  async snapshot():Promise<LiveTask | undefined> {
    if (!this.options.allowed()) { this.reset(); return; }
    await this.sample();
    const current = this.current;
    if (!this.options.allowed() || !current || !this.fresh(current,45_000)) return;
    const before = this.previous && this.fresh(this.previous,120_000) ? this.previous : undefined;
    return {now:current.signal,seenAt:current.at,sameWindow:Boolean(current.scope) && current.scope === before?.scope,
      ...(before ? {before:before.signal} : {})};
  }
}
