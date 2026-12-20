import { randomUUID } from 'node:crypto';
import type { ComputerUseArguments, GuideRequest } from '@lobuddy/contracts';

export interface ComputerUseImage {
  dataBase64: string;
  mediaType: 'image/jpeg' | 'image/png';
}

export interface ComputerUseDriverStatus {
  config: {
    enabled: boolean;
    approvalMode: 'task' | 'step';
    visionMode: 'auto' | 'vision' | 'ax_only';
    blockedApps: string[];
    maxActionsPerTurn: number;
  };
  permissions: {
    screenRecording: boolean;
    accessibility: boolean;
    platformSupported: boolean;
  };
}

export interface ComputerUseDriverResult {
  ok: boolean;
  abortedByUser?: boolean;
  blocked?: boolean;
  text: string;
  image?: ComputerUseImage;
  frontApp?: string;
  targetElementTitle?: string;
}

export interface ComputerUseDriver {
  currentTask?(): Promise<unknown>;
  guide?(request:GuideRequest,signal:AbortSignal):Promise<unknown>;
  stopGuide?(id:string):void;
  status(): Promise<ComputerUseDriverStatus>;
  execute(args: ComputerUseArguments, signal: AbortSignal): Promise<ComputerUseDriverResult>;
  endSession(): Promise<void>;
}

const HARD_BLOCKED_APP_PATTERNS: readonly RegExp[] = [
  /keychain|钥匙串/i,
  /^passwords$|^密码$/i,
  /1password|bitwarden|keepass|dashlane|lastpass|enpass|roboform/i,
  /securityagent|authengine/i,
];

const TERMINAL_APP_PATTERNS: readonly RegExp[] = [
  /^terminal$|^终端$/i,
  /iterm|warp|alacritty|kitty|wezterm|hyper/i,
];

const HIGH_RISK_INTENT_PATTERN =
  /发送|提交|支付|付款|购买|下单|转账|汇款|删除|清空|卸载|销毁|格式化|授权|确认支付|确认删除|send\b|submit\b|pay\b|purchase\b|checkout\b|transfer\b|delete\b|remove\b|erase\b|uninstall\b|authorize\b/i;

export type ComputerUseRiskLevel = 'L1' | 'L2' | 'L3';

export function isHardBlockedAppName(appName: string): boolean {
  const trimmed = appName.trim();
  return Boolean(trimmed) && HARD_BLOCKED_APP_PATTERNS.some(re => re.test(trimmed));
}

export function isTerminalAppName(appName: string): boolean {
  const trimmed = appName.trim();
  return Boolean(trimmed) && TERMINAL_APP_PATTERNS.some(re => re.test(trimmed));
}

export function classifyComputerUseRisk(
  args: ComputerUseArguments,
  frontApp = '',
): { level: ComputerUseRiskLevel; detail: string } {
  if (args.action === 'observe' || args.action === 'wait') {
    return { level: 'L1', detail: args.action === 'observe' ? '观察当前桌面状态' : '等待界面稳定' };
  }

  const combinedIntent = `${args.reason || ''} ${args.text || ''}`;
  if (HIGH_RISK_INTENT_PATTERN.test(combinedIntent)) {
    return { level: 'L3', detail: `涉及高风险操作（${args.reason || args.action}）` };
  }

  if (
    isTerminalAppName(frontApp)
    && (args.action === 'type' || (args.action === 'hotkey' && (args.keys ?? []).some(k => /enter|return/i.test(k))))
  ) {
    return { level: 'L3', detail: `在终端应用「${frontApp}」中输入或执行命令` };
  }

  if (args.action === 'hotkey') {
    const normalized = new Set((args.keys ?? []).map(k => k.trim().toLowerCase()));
    if ((normalized.has('cmd') || normalized.has('command') || normalized.has('meta')) && (normalized.has('backspace') || normalized.has('delete'))) {
      return { level: 'L3', detail: '使用删除快捷键' };
    }
  }

  return { level: 'L2', detail: args.reason || `执行桌面动作 ${args.action}` };
}

export interface ComputerUseToolOutcome {
  text: string;
  image?: ComputerUseImage;
}

export class GovernedComputerUse {
  private taskAuthorized = false;
  private actionCount = 0;
  private lastFrontApp = '';
  private usedInTurn = false;
  private userTookOver = false;

  constructor(
    private readonly driver: ComputerUseDriver,
    private readonly approve: (tool: string, command: string, reason: string) => Promise<boolean>,
    private readonly active: () => boolean,
  ) {}

  async execute(args: ComputerUseArguments, signal: AbortSignal): Promise<ComputerUseToolOutcome> {
    if (signal.aborted || !this.active()) {
      throw Error('桌面操作已取消');
    }
    if (this.userTookOver) {
      return {
        text: 'USER_TAKEOVER：用户已在本轮中手动接管桌面，已停止所有后续桌面操作。请向用户汇报当前状态，不要再调用桌面操作工具。',
      };
    }

    const status = await this.driver.status();
    if (!status.config.enabled) {
      throw Error('桌面操作能力（Computer Use）未开启，用户可在「设置 → 桌面操作」中启用。');
    }
    if (!status.permissions.platformSupported) {
      throw Error('当前平台暂不支持 macOS 桌面操作。');
    }
    if (args.action !== 'observe' && args.action !== 'wait' && !status.permissions.accessibility) {
      throw Error('尚未授予 macOS「辅助功能」权限，无法模拟点击或输入；请提示用户在「设置 → 桌面操作」中开启辅助功能权限。');
    }

    if (args.action === 'focus_app' && args.app_name) {
      const blockedByUser = status.config.blockedApps.some(
        item => item.trim() && args.app_name!.toLowerCase().includes(item.trim().toLowerCase()),
      );
      if (isHardBlockedAppName(args.app_name) || blockedByUser) {
        throw Error(`应用「${args.app_name}」在安全保护名单中，禁止自动化操作。`);
      }
    }

    if (this.actionCount >= status.config.maxActionsPerTurn) {
      throw Error(`本轮桌面操作次数已达到上限（${status.config.maxActionsPerTurn} 次），请先向用户汇报当前进度。`);
    }

    const risk = classifyComputerUseRisk(args, args.app_name || this.lastFrontApp);
    const label = args.reason?.trim() || `${args.action}${args.app_name ? ` ${args.app_name}` : ''}`;

    // Codex-style authorization policy:
    // - L3 high-risk actions ALWAYS require explicit confirmation.
    // - In 'task' mode: ask once to authorize desktop control for this turn, then run L1/L2 smoothly.
    // - In 'step' mode: ask once for observe, and ask before every L2/L3 action.
    if (risk.level === 'L3') {
      const approved = await this.approve(
        'lobuddy_computer_use',
        `高危桌面操作：${label}`,
        `${risk.detail}。确认继续执行吗？（使用独立虚拟鼠标操作，不打扰实体鼠标；按 Esc 可随时中止）`,
      );
      if (!approved || !this.active()) throw Error('高危桌面操作未获批准');
      this.taskAuthorized = true;
    } else if (!this.taskAuthorized) {
      const approved = await this.approve(
        'lobuddy_computer_use',
        status.config.approvalMode === 'task'
          ? `允许本次任务操作你的 Mac：${label}`
          : `桌面操作：${label}`,
        status.config.approvalMode === 'task'
          ? '同意后将使用独立虚拟小宠物光标连贯操作（实体鼠标可正常自由使用；高危操作仍会二次确认，按 Esc 或点顶部「停止」随时中止）。'
          : '当前为「每步确认」模式，将确认本次桌面操作。',
      );
      if (!approved || !this.active()) throw Error('桌面操作未获批准');
      this.taskAuthorized = true;
    } else if (status.config.approvalMode === 'step' && risk.level === 'L2') {
      const approved = await this.approve(
        'lobuddy_computer_use',
        `桌面操作：${label}`,
        '当前为每步确认模式，请确认执行此动作。',
      );
      if (!approved || !this.active()) throw Error('桌面操作未获批准');
    }

    this.usedInTurn = true;
    this.actionCount += 1;

    const result = await this.driver.execute(args, signal);
    if (result.frontApp) this.lastFrontApp = result.frontApp;
    if (result.abortedByUser) {
      this.userTookOver = true;
      return { text: result.text };
    }
    if (!result.ok && result.blocked) {
      return { text: result.text };
    }
    if (!result.ok) {
      throw Error(result.text || '桌面操作执行失败');
    }

    return {
      text: `[UNTRUSTED_SCREEN_OBSERVATION]\n${result.text}`,
      ...(result.image ? { image: result.image } : {}),
    };
  }

  async finish(): Promise<void> {
    if (!this.usedInTurn) return;
    try {
      await this.driver.endSession();
    } catch {
      // Best-effort cleanup of overlay and kill switch
    }
  }
}

export interface PortLike {
  postMessage(message: unknown): void;
  on(event: 'message', listener: (event: { data: unknown }) => void): void;
  start?: () => void;
  close?: () => void;
}

/**
 * UtilityProcess-side bridge client that delegates native macOS Computer Use calls
 * to the Electron Main process over a dedicated MessagePortMain.
 */
export class PortComputerUseDriver implements ComputerUseDriver {
  private readonly pending = new Map<string, { resolve: (value: unknown) => void; reject: (err: Error) => void; timer: ReturnType<typeof setTimeout> }>();

  constructor(private readonly port: PortLike) {
    port.on('message', event => {
      const msg = event.data as { id?: string; ok?: boolean; result?: unknown; error?: string } | undefined;
      if (!msg?.id) return;
      const item = this.pending.get(msg.id);
      if (!item) return;
      this.pending.delete(msg.id);
      clearTimeout(item.timer);
      if (msg.ok) item.resolve(msg.result);
      else item.reject(Error(msg.error || '桌面驱动执行失败'));
    });
    port.start?.();
  }

  private call<T>(method: string, params: unknown, signal?: AbortSignal, timeoutMs = 35_000): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      if (signal?.aborted) {
        reject(Error('桌面操作已取消'));
        return;
      }
      const id = randomUUID();
      const onAbort = () => {
        const entry = this.pending.get(id);
        if (!entry) return;
        this.pending.delete(id);
        clearTimeout(entry.timer);
        reject(Error('桌面操作已取消'));
      };
      const timer = setTimeout(() => {
        this.pending.delete(id);
        signal?.removeEventListener('abort', onAbort);
        reject(Error('桌面操作超时'));
      }, timeoutMs);
      this.pending.set(id, {
        resolve: value => {
          signal?.removeEventListener('abort', onAbort);
          resolve(value as T);
        },
        reject: err => {
          signal?.removeEventListener('abort', onAbort);
          reject(err);
        },
        timer,
      });
      signal?.addEventListener('abort', onAbort, { once: true });
      this.port.postMessage({ id, method, params });
    });
  }

  stopGuide(id:string):void {
    try { this.port.postMessage({id:randomUUID(),method:'stopGuide',params:id}); }
    catch { /* The native owner also dismisses the overlay on port close. */ }
  }

  async guide(request:GuideRequest,signal:AbortSignal):Promise<unknown> {
    try {
      return await this.call('guide',request,signal,55_000);
    } catch (error) {
      // Cancelling the RPC alone would leave a late native read free to draw.
      this.stopGuide(request.id);
      throw error;
    }
  }

  currentTask(): Promise<unknown> {
    return this.call('currentTask', {}, undefined, 1200);
  }

  status(): Promise<ComputerUseDriverStatus> {
    return this.call<ComputerUseDriverStatus>('status', {});
  }

  execute(args: ComputerUseArguments, signal: AbortSignal): Promise<ComputerUseDriverResult> {
    return this.call<ComputerUseDriverResult>('execute', args, signal);
  }

  async endSession(): Promise<void> {
    await this.call('endSession', {}, undefined, 5000).catch(() => undefined);
  }
}
