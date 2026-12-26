import { app, BrowserWindow, clipboard, powerMonitor, globalShortcut, Menu, systemPreferences, nativeImage, Notification, screen, shell, Tray } from 'electron';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { TaskFocus,TaskResult,TaskSupport,CompanionPreferences } from '../../shared/desktop-protocol';
import type { DailyJournalConfig, DailyJournalSnapshot, DailyReportDocument, DailyReportEntry, PetAtlasHint, PetDockEdge, PetDockState, PetTypingState, PetStageCue, ResultsByMethod, QuickLayout, RoomTarget, WindowAction, WindowStatus } from '../../shared/desktop-api';
import type { VisitMotion, VisitView } from '../../shared/desktop-visit';
import { DesktopVisit } from './desktop-visit';
import { visitBounds, visitAnchor, clampWindow, dragPet, petWindowSize, quickBounds, resolvePetEdgeDock, type PetDragOrigin, type Rect } from './geometry';
import type { TaskObserver } from './task-observer';
import { CompanionPresenceService } from './companion-presence';
import { macPasteboardObservation, readClipboardSample } from './presence-clipboard';
import { DailyJournalService } from './daily-journal';
import { petIconSignature, renderPetAppIcons, validatePetAtlasHint } from './pet-icon';
import { MediaRhythm } from './media-rhythm';
import { edgeLanding, perchLift, windowLanding, WindowPerch, type Landing } from './window-perch';
import { PetRoamController } from './pet-roam';
import { ServiceClient } from './service-client';
import { TypingTracker } from './typing-tracker';

type DockMode=NonNullable<CompanionPreferences['dock_mode']>;
type Surface = 'manage' | 'quick' | 'pet';
export const windowURL = (surface: Surface) => 'lobuddy://app/index.html' + (surface === 'manage' ? '' : `?surface=${surface}`);

export class Windows {
  private windows = new Map<Surface, BrowserWindow>();
  private quickLayout: QuickLayout = 'reader';
  private tray?: Tray;
  private timer?: ReturnType<typeof setInterval>;
  private refreshing = false;
  private preferences?: CompanionPreferences;
  private focusState = 'idle';
  private presenceMuted = true;
  private rhythmAllowed = false;
  taskMonitor?:Pick<TaskObserver,'recentResult'|'sample'>;
  private policyGeneration = 0;
  private character: PetStageCue['character'] = null;
  private characterGeneration = 0;
  private nextCharacterCheck = 0;
  private readonly interruptions = new Set<'sleep'|'lock'>();
  private careLimit = 0;
  private careInterval = 0;
  private petAcceptsOffers = false;
  private roamEnabled = true;
  private typingEnabled = true;
  private lastTrayTypingBucket = -1;
  private goldTier = false;
  private trayKeyAccess = false;
  private dockEdge: PetDockEdge = null;
  private perched=false;
  private concealed=false;
  readonly visits:DesktopVisit;
  private group?:ReturnType<typeof visitBounds> & {count:number};
  private groupMotion?:ReturnType<typeof setTimeout>;
  private pulse=false;
  private lastPulse=0;
  private visitMenu='';
  private motion?:ReturnType<typeof setTimeout>;
  private milestones:ResultsByMethod['growth.milestones']={timeline:[],night:false};
  private night=false;
  private playing=false;
  private dnd=false;
  private stopped=false;
  blockedApps:()=>readonly string[]=()=>[];
  private readonly media=new MediaRhythm(active=>{this.playing=active;this.emitPetStage();});
  private readonly perch=new WindowPerch({
    blocked:()=>this.blockedApps(),
    update:geometry=>{
      const pet=this.windows.get('pet');
      if (pet?.isVisible() && this.mode==='window_top' && !this.drag) {
        this.land(windowLanding(geometry,this.soloBounds(pet),screen.getAllDisplays(),this.preferences?.scale));
      }
    },
  });
  private drag?: PetDragOrigin & { moved: boolean };
  private shortcuts: Record<string, boolean> = {};
  private readonly stateFile: string;
  private readonly data: string;
  private readonly roam: PetRoamController;
  private readonly typing: TypingTracker;
  readonly presence: CompanionPresenceService;
  private pendingRoom?: RoomTarget;
  private quickDialogs = 0;
  private microphone?: { sender: Electron.WebContents; granted: boolean };
  private readonly journal: DailyJournalService;
  private atlasHint?: PetAtlasHint;
  private iconSignature = '';
  private appIconDataUrl: string | null = null;
  private iconSyncPending?: Promise<void>;
  onCheckUpdates?: () => void;
  constructor(private service: ServiceClient, private bundle: string, data: string, workspace?: string, relay?:string) {
    this.data = data;
    this.visits=new DesktopVisit({
      relay,
      copy:code=>clipboard.writeText(code),
      observe:()=>this.visitMotion(),
      changed:view=>this.visitChanged(view),
      gesture:event=>{
        if (this.petVisible) this.windows.get('pet')?.webContents.send('visit:gesture',event);
      },
      remember:async nickname=>{
        await this.service.request('visit.history',{op:'keep',nickname},crypto.randomUUID());
        this.windows.get('manage')?.webContents.send('visit:historyChanged');
      },
    });
    this.stateFile = join(data, 'window-state.json');
    this.typing = new TypingTracker({
      dataDir: data,
      onKeystrokeDelta: (delta, kpm) => {
        this.journal?.recordKeystrokes(delta, kpm);
      },
      onState: state => {
        this.broadcast('pet:typing', state);
        const gold=state.tier===4;
        if (gold && !this.goldTier) {
          this.flushJournal();
          this.refreshCharacter();
        }
        this.goldTier=gold;
        const bucket = state.todayCount === 0 ? 0 : Math.floor(state.todayCount / 50) + 1;
        if (bucket !== this.lastTrayTypingBucket || this.trayKeyAccess !== state.keyDetailAccess) {
          this.lastTrayTypingBucket = bucket;
          this.trayKeyAccess = state.keyDetailAccess;
          this.menu();
        }
      },
    });
    this.journal = new DailyJournalService({
      dataDir: data,
      workspaceDir: workspace || join(dirname(data), 'workspace'),
      getIdleSeconds: () => this.typing.getIdleSeconds(),
      getTypingTodayCount: () => this.typing.getState().todayCount,
      fetchActivityReview: () => this.service.request('activity.review', { window_days: 1 }, crypto.randomUUID()).catch(() => null),
      fetchNarrative: payload => this.service.request('butler.daily_narrative', payload, crypto.randomUUID()),
      onReportGenerated: entry => {
        this.broadcast('butler:dailyReport', entry);
        const pet=this.windows.get('pet');
        // When the pet is visible the bookmark is the only delivery.
        if (entry.autoGenerated && !(pet && !pet.isDestroyed() && pet.isVisible()) &&
            !this.interruptions.size && this.focusState!=='focusing' && Notification.isSupported()) {
          try {
            const note = new Notification({
              title: 'Lobuddy',
              body: `${entry.day} 的手记写好了`,
              silent: true,
            });
            note.on('click', () => this.openRoom({ page: 'daily-report', day: entry.day }));
            note.show();
          } catch {
            // Ignore macOS notification permission rejections.
          }
        }
      },
    });
    let restOfferId: string | undefined;
    this.presence = new CompanionPresenceService({
      dataDir: data,
      taskSupport: focus => this.taskSupport(focus),
      signals: () => {
        const typing = this.typing.getState();
        return { ...this.journal.presenceActivity(), recent:this.taskMonitor?.recentResult(), rhythmAllowed:this.rhythmAllowed && this.journal.trackingApps,
          careLimit:this.careLimit,careInterval:this.careInterval,protectedScreen:this.interruptions.size>0,isTyping: typing.isTyping, kpm: typing.kpm,
          idleSeconds: powerMonitor.getSystemIdleTime(), focusing: this.focusState === 'focusing' || !this.preferences,
          dragging: !!this.drag, visible: this.petAcceptsOffers && !this.presenceMuted && this.petVisible };
      },
      observeClipboard: macPasteboardObservation(),
      browserAllowed: name => this.journal.clipboardBrowserAllowed(name),
      readClipboard: () => readClipboardSample(clipboard),
      getLatestReportHeadline: () => this.journal.listReports()[0]?.headline ?? null,
      onState: state => {
        this.broadcast('pet:presence', state);
        const offer = state.activeOffer;
        if (offer?.kind === 'long_focus_care' && offer.id !== restOfferId) {
          restOfferId = offer.id;
          this.windows.get('pet')?.webContents.send('butler:restReminder', {
            continuousMinutes: state.continuousMinutes, appName: state.currentApp,
            todayKeystrokes: this.typing.getState().todayCount, triggeredAt: offer.createdAt,
          });
        }
      },
    });
    this.roam = new PetRoamController({
      getPetBounds: () => {
        const pet = this.windows.get('pet');
        if (!pet || pet.isDestroyed() || !pet.isVisible()) return null;
        return pet.getBounds();
      },
      setPetPosition: (x, y) => {
        const pet = this.windows.get('pet');
        if (!pet || pet.isDestroyed() || !pet.isVisible() || this.drag || this.group) return;
        pet.setPosition(x, y);
      },
      getActiveDisplay: () => {
        const pet = this.windows.get('pet');
        const display = pet && !pet.isDestroyed()
          ? screen.getDisplayMatching(pet.getBounds())
          : screen.getPrimaryDisplay();
        return { bounds: display.bounds, workArea: display.workArea };
      },
      isCursorOverPet: () => {
        const pet = this.windows.get('pet');
        if (!pet || pet.isDestroyed() || !pet.isVisible()) return false;
        const bounds = pet.getBounds();
        const cursor = screen.getCursorScreenPoint();
        return (
          cursor.x >= bounds.x - 6 &&
          cursor.x <= bounds.x + bounds.width + 6 &&
          cursor.y >= bounds.y - 6 &&
          cursor.y <= bounds.y + bounds.height + 6
        );
      },
      isBusyOrBlocked: () => {
        const pet = this.windows.get('pet');
        const quick = this.windows.get('quick');
        return (
          Boolean(this.drag || this.group) ||
          this.mode !== 'free' || this.dockEdge !== null ||
          !pet ||
          pet.isDestroyed() ||
          !pet.isVisible() ||
          Boolean(quick && !quick.isDestroyed() && quick.isVisible()) ||
          this.presence.deferringConversation || this.interruptions.size>0 ||
          this.focusState === 'focusing' ||
          this.typing.isActivelyTyping()
        );
      },
      onState: state => {
        const pet = this.windows.get('pet');
        if (pet && !pet.isDestroyed()) pet.webContents.send('pet:roam', state);
      },
      onSavePosition: () => this.savePosition(),
    });
  }
  private visitMotion():VisitMotion {
    const state=this.typing.getState();
    const typing=this.typingEnabled && state.enabled && state.isTyping;
    // At most one anonymous change per sample, never a counter or key label.
    this.pulse=typing && (this.lastPulse!==state.pulseId ? !this.pulse : this.pulse);
    this.lastPulse=state.pulseId;
    if (!this.petVisible) return {activity:'away',typingTier:0,keyPulse:false};
    if (typing) return {activity:'typing',typingTier:state.tier,keyPulse:this.pulse};
    const activity=this.focusState==='focusing'?'focus':this.playing?'music':
      this.presence.status().mood==='sleepy'?'sleepy':'idle';
    return {activity,typingTier:0,keyPulse:false};
  }
  private visitChanged(view:VisitView) {
    this.windows.get('manage')?.webContents.send('visit:changed',view);
    const menu=[view.role,view.stealth,view.muted].join('/');
    if (menu!==this.visitMenu) {
      this.visitMenu=menu;
      if (!this.stopped) this.menu();
    }
    const pet=this.windows.get('pet');
    if (!pet || pet.isDestroyed() || this.stopped) return;
    if (view.members.length!==(this.group?.count ?? 0)) {
      this.cancelMotion();
      if (!this.drag) pet.setIgnoreMouseEvents(true,{forward:true});
      this.roam.notifyUserInteraction();
      this.placePet(this.soloBounds(pet),true);
    } else this.emitPetStage();
  }
  // Always save, drag and perch with the single-seat anchor. In particular,
  // changes during an animation must never rebase on an intermediate width.
  private soloBounds(pet:BrowserWindow):Rect { return this.group?.solo ?? pet.getBounds(); }
  private placePet(solo:Rect,smooth=false) {
    const pet=this.windows.get('pet');
    if (!pet || pet.isDestroyed()) return;
    const count=this.visits.view.members.length;
    if (!count && !this.group) {pet.setBounds(solo);return;}
    const next=visitBounds(solo,this.areas(),count,this.preferences?.scale,this.drag || !count?this.group?.layout.direction:undefined);
    if (smooth && this.group?.count===count && JSON.stringify(next.target)===JSON.stringify(this.group.target) &&
        JSON.stringify(next.layout)===JSON.stringify(this.group.layout)) return;
    clearTimeout(this.groupMotion);
    const before=pet.getBounds();
    this.group={...next,count};
    this.emitPetStage();
    const animate=smooth && !this.interrupted && !this.concealed && pet.isVisible() &&
      !systemPreferences.getAnimationSettings().prefersReducedMotion;
    const start=performance.now();
    const step=()=>{
      this.groupMotion=undefined;
      if (this.stopped || pet.isDestroyed()) return;
      const blend=animate?1-(1-Math.min(1,(performance.now()-start)/235))**3:1;
      const value=(key:keyof Rect)=>Math.round(before[key]+(next.target[key]-before[key])*blend);
      pet.setBounds({x:value('x'),y:value('y'),width:value('width'),height:value('height')});
      if (blend<1) this.groupMotion=setTimeout(step,1000/30);
      else {
        if (!count) {this.group=undefined;this.emitPetStage();}
        this.positionQuick();
      }
    };
    step();
  }
  private get mode():DockMode { return this.preferences?.dock_mode ?? 'free'; }
  get interrupted() { return this.interruptions.size>0; }
  get petVisible() {
    const pet=this.windows.get('pet');
    return !!pet && !pet.isDestroyed() && pet.isVisible() && !this.concealed && !this.interrupted;
  }
  private setConcealed(value:boolean) {
    if (value===this.concealed) return;
    this.concealed=value;
    const pet=this.windows.get('pet');
    if (!pet || pet.isDestroyed()) return;
    pet.setIgnoreMouseEvents(true,{forward:true});
    pet.setOpacity(value ? 0 : 1);
    if (value) {
      this.presence.interrupt();
      void this.service.request('companionship.visibility',{visible:false},crypto.randomUUID()).catch(()=>undefined);
    }
    this.syncSenses();
    this.emitPetStage();
  }
  private land({bounds,perched,edge,concealed}:Landing) {
    const pet=this.windows.get('pet');
    if (!pet || pet.isDestroyed() || this.drag) return;
    this.cancelMotion();
    const before=this.soloBounds(pet);
    const changed=this.perched!==perched || this.dockEdge!==edge;
    this.perched=perched;
    this.dockEdge=edge;
    if (changed) this.emitDockState();
    // Never fly through a fullscreen window en route to a different screen.
    const jump=concealed || this.concealed || screen.getDisplayMatching(before).id!==screen.getDisplayMatching(bounds).id ||
      systemPreferences.getAnimationSettings().prefersReducedMotion || !pet.isVisible();
    if (concealed) this.setConcealed(true);
    if (this.group) this.placePet(bounds,!jump);
    else if (jump || before.width!==bounds.width || before.height!==bounds.height) {
      if (before.x!==bounds.x || before.y!==bounds.y || before.width!==bounds.width || before.height!==bounds.height)
        pet.setBounds(bounds);
    } else if (before.x!==bounds.x || before.y!==bounds.y) {
      const start=performance.now();
      const step=()=>{
        this.motion=undefined;
        if (pet.isDestroyed() || !pet.isVisible() || this.drag || this.stopped) return;
        const blend=1-(1-Math.min(1,(performance.now()-start)/225))**3;
        pet.setPosition(Math.round(before.x+(bounds.x-before.x)*blend),Math.round(before.y+(bounds.y-before.y)*blend));
        if (blend<1) this.motion=setTimeout(step,1000/30);
      };
      step();
    }
    if (!concealed) this.setConcealed(false);
  }
  private get quickOpen() {
    const win=this.windows.get('quick');
    return !!win && !win.isDestroyed() && (win.isVisible() || win.webContents.isLoadingMainFrame());
  }
  syncSenses(quickVisible?:boolean) {
    const pet=this.windows.get('pet');
    const quick=quickVisible ?? this.quickOpen;
    const active=!this.stopped && !!this.preferences && this.service.connected && !this.interruptions.size &&
      !this.drag && !quick && !!pet && !pet.isDestroyed() && pet.isVisible() && !pet.webContents.isCrashed();
    if (active && this.mode==='window_top') this.perch.start();
    else {
      this.perch.stop();
      if (!active) this.cancelMotion();
      else if (this.mode==='edge' && !this.motion && this.dockEdge) {
        const bounds=this.soloBounds(pet);
        const target=edgeLanding(bounds,this.areas(),false,this.dockEdge);
        if (bounds.x!==target.bounds.x) this.land(target);
      }
    }
    if (active && !this.concealed && this.preferences?.media_rhythm!==false && !this.dnd && this.focusState!=='focusing')
      this.media.start();
    else this.media.stop();
    const night=!!(active && !this.concealed && this.milestones.night && this.screenAvailable);
    if (this.night!==night) { this.night=night; this.emitPetStage(quickVisible); }
  }
  private cancelMotion() {
    clearTimeout(this.motion);
    this.motion=undefined;
  }
  private pauseSenses() {
    this.cancelMotion();
    this.perch.stop();
    this.media.stop();
  }
  private quickAnchor() {
    const bounds=this.group?visitAnchor(this.group.target,this.group.layout):this.windows.get('pet')!.getBounds();
    if (this.perched) bounds.height-=perchLift(bounds.height,this.group?.layout.scale ?? this.preferences?.scale ?? 1);
    return bounds;
  }

  private areas() { return screen.getAllDisplays().map(display => display.workArea); }
  private petBounds(): Rect {
    const area = screen.getPrimaryDisplay().workArea;
    const size=petWindowSize(this.preferences?.scale);
    let bounds = { x: area.x + area.width - size.width - 30, y: area.y + area.height - 370, ...size };
    let savedDock: PetDockEdge = null;
    try {
      const saved: unknown = JSON.parse(readFileSync(this.stateFile, 'utf8'));
      if (saved && typeof saved === 'object') {
        const rec = saved as Record<string, unknown>;
        if (typeof rec.x === 'number' && typeof rec.y === 'number' && Number.isFinite(rec.x) && Number.isFinite(rec.y)) {
          bounds = { ...bounds, x: rec.x, y: rec.y };
        }
        if (rec.dockEdge === 'left' || rec.dockEdge === 'right') {
          savedDock = rec.dockEdge;
        }
      }
    } catch { /* First run or interrupted save: use visible default. */ }
    const areas = this.areas();
    if (savedDock) {
      const resolved = resolvePetEdgeDock(bounds, areas, { preserveEdge: savedDock });
      this.dockEdge = resolved.edge;
      return resolved.bounds;
    }
    this.dockEdge = null;
    return clampWindow(bounds, areas);
  }
  private emitDockState() {
    const pet = this.windows.get('pet');
    if (pet && !pet.isDestroyed()) {
      pet.webContents.send('pet:dock',this.petDockStatus());
    }
  }
  private savePosition(released=false) {
    // A followed window is not a drag preference. Only a deliberate release
    // can replace the saved anchor while the mode change is in flight.
    if (!released && this.mode!=='free') return;
    const pet = this.windows.get('pet');
    if (!pet || pet.isDestroyed()) return;
    const { x, y } = this.soloBounds(pet);
    mkdirSync(dirname(this.stateFile), { recursive: true });
    writeFileSync(this.stateFile + '.tmp', JSON.stringify({ x, y, dockEdge: this.dockEdge }), { mode: 0o600 });
    renameSync(this.stateFile + '.tmp', this.stateFile);
  }
  trusted(event: Electron.IpcMainInvokeEvent): Surface {
    for (const [surface, window] of this.windows) {
      if (!window.isDestroyed() && event.sender === window.webContents && event.senderFrame === window.webContents.mainFrame && event.senderFrame.url === windowURL(surface)) return surface;
    }
    throw Error('Untrusted sender');
  }
  openRoom(target: RoomTarget = { page: 'daily-report' }) {
    this.pendingRoom = target;
    const manage = this.show('manage');
    if (!manage.webContents.isLoadingMainFrame()) this.deliverRoom(manage);
  }
  private deliverRoom(manage: BrowserWindow) {
    if (!this.pendingRoom || manage.webContents.getURL() !== windowURL('manage')) return;
    manage.webContents.send('room:open', this.pendingRoom);
    this.pendingRoom = undefined;
  }
  // A native file sheet or microphone consent panel temporarily takes focus.
  async withDialog<T>(event: Electron.IpcMainInvokeEvent, open: () => Promise<T>) {
    const quick = this.trusted(event) === 'quick';
    if (quick) this.quickDialogs++;
    try { return await open(); }
    finally { if (quick) this.quickDialogs--; }
  }
  isQuick(contents: Electron.WebContents) { return !!this.windows.get('quick')?.isVisible() && this.windows.get('quick')?.webContents === contents && contents.getURL() === windowURL('quick'); }
  async requestMicrophone(event: Electron.IpcMainInvokeEvent, ask: () => Promise<boolean>) {
    if (this.trusted(event) !== 'quick' || !this.isQuick(event.sender)) throw Error('Only the visible capsule owns the microphone');
    const pending = { sender: event.sender, granted: false };
    this.microphone = pending;
    const granted = await this.withDialog(event, ask);
    // Closing and reopening a capsule cannot revive an outstanding permission.
    if (this.microphone !== pending || !this.isQuick(event.sender)) return false;
    pending.granted = granted;
    return granted;
  }
  canCapture(sender: Electron.WebContents | null) {
    return !!sender && this.microphone?.sender === sender && this.microphone.granted && this.isQuick(sender);
  }
  releaseMicrophone(sender: Electron.WebContents) {
    if (this.microphone?.sender === sender) this.microphone = undefined;
  }
  private endQuickVoice(quick: BrowserWindow) {
    const sender = quick.webContents;
    const active = this.microphone?.sender === sender && this.microphone.granted;
    this.releaseMicrophone(sender);
    if (!sender.isDestroyed()) sender.send('voice:stop');
    if (active) void this.service.request('voice.stop', {}, crypto.randomUUID()).catch(() => undefined);
  }
  senderWindow(event: Electron.IpcMainInvokeEvent): BrowserWindow { return this.windows.get(this.trusted(event))!; }
  broadcast(channel: string, value: unknown) {
    for (const window of this.windows.values()) if (!window.isDestroyed()) window.webContents.send(channel, value);
  }
  // The pet only receives stage cues. The house can read its own timeline
  // between native samples, so withdrawals must also invalidate that view.
  refreshCharacter(withdraw = false) {
    const generation = ++this.characterGeneration;
    this.nextCharacterCheck = performance.now() + 60_000;
    const set = (value: PetStageCue['character']) => {
      if (generation !== this.characterGeneration || (this.character?.manner === value?.manner &&
          this.character?.interest === value?.interest)) return;
      this.character = value ? {manner:value.manner, interest:value.interest} : null;
      this.emitPetStage();
    };
    const update=(value:ResultsByMethod['growth.milestones'],invalidate=false)=>{
      if (generation!==this.characterGeneration) return;
      const changed=JSON.stringify(value)!==JSON.stringify(this.milestones);
      if (changed || invalidate) this.windows.get('manage')?.webContents.send('milestones:changed');
      if (!changed) return;
      this.milestones=value;
      this.syncSenses();
      this.emitPetStage();
    };
    if (withdraw || !this.service.connected || this.interruptions.size) {
      set(null);
      update({timeline:[],night:false},true);
    }
    if (!this.service.connected || this.interruptions.size || !this.windows.has('pet')) return;
    void this.service.request('growth.character',{},crypto.randomUUID()).then(set).catch(()=>set(null));
    void this.service.request('growth.milestones',{},crypto.randomUUID()).then(update)
      .catch(()=>update({timeline:[],night:false}));
  }
  private emitPetStage(quickVisible?:boolean) {
    const pet=this.windows.get('pet');
    if (!pet || pet.isDestroyed() || pet.webContents.isDestroyed() || pet.webContents.getURL()!==windowURL('pet')) return;
    const paused=this.interruptions.size>0 || this.concealed || (quickVisible ?? this.quickOpen);
    const {members,muted,seatId}=this.visits.view;
    const keepsakes=this.milestones.timeline.map(m=>m.kind);
    pet.webContents.send('pet:stage',{paused,character:this.character,
      ...(this.concealed ? {concealed:true} : {}),
      ...(!paused && this.playing && !this.dnd && this.focusState!=='focusing' ? {listening:true} : {}),
      ...(!paused && this.night ? {night:true} : {}),
      ...(this.group ? {visit:{members,muted,seatId,layout:this.group.layout}} : {}),
      ...(keepsakes.length ? {keepsakes} : {}),
    } satisfies PetStageCue);
  }
  private capsuleBounds() {
    const layout=this.group?.count ? this.group.layout : undefined;
    return quickBounds(this.quickAnchor(),this.areas(),this.quickLayout,layout?.scale ?? this.preferences?.scale,layout?.direction);
  }
  private positionQuick() {
    const quick = this.windows.get('quick'), pet = this.windows.get('pet');
    if (quick && !quick.isDestroyed() && pet && !pet.isDestroyed()) {
      quick.setBounds(this.capsuleBounds());
    }
  }
  fitQuick(event: Electron.IpcMainInvokeEvent, layout: unknown) {
    if (this.trusted(event) !== 'quick' || (layout !== 'line' && layout !== 'reply' && layout !== 'reader'))
      throw Error('Invalid quick layout');
    if (this.quickLayout === layout) return;
    this.quickLayout = layout;
    this.positionQuick();
  }
  private present(window: BrowserWindow) {
    if (window.isMinimized()) window.restore();
    window.show();
    // With only a non-activating pet on screen, macOS can keep another app
    // active even when the textarea has DOM focus. Only explicit opens activate.
    if (process.platform === 'darwin' && !window.isFocused()) app.focus({ steal: true });
    window.focus();
  }
  show(surface: Surface, compact = surface === 'quick'): BrowserWindow {
    if (surface === 'quick') {
      this.quickLayout = compact ? 'line' : 'reader';
      this.show('pet');
      // Freeze the anchor before navigation. The first line can mount
      // before ready-to-show while macOS still reports an invisible window.
      this.syncSenses(true);
      this.emitPetStage(true);
    }
    let window = this.windows.get(surface);
    if (window) {
      if (surface === 'pet') { window.showInactive(); this.syncSenses(); }
      else {
        if (surface === 'quick') {
          this.positionQuick();
          window.webContents.send('quick:open', compact);
        }
        this.present(window);
        if (surface==='quick') this.emitPetStage(true);
      }
      return window;
    }
    const manage = surface === 'manage', pet = surface === 'pet';
    const macVibrancy = manage && process.platform === 'darwin';
    const geometry = pet ? this.petBounds() : surface === 'quick' ? this.capsuleBounds() : { width: 1200, height: 800 };
    window = new BrowserWindow({
      title: manage ? 'Lobuddy 小屋' : pet ? 'Lobuddy 桌宠' : 'Lobuddy 指令胶囊', ...geometry,
      minWidth: manage ? 900 : undefined, minHeight: manage ? 620 : undefined,
      frame: manage, transparent: !manage,
      backgroundColor: macVibrancy ? '#00000000' : manage ? '#f7f9fa' : '#00000000',
      vibrancy: macVibrancy ? 'sidebar' : undefined,
      visualEffectState: macVibrancy ? 'active' : undefined,
      titleBarStyle: manage ? 'hiddenInset' : undefined, trafficLightPosition: manage ? { x: 20, y: 18 } : undefined,
      acceptFirstMouse: surface === 'quick',
      resizable: manage, maximizable: manage, fullscreenable: manage, focusable: !pet,
      skipTaskbar: !manage, alwaysOnTop: !manage, hasShadow: !pet, show: false,
      webPreferences: { preload: join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true, webviewTag: false },
    });
    if (pet) { this.preferences=undefined; this.perched=this.concealed=false; }
    const owned = window;
    this.windows.set(surface, window);
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    window.webContents.on('will-navigate', event => event.preventDefault());
    const endVoice = () => { if (surface === 'quick') this.endQuickVoice(owned); };
    const endDelivery = () => {
      if (!pet) return;
      this.visits.stop('closed');
      if (owned.isDestroyed()) {clearTimeout(this.groupMotion);this.group=undefined;}
      this.pauseSenses();
      void this.service.request('companionship.visibility',{visible:false},crypto.randomUUID()).catch(() => undefined); };
    window.on('hide',endDelivery);
    window.on('closed',endDelivery);
    window.webContents.on('render-process-gone', () => { if (pet) this.petAcceptsOffers = false; endDelivery(); });
    window.on('hide', endVoice);
    let loaded = false;
    window.webContents.on('did-start-loading', () => { if (pet) this.petAcceptsOffers = false; if (loaded) { void this.service.denyApprovals(); endVoice(); } });
    window.webContents.on('did-finish-load', () => {
      loaded = true;
      if (manage) this.deliverRoom(owned);
      if (pet) { this.emitDockState(); this.emitPetStage(); this.refreshCharacter(); }
      if (surface === 'quick') owned.webContents.send('quick:open', this.quickLayout !== 'reader');
    });
    window.webContents.on('render-process-gone', () => { void this.service.denyApprovals(); endVoice(); });
    if (!pet) window.on('focus', () => { void this.service.request('companionship.trigger', { event: 'app_returned' }, crypto.randomUUID()).catch(() => undefined); });
    window.on('close', () => { endVoice(); void this.service.denyApprovals(); if (pet) this.savePosition(); });
    window.on('closed', () => {
      this.windows.delete(surface);
      if (pet) this.refreshCharacter(true);
    });
    if (surface === 'quick') {
      window.on('blur', () => {
        if (!this.quickDialogs && owned.isVisible()) this.hide('quick');
      });
      // A native hide callback can run before isVisible() flips on macOS.
      const quickStage=(visible:boolean)=>{this.syncSenses(visible);this.emitPetStage(visible);};
      window.on('show',()=>quickStage(true));
      window.on('hide',()=>quickStage(false));
      window.on('closed',()=>quickStage(false));
    }
    window.once('ready-to-show', () => {
      if (pet) { owned.showInactive(); this.emitDockState(); void this.refresh(); }
      else this.present(owned);
      if (surface==='quick') this.emitPetStage(true);
    });
    if (pet) { window.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen:false,skipTransformProcessType:true }); window.setIgnoreMouseEvents(true, { forward: true }); }
    void window.loadURL(windowURL(surface));
    return window;
  }
  hit(event: Electron.IpcMainInvokeEvent, interactive: unknown) {
    if (this.trusted(event) !== 'pet' || typeof interactive !== 'boolean') throw Error('Invalid hit test');
    this.windows.get('pet')!.setIgnoreMouseEvents(this.concealed || !interactive, { forward: true });
  }
  private hide(surface: Surface) {
    const window = this.windows.get(surface);
    // macOS may hide this panel without emitting 'hide'. Revoke capture first.
    if (window && surface === 'quick') this.endQuickVoice(window);
    window?.hide();
    if (surface==='quick') { this.syncSenses(false); this.emitPetStage(false); }
    if (surface==='pet') this.pauseSenses();
  }
  action(event: Electron.IpcMainInvokeEvent, action: WindowAction) {
    const surface = this.trusted(event);
    switch (action) {
      case 'whisper': {
        if (surface !== 'pet') throw Error('Only the pet can toggle its input');
        this.roam.notifyUserInteraction(15_000);
        const quick = this.windows.get('quick');
        if (quick?.isVisible() && this.quickLayout !== 'reader') this.hide('quick');
        else this.show('quick', true);
        break;
      }
      case 'chat': this.roam.notifyUserInteraction(15_000); this.show('quick'); break;
      case 'reader': this.roam.notifyUserInteraction(15_000); this.show('quick', false); break;
      case 'manage': this.openRoom(); break;
      case 'pet': this.show('pet'); break;
      case 'hide': this.hide(surface); void this.service.denyApprovals(); break;
      case 'drag-start':
        if (surface !== 'pet') throw Error('Only pet can drag');
        this.roam.notifyUserInteraction(18_000);
        this.pauseSenses();
        this.drag = {
          cursor: screen.getCursorScreenPoint(), bounds: this.soloBounds(this.windows.get('pet')!),
          edge: this.typing.isActivelyTyping() ? null : this.dockEdge, moved: false,
        };
        break;
      case 'drag-move':
        if (surface !== 'pet' || !this.drag) return;
        if (this.perched) {
          this.perched=false;
          this.drag.bounds.y-=perchLift(this.drag.bounds.height,this.preferences?.scale ?? 1);
          this.emitDockState();
        }
        this.drag.moved = true;
        this.movePet(this.drag, false);
        break;
      case 'drag-end':
        if (surface !== 'pet') throw Error('Only pet can drag');
        if (this.drag?.moved) {
          this.movePet(this.drag, true);
          this.drag=undefined;
          // A deliberate pull releases tracking, a click never does.
          if (this.mode==='free' || !this.dockEdge) this.savePosition(true);
          if (this.mode!=='free') void this.setDockMode(this.dockEdge?'edge':'free');
          else this.syncSenses();
        } else {
          this.drag=undefined;
          this.syncSenses();
        }
        this.positionQuick();
        this.roam.notifyUserInteraction(18_000);
        break;
      default: throw Error('Invalid window action');
    }
  }
  private movePet(start: PetDragOrigin, released: boolean) {
    const pet = this.windows.get('pet');
    if (!pet || pet.isDestroyed()) return;
    const next = dragPet(start, screen.getCursorScreenPoint(), this.areas(), released);
    this.placePet(next.bounds);
    if (this.dockEdge !== next.edge) {
      this.dockEdge = next.edge;
      this.emitDockState();
    }
  }
  async setPetAtlasHint(raw: unknown): Promise<void> {
    this.atlasHint = validatePetAtlasHint(raw);
    await this.syncAppIcons(this.preferences);
  }
  async appIconPreview(): Promise<string | null> {
    if (this.iconSyncPending) await this.iconSyncPending;
    if (!this.appIconDataUrl) await this.syncAppIcons(this.preferences);
    return this.appIconDataUrl;
  }
  private async syncAppIcons(preferences?: CompanionPreferences): Promise<void> {
    const signature = petIconSignature(preferences, this.atlasHint);
    if (signature === this.iconSignature && this.appIconDataUrl) return;
    const job = (async () => {
      try {
        const rendered = await renderPetAppIcons({
          preferences,
          bundle: this.bundle,
          data: this.data,
          atlasHint: this.atlasHint,
        });
        if (petIconSignature(this.preferences ?? preferences, this.atlasHint) !== rendered.signature) return;
        this.iconSignature = rendered.signature;
        this.appIconDataUrl = `data:image/png;base64,${rendered.dockPng.toString('base64')}`;
        const dockImg = nativeImage.createFromBuffer(rendered.dockPng);
        if (!dockImg.isEmpty() && process.platform === 'darwin' && app.dock) {
          app.dock.setIcon(dockImg);
        }
        const trayImg = nativeImage.createFromBuffer(rendered.trayPng, { scaleFactor: 2 });
        if (!trayImg.isEmpty() && this.tray && !this.tray.isDestroyed()) {
          this.tray.setImage(trayImg);
        }
      } catch (error) {
        console.error('Failed to sync pet app icons:', error instanceof Error ? error.message : error);
      }
    })();
    this.iconSyncPending = job;
    await job;
  }
  status(): WindowStatus { return { shortcuts: this.shortcuts, petVisible: this.windows.get('pet')?.isVisible() ?? false }; }
  interrupt(reason:'sleep'|'lock',active:boolean) {
    if (active) {
      this.interruptions.add(reason);
      this.visits.stop('locked');
    } else this.interruptions.delete(reason);
    this.presence.interrupt();
    this.syncSenses();
    this.refreshCharacter();
    this.emitPetStage();
  }
  recordTask(value:TaskResult,at:number) {
    if (this.canObserveTasks) this.journal.recordTaskResult(value,at);
  }
  async taskSupport(focus:TaskFocus,guideTurn?:string):Promise<TaskSupport> {
    if (!this.canObserveTasks) return 'normal';
    if (!guideTurn) {
      await this.taskMonitor?.sample();
      if (!this.taskMonitor?.recentResult()) return 'normal';
    }
    const style = await this.service.request('journal.task_support',{focus,guideTurn},crypto.randomUUID()).catch(()=>'normal' as const);
    return this.canObserveTasks ? style : 'normal';
  }
  get canObserveTasks() {
    return this.journal.observingTasks && this.service.connected && this.rhythmAllowed && this.screenAvailable;
  }
  get screenAvailable() {
    return !this.interruptions.size && powerMonitor.getSystemIdleTime() < 90 &&
      !['locked','unknown'].includes(powerMonitor.getSystemIdleState(90));
  }
  permittedBrowserTab(name:string) { return this.journal.permittedBrowserTab(name); }
  async refreshRhythmPolicy() {
    const generation = ++this.policyGeneration;
    this.rhythmAllowed = false;
    if (!this.presence.status().config.workRhythmEnabled && !this.journal.observingTasks) return;
    this.presence.interrupt();
    if (!this.service.connected) return;
    try {
      const [learning,relation] = await Promise.all([this.service.request('learning.get',{},crypto.randomUUID()),
        this.service.request('relationship.policy',{},crypto.randomUUID())]);
      if (generation === this.policyGeneration) {
        this.rhythmAllowed = learning.policy.enabled && relation.enabled;
        this.presence.refreshState();
      }
    } catch { /* Keep rhythm off until the next authorized refresh. */ }
  }
  setPresenceAvailability(available: boolean) { this.petAcceptsOffers = available; }
  typingStatus(): PetTypingState { return this.typing.getState(); }
  petDockStatus(): PetDockState { return {edge:this.dockEdge,perched:this.perched}; }
  dailyJournalStatus(): DailyJournalSnapshot { return this.journal.getSnapshot(); }
  flushJournal(): void { this.journal.flushDayStats(); }
  async dailyJournalConfigure(patch: Partial<DailyJournalConfig>): Promise<DailyJournalConfig> {
    const prior = this.journal.getSnapshot().config;
    const next = this.journal.configure(patch);
    if (!this.journal.trackingApps && this.presence.status().config.workRhythmEnabled) {
      this.presence.configure({workRhythmEnabled:false});
    }
    if (this.service.connected && (prior.enabled !== next.enabled || prior.learnFromActivity !== next.learnFromActivity ||
      prior.taskAwareness !== next.taskAwareness ||
      prior.trackApps !== next.trackApps || prior.trackWebsites !== next.trackWebsites)) {
      await this.service.request('journal.revoke',{},crypto.randomUUID()).finally(()=>this.refreshCharacter(true));
      await this.refreshRhythmPolicy();
    } else if (prior.trackTyping!==next.trackTyping) {
      // The conversational evidence parser never consumes typing counters.
      this.refreshCharacter(true);
    }
    return next;
  }
  dailyReportList(): DailyReportEntry[] { return this.journal.listReports(); }
  dailyReportRead(day: string): DailyReportDocument | null { return this.journal.readReport(day); }
  dailyReportGenerate(day?: string): Promise<DailyReportDocument> { return this.journal.generateReport(day); }
  async dailyReportOpenFolder(day?: string): Promise<void> {
    const file = day ? this.journal.getReportFilePath(day) : null;
    if (file) {
      shell.showItemInFolder(file);
      return;
    }
    await shell.openPath(this.journal.getReportsDir());
  }
  async requestTypingKeyAccess(): Promise<{ granted: boolean }> {
    const granted = this.typing.requestKeyDetailAccess();
    if (!granted && process.platform === 'darwin') {
      await shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_ListenEvent').catch(() => undefined);
    }
    this.menu();
    return { granted };
  }
  private async focusToggle() {
    const method = this.focusState === 'focusing' ? 'focus.pause' : this.focusState === 'paused' ? 'focus.resume' : 'focus.start';
    try { await this.service.request(method, method === 'focus.start' ? { minutes: 25 } : {}, crypto.randomUUID()); await this.refresh(); }
    catch { this.openRoom({ page: 'appearance' }); }
  }
  private async setDockMode(mode:DockMode) {
    try {
      const current=await this.service.request('companion.get',{},crypto.randomUUID());
      const saved=await this.service.request('companion.save',{...current,dock_mode:mode},crypto.randomUUID());
      this.applyPreferences(saved);
    } catch { this.syncSenses(); }
  }
  private dockItems():Electron.MenuItemConstructorOptions[] {
    const names={free:'自由停靠',edge:'贴屏幕边缘',window_top:'坐在活动窗口上'};
    return (Object.keys(names) as DockMode[]).map(mode=>({
      label:names[mode],type:'radio',checked:this.mode===mode,click:()=>{void this.setDockMode(mode);},
    }));
  }
  private async roamToggle() {
    const next = !this.roamEnabled;
    try {
      const current = await this.service.request('companion.get', {}, crypto.randomUUID());
      const saved = await this.service.request('companion.save', { ...current, roam_enabled: next }, crypto.randomUUID());
      this.roamEnabled = saved.roam_enabled ?? true;
      this.applyPreferences(saved);
      this.menu();
    } catch { this.openRoom({ page: 'appearance' }); }
  }
  private async typingToggle() {
    const next = !this.typingEnabled;
    try {
      const current = await this.service.request('companion.get', {}, crypto.randomUUID());
      const saved = await this.service.request('companion.save', { ...current, typing_companion_enabled: next }, crypto.randomUUID());
      this.applyPreferences(saved);
      this.typingEnabled = saved.typing_companion_enabled ?? true;
      this.typing.setEnabled(this.typingEnabled);
      this.menu();
    } catch { this.openRoom({ page: 'appearance' }); }
  }
  private typingItems(showCount: boolean): Electron.MenuItemConstructorOptions[] {
    const typingState = this.typing.getState();
    const todayTyping = typingState.todayCount;
    const typingItems: Electron.MenuItemConstructorOptions[] = [
      { label: !showCount ? '打字陪伴' : todayTyping > 0 ? `打字陪伴（今日 ${todayTyping} 键）` : '打字陪伴与按键统计',
        type: 'checkbox', checked: this.typingEnabled, click: () => { void this.typingToggle(); } },
    ];
    if (this.typingEnabled && typingState.available && process.platform === 'darwin' && !typingState.keyDetailAccess) {
      typingItems.push({
        label: '开启实时键位显示…',
        click: () => { void this.requestTypingKeyAccess(); },
      });
    }
    return typingItems;
  }
  private visitItems():Electron.MenuItemConstructorOptions[] {
    const {role,stealth,muted}=this.visits.view;
    if (role==='home') return [];
    return [
      {label:stealth?'恢复联机展示':'隐身暂停',click:()=>{void this.visits.command({op:'stealth',enabled:!stealth}).catch(()=>{});}},
      {label:muted?'恢复轻互动':'静音互动',click:()=>{void this.visits.command({op:'mute',enabled:!muted}).catch(()=>{});}},
      {label:'离开房间',click:()=>this.visits.stop()},
    ];
  }
  private roomItems(): Electron.MenuItemConstructorOptions[] {
    return [
      { label: '指令与语音', click: () => this.show('quick') },
      { type: 'separator' },
      { label: '今日手账', click: () => this.openRoom() },
      { label: '陪伴记忆', click: () => this.openRoom({ page: 'memory' }) },
      { label: '桌宠与感官', click: () => this.openRoom({ page: 'appearance' }) },
      { label: '桌面联机', click: () => this.openRoom({ page: 'visit' }) },
      ...this.visitItems(),
      { label: '设置…', click: () => this.openRoom({ page: 'settings' }) },
      { type: 'separator' },
      { label: '写今日手账', click: () => { this.openRoom(); void this.journal.generateReport().catch(() => undefined); } },
    ];
  }
  private menu() {
    this.tray?.setContextMenu(Menu.buildFromTemplate([
      ...this.roomItems(),
      { label: this.focusState === 'focusing' ? '暂停专注' : this.focusState === 'paused' ? '继续专注' : '开始专注 · 25 分钟', click: () => { void this.focusToggle(); } },
      ...this.dockItems(),
      { label: '桌面闲逛与好奇', type: 'checkbox', checked: this.roamEnabled, click: () => { void this.roamToggle(); } },
      ...this.typingItems(true),
      { label: '显示桌宠', click: () => this.show('pet') },
      { label: '检查更新…', click: () => { this.onCheckUpdates?.(); } },
      { type: 'separator' }, { label: '退出 Lobuddy', click: () => app.quit() },
    ]));
  }
  showPetContextMenu(sender: Electron.WebContents): void {
    const win = BrowserWindow.fromWebContents(sender) ?? this.windows.get('pet');
    const popup = Menu.buildFromTemplate([
      ...this.roomItems(),
      { label: this.focusState === 'focusing' ? '暂停专注' : this.focusState === 'paused' ? '继续专注' : '开始专注 · 25 分钟', click: () => { void this.focusToggle(); } },
      ...this.dockItems(),
      { label: '桌面闲逛与好奇', type: 'checkbox', checked: this.roamEnabled, click: () => { void this.roamToggle(); } },
      ...this.typingItems(false),
      { label: '隐藏桌宠', click: () => this.hide('pet') },
      { type: 'separator' },
      { label: '退出 Lobuddy', click: () => app.quit() },
    ]);
    popup.popup({ window: win && !win.isDestroyed() ? win : undefined });
  }
  private applyPreferences(preferences:CompanionPreferences) {
    const before=this.preferences;
    const changed=before?.dock_mode!==preferences.dock_mode;
    const resized=(before?.scale ?? 1)!==(preferences.scale ?? 1);
    if (changed && before && this.mode==='free') this.savePosition();
    if (changed || resized) this.pauseSenses();
    this.preferences=preferences;
    this.roam.setEnabled(this.roamEnabled && this.mode==='free');
    if (changed) this.menu();
    void this.syncAppIcons(preferences);
    const pet=this.windows.get('pet');
    if (pet && !pet.isDestroyed()) {
      if (!before || changed) pet.setVisibleOnAllWorkspaces(true,{
        visibleOnFullScreen:this.mode!=='window_top',skipTransformProcessType:true,
      });
      if (this.mode!=='window_top') this.setConcealed(false);
      if (!before || changed || resized) {
        const next={...this.soloBounds(pet),...petWindowSize(preferences.scale)};
        if (this.mode==='edge') {
          this.land(edgeLanding(next,this.areas(),false,this.dockEdge));
        } else if (this.mode==='free') {
          const saved=changed ? this.petBounds() : next;
          this.perched=false;
          if (changed) this.dockEdge=null;
          const bounds=this.dockEdge ? resolvePetEdgeDock(saved,this.areas(),{preserveEdge:this.dockEdge}).bounds :
            clampWindow(saved,this.areas());
          this.placePet(bounds);
          this.emitDockState();
        } else if (resized) this.placePet(clampWindow(next,this.areas()));
        this.positionQuick();
      }
      pet.setAlwaysOnTop(preferences.always_on_top ?? true);
    }
    this.syncSenses();
  }
  refreshNow(): void { void this.refresh(); }
  private async refresh() {
    if (this.refreshing) return;
    this.refreshing = true;
    try {
      // Midnight and background outcomes can change the projection without a UI event.
      if (performance.now() >= this.nextCharacterCheck) this.refreshCharacter();
      const [preferences, focus, policy] = await Promise.all([this.service.request('companion.get', {}, crypto.randomUUID()), this.service.request('focus.get', {}, crypto.randomUUID()), this.service.request('companionship.get', {}, crypto.randomUUID())]);
      this.careLimit = policy.daily_limit;
      this.careInterval = policy.interval_minutes*60_000;
      this.dnd=!!policy.do_not_disturb;
      this.presenceMuted = !policy.enabled || !!policy.do_not_disturb || policy.daily_limit === 0;
      let menuDirty = false;
      if (this.focusState !== focus.state) {
        if (this.focusState==='focusing') this.refreshCharacter();
        this.focusState = focus.state;
        menuDirty = true;
      }
      const nextRoam = preferences.roam_enabled ?? true;
      if (this.roamEnabled !== nextRoam) { this.roamEnabled = nextRoam; menuDirty = true; }
      this.roam.setEnabled(this.roamEnabled && this.mode==='free');
      const nextTyping = preferences.typing_companion_enabled ?? true;
      if (this.typingEnabled !== nextTyping) { this.typingEnabled = nextTyping; menuDirty = true; }
      this.typing.setEnabled(this.typingEnabled);
      if (menuDirty) this.menu();
      if (JSON.stringify(preferences)!==JSON.stringify(this.preferences)) this.applyPreferences(preferences);
      else this.syncSenses();
    } catch { /* Renderers expose service errors; never start another runtime. */ }
    finally { this.refreshing = false; }
  }
  start() {
    this.show('pet');
    const icon = nativeImage.createFromPath(join(this.bundle, 'tray.png')).resize({ width: 18, height: 18 });
    this.tray = new Tray(icon); this.tray.setToolTip('Lobuddy'); this.menu();
    this.tray.on('click', () => this.show('quick', true));
    void this.syncAppIcons(this.preferences);
    for (const [key, action] of Object.entries({ 'CommandOrControl+Alt+Space': () => this.show('quick'), 'CommandOrControl+Alt+L': () => this.openRoom(), 'CommandOrControl+Alt+F': () => { void this.focusToggle(); } })) this.shortcuts[key] = globalShortcut.register(key, action);
    const reposition = () => {
      this.pauseSenses();
      const pet = this.windows.get('pet');
      if (pet && !pet.isDestroyed()) {
        if (this.dockEdge) {
          const resolved = resolvePetEdgeDock(this.soloBounds(pet), this.areas(), { preserveEdge: this.dockEdge });
          this.placePet(resolved.bounds);
          this.dockEdge = resolved.edge;
          this.emitDockState();
        } else {
          this.placePet(clampWindow(this.soloBounds(pet), this.areas()));
        }
        this.savePosition();
      }
      this.positionQuick();
      this.syncSenses();
    };
    screen.on('display-added', reposition); screen.on('display-removed', reposition); screen.on('display-metrics-changed', reposition);
    this.journal.start();
    this.presence.start();
    this.timer = setInterval(() => { void this.refresh(); }, 1000);
  }
  stop() { this.stopped=true; clearTimeout(this.groupMotion); this.visits.stop(); this.pauseSenses(); this.presence.stop(); this.journal.stop(); this.typing.stop(); this.roam.stop(); clearInterval(this.timer); this.savePosition(); globalShortcut.unregisterAll(); this.tray?.destroy(); }
}
