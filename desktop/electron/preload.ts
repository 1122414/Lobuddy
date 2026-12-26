import { contextBridge, ipcRenderer } from 'electron';
import type { AppUpdateState, ComputerUseConfig, ComputerUseLiveState, DailyJournalConfig, DailyReportEntry, DesktopAPI, PetDockState, PetPresenceState, PetRoamState, PetStageCue, PetTypingState, RestReminderEvent, RoomTarget } from '../../shared/desktop-api';
import type { ServiceEvent } from '../../shared/desktop-protocol';

// The first open can arrive before React mounts, including after a reload.
let compactQuick: boolean | undefined;
const quickListeners = new Set<(compact: boolean) => void>();
ipcRenderer.on('quick:open', (_event, compact: boolean) => {
  compactQuick = compact;
  quickListeners.forEach(listener => listener(compact));
});

let pendingRoom: RoomTarget | undefined;
const roomListeners = new Set<(target: RoomTarget) => void>();
ipcRenderer.on('room:open', (_event, target: RoomTarget) => {
  if (!roomListeners.size) pendingRoom = target;
  roomListeners.forEach(listener => listener(target));
});

let currentStage:PetStageCue|undefined;
const stageListeners=new Set<(cue:PetStageCue)=>void>();
ipcRenderer.on('pet:stage',(_event,cue:PetStageCue)=>{
  currentStage=cue;
  stageListeners.forEach(listener=>listener(cue));
});

const api: DesktopAPI = {
  visit:command=>ipcRenderer.invoke('visit:command',command),
  visitInteract:command=>ipcRenderer.invoke('pet:interact',command),
  onVisitHistoryChanged:listener=>{
    const changed=()=>listener();
    ipcRenderer.on('visit:historyChanged',changed);
    return ()=>{ipcRenderer.removeListener('visit:historyChanged',changed);};
  },
  visitHistory:command=>ipcRenderer.invoke('visit:history',command),
  onVisitChanged:listener=>{
    const changed=(_:Electron.IpcRendererEvent,view:Parameters<typeof listener>[0])=>listener(view);
    ipcRenderer.on('visit:changed',changed);
    return ()=>{ipcRenderer.removeListener('visit:changed',changed);};
  },
  onVisitGesture:listener=>{
    const gesture=(_:Electron.IpcRendererEvent,event:Parameters<typeof listener>[0])=>listener(event);
    ipcRenderer.on('visit:gesture',gesture);
    return ()=>{ipcRenderer.removeListener('visit:gesture',gesture);};
  },
  onMilestonesChanged: listener=>{
    const changed=()=>listener();
    ipcRenderer.on('milestones:changed',changed);
    return ()=>{ ipcRenderer.removeListener('milestones:changed',changed); };
  },
  onPetStage: listener=>{
    stageListeners.add(listener);
    if(currentStage) listener(currentStage);
    return ()=>{ stageListeners.delete(listener); };
  },
  onQuickOpen: listener => {
    quickListeners.add(listener);
    if (compactQuick !== undefined) listener(compactQuick);
    return () => { quickListeners.delete(listener); };
  },
  fitQuick: layout => ipcRenderer.invoke('quick:fit', layout),
  openRoom: target => ipcRenderer.invoke('room:open', target),
  onRoomOpen: listener => {
    roomListeners.add(listener);
    if (pendingRoom) {
      listener(pendingRoom);
      pendingRoom = undefined;
    }
    return () => { roomListeners.delete(listener); };
  },
  onVoiceStop: listener => {
    const handler = () => listener();
    ipcRenderer.on('voice:stop', handler);
    return () => { ipcRenderer.removeListener('voice:stop', handler); };
  },
  onPetPresence: listener => {
    const handler = (_event: Electron.IpcRendererEvent, state: PetPresenceState) => listener(state);
    ipcRenderer.on('pet:presence', handler);
    return () => { ipcRenderer.removeListener('pet:presence', handler); };
  },
  petPresenceAvailability: available => ipcRenderer.invoke('pet:presenceAvailability', available),
  petPresenceStatus: () => ipcRenderer.invoke('pet:presenceStatus'),
  petPresenceConfigure: patch => ipcRenderer.invoke('pet:presenceConfigure', patch),
  petPresenceDismissOffer: id => ipcRenderer.invoke('pet:presenceDismissOffer', id),
  petPresenceConsumeOffer: token => ipcRenderer.invoke('pet:presenceConsumeOffer', token),
  onPetRoam: listener => {
    const handler = (_event: Electron.IpcRendererEvent, state: PetRoamState) => listener(state);
    ipcRenderer.on('pet:roam', handler);
    return () => { ipcRenderer.removeListener('pet:roam', handler); };
  },
  onPetDock: listener => {
    const handler = (_event: Electron.IpcRendererEvent, state: PetDockState) => listener(state);
    ipcRenderer.on('pet:dock', handler);
    return () => { ipcRenderer.removeListener('pet:dock', handler); };
  },
  onPetTyping: listener => {
    const handler = (_event: Electron.IpcRendererEvent, state: PetTypingState) => listener(state);
    ipcRenderer.on('pet:typing', handler);
    return () => { ipcRenderer.removeListener('pet:typing', handler); };
  },
  onAppUpdate: listener => {
    const handler = (_event: Electron.IpcRendererEvent, state: AppUpdateState) => listener(state);
    ipcRenderer.on('app:update', handler);
    return () => { ipcRenderer.removeListener('app:update', handler); };
  },
  onDailyReportReady: listener => {
    const handler = (_event: Electron.IpcRendererEvent, entry: DailyReportEntry) => listener(entry);
    ipcRenderer.on('butler:dailyReport', handler);
    return () => { ipcRenderer.removeListener('butler:dailyReport', handler); };
  },
  onRestReminder: listener => {
    const handler = (_event: Electron.IpcRendererEvent, event: RestReminderEvent) => listener(event);
    ipcRenderer.on('butler:restReminder', handler);
    return () => { ipcRenderer.removeListener('butler:restReminder', handler); };
  },
  onComputerUseState: listener => {
    const handler = (_event: Electron.IpcRendererEvent, state: ComputerUseLiveState) => listener(state);
    ipcRenderer.on('computer:state', handler);
    return () => { ipcRenderer.removeListener('computer:state', handler); };
  },
  typingStatus: () => ipcRenderer.invoke('pet:typingStatus'),
  petDockStatus: () => ipcRenderer.invoke('pet:dockStatus'),
  requestTypingKeyAccess: () => ipcRenderer.invoke('pet:typingPermission'),
  updateStatus: () => ipcRenderer.invoke('app:updateStatus'),
  checkForUpdates: () => ipcRenderer.invoke('app:checkUpdates'),
  downloadUpdate: () => ipcRenderer.invoke('app:downloadUpdate'),
  installUpdate: () => ipcRenderer.invoke('app:installUpdate'),
  dailyJournalStatus: () => ipcRenderer.invoke('journal:status'),
  dailyJournalConfigure: (patch: Partial<DailyJournalConfig>) => ipcRenderer.invoke('journal:configure', patch),
  dailyReportList: () => ipcRenderer.invoke('journal:reportList'),
  dailyReportRead: (day: string) => ipcRenderer.invoke('journal:reportRead', day),
  dailyReportGenerate: (day?: string) => ipcRenderer.invoke('journal:reportGenerate', day),
  dailyReportOpenFolder: (day?: string) => ipcRenderer.invoke('journal:reportOpenFolder', day),
  computerUseStatus: () => ipcRenderer.invoke('computer:status'),
  computerUseConfigure: (patch: Partial<ComputerUseConfig>) => ipcRenderer.invoke('computer:configure', patch),
  computerUseOpenPermission: (kind: 'screen' | 'accessibility') => ipcRenderer.invoke('computer:openPermission', kind),
  computerUseStop: () => ipcRenderer.invoke('computer:stop'),
  voicePermission: () => ipcRenderer.invoke("voice:permission"),
  pickSource: options => ipcRenderer.invoke("source:pick", options),
  windowAction: (action, token) => ipcRenderer.invoke('window:action', action, token),
  windowStatus: () => ipcRenderer.invoke('window:status'),
  petHitTest: interactive => ipcRenderer.invoke('pet:hit', interactive),
  petContextMenu: () => ipcRenderer.invoke('pet:contextMenu'),
  setPetAtlasHint: hint => ipcRenderer.invoke('pet:atlasHint', hint),
  petAppIconPreview: () => ipcRenderer.invoke('pet:appIconPreview'),
  pickPet: () => ipcRenderer.invoke('pet:pick'),
  pickAvatar: () => ipcRenderer.invoke('pet:pickAvatar'),
  configureCredential: account => ipcRenderer.invoke('credential:configure', account),
  restart: () => ipcRenderer.invoke('app:restart'),
  pickImage: () => ipcRenderer.invoke('image:pick'),
  importImageData: base64Data => ipcRenderer.invoke('image:importData', base64Data),
  request: (method, params, id) => ipcRenderer.invoke('business:request', method, params, id),
  subscribe: listener => {
    const handler = (_event: Electron.IpcRendererEvent, event: ServiceEvent) => listener(event);
    ipcRenderer.on('business:event', handler);
    return () => { ipcRenderer.removeListener('business:event', handler); };
  },
  onStatus: listener => {
    const handler = (_event: Electron.IpcRendererEvent, connected: boolean) => listener(connected);
    ipcRenderer.on('business:status', handler);
    return () => { ipcRenderer.removeListener('business:status', handler); };
  },
  openExternal: url => ipcRenderer.invoke('external:open', url),
};
contextBridge.exposeInMainWorld('lobuddy', api);
