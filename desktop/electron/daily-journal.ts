import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { closeSync, constants, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { z } from 'zod';
import type {
  DailyActivityCategory,
  DailyAppStat,
  DailyJournalConfig,
  DailyJournalDayStats,
  DailyJournalSnapshot,
  DailyReportDocument,
  DailyReportEntry,
  RestReminderEvent,
} from '../../shared/desktop-api';
import type { ActivityReview, ParametersByMethod, ResultsByMethod, TaskResult } from '../../shared/desktop-protocol';
import { isSensitiveWebsiteUrl } from './computer-use';
import { localDayKey } from './typing-tracker';

const { TaskResultSchema, TaskResultsSchema, ButlerDailyNarrativeResponseSchema } = require('@lobuddy/contracts') as typeof import('@lobuddy/contracts',{with:{'resolution-mode':'import'}});
type StoredDay = DailyJournalDayStats & {taskResults?:TaskResult[]};

const execFileAsync = promisify(execFile);

const SAMPLE_INTERVAL_MS = 10_000;
const SCHEDULE_CHECK_MS = 30_000;
const SAVE_DEBOUNCE_MS = 20_000;
const MAX_IDLE_SECONDS = 90;
const REST_RESET_IDLE_SECONDS = 300;
const DEFAULT_REST_THRESHOLD_SECONDS = 50 * 60;
const DEFAULT_REST_COOLDOWN_MS = 45 * 60 * 1000;
const BROWSER_DENY_BACKOFF_MS = 10 * 60 * 1000;
const WEEKDAYS_ZH = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'] as const;

const SENSITIVE_HOST_RE = /^(?:localhost|127\.|10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)|\.(?:local|internal)$|(?:bank|icbc|cmbchina|ccb|abchina|boc|alipay|tenpay|paypal|stripe|1password|bitwarden|lastpass|dashlane|keychain|accounts\.google|login\.|signin\.|auth\.)/i;
const PRIVATE_WEB_HOST = /(?:^|\.)(?:mail|webmail|gmail|outlook|protonmail|console|cloudconsole|icloud|portal\.azure)\./i;
const SENSITIVE_PAGE = /密码|验证码|收银|支付|钱包|密钥|私钥|银行|口令|登录|登入|双重认证|(?:^|[^a-z0-9])(?:passw(?:or)?d|passcode|otp|2fa|mfa|login|log[ -]in|sign[ -]?in|oauth2?|auth(?:entication|orization|orize)?|checkout|payment|vault|wallet|credentials?|(?:api|secret|private|access|session|refresh|id|csrf)?[ _-]?(?:tokens?|keys?|secrets?))(?=$|[^a-z0-9])/i;
const SECRET_FRAGMENT_RE = /\b(?:sk|tvly|ghp|gho|xox[baprs])-[A-Za-z0-9_-]{12,}\b|bearer\s+[A-Za-z0-9._-]{12,}|\b\d{13,19}\b/giu;

const BROWSER_SCRIPTS: Record<string, string> = {
  Safari: 'tell application "Safari" to if (count of windows) > 0 then return (URL of current tab of front window) & linefeed & (name of current tab of front window)',
  Safari浏览器: 'tell application "Safari" to if (count of windows) > 0 then return (URL of current tab of front window) & linefeed & (name of current tab of front window)',
  'Google Chrome': 'tell application "Google Chrome" to if (count of windows) > 0 then return (URL of active tab of front window) & linefeed & (title of active tab of front window)',
  Arc: 'tell application "Arc" to if (count of windows) > 0 then return (URL of active tab of front window) & linefeed & (title of active tab of front window)',
  'Microsoft Edge': 'tell application "Microsoft Edge" to if (count of windows) > 0 then return (URL of active tab of front window) & linefeed & (title of active tab of front window)',
  'Brave Browser': 'tell application "Brave Browser" to if (count of windows) > 0 then return (URL of active tab of front window) & linefeed & (title of active tab of front window)',
  Chromium: 'tell application "Chromium" to if (count of windows) > 0 then return (URL of active tab of front window) & linefeed & (title of active tab of front window)',
};

export const DEFAULT_DAILY_JOURNAL_CONFIG: DailyJournalConfig = {
  enabled: true,
  reportTime: '20:00',
  trackApps: true,
  trackTyping: true,
  trackWebsites: true,
  learnFromActivity: true,
  taskAwareness: false,
};

const counter = z.number().int().nonnegative();
const savedApps = z.array(z.object({
  name: z.string().min(1).max(256),
  category: z.enum(['编程开发','效率写作','浏览调研','沟通协作','影音娱乐','系统其他']),
  seconds: counter.max(90_000), keystrokes: counter.default(0),
})).max(512);
const savedWebsites = z.array(z.object({
  host: z.string().min(1).max(255), title: z.string().max(512).default(''),
  seconds: counter.max(90_000), visits: counter.default(0),
})).max(4096);

export function normalizeReportTime(raw: unknown): string {
  if (typeof raw !== 'string') return '20:00';
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(raw.trim());
  return match ? `${match[1]}:${match[2]}` : '20:00';
}

export function categorizeActivity(appName: string, host = ''): DailyActivityCategory {
  if (/^(Codex|VS Code)$/i.test(appName)) return '编程开发';
  const probe = `${appName} ${host}`.toLowerCase();
  if (/cursor|visual studio code|vscode|\bcode\b|xcode|terminal|iterm|warp|ghostty|intellij|pycharm|webstorm|goland|android studio|antigravity|postman|tableplus|datagrip|docker|终端|github\.com|gitlab|stackoverflow|npmjs|developer\.|docs\.|mdn/.test(probe)) {
    return '编程开发';
  }
  if (/obsidian|notion|typora|pages|word|excel|powerpoint|keynote|wps|notes|备忘录|figma|sketch|linear|jira|feishu.*doc|yuque|语雀|wolai|craft|bear/.test(probe)) {
    return '效率写作';
  }
  if (/wechat|weixin|微信|企业微信|feishu|飞书|lark|slack|telegram|discord|zoom|teams|dingtalk|钉钉|mail|邮件|outlook|qq\b|messages|信息/.test(probe)) {
    return '沟通协作';
  }
  if (/bilibili|youtube|netflix|spotify|music|音乐|网易云|qq音乐|douyin|抖音|twitch|steam|arknights|明日方舟|game|播客|podcast|vlc|iina|小红书|xiaohongshu|weibo|微博|x\.com|twitter|reddit|zhihu|知乎/.test(probe)) {
    return '影音娱乐';
  }
  if (/safari|chrome|arc|firefox|edge|brave|浏览器|google\.|bing\.|baidu\.|wikipedia|prts\.wiki|arxiv|scholar/.test(probe)) {
    return '浏览调研';
  }
  return '系统其他';
}

export function sanitizeWebsite(rawUrl: string, rawTitle = ''): { host: string; title: string } | null {
  const trimmedUrl = rawUrl.trim();
  if (!trimmedUrl) return null;
  let parsed: URL;
  try {
    parsed = new URL(trimmedUrl);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
  const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
  if (!host || SENSITIVE_HOST_RE.test(host)) return null;

  const cleanedTitle = rawTitle
    .replace(SECRET_FRAGMENT_RE, '[已脱敏]')
    .replace(/[\r\n\t|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);

  if (/(?:密码|password|otp|验证码|银行卡|支付收银台|收银台|login|sign in)/i.test(cleanedTitle)) {
    return { host, title: host };
  }
  return { host, title: cleanedTitle || host };
}

export function emptyDayStats(day: string): DailyJournalDayStats {
  return {
    day,
    activeSeconds: 0,
    totalKeystrokes: 0,
    peakKpm: 0,
    hourlySeconds: Array.from({ length: 24 }, () => 0),
    hourlyKeystrokes: Array.from({ length: 24 }, () => 0),
    apps: [],
    websites: [],
    updatedAt: new Date().toISOString(),
  };
}

export function formatDurationZh(seconds: number): string {
  const totalMinutes = Math.max(0, Math.round(seconds / 60));
  if (totalMinutes < 60) return `${totalMinutes} 分钟`;
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return m > 0 ? `${h} 小时 ${m} 分钟` : `${h} 小时`;
}

function progressBar(ratio: number, width = 12): string {
  const clamped = Math.max(0, Math.min(1, ratio));
  const filled = Math.round(clamped * width);
  return '█'.repeat(filled) + '░'.repeat(width - filled);
}

function escapeMdCell(value: string): string {
  return value.replace(/\|/g, '\\|').replace(/[\r\n]+/g, ' ').trim();
}

export function shouldAutoGenerateReport(params: {
  config: DailyJournalConfig;
  nowMs: number;
  lastAutoGeneratedDay: string;
  stats: DailyJournalDayStats;
  hasLobuddyActivity?: boolean;
}): boolean {
  if (!params.config.enabled) return false;
  const today = localDayKey(params.nowMs);
  if (params.lastAutoGeneratedDay === today) return false;
  const date = new Date(params.nowMs);
  const currentHm = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
  if (currentHm < normalizeReportTime(params.config.reportTime)) return false;
  return (
    params.stats.activeSeconds >= 60
    || params.stats.totalKeystrokes >= 30
    || Boolean(params.hasLobuddyActivity)
  );
}

export function peakHourOf(stats: DailyJournalDayStats): number {
  let bestHour = -1;
  let bestScore = 0;
  for (let h = 0; h < 24; h++) {
    const score = stats.hourlySeconds[h] ?? 0;
    if (score > bestScore) {
      bestScore = score;
      bestHour = h;
    }
  }
  return bestHour;
}

export function renderDailyReportMarkdown(params: {
  stats: DailyJournalDayStats;
  narrative: ResultsByMethod['butler.daily_narrative'];
  review: ActivityReview | null;
  generatedAt: Date;
}): string {
  const { stats, narrative, review, generatedAt } = params;
  const [year, month, day] = stats.day.split('-').map(Number);
  const dateObj = new Date(year || generatedAt.getFullYear(), (month || 1) - 1, day || generatedAt.getDate());
  const weekday = WEEKDAYS_ZH[dateObj.getDay()] ?? '';
  const dateTitle = `${dateObj.getFullYear()} 年 ${dateObj.getMonth() + 1} 月 ${dateObj.getDate()} 日 ${weekday}`;
  const genTime = `${String(generatedAt.getHours()).padStart(2, '0')}:${String(generatedAt.getMinutes()).padStart(2, '0')}`;

  const activeMinutes = Math.round(stats.activeSeconds / 60);
  const peakHour = peakHourOf(stats);
  const peakHourLabel = peakHour >= 0
    ? `${String(peakHour).padStart(2, '0')}:00–${String((peakHour + 1) % 24).padStart(2, '0')}:00`
    : '暂无峰值';
  const sortedApps = [...stats.apps].sort((a, b) => b.seconds - a.seconds || b.keystrokes - a.keystrokes);
  const sortedSites = [...stats.websites].sort((a, b) => b.seconds - a.seconds);
  const topApp = sortedApps[0];

  const categoryTotals = new Map<DailyActivityCategory, number>();
  for (const app of sortedApps) {
    categoryTotals.set(app.category, (categoryTotals.get(app.category) ?? 0) + app.seconds);
  }
  const sortedCategories = [...categoryTotals.entries()].sort((a, b) => b[1] - a[1]);
  const totalCategorySeconds = Math.max(1, sortedCategories.reduce((sum, [, s]) => sum + s, 0));

  const lines: string[] = [
    `# 🌙 ${dateTitle} · 个人管家日报`,
    '',
    ...(narrative.insights[0] ? [`> ${narrative.insights[0]}`, ''] : []),
    `**${narrative.headline}**`,
    '',
    narrative.summary,
    '',
    ...(narrative.briefings?.length ? [
      '## 兴趣动态 · 当日收录',
      '',
      ...narrative.briefings.map(item => `- ${escapeMdCell(item.title)} · ${escapeMdCell(item.source)}`),
      '',
    ] : []),
    '---',
    '',
    '## 📊 今日总览',
    '',
    '| 维度 | 今日数据 | 说明 |',
    '| :--- | :---: | :--- |',
    `| ⏱️ 桌面活跃时长 | **${formatDurationZh(stats.activeSeconds)}** | 自动剔除离开电脑超过 90 秒的空闲时段 |`,
    `| ⌨️ 累计敲击键盘 | **${stats.totalKeystrokes.toLocaleString('en-US')} 键** | ${stats.peakKpm > 0 ? `峰值 ${stats.peakKpm} 键/分` : '—'} |`,
    `| ⏱️ 活跃高峰 | **${peakHourLabel}** | 电脑活跃时长最多的一小时 |`,
    `| 💻 最常用应用 | **${topApp ? escapeMdCell(topApp.name) : '暂无'}** | ${topApp ? `${topApp.category} · ${formatDurationZh(topApp.seconds)}` : '待积累记录'} |`,
    `| 🎯 专注与对话 | **${review ? `${review.stats.focus_minutes} 分钟专注 / ${review.stats.sessions} 段对话` : '0 分钟'}** | 仅统计 Lobuddy 内的记录 |`,
    '',
  ];

  if (sortedCategories.length > 0) {
    lines.push('## 🎨 时间分配（按场景分类）', '');
    lines.push('| 场景分类 | 时长 | 占比分布 |');
    lines.push('| :--- | ---: | :--- |');
    for (const [cat, sec] of sortedCategories) {
      const ratio = sec / totalCategorySeconds;
      const pct = Math.round(ratio * 100);
      lines.push(`| ${cat} | ${formatDurationZh(sec)} | \`${progressBar(ratio)}\` **${pct}%** |`);
    }
    lines.push('');
  }

  if (sortedApps.length > 0) {
    const totalAppSec = Math.max(1, sortedApps.reduce((sum, item) => sum + item.seconds, 0));
    lines.push('## 🖥️ 应用使用明细', '');
    lines.push('| 应用 | 分类 | 停留时长 | 占比 | 敲击按键 |');
    lines.push('| :--- | :---: | ---: | ---: | ---: |');
    for (const app of sortedApps.slice(0, 12)) {
      const pct = Math.round((app.seconds / totalAppSec) * 100);
      lines.push(`| **${escapeMdCell(app.name)}** | ${app.category} | ${formatDurationZh(app.seconds)} | ${pct}% | ${app.keystrokes > 0 ? app.keystrokes.toLocaleString('en-US') : '—'} |`);
    }
    lines.push('');
  }

  if (sortedSites.length > 0) {
    const totalSiteSec = Math.max(1, sortedSites.reduce((sum, item) => sum + item.seconds, 0));
    lines.push('## 🌐 网页浏览记录（已隐私脱敏）', '');
    lines.push('| 站点域名 | 代表页面 | 停留时长 | 占比 |');
    lines.push('| :--- | :--- | ---: | ---: |');
    for (const site of sortedSites.slice(0, 12)) {
      const pct = Math.round((site.seconds / totalSiteSec) * 100);
      lines.push(`| \`${escapeMdCell(site.host)}\` | ${escapeMdCell(site.title || site.host)} | ${formatDurationZh(site.seconds)} | ${pct}% |`);
    }
    lines.push('');
  }

  // 4-part day rhythm breakdown
  const segments = [
    { label: '🌅 清晨 (05:00–09:00)', hours: [5, 6, 7, 8] },
    { label: '☀️ 上午 (09:00–12:00)', hours: [9, 10, 11] },
    { label: '🌤️ 下午 (12:00–18:00)', hours: [12, 13, 14, 15, 16, 17] },
    { label: '🌙 晚间 (18:00–24:00)', hours: [18, 19, 20, 21, 22, 23] },
    { label: '🌌 深夜 (00:00–05:00)', hours: [0, 1, 2, 3, 4] },
  ];
  const segmentRows = segments.map(seg => {
    const sec = seg.hours.reduce((sum, h) => sum + (stats.hourlySeconds[h] ?? 0), 0);
    const keys = seg.hours.reduce((sum, h) => sum + (stats.hourlyKeystrokes[h] ?? 0), 0);
    return { label: seg.label, sec, keys };
  }).filter(row => row.sec > 0 || row.keys > 0);

  if (segmentRows.length > 0) {
    const maxSegSec = Math.max(60, ...segmentRows.map(r => r.sec));
    lines.push('## ⏰ 分时活动', '');
    lines.push('| 时段 | 活跃时长 | 活跃度 | 敲击按键 |');
    lines.push('| :--- | ---: | :--- | ---: |');
    for (const row of segmentRows) {
      lines.push(`| ${row.label} | ${formatDurationZh(row.sec)} | \`${progressBar(row.sec / maxSegSec, 10)}\` | ${row.keys > 0 ? row.keys.toLocaleString('en-US') : '—'} |`);
    }
    lines.push('');
  }

  if (review && (review.highlights.length > 0 || review.open_loops.length > 0)) {
    lines.push('## 🗂️ Lobuddy 陪伴与进展', '');
    if (review.highlights.length > 0) {
      lines.push('### 今日亮点');
      for (const item of review.highlights.slice(0, 6)) {
        lines.push(`- **${escapeMdCell(item.title)}**${item.detail ? `：${escapeMdCell(item.detail)}` : ''}`);
      }
      lines.push('');
    }
    if (review.open_loops.length > 0) {
      lines.push('### 尚未收尾');
      for (const item of review.open_loops.slice(0, 6)) {
        lines.push(`- [ ] **${escapeMdCell(item.title)}**${item.detail ? ` — ${escapeMdCell(item.detail)}` : ''}`);
      }
      lines.push('');
    }
  }

  if (narrative.insights.length > 1) {
    lines.push('## 其他观察', '');
    for (const insight of narrative.insights.slice(1)) {
      lines.push(`- ${insight}`);
    }
    lines.push('');
  }

  if (narrative.tomorrow_suggestions.length > 0) {
    lines.push('## 🌱 明日建议', '');
    for (const suggestion of narrative.tomorrow_suggestions) {
      lines.push(`- [ ] ${suggestion}`);
    }
    lines.push('');
  }

  lines.push(
    '---',
    '',
    `> 💌 *${narrative.closing_note}*`,
    '',
    `<sub>${escapeMdCell(narrative.pet_name)} · ${genTime} · ${narrative.source === 'ai' ? '模型整理' : '本地整理'} · 活跃 ${activeMinutes} 分钟</sub>`,
    '',
  );

  return lines.join('\n');
}

async function defaultQueryMacFrontApp(): Promise<string | null> {
  if (process.platform !== 'darwin') return null;
  try {
    const { stdout: asnRaw } = await execFileAsync('/usr/bin/lsappinfo', ['front'], { timeout: 1500 });
    const asn = asnRaw.trim();
    if (!asn) return null;
    const { stdout: nameRaw } = await execFileAsync('/usr/bin/lsappinfo', ['info', '-only', 'name', asn], { timeout: 1500 });
    const match = /"LSDisplayName"="([^"]+)"/.exec(nameRaw) || /"CFBundleName"="([^"]+)"/.exec(nameRaw);
    const name = match?.[1]?.trim();
    return name || null;
  } catch {
    return null;
  }
}

async function defaultQueryMacBrowserTab(appName: string): Promise<{ url: string; title: string } | { denied: true } | null> {
  if (process.platform !== 'darwin') return null;
  const script = BROWSER_SCRIPTS[appName];
  if (!script) return null;
  try {
    const { stdout } = await execFileAsync('/usr/bin/osascript', ['-e', script], { timeout: 1500 });
    const [url = '', title = ''] = stdout.trim().split('\n');
    if (!url.trim()) return null;
    return { url: url.trim(), title: title.trim() };
  } catch (error) {
    const stderr = error && typeof error === 'object' && 'stderr' in error ? String(error.stderr ?? '') : '';
    if (/not authorized|-1743|权限/i.test(stderr)) {
      return { denied: true };
    }
    return null;
  }
}

const reportIndexRecord = z.object({
  entry:z.object({day:z.iso.date(),title:z.string(),headline:z.string(),filePath:z.string(),generatedAt:z.string(),
    activeMinutes:z.number().nonnegative(),totalKeystrokes:z.number().nonnegative(),autoGenerated:z.boolean()}),
  narrativeSource:z.enum(['ai','local']),
  focusMinutes:z.number().nonnegative().default(0),
  chatSessions:z.number().nonnegative().default(0),
});
type ReportIndexRecord = z.infer<typeof reportIndexRecord>;

export interface DailyJournalServiceOptions {
  dataDir: string;
  workspaceDir: string;
  getIdleSeconds?: () => number;
  getTypingTodayCount?: () => number;
  frontAppProbe?: () => Promise<string | null>;
  browserTabProbe?: (appName: string) => Promise<{ url: string; title: string } | { denied: true } | null>;
  fetchActivityReview?: () => Promise<ActivityReview | null>;
  fetchNarrative?: (payload: ParametersByMethod['butler.daily_narrative']) => Promise<ResultsByMethod['butler.daily_narrative']>;
  onReportGenerated?: (entry: DailyReportEntry) => void;
  onRestReminder?: (event: RestReminderEvent) => void;
  restThresholdSeconds?: number;
  restCooldownMs?: number;
  now?: () => number;
}

export class DailyJournalService {
  private readonly journalDir: string;
  private readonly reportsDir: string;
  private readonly configFile: string;
  private readonly indexFile: string;
  private readonly now: () => number;
  private config: DailyJournalConfig;
  private day: string;
  private stats: StoredDay;
  private currentApp = '';
  private currentWebsite = '';
  private presenceApp?: string;
  private presenceCategory?: DailyActivityCategory;
  private workSeconds = 0;
  private lastWorkSample = 0;
  private continuousActiveSeconds = 0;
  private lastRestReminderAt = 0;
  private browserDeniedUntil = new Map<string, number>();
  private browserAutomationNote?: string;
  private lastAutoGeneratedDay = '';
  private dirty = false;
  private sampleTimer?: ReturnType<typeof setInterval>;
  private scheduleTimer?: ReturnType<typeof setInterval>;
  private saveTimer?: ReturnType<typeof setTimeout>;
  private generating?: {day:string;job:Promise<DailyReportDocument>};
  private sampling = false;

  constructor(private readonly options: DailyJournalServiceOptions) {
    this.journalDir = join(options.dataDir, 'daily-journal');
    this.reportsDir = join(options.workspaceDir, 'daily-reports');
    this.configFile = join(this.journalDir, 'config.json');
    this.indexFile = join(this.journalDir, 'reports-index.json');
    this.now = options.now ?? (() => Date.now());
    this.config = this.loadConfig();
    this.day = localDayKey(this.now());
    this.stats = this.loadDayStats(this.day);
    this.lastAutoGeneratedDay = this.loadLastAutoDay();
  }

  getReportsDir(): string {
    mkdirSync(this.reportsDir, { recursive: true });
    if (!lstatSync(this.reportsDir).isDirectory()) throw Error('日报目录不可用');
    return this.reportsDir;
  }

  getReportFilePath(day: string): string | null {
    if (!z.iso.date().safeParse(day).success || !lstatSync(this.reportsDir,{throwIfNoEntry:false})?.isDirectory()) return null;
    const candidate = join(this.reportsDir, `${day}.md`);
    return lstatSync(candidate,{throwIfNoEntry:false})?.isFile() ? candidate : null;
  }

  start(): void {
    if (process.env.LOBUDDY_DISABLE_DAILY_JOURNAL === '1') return;
    if (!this.sampleTimer && process.env.LOBUDDY_DISABLE_ACTIVITY_CAPTURE !== '1') {
      this.sampleTimer = setInterval(() => {
        void this.sampleOnce();
      }, SAMPLE_INTERVAL_MS);
    }
    if (!this.scheduleTimer) {
      this.scheduleTimer = setInterval(() => {
        void this.checkAutoSchedule();
      }, SCHEDULE_CHECK_MS);
    }
    if (this.sampleTimer) void this.sampleOnce();
  }

  stop(): void {
    if (this.sampleTimer) { clearInterval(this.sampleTimer); this.sampleTimer = undefined; }
    if (this.scheduleTimer) { clearInterval(this.scheduleTimer); this.scheduleTimer = undefined; }
    if (this.saveTimer) { clearTimeout(this.saveTimer); this.saveTimer = undefined; }
    this.flushDayStats();
  }

  configure(patch: Partial<DailyJournalConfig>): DailyJournalConfig {
    const next = {
      enabled: typeof patch.enabled === 'boolean' ? patch.enabled : this.config.enabled,
      reportTime: patch.reportTime !== undefined ? normalizeReportTime(patch.reportTime) : this.config.reportTime,
      trackApps: typeof patch.trackApps === 'boolean' ? patch.trackApps : this.config.trackApps,
      trackTyping: typeof patch.trackTyping === 'boolean' ? patch.trackTyping : this.config.trackTyping,
      trackWebsites: typeof patch.trackWebsites === 'boolean' ? patch.trackWebsites : this.config.trackWebsites,
      taskAwareness: typeof patch.taskAwareness === 'boolean' ? patch.taskAwareness : this.config.taskAwareness,
      learnFromActivity: typeof patch.learnFromActivity === 'boolean' ? patch.learnFromActivity : this.config.learnFromActivity,
    };
    if (!next.enabled || !next.trackApps || !next.learnFromActivity) next.taskAwareness = false;
    this.saveConfig(next);
    this.config = next;
    if (!next.enabled || !next.trackWebsites) this.currentWebsite = '';
    if (!this.trackingApps) {
      this.currentApp = '';
      this.workSeconds = 0; this.lastWorkSample = 0;
      this.presenceApp = undefined; this.presenceCategory = undefined;
    }
    return { ...this.config };
  }

  private syncAuthoritativeTypingCount(): void {
    if (!this.config.enabled || !this.config.trackTyping) return;
    const authoritative = this.options.getTypingTodayCount?.();
    if (typeof authoritative === 'number' && Number.isFinite(authoritative) && authoritative > this.stats.totalKeystrokes) {
      const diff = authoritative - this.stats.totalKeystrokes;
      this.stats.totalKeystrokes = authoritative;
      const hour = new Date(this.now()).getHours();
      this.stats.hourlyKeystrokes[hour] = (this.stats.hourlyKeystrokes[hour] ?? 0) + diff;
      this.stats.updatedAt = new Date(this.now()).toISOString();
      this.dirty = true;
      this.scheduleSave();
    }
  }

  get observingTasks() {
    return this.trackingApps && this.config.learnFromActivity && this.config.taskAwareness &&
      process.env.LOBUDDY_DISABLE_ACTIVITY_CAPTURE !== '1' &&
      process.env.LOBUDDY_DISABLE_DAILY_JOURNAL !== '1';
  }

  get trackingApps() { return this.config.enabled && this.config.trackApps; }

  presenceActivity() {
    if (!this.config.enabled || !this.config.trackApps || this.now() - this.lastWorkSample > 2 * SAMPLE_INTERVAL_MS) {
      return { continuousMinutes: 0 };
    }
    return { currentApp: this.presenceApp, category: this.presenceCategory, continuousMinutes: Math.floor(this.workSeconds / 60) };
  }

  async clipboardBrowserAllowed(appName: string): Promise<boolean> {
    return Boolean(await this.permittedBrowserTab(appName));
  }

  async permittedBrowserTab(appName: string) {
    if (!this.config.enabled || !this.config.trackWebsites || !Object.hasOwn(BROWSER_SCRIPTS, appName)) return;
    if ((this.browserDeniedUntil.get(appName) ?? 0) > this.now()) return;
    const tab = await (this.options.browserTabProbe ?? defaultQueryMacBrowserTab)(appName);
    if (!this.config.enabled || !this.config.trackWebsites || !tab) return;
    if ('denied' in tab) {
      this.browserDeniedUntil.set(appName, this.now() + BROWSER_DENY_BACKOFF_MS);
      return;
    }
    const site = sanitizeWebsite(tab.url, tab.title);
    if (!site || PRIVATE_WEB_HOST.test(site.host) || isSensitiveWebsiteUrl(tab.url)) return;
    const url = new URL(tab.url); // sanitizeWebsite has already verified HTTP(S).
    if (url.username || url.password || !site.host.includes('.') || /^(?:169\.254\.|0\.)/.test(site.host)) return;
    try {
      const location = decodeURIComponent(url.hostname + url.pathname + url.search + url.hash).replace(/\+/g, ' ');
      if (!SENSITIVE_PAGE.test(location) && !SENSITIVE_PAGE.test(tab.title)) return {host:site.host,url:tab.url,title:tab.title};
    } catch {
      return;
    }
  }

  getSnapshot(): DailyJournalSnapshot {
    this.rolloverIfNeeded();
    this.syncAuthoritativeTypingCount();
    return {
      config: { ...this.config },
      today: this.cloneStats(this.stats),
      ...(this.currentApp ? { currentApp: this.currentApp } : {}),
      ...(this.currentWebsite ? { currentWebsite: this.currentWebsite } : {}),
      ...(this.browserAutomationNote ? { browserAutomationNote: this.browserAutomationNote } : {}),
      reportsDir: this.reportsDir,
      ...(this.lastAutoGeneratedDay ? { lastGeneratedDay: this.lastAutoGeneratedDay } : {}),
    };
  }

  recordTaskResult(input:TaskResult,at:number) {
    if (!this.observingTasks || localDayKey(at)!==localDayKey(this.now())) return;
    const parsed = TaskResultSchema.safeParse(input);
    if (!parsed.success) return;
    this.rolloverIfNeeded();
    const value = parsed.data;
    const rows = this.stats.taskResults ?? [];
    const index = rows.findIndex(item=>item.kind===value.kind && item.app===value.app && item.subject===value.subject);
    if (index>=0) {
      const prior = rows.splice(index,1)[0]!;
      value.hadFailure ||= prior.hadFailure;
      value.guided ||= prior.guided;
    }
    this.stats.taskResults = [...rows.slice(-63),value];
    this.dirty = true;
    this.flushDayStats();
  }

  recordKeystrokes(delta: number, kpm: number): void {
    if (!this.config.enabled || !this.config.trackTyping || delta <= 0) return;
    this.rolloverIfNeeded();
    const hour = new Date(this.now()).getHours();
    this.stats.totalKeystrokes += delta;
    this.stats.hourlyKeystrokes[hour] = (this.stats.hourlyKeystrokes[hour] ?? 0) + delta;
    if (kpm > this.stats.peakKpm) this.stats.peakKpm = kpm;
    if (this.currentApp && this.config.trackApps) {
      const app = this.findOrCreateApp(this.currentApp);
      app.keystrokes += delta;
    }
    this.syncAuthoritativeTypingCount();
    this.stats.updatedAt = new Date(this.now()).toISOString();
    this.dirty = true;
    this.scheduleSave();
  }

  async sampleOnce(): Promise<void> {
    if (this.sampling || !this.config.enabled) return;
    this.sampling = true;
    try {
      this.rolloverIfNeeded();
      const idleSeconds = this.options.getIdleSeconds?.() ?? 0;
      if (idleSeconds >= REST_RESET_IDLE_SECONDS) {
        this.continuousActiveSeconds = 0;
      }
      if (idleSeconds >= MAX_IDLE_SECONDS) {
        this.workSeconds = 0;
        this.lastWorkSample = 0;
      }
      if (idleSeconds > MAX_IDLE_SECONDS) return;

      const deltaSeconds = Math.round(SAMPLE_INTERVAL_MS / 1000);
      const nowMs = this.now();
      const hour = new Date(nowMs).getHours();
      const config = this.config, day = this.day;

      let frontApp: string | null = null;
      if (this.config.trackApps || this.config.trackWebsites) {
        const probe = this.options.frontAppProbe ?? defaultQueryMacFrontApp;
        frontApp = await probe();
        if (config !== this.config || day !== this.day) return;
      }

      this.stats.activeSeconds += deltaSeconds;
      this.continuousActiveSeconds += deltaSeconds;
      this.stats.hourlySeconds[hour] = (this.stats.hourlySeconds[hour] ?? 0) + deltaSeconds;

      if (frontApp && this.config.trackApps) {
        this.currentApp = frontApp;
        const appEntry = this.findOrCreateApp(frontApp);
        appEntry.seconds += deltaSeconds;
      }

      let sampledHost = '';
      if (frontApp && this.config.trackWebsites) {
        const deniedUntil = this.browserDeniedUntil.get(frontApp) ?? 0;
        if (nowMs >= deniedUntil) {
          const browserProbe = this.options.browserTabProbe ?? defaultQueryMacBrowserTab;
          const tab = await browserProbe(frontApp);
          if (config !== this.config || day !== this.day) return;
          if (tab && 'denied' in tab) {
            this.browserDeniedUntil.set(frontApp, nowMs + BROWSER_DENY_BACKOFF_MS);
            this.browserAutomationNote = `尚未授权读取「${frontApp}」标签页（可在「系统设置 → 隐私与安全性 → 自动化」中允许 Lobuddy 控制该浏览器）；已继续记录应用时长。`;
          } else if (tab) {
            const safe = sanitizeWebsite(tab.url, tab.title);
            if (safe) {
              sampledHost = safe.host;
              this.currentWebsite = safe.host;
              this.browserAutomationNote = undefined;
              const existing = this.stats.websites.find(item => item.host === safe.host);
              if (existing) {
                existing.seconds += deltaSeconds;
                existing.visits += 1;
                if (safe.title && safe.title !== safe.host) existing.title = safe.title;
              } else {
                this.stats.websites.push({
                  host: safe.host,
                  title: safe.title,
                  seconds: deltaSeconds,
                  visits: 1,
                });
              }
            }
          } else {
            this.currentWebsite = '';
          }
        }
      }

      const wasWorking = this.presenceCategory === '编程开发' || this.presenceCategory === '效率写作';
      this.presenceApp = this.config.trackApps ? frontApp ?? undefined : undefined;
      this.presenceCategory = this.presenceApp ? categorizeActivity(this.presenceApp, sampledHost) : undefined;
      const elapsed = nowMs - this.lastWorkSample;
      const work = this.presenceCategory === '编程开发' || this.presenceCategory === '效率写作';
      this.workSeconds = work && wasWorking && elapsed > 0 && elapsed <= 2 * SAMPLE_INTERVAL_MS
        ? this.workSeconds + elapsed / 1000 : 0;
      this.lastWorkSample = nowMs;

      this.stats.updatedAt = new Date(nowMs).toISOString();
      this.dirty = true;
      this.scheduleSave();

      const restThreshold = this.options.restThresholdSeconds ?? DEFAULT_REST_THRESHOLD_SECONDS;
      const restCooldown = this.options.restCooldownMs ?? DEFAULT_REST_COOLDOWN_MS;
      if (
        this.options.onRestReminder
        && restThreshold > 0
        && this.continuousActiveSeconds >= restThreshold
        && (this.lastRestReminderAt === 0 || nowMs - this.lastRestReminderAt >= restCooldown)
      ) {
        this.lastRestReminderAt = nowMs;
        this.options.onRestReminder({
          continuousMinutes: Math.max(1, Math.round(this.continuousActiveSeconds / 60)),
          ...(this.currentApp ? { appName: this.currentApp } : {}),
          todayKeystrokes: this.stats.totalKeystrokes,
          triggeredAt: new Date(nowMs).toISOString(),
        });
      }
    } finally {
      this.sampling = false;
    }
  }

  async checkAutoSchedule(): Promise<DailyReportDocument | null> {
    this.rolloverIfNeeded();
    if (!this.config.enabled || this.generating) return null;
    const nowMs = this.now();
    const today = localDayKey(nowMs);
    if (this.lastAutoGeneratedDay === today) return null;

    let review: ActivityReview | null = null;
    const date = new Date(nowMs);
    const currentHm = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
    if (currentHm < normalizeReportTime(this.config.reportTime)) return null;

    if (this.options.fetchActivityReview) {
      try { review = await this.options.fetchActivityReview(); } catch { /* ignore */ }
    }
    if (!this.config.enabled || today !== localDayKey(this.now()) || this.lastAutoGeneratedDay === today) return null;
    const hasLobuddyActivity = Boolean(
      review && (review.stats.sessions > 0 || review.stats.focus_minutes > 0),
    );
    if (!shouldAutoGenerateReport({
      config: this.config,
      nowMs,
      lastAutoGeneratedDay: this.lastAutoGeneratedDay,
      stats: this.stats,
      hasLobuddyActivity,
    })) {
      return null;
    }

    return this.generateReport(today, { autoGenerated: true, preloadedReview: review });
  }

  async generateReport(
    requestedDay?: string,
    options: { autoGenerated?: boolean; preloadedReview?: ActivityReview | null } = {},
  ): Promise<DailyReportDocument> {
    this.rolloverIfNeeded();
    const day = requestedDay === undefined ? this.day : z.iso.date().parse(requestedDay);
    if (this.generating) {
      if (this.generating.day === day) return this.generating.job;
      // An independent day can still be written if its predecessor failed.
      await this.generating.job.catch(() => undefined);
      return this.generateReport(day,options);
    }
    const isToday = day === this.day;
    if (day > this.day) throw Error('不能提前生成未来的手账');
    const filePath = join(this.getReportsDir(), day + '.md');
    const file = lstatSync(filePath,{throwIfNoEntry:false});
    if (file && !file.isFile()) throw Error('日报文件不可用');
    const previous = this.readReport(day);
    // The workspace may have been restored without its metadata. Never overwrite
    // historical Markdown or an unindexed file while scheduling today's report.
    if (previous && (!isToday || previous.narrativeSource === 'ai' ||
        !this.loadReportIndex().some(item => item.entry.day === day))) {
      if (isToday && options.autoGenerated) {
        this.lastAutoGeneratedDay = day;
        this.saveLastAutoDay(day);
      }
      return previous;
    }

    const job = (async (): Promise<DailyReportDocument> => {
      if (isToday) {
        this.syncAuthoritativeTypingCount();
        this.flushDayStats();
      }
      const stats = isToday ? this.cloneStats(this.stats) : this.loadDayStats(day);

      let review: ActivityReview | null = options.preloadedReview ?? null;
      if (!review && isToday && this.options.fetchActivityReview) {
        try { review = await this.options.fetchActivityReview(); } catch { review = null; }
      }

      const sortedApps = [...stats.apps].sort((a, b) => b.seconds - a.seconds || b.keystrokes - a.keystrokes);
      const sortedSites = [...stats.websites].sort((a, b) => b.seconds - a.seconds);
      const typing = this.config.enabled && this.config.trackTyping;
      const payload = {
        day: stats.day,
        active_minutes: Math.round(stats.activeSeconds / 60),
        typing_keystrokes: typing ? stats.totalKeystrokes : 0,
        peak_kpm: typing ? stats.peakKpm : 0,
        peak_hour: peakHourOf(stats),
        focus_minutes: review?.stats.focus_minutes ?? 0,
        chat_sessions: review?.stats.sessions ?? 0,
        top_apps: (this.trackingApps ? sortedApps : []).slice(0, 10).map(app => ({
          name: app.name.slice(0, 60),
          category: app.category,
          minutes: Math.round(app.seconds / 60),
          keystrokes: typing ? app.keystrokes : 0,
        })),
        top_websites: (this.config.enabled && this.config.trackWebsites ? sortedSites : []).slice(0, 10).map(site => ({
          host: site.host.slice(0, 120),
          minutes: Math.round(site.seconds / 60),
        })),
        highlights: (review?.highlights ?? []).slice(0, 8).map(h => `${h.title}${h.detail ? `：${h.detail}` : ''}`.slice(0, 160)),
        open_loops: (review?.open_loops ?? []).slice(0, 8).map(o => `${o.title}${o.detail ? `：${o.detail}` : ''}`.slice(0, 160)),
      };

      let narrative: ResultsByMethod['butler.daily_narrative'];
      try {
        if (this.options.fetchNarrative) {
          narrative = ButlerDailyNarrativeResponseSchema.parse(await this.options.fetchNarrative(payload));
        } else {
          throw Error('No narrative backend');
        }
      } catch {
        narrative = {
          headline: `今日累计活跃 ${formatDurationZh(stats.activeSeconds)}，敲击 ${stats.totalKeystrokes.toLocaleString('en-US')} 键。`,
          summary: sortedApps[0]
            ? `今天你在「${sortedApps[0].name}」投入时间最多（${formatDurationZh(sortedApps[0].seconds)}），整体节奏清晰稳健。`
            : '今天电脑前记录不多，已为你整理留档。',
          insights: [
            peakHourOf(stats) >= 0 ? `最高活跃时段在 ${String(peakHourOf(stats)).padStart(2, '0')}:00 左右。` : '保持良好的工作与休息节奏。',
          ],
          tomorrow_suggestions: ['明天可以继续保持专注节奏，记得定时起身喝水放松。'],
          closing_note: '今天辛苦啦，晚上好好休息～',
          pet_name: 'Lobuddy',
          source: 'local',
        };
      }

      const generatedAt = new Date(this.now());
      const markdown = renderDailyReportMarkdown({ stats, narrative, review, generatedAt });

      const tmp = filePath + '.' + randomUUID() + '.tmp';
      writeFileSync(tmp, markdown, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
      renameSync(tmp, filePath);

      const entry: DailyReportEntry = {
        day: stats.day,
        title: `${stats.day} 个人管家日报`,
        headline: narrative.headline,
        filePath,
        generatedAt: generatedAt.toISOString(),
        activeMinutes: Math.round(stats.activeSeconds / 60),
        totalKeystrokes: stats.totalKeystrokes,
        autoGenerated: Boolean(options.autoGenerated),
      };

      const indexRecord: ReportIndexRecord = {
        entry,
        narrativeSource: narrative.source,
        focusMinutes: review?.stats.focus_minutes ?? 0,
        chatSessions: review?.stats.sessions ?? 0,
      };
      this.upsertReportIndex(indexRecord);

      if (options.autoGenerated && isToday) {
        this.lastAutoGeneratedDay = stats.day;
        this.saveLastAutoDay(stats.day);
      }

      this.options.onReportGenerated?.(entry);

      return {
        entry,
        markdown,
        stats,
        narrativeSource: narrative.source,
        focusMinutes: indexRecord.focusMinutes,
        chatSessions: indexRecord.chatSessions,
      };
    })();

    this.generating = {day,job};
    try {
      return await job;
    } finally {
      if (this.generating?.job === job) this.generating = undefined;
    }
  }

  listReports(): DailyReportEntry[] {
    const index = this.loadReportIndex();
    const byDay = new Map<string, DailyReportEntry>();
    for (const record of index) {
      if (this.getReportFilePath(record.entry.day)) {
        byDay.set(record.entry.day, { ...record.entry, focusMinutes: record.focusMinutes });
      }
    }
    // Also discover any .md files in workspace/daily-reports/
    if (lstatSync(this.reportsDir,{throwIfNoEntry:false})?.isDirectory()) {
      for (const name of readdirSync(this.reportsDir)) {
        const match = /^(\d{4}-\d{2}-\d{2})\.md$/.exec(name);
        if (!match) continue;
        const day = match[1]!;
        if (byDay.has(day)) continue;
        const filePath = this.getReportFilePath(day);
        if (!filePath) continue;
        byDay.set(day, {
          day,
          title: `${day} 个人管家日报`,
          headline: '每日活动复盘报告',
          filePath,
          generatedAt: new Date().toISOString(),
          activeMinutes: 0,
          totalKeystrokes: 0,
          autoGenerated: false,
        });
      }
    }
    return [...byDay.values()].sort((a, b) => b.day.localeCompare(a.day));
  }

  readReport(day: string): DailyReportDocument | null {
    const filePath = this.getReportFilePath(day);
    if (!filePath) return null;
    const descriptor = openSync(filePath, constants.O_RDONLY | constants.O_NOFOLLOW);
    let markdown: string;
    try { markdown = readFileSync(descriptor, 'utf8'); }
    finally { closeSync(descriptor); }
    const index = this.loadReportIndex().find(item => item.entry.day === day);
    const stats = day === this.day ? this.cloneStats(this.stats) : this.loadDayStats(day);
    return {
      entry: index?.entry ?? {
        day,
        title: `${day} 个人管家日报`,
        headline: '每日活动复盘报告',
        filePath,
        generatedAt: stats.updatedAt,
        activeMinutes: Math.round(stats.activeSeconds / 60),
        totalKeystrokes: stats.totalKeystrokes,
        autoGenerated: false,
      },
      markdown,
      stats,
      narrativeSource: index?.narrativeSource ?? 'local',
      focusMinutes: index?.focusMinutes ?? 0,
      chatSessions: index?.chatSessions ?? 0,
    };
  }

  private findOrCreateApp(name: string): DailyAppStat {
    const existing = this.stats.apps.find(item => item.name === name);
    if (existing) return existing;
    const created: DailyAppStat = {
      name,
      category: categorizeActivity(name),
      seconds: 0,
      keystrokes: 0,
    };
    this.stats.apps.push(created);
    return created;
  }

  private cloneStats(stats: StoredDay): DailyJournalDayStats {
    const {taskResults:_local,...summary} = stats;
    return {
      ...summary,
      hourlySeconds: [...stats.hourlySeconds],
      hourlyKeystrokes: [...stats.hourlyKeystrokes],
      apps: stats.apps.map(a => ({ ...a })),
      websites: stats.websites.map(w => ({ ...w })),
    };
  }

  private rolloverIfNeeded(): void {
    const today = localDayKey(this.now());
    if (today === this.day) return;
    this.flushDayStats();
    this.day = today;
    this.stats = this.loadDayStats(today);
    this.currentWebsite = '';
    this.continuousActiveSeconds = 0;
  }

  private loadConfig(): DailyJournalConfig {
    try {
      const parsed = z.object({
        enabled:z.boolean(),trackApps:z.boolean(),trackWebsites:z.boolean(),trackTyping:z.boolean().optional(),
        learnFromActivity:z.boolean().optional(),taskAwareness:z.boolean().optional(),reportTime:z.string().optional(),
      }).parse(JSON.parse(readFileSync(this.configFile, 'utf8')));
      return { ...DEFAULT_DAILY_JOURNAL_CONFIG,...parsed,reportTime:normalizeReportTime(parsed.reportTime) };
    } catch (error) {
      return (error as NodeJS.ErrnoException).code === 'ENOENT' ? { ...DEFAULT_DAILY_JOURNAL_CONFIG }
        : { ...DEFAULT_DAILY_JOURNAL_CONFIG,enabled:false,learnFromActivity:false };
    }
  }

  private saveConfig(next:DailyJournalConfig): void {
    try {
      mkdirSync(this.journalDir, { recursive: true });
      const tmp = `${this.configFile}.tmp`;
      writeFileSync(tmp, JSON.stringify(next, null, 2), { mode: 0o600 });
      renameSync(tmp, this.configFile);
    } catch { throw Error('日报设置未能保存'); }
  }

  private loadDayStats(day: string): StoredDay {
    try {
      const file = join(this.journalDir, `${day}.json`);
      const raw = JSON.parse(readFileSync(file, 'utf8')) as Partial<StoredDay>;
      if (raw.day !== day) return emptyDayStats(day);
      const taskResults = TaskResultsSchema.safeParse(raw.taskResults).data;
      const apps = savedApps.safeParse(raw.apps);
      const websites = savedWebsites.safeParse(raw.websites);
      return {
        day,
        ...(taskResults?.length ? {taskResults} : {}),
        activeSeconds: typeof raw.activeSeconds === 'number' && raw.activeSeconds >= 0 ? raw.activeSeconds : 0,
        totalKeystrokes: typeof raw.totalKeystrokes === 'number' && raw.totalKeystrokes >= 0 ? raw.totalKeystrokes : 0,
        peakKpm: typeof raw.peakKpm === 'number' && raw.peakKpm >= 0 ? raw.peakKpm : 0,
        hourlySeconds: Array.isArray(raw.hourlySeconds) && raw.hourlySeconds.length === 24
          ? raw.hourlySeconds.map(v => (typeof v === 'number' && v >= 0 ? v : 0))
          : Array.from({ length: 24 }, () => 0),
        hourlyKeystrokes: Array.isArray(raw.hourlyKeystrokes) && raw.hourlyKeystrokes.length === 24
          ? raw.hourlyKeystrokes.map(v => (typeof v === 'number' && v >= 0 ? v : 0))
          : Array.from({ length: 24 }, () => 0),
        apps: (apps.data ?? []).map(app => app.category === '系统其他' ? {...app,category:categorizeActivity(app.name)} : app),
        websites: websites.data ?? [],
        updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : new Date().toISOString(),
      };
    } catch {
      return emptyDayStats(day);
    }
  }

  private scheduleSave(): void {
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = undefined;
      this.flushDayStats();
    }, SAVE_DEBOUNCE_MS);
  }

  flushDayStats(): void {
    if (!this.dirty) return;
    this.dirty = false;
    try {
      mkdirSync(this.journalDir, { recursive: true });
      const file = join(this.journalDir, `${this.day}.json`);
      const tmp = `${file}.tmp`;
      writeFileSync(tmp, JSON.stringify(this.stats), { mode: 0o600 });
      renameSync(tmp, file);
    } catch { this.dirty = true; }
  }

  private loadReportIndex(): ReportIndexRecord[] {
    try {
      const parsed = JSON.parse(readFileSync(this.indexFile, 'utf8')) as unknown;
      if (!Array.isArray(parsed)) return [];
      return parsed.flatMap(row => {
        const record = reportIndexRecord.safeParse(row);
        if (!record.success) return [];
        // Versions before P1 have an extra counter. Resolve paths against this workspace.
        const {entry} = record.data;
        return [{...record.data,entry:{...entry,filePath:join(this.reportsDir,entry.day + '.md')}}];
      });
    } catch {
      return [];
    }
  }

  private upsertReportIndex(record: ReportIndexRecord): void {
    try {
      mkdirSync(this.journalDir, { recursive: true });
      const existing = this.loadReportIndex().filter(item => item.entry.day !== record.entry.day);
      const next = [record, ...existing].slice(0, 90);
      const tmp = `${this.indexFile}.tmp`;
      writeFileSync(tmp, JSON.stringify(next, null, 2), { mode: 0o600 });
      renameSync(tmp, this.indexFile);
    } catch { /* non-fatal */ }
  }

  private loadLastAutoDay(): string {
    try {
      const file = join(this.journalDir, 'auto-state.json');
      return z.object({lastAutoGeneratedDay:z.iso.date()}).parse(JSON.parse(readFileSync(file,'utf8'))).lastAutoGeneratedDay;
    } catch {
      return '';
    }
  }

  private saveLastAutoDay(day: string): void {
    try {
      mkdirSync(this.journalDir, { recursive: true });
      const file = join(this.journalDir, 'auto-state.json');
      const tmp = `${file}.tmp`;
      writeFileSync(tmp, JSON.stringify({ lastAutoGeneratedDay: day }), { mode: 0o600 });
      renameSync(tmp, file);
    } catch { /* non-fatal */ }
  }
}
