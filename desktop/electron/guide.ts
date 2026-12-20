import { setTimeout as delay } from 'node:timers/promises';
import type { GuideRequest, GuideResult } from '@lobuddy/contracts' with { 'resolution-mode':'import' };
import type { TaskFocus, TaskSupport } from '../../shared/desktop-protocol';
import { readFrontApplication, type FrontApplication as Front } from './front-application';
import { AxReader } from './ax-reader';
import { isAppBlocked, type AxWindow, type ObservedUiElement, type WindowBounds } from './computer-use';
import { isBrowser,validWindow } from './task-observer';

const roles = new Set(['AXButton','AXLink','AXCheckBox','AXSwitch','AXRadioButton','AXPopUpButton','AXMenuButton','AXTab',
  'AXMenuItem','AXTextField','AXComboBox','AXOutlineRow','AXRow','AXSlider','AXIncrementor']);
const aliases = [
  ['设置','偏好设置','settings','preferences'],['导出','export'],['分享','共享','share'],['保存','save'],
  ['打开','open'],['新建','new'],['搜索','查找','search','find'],['刷新','reload','refresh'],
  ['重新运行','rerun','重新执行'],['运行测试','run tests'],['运行','run'],['构建','build'],
  ['透明度','不透明度','opacity','alpha','transparency'],['亮度','brightness'],['音量','volume'],
  ['缩放比例','zoom'],['字号','font size'],
  ['下载','download'],['取消','cancel'],['返回','back'],['下一步','next'],['更多','more'],
  ['复制','copy'],['编辑','edit'],['完成','done'],['播放','play'],['暂停','pause'],
];
const normalized = (label:string) => label.normalize('NFKC').trim().toLowerCase()
  .replace(/\s*[⌘⌥⇧⌃].*$/u,'').replace(/[.…: ]+$/u,'').trim();

export type Mark = {bounds:WindowBounds;role:string;label:string};
export type GuideVisual = {target?:WindowBounds;pet:string|null;support?:TaskSupport};
export function resolveMark(view:AxWindow,target:string):Mark | 'missing'|'ambiguous' {
  const box = view.windowBounds;
  if (!box) return 'missing';
  const name = normalized(target);
  if (!name) return 'missing';
  const names = aliases.find(set => set.includes(name)) ?? [name];
  const candidates = view.elements.filter(el => roles.has(el.role) && !el.secure && el.title &&
    names.includes(normalized(el.title)) && visible(el,box));
  const exact = candidates.filter(el => normalized(el.title) === name);
  const matches = exact.length ? exact : candidates;
  if (!matches.length) return 'missing';
  if (matches.length !== 1) return 'ambiguous';
  const el = matches[0]!;
  return {bounds:{x:el.x,y:el.y,width:el.w,height:el.h},label:normalized(el.title),role:el.role};
}

function visible(el:ObservedUiElement,box:WindowBounds) {
  return Number.isFinite(el.x+el.y+el.w+el.h) && el.w >= 5 && el.h >= 5 && el.w <= 560 && el.h <= 180 &&
    el.x >= box.x-1 && el.y >= box.y-1 && el.x+el.w <= box.x+box.width+1 && el.y+el.h <= box.y+box.height+1;
}

type Scene = {app:Front;window:AxWindow;url?:string};
type Owner = {id:string;stop:AbortController;expires:number;timer?:ReturnType<typeof setInterval>};

type Options = {
  allowed:()=>boolean;
  esc:()=>boolean;
  blockedApps:()=>readonly string[];
  tab:(name:string)=>Promise<{url:string;host?:string}|undefined>;
  pet:()=>Promise<string|null>;
  prepare:(visual:GuideVisual)=>Promise<()=>boolean>;
  hide:()=>void;
  learn?:()=>boolean;
  support?:(focus:TaskFocus,turn:string)=>Promise<TaskSupport>;
  onPoint?:(pid:number,title:string,focus:TaskFocus)=>void;
  front?:(expectedPid?:number)=>Promise<Front>;
  inspect?:(pid:number)=>Promise<AxWindow|undefined>;
};

function sameMark(first:Scene,mark:Mark,check:Scene,target:string) {
  const other = resolveMark(check.window,target);
  return first.app.pid === check.app.pid && first.app.name === check.app.name && first.url === check.url &&
    first.window.windowTitle === check.window.windowTitle && typeof other !== 'string' &&
    other.label === mark.label && other.role === mark.role &&
    other.bounds.x === mark.bounds.x && other.bounds.y === mark.bounds.y &&
    other.bounds.width === mark.bounds.width && other.bounds.height === mark.bounds.height;
}

// This owner only has read, prepare and hide capabilities. It never receives a
// mouse, keyboard, clipboard, app activation or AX action interface.
export class Guide {
  private owner?:Owner;
  private readonly reader = new AxReader();
  private readonly front;
  constructor(private readonly options:Options) { this.front = options.front ?? readFrontApplication; }

  stop(id?:string) {
    const owner = this.owner;
    if (!owner || (id && id !== owner.id)) return;
    this.owner = undefined;
    clearInterval(owner.timer);
    owner.stop.abort();
    this.reader.close();
    this.options.hide();
  }

  private active(owner:Owner) {
    return this.owner === owner && !owner.stop.signal.aborted && this.options.allowed() && !this.options.esc();
  }

  async run(request:GuideRequest):Promise<GuideResult> {
    if (!this.options.allowed()) return 'unavailable';
    this.stop();
    const owner:Owner = {id:request.id,stop:new AbortController(),expires:Date.now()+45_000};
    this.owner = owner;
    owner.timer = setInterval(()=>{
      if (!this.active(owner) || Date.now() >= owner.expires) this.stop(owner.id);
    },45);
    owner.timer.unref();
    const stopped = new Promise<'stopped'>(resolve => owner.stop.signal.addEventListener('abort',()=>resolve('stopped'),{once:true}));
    try {
      const result = await Promise.race([this.route(owner,request.targets),stopped]);
      if (result !== 'shown') this.stop(owner.id);
      return result;
    } catch {
      this.stop(owner.id);
      return 'stopped';
    }
  }

  private async scene(owner:Owner,previous?:Front):Promise<Scene|GuideResult|'self'> {
    const app = await this.front();
    if (!this.active(owner)) return 'stopped';
    if (previous && (app.pid !== previous.pid || app.name !== previous.name)) return 'changed';
    if (app.pid === process.pid) return 'self';
    if (!app.name || app.pid <= 0 || isAppBlocked(app.name,this.options.blockedApps()) ||
        isAppBlocked(app.bundleId ?? '',this.options.blockedApps())) return 'blocked';
    const web = Boolean(app.handlesWebUrls) || isBrowser(app.name);
    const tab = web ? await this.options.tab(app.name) : undefined;
    if (!this.active(owner)) return 'stopped';
    if (web && !tab) return 'blocked';
    if (this.options.blockedApps().length) {
      const { taskApplication } = await import('@lobuddy/domain');
      if (!this.active(owner)) return 'stopped';
      if (isAppBlocked(taskApplication(app.name,tab?.host) ?? '',this.options.blockedApps())) return 'blocked';
    }
    const view = await (this.options.inspect ? this.options.inspect(app.pid) : this.reader.read(app.pid));
    if (!this.active(owner)) return 'stopped';
    if (!view || !view.windowBounds) return 'missing';
    if (!validWindow(view)) return 'blocked';
    if (tab && (await this.options.tab(app.name))?.url !== tab.url) return 'changed';
    const check = await this.front(app.pid);
    if (!this.active(owner)) return 'stopped';
    if (app.pid !== check.pid || app.name !== check.name) return 'changed';
    return {app,window:view,url:tab?.url};
  }

  private async preference(owner:Owner,scene:Scene,mark:Mark):Promise<{focus?:TaskFocus;support:TaskSupport}> {
    const fallback = {support:'normal' as const};
    if (scene.url || !scene.window.windowTitle || !this.options.learn?.() || !this.options.support) return fallback;
    const kind = ['运行测试','run tests','test','测试','重新运行测试'].includes(mark.label) ? '测试' :
      ['导出','export'].includes(mark.label) ? '导出' : ['构建','build','编译'].includes(mark.label) ? '构建' : undefined;
    if (!kind) return fallback;
    const {taskApplication,inferTask} = await import('@lobuddy/domain');
    const app = taskApplication(scene.app.name);
    if (!app || !this.active(owner) || !this.options.learn()) return fallback;
    const {subject} = inferTask(app,false,scene.window.windowTitle,[]);
    const focus:TaskFocus = {app,kind,...(subject ? {subject} : {})};
    const support = await this.options.support(focus,owner.id).catch(()=>'normal' as const);
    return this.options.learn() ? {focus,support} : fallback;
  }

  private async route(owner:Owner,targets:string[]):Promise<GuideResult> {
    const pet = await this.options.pet();
    if (!this.active(owner)) return 'stopped';
    let scene = await this.scene(owner);
    if (scene === 'self') {
      const reveal = await this.options.prepare({pet});
      if (!this.active(owner) || !reveal()) return 'stopped';
      const until = Date.now()+12_000;
      while (scene === 'self' && Date.now() < until) {
        await delay(220,undefined,{signal:owner.stop.signal});
        scene = await this.scene(owner);
      }
      if (!this.active(owner)) return 'stopped';
      this.options.hide();
      if (scene === 'self') return 'timeout';
    }
    if (typeof scene === 'string') return scene;
    for (let index=0;index<targets.length;index++) {
      const target = targets[index]!;
      const mark = resolveMark(scene.window,target);
      if (typeof mark === 'string') return mark;
      const {focus,support} = await this.preference(owner,scene,mark);
      if (!this.active(owner)) return 'stopped';
      const reveal = await this.options.prepare({target:mark.bounds,pet,support});
      if (!this.active(owner)) return 'stopped';
      // Loading a transparent window is asynchronous. Re-resolve the semantic
      // target after load, just before it can actually become visible.
      const check = await this.scene(owner,scene.app);
      if (typeof check === 'string' || !sameMark(scene,mark,check,target)) return 'changed';
      if (!this.active(owner) || !reveal()) return 'stopped';
      if (focus && this.options.learn?.()) this.options.onPoint?.(scene.app.pid,scene.window.windowTitle!,focus);
      if (index === targets.length-1) {
        owner.expires = Date.now()+(support==='brief' ? 4500 : support==='step' ? 14_000 : 9000);
        void this.watch(owner,check,mark,target).finally(()=>this.stop(owner.id)).catch(()=>undefined);
        return 'shown';
      }
      // Progress requires a real UI transition. Elapsed time alone never
      // advances the instructions or counts as user success.
      scene = await this.watch(owner,check,mark,target,targets[index+1]);
      if (typeof scene === 'string') return scene;
    }
    return 'missing';
  }

  private async watch(owner:Owner,original:Scene,mark:Mark,target:string,next?:string):Promise<Scene|GuideResult> {
    const until = next ? Date.now()+11_000 : owner.expires;
    let hidden=false;
    const alreadyVisible = next && typeof resolveMark(original.window,next) !== 'string';
    while (this.active(owner) && Date.now() < until) {
      await delay(380,undefined,{signal:owner.stop.signal});
      const scene = await this.scene(owner,original.app);
      if (typeof scene === 'string') return scene === 'self' ? 'changed' : scene;
      if (!this.active(owner)) return 'stopped';
      if (scene.url !== original.url || original.window.windowTitle !== scene.window.windowTitle) return 'changed';
      const unchanged = sameMark(original,mark,scene,target);
      if (!unchanged && resolveMark(scene.window,target) !== 'missing') return 'changed';
      if (!unchanged && !hidden) { this.options.hide(); hidden=true; }
      if (!next && !unchanged) return 'changed';
      if (next && (!unchanged || !alreadyVisible)) {
        const candidate = resolveMark(scene.window,next);
        if (candidate === 'ambiguous') return candidate;
        if (candidate !== 'missing') { this.options.hide(); return scene; }
      }
    }
    return 'timeout';
  }
}
