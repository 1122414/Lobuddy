import type { ResultsByMethod } from '@lobuddy/contracts' with { 'resolution-mode': 'import' };
import type { SourceShare, SourceView, CompanionPreferences, ImageInfo, ParametersByMethod, ServiceEvent } from './desktop-protocol';
export type { ResultsByMethod };
export type Approval = ResultsByMethod['approval.list'][number];
export type Health = ResultsByMethod['service.health'];
export type Focus = ResultsByMethod['focus.get'];

export interface WindowStatus { shortcuts: Record<string, boolean>; petVisible: boolean }
export type WindowAction = 'chat' | 'manage' | 'hide' | 'pet' | 'drag-start' | 'drag-move' | 'drag-end';
export interface PetAtlasHint {
  imageId: string;
  mode: 'auto' | 'single' | 'atlas-8x11' | 'atlas-custom';
  cols?: number;
  rows?: number;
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
export interface DesktopAPI {
  onVoiceStop(listener: () => void): () => void;
  onPetRoam(listener: (state: PetRoamState) => void): () => void;
  onPetTyping(listener: (state: PetTypingState) => void): () => void;
  onAppUpdate(listener: (state: AppUpdateState) => void): () => void;
  typingStatus(): Promise<PetTypingState>;
  requestTypingKeyAccess(): Promise<{ granted: boolean }>;
  updateStatus(): Promise<AppUpdateState>;
  checkForUpdates(): Promise<AppUpdateState>;
  downloadUpdate(): Promise<AppUpdateState>;
  installUpdate(): Promise<{ started: boolean; revealed?: boolean }>;
  voicePermission(): Promise<boolean>;
  pickSource(options: Omit<SourceShare, "kind" | "locator" | "text">): Promise<SourceView | null>;
  windowAction(action: WindowAction): Promise<void>;
  windowStatus(): Promise<WindowStatus>;
  petHitTest(interactive: boolean): Promise<void>;
  setPetAtlasHint(hint: PetAtlasHint): Promise<void>;
  petAppIconPreview(): Promise<string | null>;
  pickPet(): Promise<CompanionPreferences | null>;
  pickAvatar(): Promise<CompanionPreferences | null>;
  request<M extends keyof ParametersByMethod>(method: M, params: ParametersByMethod[M], id: string): Promise<ResultsByMethod[M]>;
  subscribe(listener: (event: ServiceEvent) => void): () => void;
  onStatus(listener: (connected: boolean) => void): () => void;
  openExternal(url: string): Promise<void>;
  pickImage(): Promise<ImageInfo | null>;
  configureCredential(account: 'llm_api_key' | 'llm_multimodal_api_key' | 'fish_api_key' | 'typesafe_api_key' | 'bocha_api_key' | 'tavily_api_key'): Promise<{ saved: boolean }>;
  restart(): Promise<void>;
}
