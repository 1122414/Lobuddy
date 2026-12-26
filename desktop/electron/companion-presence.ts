import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { DailyActivityCategory, PetCircadianPhase, PetPresenceConfig, PetPresenceHandoff, PetPresenceMood, PetPresenceOffer, PetPresenceOfferKind, PetPresenceState } from '../../shared/desktop-api';
import type { TaskFocus, TaskSupport } from '../../shared/desktop-protocol';
import type { RecentResult } from './task-outcomes';
import { WorkRhythm, RhythmHistorySchema, dismissWork, snoozed, workKind, type WorkKind, type RhythmHistory } from './work-rhythm';
import { localDayKey } from './typing-tracker';

export function resolveCircadianPhase(hour: number): PetCircadianPhase {
  if (hour >= 5 && hour < 9) return 'morning';
  if (hour >= 9 && hour < 18) return 'day';
  if (hour >= 18 && hour < 23) return 'evening';
  return 'late_night';
}

interface MoodInput {
  circadian: PetCircadianPhase;
  category?: DailyActivityCategory;
  continuousMinutes: number;
  idleSeconds: number;
  isTyping: boolean;
}
export function resolvePresenceMood(input: MoodInput): PetPresenceMood {
  const { circadian, category, continuousMinutes, idleSeconds, isTyping } = input;
  if (idleSeconds >= 180 || (circadian === 'late_night' && !isTyping && idleSeconds >= 60)) return 'sleepy';
  if (circadian === 'late_night' && (isTyping || continuousMinutes >= 15)) return 'late_night_care';
  if (category === '影音娱乐') return 'chilling';
  if ((category === '编程开发' || category === '效率写作') && continuousMinutes >= 40) return 'deep_work';
  return category === '浏览调研' ? 'browsing' : 'calm';
}

interface PauseInput { isTyping: boolean; kpm: number; idleSeconds: number; focusing: boolean; dragging: boolean }
export function isNaturalPauseWindow({ isTyping, kpm, idleSeconds, focusing, dragging }: PauseInput): boolean {
  return !isTyping && kpm < 25 && !focusing && !dragging && idleSeconds >= 2 && idleSeconds < 90;
}

const sensitiveApp = /1password|onepassword|keychain|bitwarden|keepass|lastpass|dashlane|enpass|proton.?pass|钥匙串|密码|password|银行|bank|terminal|iterm|warp|ghostty|alacritty|wezterm|kitty|终端|系[统統](?:设[置定]|設[置定]|偏好)|system[ ._-]?(?:settings|preferences)|securityagent|authengine|roboform/i;
export function isSensitiveClipboardText(text: string): boolean {
  return /LBY1\.[A-Za-z0-9_-]{51}|LBV1\.|sk-|gh[pousr]_|github_pat_|xox[a-z]-|Bearer\s+|-----BEGIN [^-\n]*PRIVATE KEY-----|(?:AKIA|ASIA)[A-Z0-9]{16}|\b(?:eyJ[A-Za-z0-9_-]*|[A-Za-z0-9_-]{12,})\.[A-Za-z0-9_-]{2,}\.[A-Za-z0-9_-]{2,}|(?<!\d)(?:\d[ -]?){15,18}\d(?!\d)|(?:pass(?:word|wd|phrase)|pwd|secret|token|api[_ -]?key|密码|密钥|口令)["']?\s*[:=：]\s*\S/i.test(text);
}
export function classifyClipboardCandidate({ text, hasImage, frontApp }: { text?: string; hasImage?: boolean; frontApp?: string }): 'image' | 'text' | null {
  if (sensitiveApp.test(frontApp ?? '') || (text && isSensitiveClipboardText(text))) return null;
  if (hasImage) return 'image';
  if (!text || text.length > 12_000 || [...text].length > 6000) return null;
  const value = text.trim();
  if ([...value].length < 120 || /^(?:[a-z][a-z\d+.-]*:\/\/|www\.)\S+$/i.test(value)) return null;
  return 'text';
}

export interface ClipboardObservation { revision: number; bundleId: string; frontApp: string; handlesWebUrls?: boolean }
export interface ClipboardSample { text?: string; png?: Buffer }
interface Signals extends PauseInput {
  recent?:RecentResult;
  currentApp?: string;
  rhythmAllowed?:boolean;
  careLimit?:number;
  careInterval?:number;
  protectedScreen?:boolean;
  category?: DailyActivityCategory;
  continuousMinutes: number;
  visible: boolean;
}
interface Options {
  dataDir: string;
  signals(): Signals;
  taskSupport?(focus:TaskFocus):Promise<TaskSupport>;
  observeClipboard(): ClipboardObservation | null;
  browserAllowed(appName: string): Promise<boolean>;
  readClipboard(): Promise<ClipboardSample | null>;
  onState(state: PetPresenceState): void;
  now?: () => number;
  getLatestReportHeadline?: () => string | null;
}

const browsers = /^(?:com\.apple\.Safari|com\.google\.Chrome|company\.thebrowser\.Browser|com\.microsoft\.edgemac|com\.brave\.Browser|org\.chromium\.Chromium|org\.mozilla\.firefox)(?:$|[. -])/i;
const copy: Record<PetPresenceOfferKind, [string, string]> = {
  work_code: ['一起看代码？', '打开草稿'],
  work_writing: ['一起看这版？', '打开草稿'],
  morning_brief: ['早安！今天想先推进哪件事？可以从日报里挑一件。', '看日报'],
  long_focus_care: ['忙了一个小时了，要起身喝口水、看看远处吗？', '聊一会儿'],
  late_night_care: ['夜深了，要一起理一理手头的事，准备收工吗？', '聊一会儿'],
  clipboard_image: ['刚截了张图，要我帮你看看吗？', '带图聊聊'],
  clipboard_text: ['刚复制了一段内容，要帮你整理或翻译吗？', '带去聊聊'],
};
const CARE_INTERVAL = 45 * 60_000;
const CLIP_INTERVAL = 60_000;
const HANDOFF_TTL = 60_000;
interface History {
  rhythm?:RhythmHistory;
  lastMorningBriefDay: string;
  careAt: number; careCount: number;
  clipAt: number; clipCount: number;
}
function validPatch(value: unknown): value is Partial<PetPresenceConfig> {
  return !!value && typeof value === 'object' && !Array.isArray(value) &&
    Object.entries(value).every(([k, v]) => (k === 'proactiveCareEnabled' || k === 'clipboardAssistEnabled' || k === 'workRhythmEnabled') && typeof v === 'boolean');
}
export class CompanionPresenceService {
  private readonly now: () => number;
  private config: PetPresenceConfig = { proactiveCareEnabled: true, clipboardAssistEnabled: true,workRhythmEnabled:false };
  private readonly rhythm = new WorkRhythm();
  private rhythmState:PetPresenceState['rhythm'] = 'off';
  private hold = false;
  private workDraft?: {token:string;kind:WorkKind;expires:number;issue?:TaskFocus['kind']};
  private considered?:RecentResult;
  private taskOffer?:{id:string;recent:RecentResult};
  private history: History = { lastMorningBriefDay: '', careAt: 0, careCount: 0, clipAt: 0, clipCount: 0 };
  private state: PetPresenceState;
  private offer?: PetPresenceOffer;
  private previous: ClipboardObservation | null = null;
  private lastHash = '';
  private handoff?: { token: string; expires: number; payload: PetPresenceHandoff; revision: number; accepted: boolean; offered: boolean };
  private timer?: ReturnType<typeof setInterval>;
  private offerTimer?: ReturnType<typeof setTimeout>;
  private expiryTimer?: ReturnType<typeof setTimeout>;
  private busy = false;
  private generation = 0;

  constructor(private readonly options: Options) {
    this.now = options.now ?? Date.now;
    try {
      const record = JSON.parse(readFileSync(join(options.dataDir, 'presence-config.json'), 'utf8'));
      if (!validPatch(record.config) || typeof record.config.proactiveCareEnabled !== 'boolean' ||
        typeof record.config.clipboardAssistEnabled !== 'boolean') throw Error();
      this.config = {...this.config,...record.config};
      if (this.config.workRhythmEnabled) {
        const parsed = RhythmHistorySchema.safeParse(record.rhythm);
        if (this.config.proactiveCareEnabled && parsed.success) {
          this.history.rhythm = parsed.data;
          this.rhythmState = 'waiting';
        } else this.config.workRhythmEnabled = false;
      }
      if (typeof record.lastMorningBriefDay === 'string' && /^\d{4}-\d\d-\d\d$/.test(record.lastMorningBriefDay)) this.history.lastMorningBriefDay = record.lastMorningBriefDay;
      for (const key of ['careAt', 'careCount', 'clipAt', 'clipCount'] as const) {
        if (Number.isSafeInteger(record[key]) && record[key] >= 0) this.history[key] = record[key];
      }
    } catch (error) {
      // A damaged existing configuration cannot establish consent to inspect the clipboard.
      if ((error as NodeJS.ErrnoException)?.code !== 'ENOENT') this.config = { proactiveCareEnabled: false, clipboardAssistEnabled: false,workRhythmEnabled:false };
    }
    this.state = this.snapshot();
  }

  private save(config: PetPresenceConfig, history: History) {
    mkdirSync(this.options.dataDir, { recursive: true });
    const path = join(this.options.dataDir, 'presence-config.json');
    const tmp = path + '.' + randomUUID();
    writeFileSync(tmp, JSON.stringify({ config, ...history }), { flag: 'wx', mode: 0o600 });
    renameSync(tmp, path);
    this.history = history;
    this.config = config;
  }
  private snapshot(s = this.options.signals()): PetPresenceState {
    const now = new Date(this.now());
    const circadian = resolveCircadianPhase(now.getHours());
    const enabled = this.config.proactiveCareEnabled;
    const rhythm = !this.config.workRhythmEnabled ? 'off' : !s.rhythmAllowed ? 'unavailable' : this.rhythmState;
    return { config: { ...this.config }, circadian,rhythm,quietWork:this.hold, mood: !enabled ? 'calm' : rhythm === 'working' ? 'deep_work' : resolvePresenceMood({ ...s, circadian }),
      currentApp: enabled ? s.currentApp : undefined, currentCategory: enabled ? s.category : undefined,
      continuousMinutes: enabled ? s.continuousMinutes : 0, naturalPause: isNaturalPauseWindow(s),
      activeOffer: this.offer ?? null, updatedAt: now.toISOString() };
  }
  private publish() {
    const next = this.snapshot();
    if (JSON.stringify({ ...next, updatedAt: this.state.updatedAt }) === JSON.stringify(this.state)) return;
    this.state = next;
    this.options.onState(next);
  }
  status() { return this.state; }
  refreshState() { this.publish(); }
  get deferringConversation() { return this.config.workRhythmEnabled && (this.hold || this.workOffer()); }
  private workOffer() { return this.offer?.kind === 'work_code' || this.offer?.kind === 'work_writing'; }
  private resetWork() {
    this.rhythm.reset(); this.hold = false; this.workDraft = undefined;
    this.considered = this.taskOffer = undefined;
    if (this.workOffer()) this.offer = undefined;
    this.rhythmState = this.config.workRhythmEnabled ? 'waiting' : 'off';
  }
  interrupt() {
    this.generation++;
    this.resetWork();
    this.clearClipboard(); this.previous = null; this.offer = undefined;
    this.publish();
  }
  configure(patch: unknown) {
    if (!validPatch(patch)) throw Error('无效的陪伴设置');
    const config = { ...this.config, ...patch };
    if (!config.proactiveCareEnabled) {
      if (patch.workRhythmEnabled) throw Error('请先开启情境感知');
      config.workRhythmEnabled = false;
    }
    const history = {...this.history};
    if (config.workRhythmEnabled) history.rhythm ??= {samples:[],skips:0};
    else delete history.rhythm;
    this.save(config,history);
    this.resetWork();
    this.generation++;
    if (!this.config.clipboardAssistEnabled) { this.clearClipboard(); this.previous = null; this.lastHash = ''; }
    if (!this.config.proactiveCareEnabled && !this.offer?.handoffToken) this.offer = undefined;
    this.publish();
    return this.status();
  }
  start() {
    if (this.timer) return;
    this.timer = setInterval(() => { void this.pollOnce(); }, 1500);
    void this.pollOnce();
  }
  stop() {
    clearTimeout(this.offerTimer);
    clearInterval(this.timer);
    this.timer = undefined;
    this.resetWork();
    this.generation++;
    this.clearClipboard();
    this.offer = undefined;
    this.previous = null;
    this.lastHash = '';
    this.publish();
  }
  private clearClipboard() {
    clearTimeout(this.expiryTimer);
    this.handoff = undefined;
    if (this.offer?.handoffToken && !this.workOffer()) this.offer = undefined;
  }
  dismissOffer(id: string) {
    if (this.offer?.id !== id) return;
    if (this.workOffer() && this.history.rhythm) {
      this.save(this.config,{...this.history,rhythm:dismissWork(this.history.rhythm,this.now())});
      this.rhythmState = 'snoozed';
    } else if (this.offer.handoffToken) this.clearClipboard();
    this.offer = undefined;
    this.publish();
  }
  // The revision identifies the copied item. The foreground app only determines
  // whether it is safe to read or present that item at this instant.
  private async allowedRevision(revision: number, current = this.options.observeClipboard()) {
    // A tab probe is asynchronous. Check the new foreground if it changed during the probe.
    for (let attempt = 0; attempt < 2; attempt++) {
      if (!current || current.revision !== revision || sensitiveApp.test(current.frontApp) || sensitiveApp.test(current.bundleId)) return false;
      if (!current.handlesWebUrls && !browsers.test(current.bundleId)) return true;
      if (!await this.options.browserAllowed(current.frontApp)) return false;
      const latest = this.options.observeClipboard();
      if (latest?.revision === revision && latest.bundleId === current.bundleId) return true;
      current = latest;
    }
    return false;
  }

  async acceptHandoff(token: string) {
    const entry = this.handoff, offer = this.offer;
    if (this.workOffer() && offer?.handoffToken === token && this.history.rhythm) {
      const task = this.taskOffer?.id===offer.id ? this.taskOffer.recent : undefined;
      if (task && (this.options.signals().recent!==task ||
          await this.options.taskSupport?.(task.focus)!=='step' || this.offer!==offer)) return false;
      const s = this.options.signals();
      if (task && !this.matches(s,task)) return false;
      const kind = workKind(s.category);
      // A pointer click itself resets macOS idle time. Recheck all the other gates.
      if (!this.config.workRhythmEnabled || !s.rhythmAllowed || !s.visible || s.protectedScreen || s.focusing ||
        s.dragging || s.isTyping || s.kpm>=25 || s.idleSeconds>=90 || !kind || offer.kind !== 'work_'+kind ||
        !s.currentApp || sensitiveApp.test(s.currentApp) ||
        this.now() >= Date.parse(offer.createdAt)+offer.ttlMs) return false;
      const rhythm = {...this.history.rhythm,skips:0};
      delete rhythm.dismissed;
      this.save(this.config,{...this.history,rhythm});
      this.workDraft = {token,kind,expires:this.now()+HANDOFF_TTL,issue:task?.focus.kind};
      this.offer = undefined;
      this.publish();
      return true;
    }
    if (!entry || offer?.handoffToken !== token || entry.accepted || !await this.allowedRevision(entry.revision)) return false;
    const signals = this.options.signals();
    if (entry !== this.handoff || entry.accepted || offer !== this.offer || !signals.visible || signals.focusing || signals.dragging || signals.isTyping ||
        this.now() >= Math.min(entry.expires, Date.parse(offer.createdAt) + offer.ttlMs)) return false;
    entry.accepted = true;
    this.offer = undefined;
    this.publish();
    return true;
  }
  hasAcceptedHandoff(token: string) {
    return this.workDraft?.token === token && this.now()<this.workDraft.expires || this.handoff?.token === token && this.handoff.accepted;
  }
  consumeHandoff(token: string): PetPresenceHandoff | null {
    if (this.workDraft?.token === token) {
      const {kind,expires,issue} = this.workDraft;
      this.workDraft = undefined;
      const s = this.options.signals();
      if (this.now()>=expires || !this.config.workRhythmEnabled || !s.rhythmAllowed || s.protectedScreen) return null;
      if (issue) return {kind:'work',text:`刚才的${issue}报错，我先查哪一步？`};
      return {kind:'work',text:kind === 'code' ? '帮我看看下面的代码，先找一个能验证的改进点。' : '帮我看看下面这段文字，先挑一处最值得改的地方。'};
    }
    const entry = this.handoff;
    if (!entry || token !== entry.token) return null;
    if (this.now() >= entry.expires) {
      this.clearClipboard();
      this.publish();
      return null;
    }
    this.clearClipboard();
    this.publish();
    return entry.payload;
  }
  private async sampleClipboard(generation: number) {
    if (!this.config.clipboardAssistEnabled || this.handoff?.accepted) return;
    const s = this.options.signals();
    if (s.protectedScreen || !s.visible || s.focusing || s.dragging || s.idleSeconds >= 90) {
      this.previous = null;
      this.clearClipboard();
      return;
    }
    const source = this.options.observeClipboard();
    const previous = this.previous;
    this.previous = source;
    if (!source || !previous) {
      this.clearClipboard();
      return;
    }
    const changed = source.revision !== previous.revision;
    if (changed) this.clearClipboard();
    if (!changed && !this.handoff) return;
    if (!await this.allowedRevision(source.revision, source)) {
      if (generation === this.generation && !this.handoff?.accepted) this.clearClipboard();
      return;
    }
    if (!changed || generation !== this.generation) return;
    const sample = await this.options.readClipboard();
    if (!sample || !await this.allowedRevision(source.revision) || generation !== this.generation) return;
    const kind = classifyClipboardCandidate({ text: sample.text, hasImage: !!sample.png, frontApp: source.frontApp });
    if (!kind) return;
    const hash = createHash('sha256').update(kind).update(kind === 'image' ? sample.png! : sample.text!).digest('hex');
    if (hash === this.lastHash) return;
    this.lastHash = hash;
    this.handoff = { revision: source.revision, token: randomUUID(), expires: this.now() + HANDOFF_TTL, offered: false, accepted: false,
      payload: kind === 'image' ? { kind, base64Data: sample.png!.toString('base64') } : { kind, text: sample.text! } };
    this.expiryTimer = setTimeout(() => { this.clearClipboard(); this.publish(); }, HANDOFF_TTL);
    this.expiryTimer.unref();
  }

  private morningText() {
    try {
      const raw = this.options.getLatestReportHeadline?.();
      if (raw) {
        const clean = raw.replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ').trim();
        if (clean && !isSensitiveClipboardText(clean)) {
          return `早安！上次日报记下了「${[...clean].slice(0, 28).join('').trimEnd()}」，今天想先推进哪件事？`;
        }
      }
    } catch { /* A missing or unreadable report must not suppress the daily greeting. */ }
    return copy.morning_brief[0];
  }

  private matches(s:Signals,task:RecentResult) {
    if (s.recent!==task || !s.rhythmAllowed || !s.currentApp || sensitiveApp.test(s.currentApp) || !workKind(s.category)) return false;
    const { taskApplication } = require('@lobuddy/domain') as typeof import('@lobuddy/domain',{with:{'resolution-mode':'import'}});
    return taskApplication(s.currentApp)===task.focus.app;
  }

  private watchWork(s:Signals, now:number):WorkKind | undefined {
    const history = this.history.rhythm;
    if (!this.config.workRhythmEnabled || !history) return;
    if (!s.rhythmAllowed || s.protectedScreen || !s.visible || s.focusing || s.dragging ||
      !s.currentApp || sensitiveApp.test(s.currentApp)) {
      this.resetWork();
      return;
    }
    const kind = workKind(s.category);
    if (this.workOffer() && (this.offer?.kind !== 'work_'+kind ||
      (this.taskOffer && this.taskOffer.id===this.offer?.id && !this.matches(s,this.taskOffer.recent)))) this.offer = undefined;
    const result = this.rhythm.observe(now,{kind,idleSeconds:s.idleSeconds,isTyping:s.isTyping,kpm:s.kpm},history);
    this.hold = result.hold;
    this.rhythmState = result.state;
    if (result.save) this.save(this.config,{...this.history,rhythm:result.save});
    return result.offeredKind;
  }

  async pollOnce() {
    if (this.busy) return;
    this.busy = true;
    const generation = this.generation;
    try {
      await this.sampleClipboard(generation);
      if (generation !== this.generation) return;
      const now = this.now(), date = new Date(now), day = localDayKey(now);
      if (this.handoff && now >= this.handoff.expires) this.clearClipboard();
      if (this.offer && now >= Date.parse(this.offer.createdAt) + this.offer.ttlMs) this.offer = undefined;
      const s = this.options.signals();
      if (this.workDraft && now >= this.workDraft.expires) this.workDraft = undefined;
      let work = this.watchWork(s,now);
      if (s.protectedScreen || !s.visible || s.focusing || s.dragging || s.isTyping || s.kpm >= 25 || s.idleSeconds >= 90 ||
        (this.hold && !this.offer?.handoffToken)) this.offer = undefined;
      if (s.protectedScreen || !s.visible || !isNaturalPauseWindow(s) || this.offer || this.workDraft || this.handoff?.accepted) return;
      const h = { ...this.history };
      const minutes = date.getHours() * 60 + date.getMinutes();
      const careCount = localDayKey(h.careAt) === day ? h.careCount : 0;
      const clipCount = localDayKey(h.clipAt) === day ? h.clipCount : 0;
      const late = resolveCircadianPhase(date.getHours()) === 'late_night' && s.idleSeconds < 60;
      let kind: PetPresenceOfferKind;
      let token: string | undefined;
      const clip = this.handoff && !this.handoff.offered && now-h.clipAt >= CLIP_INTERVAL && clipCount < 12;
      const budget = now-h.careAt >= Math.max(CARE_INTERVAL,s.careInterval ?? 0) && careCount < Math.min(4,s.careLimit ?? 4);
      let help:RecentResult|undefined;
      const recent = s.recent;
      if (!clip && budget && this.config.workRhythmEnabled && h.rhythm && h.rhythm.offered!==day &&
        !snoozed(h.rhythm,day) && resolveCircadianPhase(date.getHours())!=='late_night' &&
        recent && this.options.taskSupport && this.matches(s,recent) &&
        (recent.result==='failed' ? s.idleSeconds>=10 && now-recent.at>=3000 && this.considered!==recent : work)) {
        // Check a failed attempt once, only while paused. No repeated model calls or polling.
        this.considered = recent;
        const support = await this.options.taskSupport(recent.focus);
        const current = this.options.signals();
        if (generation!==this.generation || day!==localDayKey(this.now()) || !this.matches(current,recent) ||
          !current.visible || current.protectedScreen || !isNaturalPauseWindow(current) ||
          current.careLimit!==s.careLimit || current.careInterval!==s.careInterval) return;
        if (recent.result==='passed' && support==='brief') return;
        if (recent.result==='failed' && current.idleSeconds>=10 && support==='step') {
          help=recent;
          work=workKind(current.category);
        }
      }
      if (clip && this.handoff) {
        kind = this.handoff.payload.kind === 'image' ? 'clipboard_image' : 'clipboard_text';
        token = this.handoff.token;
        h.clipAt = now; h.clipCount = clipCount + 1;
      } else if (this.hold && !help) {
        return;
      } else if (work && h.rhythm && !late && budget) {
        kind = work === 'code' ? 'work_code' : 'work_writing';
        token = randomUUID();
        h.rhythm = {...h.rhythm,offered:day};
        h.careAt = now; h.careCount = careCount+1;
      } else if (this.config.workRhythmEnabled && workKind(s.category) && !late) {
        return;
      } else if (this.config.proactiveCareEnabled && minutes >= 360 && minutes <= 690 && h.lastMorningBriefDay !== day) {
        kind = 'morning_brief';
        h.lastMorningBriefDay = day;
      } else if (this.config.proactiveCareEnabled && (late || s.continuousMinutes >= 60) && now - h.careAt >= CARE_INTERVAL && careCount < 4) {
        kind = late ? 'late_night_care' : 'long_focus_care';
        h.careAt = now; h.careCount = careCount + 1;
      } else return;
      this.save(this.config, h);
      if (token && this.handoff?.token === token) this.handoff.offered = true;
      const [defaultText, actionLabel] = copy[kind];
      const text = help ? `一起看${help.focus.kind}报错？` : kind === 'morning_brief' ? this.morningText() : defaultText;
      this.offer = { id: randomUUID(), kind, text, actionLabel, createdAt: date.toISOString(), ttlMs: token && this.handoff?.token === token ? 5500 : 10_000, handoffToken: token };
      clearTimeout(this.offerTimer);
      const id = this.offer.id;
      this.taskOffer = help ? {id,recent:help} : undefined;
      this.offerTimer = setTimeout(() => {
        if (this.offer?.id === id) { this.offer = undefined; this.publish(); }
      }, this.offer.ttlMs);
      this.offerTimer.unref();
    } catch {
      if (generation === this.generation) this.clearClipboard();
    } finally {
      this.busy = false;
      if (generation === this.generation) this.publish();
    }
  }
}
