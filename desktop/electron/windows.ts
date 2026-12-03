import { app, BrowserWindow, globalShortcut, Menu, nativeImage, screen, shell, Tray } from 'electron';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { CompanionPreferences } from '../../shared/desktop-protocol';
import type { DailyJournalConfig, DailyJournalSnapshot, DailyReportDocument, DailyReportEntry, PetAtlasHint, PetDockEdge, PetDockState, PetTypingState, WindowAction, WindowStatus } from '../../shared/desktop-api';
import { clampWindow, chatBounds, resolvePetEdgeDock, type Rect } from './geometry';
import { DailyJournalService } from './daily-journal';
import { petIconSignature, renderPetAppIcons, validatePetAtlasHint } from './pet-icon';
import { PetRoamController } from './pet-roam';
import { ServiceClient } from './service-client';
import { TypingTracker } from './typing-tracker';

type Surface = 'manage' | 'quick' | 'pet';
export const windowURL = (surface: Surface) => 'lobuddy://app/index.html' + (surface === 'manage' ? '' : `?surface=${surface}`);

export class Windows {
  private windows = new Map<Surface, BrowserWindow>();
  private tray?: Tray;
  private timer?: ReturnType<typeof setInterval>;
  private refreshing = false;
  private preferences?: CompanionPreferences;
  private focusState = 'idle';
  private roamEnabled = true;
  private typingEnabled = true;
  private lastTrayTypingBucket = -1;
  private dockEdge: PetDockEdge = null;
  private drag?: { cursor: Electron.Point; bounds: Rect };
  private shortcuts: Record<string, boolean> = {};
  private readonly stateFile: string;
  private readonly data: string;
  private readonly roam: PetRoamController;
  private readonly typing: TypingTracker;
  private readonly journal: DailyJournalService;
  private atlasHint?: PetAtlasHint;
  private iconSignature = '';
  private appIconDataUrl: string | null = null;
  private iconSyncPending?: Promise<void>;
  onCheckUpdates?: () => void;
  constructor(private service: ServiceClient, private bundle: string, data: string, workspace?: string) {
    this.data = data;
    this.stateFile = join(data, 'window-state.json');
    this.typing = new TypingTracker({
      dataDir: data,
      onKeystrokeDelta: (delta, kpm) => {
        this.journal?.recordKeystrokes(delta, kpm);
      },
      onState: state => {
        this.broadcast('pet:typing', state);
        const bucket = state.todayCount === 0 ? 0 : Math.floor(state.todayCount / 50) + 1;
        if (bucket !== this.lastTrayTypingBucket) {
          this.lastTrayTypingBucket = bucket;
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
      fetchNarrative: payload => this.service.request('butler.daily_narrative', payload as Parameters<ServiceClient['request']>[1] as never, crypto.randomUUID()),
      onReportGenerated: entry => {
        this.broadcast('butler:dailyReport', entry);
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
        if (!pet || pet.isDestroyed() || !pet.isVisible() || this.drag) return;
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
          Boolean(this.drag) ||
          this.dockEdge !== null ||
          !pet ||
          pet.isDestroyed() ||
          !pet.isVisible() ||
          Boolean(quick && !quick.isDestroyed() && quick.isVisible()) ||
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
  private areas() { return screen.getAllDisplays().map(display => display.workArea); }
  private petBounds(): Rect {
    const area = screen.getPrimaryDisplay().workArea;
    let bounds = { x: area.x + area.width - 330, y: area.y + area.height - 370, width: 300, height: 340 };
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
      pet.webContents.send('pet:dock', { edge: this.dockEdge } satisfies PetDockState);
    }
  }
  private savePosition() {
    const pet = this.windows.get('pet');
    if (!pet || pet.isDestroyed()) return;
    const { x, y } = pet.getBounds();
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
  isQuick(contents: Electron.WebContents) { return !!this.windows.get('quick')?.isVisible() && this.windows.get('quick')?.webContents === contents && contents.getURL() === windowURL('quick'); }
  senderWindow(event: Electron.IpcMainInvokeEvent): BrowserWindow { return this.windows.get(this.trusted(event))!; }
  broadcast(channel: string, value: unknown) {
    for (const window of this.windows.values()) if (!window.isDestroyed()) window.webContents.send(channel, value);
  }
  show(surface: Surface): BrowserWindow {
    let window = this.windows.get(surface);
    if (window) {
      if (surface === 'pet') window.showInactive();
      else { if (surface === 'quick') window.setBounds(chatBounds(this.show('pet').getBounds(), this.areas())); window.show(); window.focus(); }
      return window;
    }
    const manage = surface === 'manage', pet = surface === 'pet';
    const macVibrancy = manage && process.platform === 'darwin';
    const geometry = pet ? this.petBounds() : surface === 'quick' ? chatBounds(this.show('pet').getBounds(), this.areas()) : { width: 1200, height: 800 };
    window = new BrowserWindow({
      title: manage ? 'Lobuddy' : pet ? 'Lobuddy 桌宠' : 'Lobuddy 快速聊天', ...geometry,
      minWidth: manage ? 900 : undefined, minHeight: manage ? 620 : undefined,
      frame: manage, transparent: !manage,
      backgroundColor: macVibrancy ? '#00000000' : manage ? '#f7f9fa' : '#00000000',
      vibrancy: macVibrancy ? 'sidebar' : undefined,
      visualEffectState: macVibrancy ? 'active' : undefined,
      titleBarStyle: manage ? 'hiddenInset' : undefined, trafficLightPosition: manage ? { x: 20, y: 18 } : undefined,
      resizable: manage, maximizable: manage, fullscreenable: manage, focusable: !pet,
      skipTaskbar: !manage, alwaysOnTop: !manage, hasShadow: !pet, show: false,
      webPreferences: { preload: join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true, webviewTag: false },
    });
    if (pet) this.preferences = undefined;
    const owned = window;
    this.windows.set(surface, window);
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    window.webContents.on('will-navigate', event => event.preventDefault());
    const endVoice = () => { if (surface === 'quick') { owned.webContents.send('voice:stop'); void this.service.request('voice.stop', {}, crypto.randomUUID()).catch(() => undefined); } };
    const endDelivery = () => { if (pet) void this.service.request('companionship.visibility',{visible:false},crypto.randomUUID()).catch(() => undefined); };
    window.on('hide',endDelivery);
    window.on('closed',endDelivery);
    window.webContents.on('render-process-gone',endDelivery);
    window.on('hide', endVoice);
    let loaded = false;
    window.webContents.on('did-start-loading', () => { if (loaded) { void this.service.denyApprovals(); endVoice(); } });
    window.webContents.on('did-finish-load', () => { loaded = true; });
    window.webContents.on('render-process-gone', () => { void this.service.denyApprovals(); endVoice(); });
    if (!pet) window.on('focus', () => { void this.service.request('companionship.trigger', { event: 'app_returned' }, crypto.randomUUID()).catch(() => undefined); });
    window.on('close', () => { endVoice(); void this.service.denyApprovals(); if (pet) this.savePosition(); });
    window.on('closed', () => { this.windows.delete(surface); });
    window.once('ready-to-show', () => { if (pet) { owned.showInactive(); this.emitDockState(); void this.refresh(); } else owned.show(); });
    if (pet) { window.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true }); window.setIgnoreMouseEvents(true, { forward: true }); }
    void window.loadURL(windowURL(surface));
    return window;
  }
  hit(event: Electron.IpcMainInvokeEvent, interactive: unknown) {
    if (this.trusted(event) !== 'pet' || typeof interactive !== 'boolean') throw Error('Invalid hit test');
    this.windows.get('pet')!.setIgnoreMouseEvents(!interactive, { forward: true });
  }
  action(event: Electron.IpcMainInvokeEvent, action: WindowAction) {
    const surface = this.trusted(event);
    switch (action) {
      case 'chat': this.roam.notifyUserInteraction(15_000); this.show('quick'); break;
      case 'manage': this.show('manage'); break;
      case 'pet': this.show('pet'); break;
      case 'hide': this.windows.get(surface)!.hide(); void this.service.denyApprovals(); break;
      case 'drag-start':
        if (surface !== 'pet') throw Error('Only pet can drag');
        this.roam.notifyUserInteraction(18_000);
        this.drag = { cursor: screen.getCursorScreenPoint(), bounds: this.windows.get('pet')!.getBounds() }; break;
      case 'drag-move':
        if (surface !== 'pet' || !this.drag) return;
        {
          const cursor = screen.getCursorScreenPoint();
          const nextRaw = {
            ...this.drag.bounds,
            x: this.drag.bounds.x + cursor.x - this.drag.cursor.x,
            y: this.drag.bounds.y + cursor.y - this.drag.cursor.y,
          };
          this.windows.get('pet')!.setBounds(clampWindow(nextRaw, this.areas(), cursor));
        }
        break;
      case 'drag-end':
        if (surface !== 'pet') throw Error('Only pet can drag');
        {
          const pet = this.windows.get('pet');
          const hadDrag = Boolean(this.drag);
          this.drag = undefined;
          if (pet && !pet.isDestroyed() && hadDrag) {
            const cursor = screen.getCursorScreenPoint();
            const resolved = resolvePetEdgeDock(pet.getBounds(), this.areas(), { cursor });
            pet.setBounds(resolved.bounds);
            this.dockEdge = resolved.edge;
            this.emitDockState();
          }
          this.savePosition();
          this.roam.notifyUserInteraction(18_000);
        }
        break;
      default: throw Error('Invalid window action');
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
  typingStatus(): PetTypingState { return this.typing.getState(); }
  petDockStatus(): PetDockState { return { edge: this.dockEdge }; }
  dailyJournalStatus(): DailyJournalSnapshot { return this.journal.getSnapshot(); }
  dailyJournalConfigure(patch: Partial<DailyJournalConfig>): DailyJournalConfig { return this.journal.configure(patch); }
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
    catch { this.show('manage'); }
  }
  private async roamToggle() {
    const next = !this.roamEnabled;
    try {
      const current = this.preferences ?? await this.service.request('companion.get', {}, crypto.randomUUID());
      const saved = await this.service.request('companion.save', { ...current, roam_enabled: next }, crypto.randomUUID());
      this.preferences = saved;
      this.roamEnabled = saved.roam_enabled ?? true;
      this.roam.setEnabled(this.roamEnabled);
      this.menu();
    } catch {
      this.show('manage');
    }
  }
  private async typingToggle() {
    const next = !this.typingEnabled;
    try {
      const current = this.preferences ?? await this.service.request('companion.get', {}, crypto.randomUUID());
      const saved = await this.service.request('companion.save', { ...current, typing_companion_enabled: next }, crypto.randomUUID());
      this.preferences = saved;
      this.typingEnabled = saved.typing_companion_enabled ?? true;
      this.typing.setEnabled(this.typingEnabled);
      this.menu();
    } catch {
      this.show('manage');
    }
  }
  private menu() {
    const typingState = this.typing.getState();
    const todayTyping = typingState.todayCount;
    const typingItems: Electron.MenuItemConstructorOptions[] = [
      { label: todayTyping > 0 ? `打字陪伴（今日 ${todayTyping} 键）` : '打字陪伴与按键统计', type: 'checkbox', checked: this.typingEnabled, click: () => { void this.typingToggle(); } },
    ];
    if (this.typingEnabled && process.platform === 'darwin' && !typingState.keyDetailAccess) {
      typingItems.push({
        label: '授权实时键位显示（输入监控）…',
        click: () => { void this.requestTypingKeyAccess(); },
      });
    }
    this.tray?.setContextMenu(Menu.buildFromTemplate([
      { label: '快速聊天', click: () => this.show('quick') }, { label: '管理窗口', click: () => this.show('manage') },
      { label: '立即生成今日管家日报', click: () => { this.show('manage'); void this.journal.generateReport(); } },
      { label: this.focusState === 'focusing' ? '暂停专注' : this.focusState === 'paused' ? '继续专注' : '开始专注 · 25 分钟', click: () => { void this.focusToggle(); } },
      { label: '桌面闲逛与好奇', type: 'checkbox', checked: this.roamEnabled, click: () => { void this.roamToggle(); } },
      ...typingItems,
      { label: '显示桌宠', click: () => this.show('pet') },
      { label: '检查更新…', click: () => { this.onCheckUpdates?.(); } },
      { type: 'separator' }, { label: '退出 Lobuddy', click: () => app.quit() },
    ]));
  }
  refreshNow(): void { void this.refresh(); }
  private async refresh() {
    if (this.refreshing) return;
    this.refreshing = true;
    try {
      const [preferences, focus] = await Promise.all([this.service.request('companion.get', {}, crypto.randomUUID()), this.service.request('focus.get', {}, crypto.randomUUID())]);
      let menuDirty = false;
      if (this.focusState !== focus.state) { this.focusState = focus.state; menuDirty = true; }
      const nextRoam = preferences.roam_enabled ?? true;
      if (this.roamEnabled !== nextRoam) { this.roamEnabled = nextRoam; menuDirty = true; }
      this.roam.setEnabled(this.roamEnabled);
      const nextTyping = preferences.typing_companion_enabled ?? true;
      if (this.typingEnabled !== nextTyping) { this.typingEnabled = nextTyping; menuDirty = true; }
      this.typing.setEnabled(this.typingEnabled);
      if (menuDirty) this.menu();
      const pet = this.windows.get('pet');
      if (JSON.stringify(preferences) !== JSON.stringify(this.preferences)) {
        this.preferences = preferences;
        void this.syncAppIcons(preferences);
        if (pet) {
          const scale = preferences.scale ?? 1;
          const nextSize = { ...pet.getBounds(), width: Math.max(300, Math.round(192 * scale + 72)), height: Math.max(340, Math.round(180 * scale + 168)) };
          if (this.dockEdge) {
            const resolved = resolvePetEdgeDock(nextSize, this.areas(), { preserveEdge: this.dockEdge });
            pet.setBounds(resolved.bounds);
          } else {
            pet.setBounds(clampWindow(nextSize, this.areas()));
          }
          pet.setAlwaysOnTop(preferences.always_on_top ?? true);
        }
      }
    } catch { /* Renderers expose service errors; never start another runtime. */ }
    finally { this.refreshing = false; }
  }
  start() {
    const manage = this.show('manage');
    manage.webContents.once('did-finish-load', () => this.show('pet'));
    const icon = nativeImage.createFromPath(join(this.bundle, 'tray.png')).resize({ width: 18, height: 18 });
    this.tray = new Tray(icon); this.tray.setToolTip('Lobuddy'); this.menu();
    this.tray.on('click', () => this.show('quick'));
    void this.syncAppIcons(this.preferences);
    for (const [key, action] of Object.entries({ 'CommandOrControl+Alt+Space': () => this.show('quick'), 'CommandOrControl+Alt+L': () => this.show('manage'), 'CommandOrControl+Alt+F': () => { void this.focusToggle(); } })) this.shortcuts[key] = globalShortcut.register(key, action);
    const reposition = () => {
      const pet = this.windows.get('pet');
      if (pet && !pet.isDestroyed()) {
        if (this.dockEdge) {
          const resolved = resolvePetEdgeDock(pet.getBounds(), this.areas(), { preserveEdge: this.dockEdge });
          pet.setBounds(resolved.bounds);
          this.dockEdge = resolved.edge;
          this.emitDockState();
        } else {
          pet.setBounds(clampWindow(pet.getBounds(), this.areas()));
        }
        this.savePosition();
      }
      const quick = this.windows.get('quick');
      if (quick && !quick.isDestroyed()) quick.setBounds(clampWindow(quick.getBounds(), this.areas()));
    };
    screen.on('display-added', reposition); screen.on('display-removed', reposition); screen.on('display-metrics-changed', reposition);
    this.journal.start();
    this.timer = setInterval(() => { void this.refresh(); }, 1000);
  }
  stop() { this.journal.stop(); this.typing.stop(); this.roam.stop(); clearInterval(this.timer); this.savePosition(); globalShortcut.unregisterAll(); this.tray?.destroy(); }
}
