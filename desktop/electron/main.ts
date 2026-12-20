import { clipboard, nativeImage, powerMonitor, app, dialog, ipcMain, net, protocol, screen, session, shell, systemPreferences } from 'electron';
import { constants, realpathSync, unlinkSync, writeFileSync } from 'node:fs';
import { open } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import type { ComputerUseConfig, WindowAction } from '../../shared/desktop-api';
import { Windows } from './windows';
import { basename, dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { ParametersByMethod } from '../../shared/desktop-protocol';
import { assetPath, externalURL } from './policy';
import { ServiceClient } from './service-client';
import { desktopStartup } from './startup';
import { configureCredential } from './credential-vault';
import { AppUpdater } from './updater';
import { Guide } from './guide';
import { TaskObserver } from './task-observer';
import { ComputerUseController } from './computer-use';
import { ComputerUseOverlay } from './computer-overlay';
import { EvolveWatchdog } from './evolve-watchdog';

protocol.registerSchemesAsPrivileged([{ scheme: 'lobuddy', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);
app.enableSandbox();
const service = new ServiceClient();
service.on('diagnostic', type => console.error('Business task failed:', type));
let quitting = false;
let askingQuit = false;
let restarting = false;
let windows: Windows;
let computerUse: ComputerUseController | undefined;
let computerOverlay: ComputerUseOverlay | undefined;
if (!app.requestSingleInstanceLock()) app.quit();
function trusted(event: Electron.IpcMainInvokeEvent): void { windows.trusted(event); }

app.whenReady().then(async () => {
  const bundle = join(app.getAppPath(), 'dist');
  const startup = await desktopStartup();
  const data = startup.data;
  const watchdog = new EvolveWatchdog({ dataDir: data });
  const priorRollback = await watchdog.beginBoot();
  if (priorRollback) {
    await dialog.showMessageBox({
      type: priorRollback.rolledBack ? 'warning' : 'error',
      title: 'Lobuddy 自演进看门狗自动回滚',
      message: priorRollback.rolledBack ? '检测到自演进版本启动异常，已自动回滚至稳定版本' : '自演进自动回滚未能完成',
      detail: priorRollback.error ? `${priorRollback.reason}\n${priorRollback.error}` : priorRollback.reason,
      buttons: ['重新启动'],
    });
    if (priorRollback.rolledBack) {
      restarting = true;
      app.relaunch();
      app.quit();
      return;
    }
  }
  const workspace = startup.options.storage?.workspace ?? join(data, 'workspace');
  windows = new Windows(service, bundle, data, workspace);
  computerOverlay = new ComputerUseOverlay(() => { computerUse?.stopByUser('用户点击浮条停止接管'); });
  const observer = new TaskObserver({
    allowed: () => windows.canObserveTasks && Boolean(computerUse?.canReadControls),
    onResult: (value,at) => windows.recordTask(value,at),
    blockedApps: () => computerUse?.blockedApps ?? [],
    tab: name => windows.permittedBrowserTab(name),
  });
  windows.taskMonitor = observer;
  const { GuideRequestSchema } = await import('@lobuddy/contracts');
  const guide = new Guide({
    allowed: () => windows.screenAvailable && Boolean(computerUse?.canGuide),
    esc: () => Boolean(computerUse?.escPressed),
    blockedApps: () => computerUse?.blockedApps ?? [],
    tab: name => windows.permittedBrowserTab(name),
    pet: () => windows.appIconPreview(),
    learn: () => windows.canObserveTasks,
    support: (focus,turn) => windows.taskSupport(focus,turn),
    onPoint: (pid,title,focus) => observer.pointed(pid,title,focus),
    prepare: visual => computerOverlay!.prepareGuide(visual),
    hide: () => computerOverlay?.hideGuide(),
  });
  computerUse = new ComputerUseController({
    guide: request => guide.run(GuideRequestSchema.parse(request)),
    stopGuide: id => guide.stop(id),
    currentTask: () => observer.snapshot(),
    onObserved: (obs,pid) => observer.observed(obs,pid),
    dataDir: data,
    getCompanionName: () => 'Lobuddy',
    getPetIconDataUrl: () => windows.appIconPreview(),
    getScreenSize: () => {
      const bounds = screen.getPrimaryDisplay().bounds;
      return { width: bounds.width, height: bounds.height };
    },
    onStateChange: state => {
      if (state.status==='acting' && state.action!=='wait') observer.automated();
      windows.broadcast('computer:state', state);
    },
    showOverlay: params => computerOverlay?.show(params),
    hideOverlay: () => computerOverlay?.hide(),
    showTargetBadge: params => computerOverlay?.showTargetBadge(params),
    hideTargetBadge: () => computerOverlay?.hideTargetBadge(),
    moveVirtualCursor: params => computerOverlay?.moveVirtualCursor(params),
    hideVirtualCursor: () => computerOverlay?.hideVirtualCursor(),
    showClickEffect: params => computerOverlay?.showClickEffect(params),
    clipboardRead: () => clipboard.readText(),
    clipboardWrite: value => clipboard.writeText(value),
  });
  ipcMain.handle('computer:status', event => { trusted(event); return computerUse!.getSnapshot(); });
  ipcMain.handle('computer:configure', async (event, patch: Partial<ComputerUseConfig>) => {
    trusted(event);
    observer.reset();
    const result = computerUse!.configure(patch ?? {});
    if (service.connected && windows.dailyJournalStatus().config.taskAwareness &&
      (patch?.enabled === false || patch?.blockedApps !== undefined || patch?.visionMode === 'ax_only')) {
      await service.request('journal.revoke',{},crypto.randomUUID()).finally(()=>windows.refreshCharacter(true));
    }
    return result;
  });
  ipcMain.handle('computer:openPermission', (event, kind: unknown) => {
    trusted(event);
    const safeKind = kind === 'screen' ? 'screen' : 'accessibility';
    return computerUse!.openPermissionSettings(safeKind);
  });
  ipcMain.handle('computer:stop', event => {
    trusted(event);
    computerUse!.stopByUser('用户手动停止桌面操作');
  });
  const updater = new AppUpdater({
    currentVersion: app.getVersion(),
    isPackaged: app.isPackaged,
    execPath: process.execPath,
    onState: state => windows.broadcast('app:update', state),
  });
  windows.onCheckUpdates = () => {
    windows.show('manage');
    void updater.checkForUpdates();
  };
  protocol.handle('lobuddy', async request => {
    const url = new URL(request.url);
    if (url.hostname === 'pet-asset') {
      if (!/^\/[a-f0-9]{64}$/.test(url.pathname) || url.search || url.username || url.password || url.port) return new Response('Not found', { status: 404 });
      const id = url.pathname.slice(1);
      try {
        const info = await service.request('companion.get', {}, crypto.randomUUID());
        if (info.image_id !== id && info.avatar_image_id !== id) return new Response('Not found', { status: 404 });
        const file = await open(join(data, 'pet-images', id), constants.O_RDONLY | constants.O_NOFOLLOW);
        try {
          const stat = await file.stat();
          if (!stat.isFile() || stat.size > 5 * 1024 * 1024) throw Error('Invalid asset');
          const bytes = await file.readFile();
          if (createHash('sha256').update(bytes).digest('hex') !== id) throw Error('Invalid asset');
          const type = bytes[0] === 137 ? 'image/png' : bytes[0] === 255 ? 'image/jpeg' : bytes.toString('ascii', 0, 3) === 'GIF' ? 'image/gif' : 'image/webp';
          return new Response(bytes, { headers: { 'Content-Type': type, 'X-Content-Type-Options': 'nosniff' } });
        } finally { await file.close(); }
      } catch { return new Response('Not found', { status: 404 }); }
    }
    try { return net.fetch(pathToFileURL(assetPath(request.url, bundle)).href); }
    catch { return new Response('Not found', { status: 404 }); }
  });
  const mediaOwners = new Set<number>();
  const mediaHooks = new WeakSet<Electron.WebContents>();
  const mediaOwner = (contents: Electron.WebContents | null) => !!contents && mediaOwners.has(contents.id) && windows.isQuick(contents);
  session.defaultSession.setPermissionRequestHandler((contents, permission, callback, details) => {
    const media = details as Electron.MediaAccessPermissionRequest;
    callback(permission === 'media' && mediaOwner(contents) && media.isMainFrame && !!media.mediaTypes?.length && media.mediaTypes.every(type => type === 'audio'));
  });
  session.defaultSession.setPermissionCheckHandler((contents, permission, _origin, details) => permission === 'media' && mediaOwner(contents) && details.isMainFrame && details.mediaType === 'audio');
  ipcMain.handle('voice:permission', async event => {
    if (windows.trusted(event) !== 'quick' || !windows.isQuick(event.sender)) throw Error('Only visible quick chat owns microphone');
    const granted = process.platform !== 'darwin' || await systemPreferences.askForMediaAccess('microphone');
    if (granted && windows.trusted(event) === 'quick') {
      mediaOwners.add(event.sender.id);
      if (!mediaHooks.has(event.sender)) {
        mediaHooks.add(event.sender);
        const id = event.sender.id;
        event.sender.on('did-start-navigation', () => mediaOwners.delete(id));
        event.sender.once('destroyed', () => mediaOwners.delete(id));
        windows.senderWindow(event).on('hide', () => mediaOwners.delete(id));
      }
    }
    return granted;
  });
  ipcMain.handle('courtyard:command', (event,command:unknown)=>windows.courtyardCommand(event,command));
  ipcMain.handle('business:request', (event, method: keyof ParametersByMethod, params: unknown, id: string) => {
    const surface = windows.trusted(event);
    if (method === 'courtyard.album') throw Error('请从小院查看收藏');
    if (method === 'journal.revoke' || method === 'journal.task_support' || method === 'butler.daily_narrative') throw Error('请从日报管理活动记录');
    if (method === 'turn.send' && params && typeof params === 'object' && 'text' in params &&
      typeof params.text === 'string' && /LBY1\.[A-Za-z0-9_-]{51}/.test(params.text)) throw Error('请到小院使用邀请码');
    if (typeof method === 'string' && method.startsWith('growth.') && surface !== 'manage') throw Error('Only the main window owns growth reviews');
    if (['voice.start', 'voice.mute', 'voice.frame', 'voice.poll'].includes(method) && surface !== 'quick') throw Error('Only quick chat owns voice');
    if (method === 'voice.stop') mediaOwners.delete(event.sender.id);
    if (['notification.next', 'notification.displayed'].includes(method)) {
      if (surface !== 'pet') throw Error('Only pet owns notification delivery');
      if (!windows.senderWindow(event).isVisible()) return method === 'notification.next' ? null : { accepted: false };
    }
    if (method === 'companionship.poll') { if (surface !== 'pet') throw Error('Only pet receives proactive invitations'); if (!windows.senderWindow(event).isVisible() || windows.presence.deferringConversation) return null; }
    if (method === 'companion.chatter') { if (surface !== 'pet') throw Error('Only pet requests spontaneous chatter'); }
    if (method === 'companionship.presented') { if (surface !== 'pet' || !windows.senderWindow(event).isVisible()) return {accepted: false}; }
    if (method === 'companionship.accept' && surface !== 'pet') throw Error('Only pet accepts proactive invitations');
    if (method === 'companionship.activity') {
      if (surface === 'pet' || !params || typeof params !== 'object') throw Error('Invalid activity');
      params = { ...params, client: surface === 'manage' ? 'manage' : 'quick' };
    }
    if (['source.import_file', 'runtime.power', 'companionship.trigger', 'companionship.visibility', 'companion.import', 'companion.import_avatar', 'image.import', 'credential.configure'].includes(method)) throw new Error('Use native configuration entry');
    if (method === 'turn.send') windows.flushJournal();
    const result = service.request(method, params, id);
    if (['growth.save','growth.forget','learning.configure','relationship.configure','care.preset','care.update',
         'relationship.forget','relationship.edit','relationship.resolve','session.delete','session.update',
         'memory.delete','memory.save','source.forget','source.correct','source.move','project.edit','project.bind',
         'preference.save','profile.onboarding.save','dialogue.boundary.remove'].includes(method)) {
      void result.then(()=>windows.refreshCharacter(true)).catch(()=>undefined);
    }
    if (method === 'learning.configure' || method === 'relationship.configure' || method === 'care.preset') {
      observer.reset();
      void result.then(()=>windows.refreshRhythmPolicy()).catch(()=>undefined);
    }
    if (method === 'companion.save' || method === 'config.ui.set' || method === 'companionship.configure') {
      void result.then(() => windows.refreshNow()).catch(() => undefined);
    }
    return result;
  });
  ipcMain.handle('credential:configure', (event, account: unknown) => {
    trusted(event);
    if (!['llm_api_key', 'llm_multimodal_api_key', 'fish_api_key', 'typesafe_api_key', 'bocha_api_key', 'tavily_api_key'].includes(String(account))) throw Error('Invalid credential account');
    return configureCredential(startup.vault,String(account));
  });
  ipcMain.handle('app:restart', event => { trusted(event); restarting = true; app.relaunch(); app.quit(); });
  ipcMain.handle('app:updateStatus', event => { trusted(event); return updater.getState(); });
  ipcMain.handle('app:checkUpdates', event => { trusted(event); return updater.checkForUpdates(); });
  ipcMain.handle('app:downloadUpdate', event => { trusted(event); return updater.downloadUpdate(); });
  ipcMain.handle('app:installUpdate', event => {
    trusted(event);
    const result = updater.installAndRestart(() => {
      restarting = true;
      app.quit();
    });
    if (!result.started) {
      const downloaded = updater.getDownloadedPath();
      if (downloaded) {
        shell.showItemInFolder(downloaded);
        return { started: false, revealed: true };
      }
    }
    return result;
  });
  ipcMain.handle('window:action', async (event, action: WindowAction, token?: unknown) => {
    if (token !== undefined && (windows.trusted(event) !== 'pet' || action !== 'chat' ||
        typeof token !== 'string' || !await windows.presence.acceptHandoff(token))) throw Error('草稿已过期');
    return windows.action(event, action);
  });
  ipcMain.handle('pet:presenceAvailability', (event, available: unknown) => {
    if (windows.trusted(event) !== 'pet' || typeof available !== 'boolean') throw Error('无效的桌宠状态');
    windows.setPresenceAvailability(available);
  });
  ipcMain.handle('pet:presenceStatus', event => { trusted(event); return windows.presence.status(); });
  ipcMain.handle('pet:presenceConfigure', async (event, patch: unknown) => {
    if (windows.trusted(event) !== 'manage') throw Error('请从陪伴设置修改');
    windows.presence.configure(patch);
    await windows.refreshRhythmPolicy();
    return windows.presence.status();
  });
  ipcMain.handle('pet:presenceDismissOffer', (event, id: unknown) => {
    if (windows.trusted(event) !== 'pet' || typeof id !== 'string') throw Error('无效的桌宠气泡');
    windows.presence.dismissOffer(id);
  });
  ipcMain.handle('pet:presenceConsumeOffer', (event, token: unknown) => {
    if (windows.trusted(event) !== 'quick' || typeof token !== 'string') throw Error('无效的聊天草稿');
    return windows.presence.hasAcceptedHandoff(token) ? windows.presence.consumeHandoff(token) : null;
  });
  ipcMain.handle('quick:fit', (event, layout: unknown) => windows.fitQuick(event, layout));
  ipcMain.handle('window:status', event => { trusted(event); return windows.status(); });
  ipcMain.handle('pet:hit', (event, interactive: unknown) => windows.hit(event, interactive));
  ipcMain.handle('pet:contextMenu', event => {
    if (windows.trusted(event) !== 'pet') throw Error('Only pet opens pet context menu');
    windows.showPetContextMenu(event.sender);
  });
  ipcMain.handle('pet:atlasHint', (event, hint: unknown) => { trusted(event); return windows.setPetAtlasHint(hint); });
  ipcMain.handle('pet:appIconPreview', event => { trusted(event); return windows.appIconPreview(); });
  ipcMain.handle('pet:typingStatus', event => { trusted(event); return windows.typingStatus(); });
  ipcMain.handle('pet:dockStatus', event => { trusted(event); return windows.petDockStatus(); });
  ipcMain.handle('pet:typingPermission', event => { trusted(event); return windows.requestTypingKeyAccess(); });
  ipcMain.handle('journal:status', event => { trusted(event); return windows.dailyJournalStatus(); });
  ipcMain.handle('journal:configure', (event, patch: unknown) => {
    if (windows.trusted(event) !== 'manage') throw Error('请在主窗口更改日报设置');
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw Error('Invalid journal config');
    if ('taskAwareness' in patch && patch.taskAwareness === true && !computerUse?.canReadControls) {
      throw Error('请先在「桌面操作」中开启辅助功能');
    }
    observer.reset();
    guide.stop();
    return windows.dailyJournalConfigure(patch as Record<string, unknown>);
  });
  ipcMain.handle('journal:reportList', event => { trusted(event); return windows.dailyReportList(); });
  ipcMain.handle('journal:reportRead', (event, day: unknown) => {
    trusted(event);
    if (typeof day !== 'string') throw Error('Invalid report day');
    return windows.dailyReportRead(day);
  });
  ipcMain.handle('journal:reportGenerate', (event, day: unknown) => {
    trusted(event);
    if (day !== undefined && typeof day !== 'string') throw Error('Invalid report day');
    return windows.dailyReportGenerate(day);
  });
  ipcMain.handle('journal:reportOpenFolder', (event, day: unknown) => {
    trusted(event);
    if (day !== undefined && typeof day !== 'string') throw Error('Invalid report day');
    return windows.dailyReportOpenFolder(day);
  });
  ipcMain.handle('source:pick', async (event, options: unknown) => {
    trusted(event);
    if (!options || typeof options !== 'object' || Array.isArray(options)) throw Error('Invalid share scope');
    const result = await dialog.showOpenDialog(windows.senderWindow(event), { title: '分享文本文件（不超过 100 KB）', properties: ['openFile'], filters: [{ name: '文本资料', extensions: ['txt', 'md', 'csv', 'json', 'log'] }] });
    if (result.canceled || !result.filePaths[0]) return null;
    trusted(event);
    return service.request('source.import_file', { ...options, kind: 'file', text: '', locator: join(realpathSync(dirname(result.filePaths[0])), basename(result.filePaths[0])) } as ParametersByMethod['source.import_file'], crypto.randomUUID());
  });
  ipcMain.handle('pet:pick', async event => {
    trusted(event);
    const result = await dialog.showOpenDialog(windows.senderWindow(event), { title: '选择宠物图片或精灵图（不超过 5 MB）', properties: ['openFile'], filters: [{ name: '图片与动图', extensions: ['png', 'apng', 'jpg', 'jpeg', 'gif', 'webp'] }] });
    if (result.canceled || !result.filePaths[0]) return null;
    trusted(event);
    const saved = await service.request('companion.import', { path: result.filePaths[0] }, crypto.randomUUID());
    windows.refreshNow();
    return saved;
  });
  ipcMain.handle('pet:pickAvatar', async event => {
    trusted(event);
    const result = await dialog.showOpenDialog(windows.senderWindow(event), { title: '选择聊天头像图片（不超过 5 MB）', properties: ['openFile'], filters: [{ name: '图片与动图', extensions: ['png', 'apng', 'jpg', 'jpeg', 'gif', 'webp'] }] });
    if (result.canceled || !result.filePaths[0]) return null;
    trusted(event);
    return service.request('companion.import_avatar', { path: result.filePaths[0] }, crypto.randomUUID());
  });
  const importNormalizedPng = async (pngBytes: Buffer) => {
    if (!pngBytes.length || pngBytes.length > 25 * 1024 * 1024) throw Error('图片无效或超过大小限制');
    const tempPath = join(tmpdir(), `lobuddy-img-${crypto.randomUUID()}.png`);
    try {
      writeFileSync(tempPath, pngBytes, { mode: 0o600 });
      return await service.request('image.import', { path: tempPath }, crypto.randomUUID());
    } finally {
      try { unlinkSync(tempPath); } catch { /* ignore */ }
    }
  };
  ipcMain.handle('image:pick', async event => {
    trusted(event);
    const result = await dialog.showOpenDialog(windows.senderWindow(event), {
      title: '选择图片',
      properties: ['openFile'],
      filters: [{ name: '图片', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'heic', 'bmp', 'tiff'] }],
    });
    if (result.canceled || !result.filePaths[0]) return null;
    trusted(event);
    const selectedPath = result.filePaths[0];
    try {
      return await service.request('image.import', { path: selectedPath }, crypto.randomUUID());
    } catch {
      // Fallback: normalize mismatched extension / HEIC / EXIF-warning images via Electron nativeImage
      const img = nativeImage.createFromPath(selectedPath);
      if (img.isEmpty()) throw Error('图片无法读取，请确认格式、大小和尺寸。');
      return importNormalizedPng(img.toPNG());
    }
  });
  ipcMain.handle('image:importData', async (event, base64Data: unknown) => {
    trusted(event);
    if (typeof base64Data !== 'string' || !base64Data.length || base64Data.length > 28_000_000) {
      throw Error('图片数据无效');
    }
    const clean = base64Data.replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, '');
    const raw = Buffer.from(clean, 'base64');
    const img = nativeImage.createFromBuffer(raw);
    if (img.isEmpty()) throw Error('粘贴的图片无法解析');
    return importNormalizedPng(img.toPNG());
  });
  ipcMain.handle('external:open', (event, url: unknown) => { trusted(event); return shell.openExternal(externalURL(url)); });
  service.on('event', event => {
    windows.broadcast('business:event', event);
    if (event.kind === 'config.changed') windows.refreshNow();
    if (['turn.completed','turn.cancelled','turn.failed','config.changed'].includes(event.kind)) windows.refreshCharacter();
  });
  service.on('status', connected => {
    guide.stop();
    observer.reset();
    windows.broadcast('business:status', connected);
    windows.refreshCharacter(true);
    void windows.refreshRhythmPolicy();
  });
  service.start({
    ...startup.options,
    attachComputerUsePort: port => computerUse?.attachPort(port),
  });
  windows.start();
  observer.start();
  app.on('will-quit',()=>{ guide.stop(); observer.close(); });
  screen.on('display-metrics-changed',()=>guide.stop());
  screen.on('display-removed',()=>guide.stop());
  if (app.isPackaged && process.env.LOBUDDY_DISABLE_UPDATE_CHECK !== '1') {
    setTimeout(() => { void updater.checkForUpdates(); }, 15_000).unref();
  }
  powerMonitor.on('lock-screen',()=>{ observer.reset(); guide.stop(); windows.interrupt('lock',true); });
  powerMonitor.on('unlock-screen',()=>windows.interrupt('lock',false));
  powerMonitor.on('suspend', () => { observer.reset(); guide.stop(); windows.interrupt('sleep',true); void service.request('runtime.power', { suspended: true }, crypto.randomUUID()).catch(() => undefined); });
  powerMonitor.on('resume', () => { windows.interrupt('sleep',false); void service.request('runtime.power', { suspended: false }, crypto.randomUUID()).catch(() => undefined); });
  const handshake = service.handshake();
  void watchdog.monitorStartup(handshake, () => service.connected).then(async outcome => {
    if (!outcome) return;
    await dialog.showMessageBox({
      type: outcome.rolledBack ? 'warning' : 'error',
      title: 'Lobuddy 自演进看门狗自动回滚',
      message: outcome.rolledBack ? '自演进版本启动健康检查未通过，已自动回滚' : '自演进自动回滚未能完成',
      detail: outcome.error ? `${outcome.reason}\n${outcome.error}` : outcome.reason,
      buttons: ['立即重启'],
    });
    if (outcome.rolledBack) {
      restarting = true;
      app.relaunch();
      app.quit();
    }
  });
  try { await handshake; } catch { /* Health requests display the disconnected state. */ }
}).catch(() => {
  dialog.showErrorBox('Lobuddy 启动未完成','资料或系统凭据未能安全读取。原资料已保留，请确认旧版已经退出，并检查钥匙串授权后重试。');
  app.exit(1);
});
app.on('second-instance', () => windows?.show('manage'));
app.on('activate', () => windows?.show('manage'));
app.on('window-all-closed', () => { /* Explicit quit owns shutdown; closed windows leave the tray running. */ });
app.on('before-quit', event => {
  if (quitting) return;
  event.preventDefault();
  if (askingQuit) return;
  askingQuit = true;
  void (async () => {
    let pending = 0;
    if (service.connected && !restarting) {
      try { pending = (await service.request('delegation.list', {}, crypto.randomUUID())).filter(value => !['completed', 'cancelled', 'failed'].includes(value.status || 'draft')).length; }
      catch { /* A disconnected service cannot execute unattended work. */ }
    }
    if (pending) {
      const choice = await dialog.showMessageBox({ type: 'info', title: '退出 Lobuddy', message: `还有 ${pending} 项未结束的委托`, detail: '退出后停止执行和采音。提醒将在下次启动时按逾期规则处理；结果未知的写操作不会重放。', buttons: ['退出', '留在托盘'], defaultId: 0, cancelId: 0 });
      if (choice.response !== 0) return;
    }
    quitting = true; computerUse?.close(); computerOverlay?.destroy(); windows?.stop();
    await service.denyApprovals(); await service.stop(); app.quit();
  })().catch(() => {
    quitting = true; computerUse?.close(); computerOverlay?.destroy(); windows?.stop();
    void service.stop().finally(() => app.quit());
  }).finally(() => { askingQuit = false; });
});
