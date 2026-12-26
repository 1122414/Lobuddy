import { z } from 'zod';
import type { VisitStage, VisitView, VisitEvent, VisitCommand, VisitHistoryCommand } from './desktop-visit';
import type { ResultsByMethod } from '@lobuddy/contracts' with { 'resolution-mode': 'import' };
import type { SourceShare, SourceView, CompanionPreferences, ImageInfo, ParametersByMethod, ServiceEvent } from './desktop-protocol';
export type { ResultsByMethod };
export type Approval = ResultsByMethod['approval.list'][number];
export type Health = ResultsByMethod['service.health'];
export type Focus = ResultsByMethod['focus.get'];

export interface WindowStatus { shortcuts: Record<string, boolean>; petVisible: boolean }
export type QuickLayout = 'line' | 'reply' | 'reader';
export const RoomTargetSchema = z.union([
  z.strictObject({ page:z.literal('visit'),to:z.int().min(0).max(0x7fffffff) }),
  z.strictObject({ page: z.literal('daily-report'), day: z.iso.date().optional() }),
  z.strictObject({ page: z.enum(['memory', 'appearance', 'visit', 'settings', 'models', 'updates', 'notifications']) }),
]);
export type RoomTarget = z.infer<typeof RoomTargetSchema>;
export type WindowAction = 'whisper' | 'chat' | 'reader' | 'manage' | 'hide' | 'pet' | 'drag-start' | 'drag-move' | 'drag-end';
export interface PetAtlasHint {
  imageId: string;
  mode: 'auto' | 'single' | 'atlas-8x11' | 'atlas-custom';
  cols?: number;
  rows?: number;
}
export type PetDockEdge = 'left' | 'right' | null;
export type PetCircadianPhase = 'morning' | 'day' | 'evening' | 'late_night';
export type PetPresenceMood = 'calm' | 'deep_work' | 'browsing' | 'chilling' | 'late_night_care' | 'sleepy';
export type WorkRhythmState = 'off' | 'unavailable' | 'waiting' | 'working' | 'pause' | 'snoozed';
export type PetPresenceOfferKind = 'work_code' | 'work_writing' | 'morning_brief' | 'long_focus_care' | 'late_night_care' | 'clipboard_image' | 'clipboard_text';
export interface PetPresenceOffer {
  id: string;
  kind: PetPresenceOfferKind;
  text: string;
  actionLabel: string;
  createdAt: string;
  ttlMs: number;
  /** Opaque, short-lived reference to a payload held in main-process memory. */
  handoffToken?: string;
}
export interface PetPresenceConfig {
  workRhythmEnabled: boolean;
  proactiveCareEnabled: boolean;
  clipboardAssistEnabled: boolean;
}
export interface PetPresenceState {
  config: PetPresenceConfig;
  rhythm: WorkRhythmState;
  quietWork:boolean;
  circadian: PetCircadianPhase;
  mood: PetPresenceMood;
  currentApp?: string;
  currentCategory?: DailyActivityCategory;
  continuousMinutes: number;
  naturalPause: boolean;
  activeOffer?: PetPresenceOffer | null;
  updatedAt: string;
}
export type PetPresenceHandoff = { kind: 'work'; text:string } | { kind: 'text'; text: string } | { kind: 'image'; base64Data: string };
export type Keepsake = ResultsByMethod['growth.milestones']['timeline'][number]['kind'];
export interface PetStageCue {
  visit?: VisitStage;
  concealed?: boolean;
  listening?: boolean;
  night?: boolean;
  keepsakes?: Keepsake[];
  paused: boolean;
  /** Only the two optional, validated enums of the personal (non-project) character. */
  character: ResultsByMethod['growth.character'];
}
export interface PetDockState {
  perched?: boolean;
  edge: PetDockEdge;
}
export interface PetRoamState {
  phase: 'idle' | 'walking' | 'peeking' | 'musing';
  facing: 'left' | 'right';
  momentKind?: 'app_peek' | 'stroll' | 'idle_musing';
  targetApp?: string;
  dockEdge?: 'bottom' | 'left' | 'right';
  eventId: number;
}
export type PetTypingIntensity = 'idle' | 'light' | 'steady' | 'fever';
export type PetTypingTier = 0 | 1 | 2 | 3 | 4;
export interface PetTypedKey {
  code: string;
  label: string;
  side: 'left' | 'right' | 'center';
}
export interface PetTypingState {
  enabled: boolean;
  available: boolean;
  keyDetailAccess: boolean;
  todayCount: number;
  kpm: number;
  isTyping: boolean;
  intensity: PetTypingIntensity;
  tier: PetTypingTier;
  pulseId: number;
  pressedKeys: string[];
  lastKey?: PetTypedKey;
  milestone?: number;
}
export type AppUpdateStatus =
  | 'idle'
  | 'checking'
  | 'up-to-date'
  | 'available'
  | 'downloading'
  | 'verifying'
  | 'ready'
  | 'installing'
  | 'error';
export interface AppUpdateState {
  currentVersion: string;
  isPackaged: boolean;
  installPath: string | null;
  canAutoInstall: boolean;
  repo: string;
  status: AppUpdateStatus;
  latestVersion?: string;
  releaseName?: string;
  releaseNotes?: string;
  releaseUrl?: string;
  publishedAt?: string;
  assetName?: string;
  assetSize?: number;
  downloadedBytes?: number;
  progress?: number;
  checkedAt?: string;
  error?: string;
}
export type DailyActivityCategory = '编程开发' | '效率写作' | '浏览调研' | '沟通协作' | '影音娱乐' | '系统其他';
export interface DailyJournalConfig {
  enabled: boolean;
  reportTime: string; // HH:MM, default "20:00"
  trackApps: boolean;
  trackTyping: boolean;
  trackWebsites: boolean;
  learnFromActivity: boolean;
  taskAwareness: boolean;
}
export interface DailyAppStat {
  name: string;
  category: DailyActivityCategory;
  seconds: number;
  keystrokes: number;
}
export interface DailyWebsiteStat {
  host: string;
  title: string;
  seconds: number;
  visits: number;
}
export interface DailyJournalDayStats {
  day: string;
  activeSeconds: number;
  totalKeystrokes: number;
  peakKpm: number;
  hourlySeconds: number[];
  hourlyKeystrokes: number[];
  apps: DailyAppStat[];
  websites: DailyWebsiteStat[];
  updatedAt: string;
}
export interface DailyJournalSnapshot {
  config: DailyJournalConfig;
  today: DailyJournalDayStats;
  currentApp?: string;
  currentWebsite?: string;
  browserAutomationNote?: string;
  reportsDir: string;
  lastGeneratedDay?: string;
}
export interface DailyReportEntry {
  day: string;
  title: string;
  headline: string;
  filePath: string;
  generatedAt: string;
  activeMinutes: number;
  focusMinutes?: number;
  totalKeystrokes: number;
  autoGenerated: boolean;
}
export interface DailyReportDocument {
  entry: DailyReportEntry;
  markdown: string;
  stats: DailyJournalDayStats;
  narrativeSource: 'ai' | 'local';
  focusMinutes: number;
  chatSessions: number;
}
export interface RestReminderEvent {
  continuousMinutes: number;
  appName?: string;
  todayKeystrokes: number;
  triggeredAt: string;
}
export type ComputerUseApprovalMode = 'task' | 'step';
export type ComputerUseVisionMode = 'auto' | 'vision' | 'ax_only';
export interface ComputerUseConfig {
  enabled: boolean;
  approvalMode: ComputerUseApprovalMode;
  visionMode: ComputerUseVisionMode;
  blockedApps: string[];
  maxActionsPerTurn: number;
}
export interface ComputerUsePermissions {
  screenRecording: boolean;
  accessibility: boolean;
  platformSupported: boolean;
}
export interface ComputerUseLiveState {
  active: boolean;
  status: 'idle' | 'observing' | 'acting' | 'stopped_by_user';
  appName?: string;
  action?: string;
  reason?: string;
  updatedAt: string;
}
export interface ComputerUseSnapshot {
  config: ComputerUseConfig;
  permissions: ComputerUsePermissions;
  live: ComputerUseLiveState;
  hardBlockedApps: string[];
}
export interface DesktopAPI {
  openRoom(target: RoomTarget): Promise<void>;
  onRoomOpen(listener: (target: RoomTarget) => void): () => void;
  onVoiceStop(listener: () => void): () => void;
  onPetPresence(listener: (state: PetPresenceState) => void): () => void;
  petPresenceAvailability(available: boolean): Promise<void>;
  petPresenceStatus(): Promise<PetPresenceState>;
  petPresenceConfigure(patch: Partial<PetPresenceConfig>): Promise<PetPresenceState>;
  petPresenceDismissOffer(offerId: string): Promise<void>;
  petPresenceConsumeOffer(token: string): Promise<PetPresenceHandoff | null>;
  onPetRoam(listener: (state: PetRoamState) => void): () => void;
  onPetDock(listener: (state: PetDockState) => void): () => void;
  onPetTyping(listener: (state: PetTypingState) => void): () => void;
  onAppUpdate(listener: (state: AppUpdateState) => void): () => void;
  onDailyReportReady(listener: (entry: DailyReportEntry) => void): () => void;
  onRestReminder(listener: (event: RestReminderEvent) => void): () => void;
  onComputerUseState(listener: (state: ComputerUseLiveState) => void): () => void;
  typingStatus(): Promise<PetTypingState>;
  petDockStatus(): Promise<PetDockState>;
  requestTypingKeyAccess(): Promise<{ granted: boolean }>;
  updateStatus(): Promise<AppUpdateState>;
  checkForUpdates(): Promise<AppUpdateState>;
  downloadUpdate(): Promise<AppUpdateState>;
  installUpdate(): Promise<{ started: boolean; revealed?: boolean }>;
  dailyJournalStatus(): Promise<DailyJournalSnapshot>;
  dailyJournalConfigure(patch: Partial<DailyJournalConfig>): Promise<DailyJournalConfig>;
  dailyReportList(): Promise<DailyReportEntry[]>;
  dailyReportRead(day: string): Promise<DailyReportDocument | null>;
  dailyReportGenerate(day?: string): Promise<DailyReportDocument>;
  dailyReportOpenFolder(day?: string): Promise<void>;
  computerUseStatus(): Promise<ComputerUseSnapshot>;
  computerUseConfigure(patch: Partial<ComputerUseConfig>): Promise<ComputerUseSnapshot>;
  computerUseOpenPermission(kind: 'screen' | 'accessibility'): Promise<void>;
  computerUseStop(): Promise<void>;
  voicePermission(): Promise<boolean>;
  pickSource(options: Omit<SourceShare, "kind" | "locator" | "text">): Promise<SourceView | null>;
  windowAction(action: WindowAction, handoffToken?: string): Promise<void>;
  visit(command:VisitCommand):Promise<VisitView>;
  visitInteract(command:Extract<VisitCommand,{op:'compose'|'send'}>):Promise<void>;
  onVisitHistoryChanged(listener:()=>void):()=>void;
  visitHistory(command:VisitHistoryCommand):Promise<ResultsByMethod['visit.history']>;
  onVisitChanged(listener:(view:VisitView)=>void):()=>void;
  onVisitGesture(listener:(event:VisitEvent)=>void):()=>void;
  onMilestonesChanged(listener: () => void): () => void;
  onPetStage(listener: (cue: PetStageCue) => void): () => void;
  onQuickOpen(listener: (compact: boolean) => void): () => void;
  fitQuick(layout: QuickLayout): Promise<void>;
  windowStatus(): Promise<WindowStatus>;
  petHitTest(interactive: boolean): Promise<void>;
  petContextMenu(): Promise<void>;
  setPetAtlasHint(hint: PetAtlasHint): Promise<void>;
  petAppIconPreview(): Promise<string | null>;
  pickPet(): Promise<CompanionPreferences | null>;
  pickAvatar(): Promise<CompanionPreferences | null>;
  request<M extends keyof ParametersByMethod>(method: M, params: ParametersByMethod[M], id: string): Promise<ResultsByMethod[M]>;
  subscribe(listener: (event: ServiceEvent) => void): () => void;
  onStatus(listener: (connected: boolean) => void): () => void;
  openExternal(url: string): Promise<void>;
  pickImage(): Promise<ImageInfo | null>;
  importImageData(base64Data: string): Promise<ImageInfo | null>;
  configureCredential(account: 'llm_api_key' | 'llm_multimodal_api_key' | 'fish_api_key' | 'typesafe_api_key' | 'bocha_api_key' | 'tavily_api_key'): Promise<{ saved: boolean }>;
  restart(): Promise<void>;
}
