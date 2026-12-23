import { randomUUID } from 'node:crypto';
import {
  AiConfigLocksSchema,
  CarePolicySchema,
  CompanionPolicySchema,
  CompanionPreferencesSchema,
  ConfigChangeRecordSchema,
  ConfigureArgumentsSchema,
  LearningPolicySchema,
  ServiceEventSchema,
  SettingsReadArgumentsSchema,
  UiThemePatchSchema,
  UiThemePreferencesSchema,
  type AiConfigLocks,
  type AiLockGroup,
  type ConfigChangeDiff,
  type ConfigChangeRecord,
  type ConfigureChanges,
  type JsonValue,
  type ModelPricingEntry,
  type RuntimeSettings,
  type ServiceEvent,
  type TurnState,
  type UiThemePatch,
  type UiThemePreferences,
} from '@lobuddy/contracts';
import type { FocusTimer } from '@lobuddy/domain';
import type { WatchlistService } from '../butler/watchlist.js';
import { calculateTodayUsageCost, type PricingService } from '../config/pricing.js';
import type { SettingsRepository } from '../config/settings.js';
import type { CompanionAppearance } from '../companion/appearance.js';
import type { CareService } from '../companion/care.js';
import type { PublicDiscovery } from '../companion/discovery.js';
import type { Companionship } from '../companion/policy.js';
import type { ThemeService } from '../companion/themes.js';
import type { LearningService } from '../knowledge/learning.js';
import type { KnowledgeService } from '../knowledge/service.js';
import type { Store } from '../storage/database.js';
import { parseStoredJson } from '../storage/json.js';
import type { RuntimeLedger } from '../storage/ledger.js';
import { Preferences } from '../storage/preferences.js';

const AI_LOCKS_KEY = 'ai_config_locks';

export const ATMOSPHERE_THEMES_META: Record<string, { name: string; scheme: 'dark' | 'light'; accent: string; side: string }> = {
  paper: { name: '纸庭', scheme: 'light', accent: '#246452', side: '#f0f0e9' },
  golden: { name: '金羽 · 安生', scheme: 'dark', accent: '#f0c340', side: '#1a140c' },
  snow: { name: '冬雪 · 孤途', scheme: 'dark', accent: '#7ea6ff', side: '#0f141e' },
  mirror: { name: '倒影 · 幽镜', scheme: 'dark', accent: '#52d4ff', side: '#081a33' },
  afterglow: { name: '晚霞 · 落晖', scheme: 'light', accent: '#6a2db4', side: '#efe1f1' },
  galaxy: { name: '星河 · 万象', scheme: 'dark', accent: '#a996ff', side: '#0a0e26' },
};

export const TIER2_KEYS = new Set<keyof ConfigureChanges>([
  'llm_model',
  'llm_base_url',
  'execution_local_tools_enabled',
  'memory_session_search_enabled',
  'memory_session_search_default_scope',
  'jev_mode',
  'learning_daily_calls',
  'learning_daily_input_tokens',
  'learning_daily_output_tokens',
]);

const FIELD_LABELS: Record<keyof ConfigureChanges, string> = {
  atmosphere_id: '情绪光影主题',
  theme_intensity: '光晕强度',
  bg_opacity: '背景透明度',
  pet_sprite: '桌宠形象',
  pet_scale: '桌宠大小',
  pet_opacity: '桌宠透明度',
  pet_always_on_top: '桌宠置顶',
  pet_roam_enabled: '桌宠桌面闲逛与好奇探索',
  pet_typing_companion_enabled: '打字陪伴与今日按键统计',
  pet_click_feedback_enabled: '桌宠点击互动反馈',
  pet_clock_enabled: '桌宠时钟显示',
  pet_clock_show_seconds: '桌宠时钟显示秒数',
  pet_exp_bar_enabled: '桌宠经验条显示',
  pet_idle_after_minutes: '桌宠进入待机时长（分钟）',
  pet_sleepy_start_hour: '桌宠困倦开始时间',
  pet_sleepy_end_hour: '桌宠困倦结束时间',
  daily_greeting_enabled: '启动每日问候',
  chat_message_time_enabled: '聊天消息显示时间',
  chat_time_divider_enabled: '聊天时间分隔线',
  conversation_timeline_enabled: '右侧对话时间轴',
  user_name: '用户称呼',
  pet_name: '伙伴名字',
  companionship_enabled: '主动陪伴',
  do_not_disturb: '免打扰',
  daily_limit: '每日主动上限',
  interval_minutes: '主动最短间隔（分钟）',
  ignore_minutes: '未回应安静时长（分钟）',
  care_enabled: '持续关心近况',
  care_start_hour: '主动关心开始时段',
  care_end_hour: '主动关心结束时段',
  focus_action: '专注状态',
  focus_minutes: '本次专注时长（分钟）',
  focus_default_minutes: '默认专注时长（分钟）',
  focus_break_minutes: '休息时长（分钟）',
  discovery_enabled: '兴趣发现',
  discovery_interests: '关注兴趣',
  discovery_repositories: '关注公开项目',
  briefing_daily_limit: '每日简报数量上限',
  model_pricing: '模型价格（人民币/百万 Token）',
  task_timeout: '任务超时（秒）',
  execution_max_tool_calls_per_task: '每轮最多工具调用次数',
  execution_max_tool_result_chars: '单次工具结果字数上限',
  skill_auto_candidate_enabled: '从已完成任务自动提议技能',
  memory_profile_inject_enabled: '自动注入画像记忆上下文',
  memory_gateway_min_confidence: '记忆写入最低可信度',
  llm_model: '对话模型',
  llm_base_url: '模型服务地址',
  execution_local_tools_enabled: '本地应用查找与打开',
  memory_session_search_enabled: '检索对话历史',
  memory_session_search_default_scope: '历史检索范围',
  jev_mode: 'Jev 提示时机模式',
  learning_daily_calls: '后台学习每日调用上限',
  learning_daily_input_tokens: '后台学习输入 Token 上限',
  learning_daily_output_tokens: '后台学习输出 Token 上限',
};

const FIELD_LOCK_GROUPS: Record<keyof ConfigureChanges, AiLockGroup> = {
  user_name: 'identity',
  pet_name: 'identity',
  atmosphere_id: 'appearance',
  theme_intensity: 'appearance',
  bg_opacity: 'appearance',
  pet_sprite: 'appearance',
  pet_scale: 'appearance',
  pet_opacity: 'appearance',
  pet_always_on_top: 'appearance',
  pet_roam_enabled: 'appearance',
  pet_typing_companion_enabled: 'appearance',
  pet_click_feedback_enabled: 'appearance',
  pet_clock_enabled: 'appearance',
  pet_clock_show_seconds: 'appearance',
  pet_exp_bar_enabled: 'appearance',
  pet_idle_after_minutes: 'appearance',
  pet_sleepy_start_hour: 'appearance',
  pet_sleepy_end_hour: 'appearance',
  daily_greeting_enabled: 'companionship',
  chat_message_time_enabled: 'appearance',
  chat_time_divider_enabled: 'appearance',
  conversation_timeline_enabled: 'appearance',
  companionship_enabled: 'companionship',
  do_not_disturb: 'companionship',
  daily_limit: 'companionship',
  interval_minutes: 'companionship',
  ignore_minutes: 'companionship',
  care_enabled: 'companionship',
  care_start_hour: 'companionship',
  care_end_hour: 'companionship',
  focus_action: 'focus',
  focus_minutes: 'focus',
  focus_default_minutes: 'focus',
  focus_break_minutes: 'focus',
  discovery_enabled: 'briefing',
  discovery_interests: 'briefing',
  discovery_repositories: 'briefing',
  briefing_daily_limit: 'briefing',
  model_pricing: 'pricing',
  task_timeout: 'model_and_tools',
  execution_max_tool_calls_per_task: 'model_and_tools',
  execution_max_tool_result_chars: 'model_and_tools',
  skill_auto_candidate_enabled: 'model_and_tools',
  memory_profile_inject_enabled: 'model_and_tools',
  memory_gateway_min_confidence: 'model_and_tools',
  llm_model: 'model_and_tools',
  llm_base_url: 'model_and_tools',
  execution_local_tools_enabled: 'model_and_tools',
  memory_session_search_enabled: 'model_and_tools',
  memory_session_search_default_scope: 'model_and_tools',
  jev_mode: 'model_and_tools',
  learning_daily_calls: 'model_and_tools',
  learning_daily_input_tokens: 'model_and_tools',
  learning_daily_output_tokens: 'model_and_tools',
};

type Snapshot = {
  ui?: UiThemePreferences;
  appearance?: Record<string, JsonValue>;
  companionship?: Record<string, JsonValue>;
  care?: { enabled: boolean; start_hour: number; end_hour: number; timezone: string };
  discovery?: { enabled: boolean; interests: string[]; repositories: string[] };
  learning?: { daily_calls: number; daily_input_tokens: number; daily_output_tokens: number };
  briefing?: { daily_limit: number };
  pricing?: { model: string; override: ModelPricingEntry | null };
  settings?: Record<string, JsonValue>;
  focus?: { state: string; minutes?: number };
};

export type ApproveFn = (tool: string, command: string, reason: string) => Promise<boolean>;

export interface ConfigureDeps {
  store: Store;
  settings: SettingsRepository;
  knowledge: KnowledgeService;
  appearance: CompanionAppearance;
  themes: ThemeService;
  companionship: Companionship;
  care: CareService;
  focus: FocusTimer;
  discovery: PublicDiscovery;
  learning: LearningService;
  watchlist?: WatchlistService;
  pricing?: PricingService;
  ledger?: RuntimeLedger;
  stopJev: () => Promise<void>;
  publish: (event: ServiceEvent) => void;
}

export class ConfigToolService {
  private readonly prefs: Preferences;
  constructor(private readonly deps: ConfigureDeps) {
    this.prefs = new Preferences(deps.store);
  }

  emitChanged(scope: string, extra: Record<string, JsonValue> = {}, sessionId = '', turnId = ''): void {
    const event = this.deps.store.transaction(() => {
      const insertion = this.deps.store.run("INSERT INTO service_event(event_json) VALUES ('{}')");
      const value = ServiceEventSchema.parse({
        sequence: Number(insertion.lastInsertRowid),
        session_id: sessionId,
        task_id: '',
        turn_id: turnId,
        delegation_id: '',
        run_id: '',
        project_id: '',
        kind: 'config.changed',
        data: { scope, ...extra },
      });
      this.deps.store.run('UPDATE service_event SET event_json=? WHERE sequence=?', JSON.stringify(value), value.sequence);
      return value;
    });
    this.deps.publish(event);
  }

  uiPreferences(): UiThemePreferences {
    const raw = this.prefs.json('ui_theme_prefs');
    const parsed = UiThemePreferencesSchema.safeParse(raw);
    return parsed.success ? parsed.data : UiThemePreferencesSchema.parse({});
  }

  setUiPreferences(input: UiThemePatch, emit = true): UiThemePreferences {
    const patch = UiThemePatchSchema.parse(input);
    const next = UiThemePreferencesSchema.parse({ ...this.uiPreferences(), ...patch });
    this.prefs.set('ui_theme_prefs', JSON.stringify(next));
    if (emit) this.emitChanged('ui_theme', { atmosphere_id: next.atmosphere_id, intensity: next.intensity, bg_opacity: next.bg_opacity });
    return next;
  }

  locks(): AiConfigLocks {
    const raw = this.prefs.json(AI_LOCKS_KEY);
    const parsed = AiConfigLocksSchema.safeParse(raw);
    return parsed.success ? parsed.data : AiConfigLocksSchema.parse({});
  }

  setLocks(input: AiConfigLocks): AiConfigLocks {
    const parsed = AiConfigLocksSchema.parse({
      locked_groups: [...new Set(input.locked_groups)],
      locked_fields: [...new Set(input.locked_fields.map(item => item.trim()).filter(Boolean))],
    });
    this.prefs.set(AI_LOCKS_KEY, JSON.stringify(parsed));
    this.emitChanged('config.locks');
    return parsed;
  }

  isGroupLocked(group: AiLockGroup): boolean {
    return this.locks().locked_groups.includes(group);
  }

  isFieldLocked(field: keyof ConfigureChanges): boolean {
    const current = this.locks();
    if (current.locked_fields.includes(field)) return true;
    const group = FIELD_LOCK_GROUPS[field];
    return Boolean(group && current.locked_groups.includes(group));
  }

  readSettings(rawInput: unknown): string {
    const { scope } = SettingsReadArgumentsSchema.parse(rawInput ?? {});
    const effective: RuntimeSettings = this.deps.settings.effective();
    const ui = this.uiPreferences();
    const appearance = this.deps.appearance.value;
    const companionship = this.deps.companionship.policy;
    const care = this.deps.care.view();
    const focus = this.deps.focus.view();
    const discovery = this.deps.discovery.view();
    const learning = this.deps.learning.policy;
    const briefingPrefs = this.deps.watchlist?.preferences();
    const pricingView = this.deps.pricing?.view(effective.llm_model);
    const todayRaw = this.deps.ledger?.todayUsage();
    const activePricing = pricingView?.active_pricing ?? null;
    const locks = this.locks();

    const full: Record<string, unknown> = {
      appearance: {
        atmosphere_id: ui.atmosphere_id,
        theme_intensity: ui.intensity,
        bg_opacity: ui.bg_opacity,
        available_themes: Object.entries(ATMOSPHERE_THEMES_META).map(([id, meta]) => ({
          id,
          name: meta.name,
          scheme: meta.scheme,
        })),
        sprite: appearance.sprite,
        scale: appearance.scale,
        opacity: appearance.opacity,
        always_on_top: appearance.always_on_top,
        roam_enabled: appearance.roam_enabled ?? true,
        typing_companion_enabled: appearance.typing_companion_enabled ?? true,
        has_custom_image: Boolean(appearance.image_id),
        pet_click_feedback_enabled: effective.pet_click_feedback_enabled,
        pet_clock_enabled: effective.pet_clock_enabled,
        pet_clock_show_seconds: effective.pet_clock_show_seconds,
        pet_exp_bar_enabled: effective.pet_exp_bar_enabled,
        pet_idle_after_minutes: effective.pet_idle_after_minutes,
        pet_sleepy_start_hour: effective.pet_sleepy_start_hour,
        pet_sleepy_end_hour: effective.pet_sleepy_end_hour,
        chat_message_time_enabled: effective.chat_message_time_enabled,
        chat_time_divider_enabled: effective.chat_time_divider_enabled,
        conversation_timeline_enabled: effective.conversation_timeline_enabled,
      },
      companionship: {
        enabled: companionship.enabled,
        do_not_disturb: companionship.do_not_disturb,
        daily_limit: companionship.daily_limit,
        interval_minutes: companionship.interval_minutes,
        ignore_minutes: companionship.ignore_minutes,
        daily_greeting_enabled: effective.daily_greeting_enabled,
      },
      care: {
        enabled: care.policy.enabled,
        start_hour: care.policy.start_hour,
        end_hour: care.policy.end_hour,
        timezone: care.policy.timezone,
        active_items: care.items.filter(item => ['active', 'preparing', 'deferred'].includes(item.status)).length,
      },
      focus: {
        state: focus.state,
        seconds_remaining: focus.seconds_remaining,
        default_minutes: effective.focus_default_minutes,
        break_minutes: effective.focus_break_minutes,
      },
      discovery: {
        enabled: discovery.policy.enabled,
        interests: discovery.policy.interests,
        repositories: discovery.policy.repositories,
      },
      briefing: {
        daily_limit: briefingPrefs?.daily_limit ?? 15,
        watch_count: this.deps.watchlist?.list().length ?? 0,
      },
      pricing: pricingView
        ? {
            active_model: pricingView.active_model,
            active_pricing: pricingView.active_pricing,
            custom_overrides: pricingView.overrides,
          }
        : null,
      usage: todayRaw
        ? (() => {
            const entries = this.deps.ledger?.todayUsageEntries() ?? [];
            const calc = calculateTodayUsageCost(entries, activePricing);
            return {
              ...todayRaw,
              model: effective.llm_model,
              cost_cny: calc.cost_cny,
              offpeak_savings_cny: calc.offpeak_savings_cny,
              active_rule_label: calc.active_rule_label,
              active_multiplier: calc.active_multiplier,
              pricing: activePricing,
            };
          })()
        : null,
      locks,
      settings: {
        user_name: effective.user_name,
        pet_name: effective.pet_name,
        llm_model: effective.llm_model,
        llm_base_url: effective.llm_base_url,
        task_timeout: effective.task_timeout,
        execution_local_tools_enabled: effective.execution_local_tools_enabled,
        execution_max_tool_calls_per_task: effective.execution_max_tool_calls_per_task,
        execution_max_tool_result_chars: effective.execution_max_tool_result_chars,
        skill_auto_candidate_enabled: effective.skill_auto_candidate_enabled,
        memory_profile_inject_enabled: effective.memory_profile_inject_enabled,
        memory_gateway_min_confidence: effective.memory_gateway_min_confidence,
        memory_session_search_enabled: effective.memory_session_search_enabled,
        memory_session_search_default_scope: effective.memory_session_search_default_scope,
        jev_mode: effective.jev_mode,
        learning_daily_calls: learning.daily_calls,
        learning_daily_input_tokens: learning.daily_input_tokens,
        learning_daily_output_tokens: learning.daily_output_tokens,
        restart_required: this.deps.settings.restartRequired,
      },
    };

    return JSON.stringify(scope === 'all' ? full : { [scope]: full[scope] });
  }

  async configure(
    rawInput: unknown,
    state: TurnState,
    approve: ApproveFn,
    active: () => boolean,
    signal: AbortSignal,
  ): Promise<string> {
    if (signal.aborted || !active()) throw Error('配置修改已取消');
    const parsed = ConfigureArgumentsSchema.parse(rawInput);
    const changes = parsed.changes;
    const keys = (Object.keys(changes) as (keyof ConfigureChanges)[]).filter(key => changes[key] !== undefined);
    if (!keys.length) throw Error('未提供需要修改的配置项');

    const lockedRequested = keys.filter(key => this.isFieldLocked(key));
    if (lockedRequested.length > 0) {
      throw Error(`以下配置已被用户锁定，禁止助手修改：${lockedRequested.map(k => FIELD_LABELS[k]).join('、')}`);
    }

    const carePolicy = this.deps.care.policy;
    const nextStartHour = changes.care_start_hour ?? carePolicy.start_hour;
    const nextEndHour = changes.care_end_hour ?? carePolicy.end_hour;
    if (nextStartHour >= nextEndHour) throw Error('主动关心开始时段必须早于结束时段');

    if (changes.pet_sprite === 'custom' && !this.deps.appearance.value.image_id) {
      throw Error('尚未上传自定义桌宠图片，请先在「桌宠与专注 → 外观」中选择图片');
    }

    const tier2Keys = keys.filter(key => TIER2_KEYS.has(key));
    const tier: 1 | 2 = tier2Keys.length > 0 ? 2 : 1;

    if (tier === 2) {
      const previewLines = keys.map(key => `${FIELD_LABELS[key]}: ${JSON.stringify(changes[key])}`);
      const commandPreview = previewLines.join('\n');
      const approved = await approve(
        'lobuddy_configure',
        commandPreview,
        parsed.reason || '此项配置涉及模型、工具权限或后台预算，需要你确认后再修改',
      );
      if (!approved || signal.aborted || !active()) throw Error('配置修改未获批准或已取消');
    }

    const before: Snapshot = {};
    const after: Snapshot = {};
    const diffs: ConfigChangeDiff[] = [];

    const effectiveBefore = this.deps.settings.effective();
    const uiBefore = this.uiPreferences();
    const appBefore = { ...this.deps.appearance.value };
    const compBefore = { ...this.deps.companionship.policy };
    const discBefore = { ...this.deps.discovery.view().policy };
    const learnBefore = { ...this.deps.learning.policy };
    const focusBefore = this.deps.focus.view();

    // 1. UI atmosphere theme, intensity & background opacity
    if (changes.atmosphere_id !== undefined || changes.theme_intensity !== undefined || changes.bg_opacity !== undefined) {
      before.ui = { ...uiBefore };
      const nextUi = this.setUiPreferences({
        ...(changes.atmosphere_id !== undefined ? { atmosphere_id: changes.atmosphere_id } : {}),
        ...(changes.theme_intensity !== undefined ? { intensity: changes.theme_intensity } : {}),
        ...(changes.bg_opacity !== undefined ? { bg_opacity: changes.bg_opacity } : {}),
      }, false);
      after.ui = { ...nextUi };
      if (changes.atmosphere_id !== undefined && changes.atmosphere_id !== uiBefore.atmosphere_id) {
        diffs.push({
          field: 'atmosphere_id',
          label: FIELD_LABELS.atmosphere_id,
          before: ATMOSPHERE_THEMES_META[uiBefore.atmosphere_id]?.name ?? uiBefore.atmosphere_id,
          after: ATMOSPHERE_THEMES_META[nextUi.atmosphere_id]?.name ?? nextUi.atmosphere_id,
        });
      }
      if (changes.theme_intensity !== undefined && changes.theme_intensity !== uiBefore.intensity) {
        diffs.push({
          field: 'theme_intensity',
          label: FIELD_LABELS.theme_intensity,
          before: `${Math.round(uiBefore.intensity * 100)}%`,
          after: `${Math.round(nextUi.intensity * 100)}%`,
        });
      }
      if (changes.bg_opacity !== undefined && changes.bg_opacity !== uiBefore.bg_opacity) {
        diffs.push({
          field: 'bg_opacity',
          label: FIELD_LABELS.bg_opacity,
          before: `${Math.round(uiBefore.bg_opacity * 100)}%`,
          after: `${Math.round(nextUi.bg_opacity * 100)}%`,
        });
      }
    }

    // 2. Appearance (pet sprite, scale, opacity, always_on_top, plus accent/side sync with atmosphere)
    const themeMeta = changes.atmosphere_id ? ATMOSPHERE_THEMES_META[changes.atmosphere_id] : undefined;
    const appearanceTouched =
      Boolean(themeMeta) ||
      changes.pet_sprite !== undefined ||
      changes.pet_scale !== undefined ||
      changes.pet_opacity !== undefined ||
      changes.pet_always_on_top !== undefined ||
      changes.pet_roam_enabled !== undefined ||
      changes.pet_typing_companion_enabled !== undefined;

    if (appearanceTouched) {
      before.appearance = { ...appBefore };
      const nextAppearance = CompanionPreferencesSchema.parse({
        ...appBefore,
        ...(themeMeta ? { accent: themeMeta.accent, side: themeMeta.side } : {}),
        ...(changes.pet_sprite !== undefined ? { sprite: changes.pet_sprite } : {}),
        ...(changes.pet_scale !== undefined ? { scale: changes.pet_scale } : {}),
        ...(changes.pet_opacity !== undefined ? { opacity: changes.pet_opacity } : {}),
        ...(changes.pet_always_on_top !== undefined ? { always_on_top: changes.pet_always_on_top } : {}),
        ...(changes.pet_roam_enabled !== undefined ? { roam_enabled: changes.pet_roam_enabled } : {}),
        ...(changes.pet_typing_companion_enabled !== undefined ? { typing_companion_enabled: changes.pet_typing_companion_enabled } : {}),
      });
      await this.deps.appearance.save(nextAppearance);
      after.appearance = { ...nextAppearance };
      if (changes.pet_sprite !== undefined && changes.pet_sprite !== appBefore.sprite) {
        diffs.push({ field: 'pet_sprite', label: FIELD_LABELS.pet_sprite, before: appBefore.sprite, after: nextAppearance.sprite });
      }
      if (changes.pet_scale !== undefined && changes.pet_scale !== appBefore.scale) {
        diffs.push({ field: 'pet_scale', label: FIELD_LABELS.pet_scale, before: appBefore.scale, after: nextAppearance.scale });
      }
      if (changes.pet_opacity !== undefined && changes.pet_opacity !== appBefore.opacity) {
        diffs.push({ field: 'pet_opacity', label: FIELD_LABELS.pet_opacity, before: appBefore.opacity, after: nextAppearance.opacity });
      }
      if (changes.pet_always_on_top !== undefined && changes.pet_always_on_top !== appBefore.always_on_top) {
        diffs.push({ field: 'pet_always_on_top', label: FIELD_LABELS.pet_always_on_top, before: appBefore.always_on_top, after: nextAppearance.always_on_top });
      }
      const prevRoam = appBefore.roam_enabled ?? true;
      const nextRoam = nextAppearance.roam_enabled ?? true;
      if (changes.pet_roam_enabled !== undefined && nextRoam !== prevRoam) {
        diffs.push({ field: 'pet_roam_enabled', label: FIELD_LABELS.pet_roam_enabled, before: prevRoam, after: nextRoam });
      }
      const prevTyping = appBefore.typing_companion_enabled ?? true;
      const nextTyping = nextAppearance.typing_companion_enabled ?? true;
      if (changes.pet_typing_companion_enabled !== undefined && nextTyping !== prevTyping) {
        diffs.push({ field: 'pet_typing_companion_enabled', label: FIELD_LABELS.pet_typing_companion_enabled, before: prevTyping, after: nextTyping });
      }
    }

    // 3. Companionship policy
    const compKeys = ['companionship_enabled', 'do_not_disturb', 'daily_limit', 'interval_minutes', 'ignore_minutes'] as const;
    if (compKeys.some(key => changes[key] !== undefined)) {
      before.companionship = { ...compBefore };
      const nextComp = this.deps.companionship.configure(CompanionPolicySchema.parse({
        ...compBefore,
        ...(changes.companionship_enabled !== undefined ? { enabled: changes.companionship_enabled } : {}),
        ...(changes.do_not_disturb !== undefined ? { do_not_disturb: changes.do_not_disturb } : {}),
        ...(changes.daily_limit !== undefined ? { daily_limit: changes.daily_limit } : {}),
        ...(changes.interval_minutes !== undefined ? { interval_minutes: changes.interval_minutes } : {}),
        ...(changes.ignore_minutes !== undefined ? { ignore_minutes: changes.ignore_minutes } : {}),
      }));
      after.companionship = { ...nextComp };
      if (changes.companionship_enabled !== undefined && changes.companionship_enabled !== compBefore.enabled) {
        diffs.push({ field: 'companionship_enabled', label: FIELD_LABELS.companionship_enabled, before: compBefore.enabled, after: nextComp.enabled });
      }
      if (changes.do_not_disturb !== undefined && changes.do_not_disturb !== compBefore.do_not_disturb) {
        diffs.push({ field: 'do_not_disturb', label: FIELD_LABELS.do_not_disturb, before: compBefore.do_not_disturb, after: nextComp.do_not_disturb });
      }
      if (changes.daily_limit !== undefined && changes.daily_limit !== compBefore.daily_limit) {
        diffs.push({ field: 'daily_limit', label: FIELD_LABELS.daily_limit, before: compBefore.daily_limit, after: nextComp.daily_limit });
      }
      if (changes.interval_minutes !== undefined && changes.interval_minutes !== compBefore.interval_minutes) {
        diffs.push({ field: 'interval_minutes', label: FIELD_LABELS.interval_minutes, before: compBefore.interval_minutes, after: nextComp.interval_minutes });
      }
      if (changes.ignore_minutes !== undefined && changes.ignore_minutes !== compBefore.ignore_minutes) {
        diffs.push({ field: 'ignore_minutes', label: FIELD_LABELS.ignore_minutes, before: compBefore.ignore_minutes, after: nextComp.ignore_minutes });
      }
    }

    // 4. Care policy
    if (changes.care_enabled !== undefined || changes.care_start_hour !== undefined || changes.care_end_hour !== undefined) {
      before.care = {
        enabled: carePolicy.enabled,
        start_hour: carePolicy.start_hour,
        end_hour: carePolicy.end_hour,
        timezone: carePolicy.timezone,
      };
      const nextCare = this.deps.care.configure(CarePolicySchema.parse({
        ...carePolicy,
        enabled: changes.care_enabled ?? carePolicy.enabled,
        start_hour: nextStartHour,
        end_hour: nextEndHour,
      }), randomUUID());
      after.care = {
        enabled: nextCare.enabled,
        start_hour: nextCare.start_hour,
        end_hour: nextCare.end_hour,
        timezone: nextCare.timezone,
      };
      if (changes.care_enabled !== undefined && changes.care_enabled !== carePolicy.enabled) {
        diffs.push({ field: 'care_enabled', label: FIELD_LABELS.care_enabled, before: carePolicy.enabled, after: nextCare.enabled });
      }
      if (changes.care_start_hour !== undefined && changes.care_start_hour !== carePolicy.start_hour) {
        diffs.push({ field: 'care_start_hour', label: FIELD_LABELS.care_start_hour, before: carePolicy.start_hour, after: nextCare.start_hour });
      }
      if (changes.care_end_hour !== undefined && changes.care_end_hour !== carePolicy.end_hour) {
        diffs.push({ field: 'care_end_hour', label: FIELD_LABELS.care_end_hour, before: carePolicy.end_hour, after: nextCare.end_hour });
      }
    }

    // 5. Discovery policy
    if (changes.discovery_enabled !== undefined || changes.discovery_interests !== undefined || changes.discovery_repositories !== undefined) {
      before.discovery = {
        enabled: discBefore.enabled,
        interests: [...discBefore.interests],
        repositories: [...discBefore.repositories],
      };
      const nextDiscView = this.deps.discovery.configure(randomUUID(), {
        revision: discBefore.revision,
        enabled: changes.discovery_enabled ?? discBefore.enabled,
        interests: changes.discovery_interests ?? discBefore.interests,
        repositories: changes.discovery_repositories ?? discBefore.repositories,
      });
      after.discovery = {
        enabled: nextDiscView.policy.enabled,
        interests: [...nextDiscView.policy.interests],
        repositories: [...nextDiscView.policy.repositories],
      };
      if (changes.discovery_enabled !== undefined && changes.discovery_enabled !== discBefore.enabled) {
        diffs.push({ field: 'discovery_enabled', label: FIELD_LABELS.discovery_enabled, before: discBefore.enabled, after: nextDiscView.policy.enabled });
      }
      if (changes.discovery_interests !== undefined) {
        diffs.push({ field: 'discovery_interests', label: FIELD_LABELS.discovery_interests, before: discBefore.interests, after: nextDiscView.policy.interests });
      }
      if (changes.discovery_repositories !== undefined) {
        diffs.push({ field: 'discovery_repositories', label: FIELD_LABELS.discovery_repositories, before: discBefore.repositories, after: nextDiscView.policy.repositories });
      }
    }

    // 6. Focus live actions
    if (changes.focus_action !== undefined) {
      before.focus = { state: focusBefore.state };
      if (changes.focus_action === 'start') {
        const minutes = changes.focus_minutes ?? effectiveBefore.focus_default_minutes;
        this.deps.focus.start(minutes);
        after.focus = { state: this.deps.focus.view().state, minutes };
      } else if (changes.focus_action === 'pause') {
        this.deps.focus.pause();
        after.focus = { state: this.deps.focus.view().state };
      } else if (changes.focus_action === 'resume') {
        this.deps.focus.resume();
        after.focus = { state: this.deps.focus.view().state };
      } else {
        this.deps.focus.stop();
        after.focus = { state: this.deps.focus.view().state };
      }
      diffs.push({ field: 'focus_action', label: FIELD_LABELS.focus_action, before: focusBefore.state, after: after.focus.state });
    }

    // 7. Learning budget (Tier 2)
    if (changes.learning_daily_calls !== undefined || changes.learning_daily_input_tokens !== undefined || changes.learning_daily_output_tokens !== undefined) {
      before.learning = {
        daily_calls: learnBefore.daily_calls,
        daily_input_tokens: learnBefore.daily_input_tokens,
        daily_output_tokens: learnBefore.daily_output_tokens,
      };
      const nextLearn = await this.deps.learning.configure(LearningPolicySchema.parse({
        ...learnBefore,
        ...(changes.learning_daily_calls !== undefined ? { daily_calls: changes.learning_daily_calls } : {}),
        ...(changes.learning_daily_input_tokens !== undefined ? { daily_input_tokens: changes.learning_daily_input_tokens } : {}),
        ...(changes.learning_daily_output_tokens !== undefined ? { daily_output_tokens: changes.learning_daily_output_tokens } : {}),
      }));
      after.learning = {
        daily_calls: nextLearn.policy.daily_calls,
        daily_input_tokens: nextLearn.policy.daily_input_tokens,
        daily_output_tokens: nextLearn.policy.daily_output_tokens,
      };
      if (changes.learning_daily_calls !== undefined && changes.learning_daily_calls !== learnBefore.daily_calls) {
        diffs.push({ field: 'learning_daily_calls', label: FIELD_LABELS.learning_daily_calls, before: learnBefore.daily_calls, after: nextLearn.policy.daily_calls });
      }
      if (changes.learning_daily_input_tokens !== undefined && changes.learning_daily_input_tokens !== learnBefore.daily_input_tokens) {
        diffs.push({ field: 'learning_daily_input_tokens', label: FIELD_LABELS.learning_daily_input_tokens, before: learnBefore.daily_input_tokens, after: nextLearn.policy.daily_input_tokens });
      }
      if (changes.learning_daily_output_tokens !== undefined && changes.learning_daily_output_tokens !== learnBefore.daily_output_tokens) {
        diffs.push({ field: 'learning_daily_output_tokens', label: FIELD_LABELS.learning_daily_output_tokens, before: learnBefore.daily_output_tokens, after: nextLearn.policy.daily_output_tokens });
      }
    }

    // 7.5 Daily briefing limit
    if (changes.briefing_daily_limit !== undefined && this.deps.watchlist) {
      const beforeBriefing = this.deps.watchlist.preferences();
      before.briefing = { daily_limit: beforeBriefing.daily_limit };
      const nextBriefing = this.deps.watchlist.configurePreferences({ daily_limit: changes.briefing_daily_limit });
      after.briefing = { daily_limit: nextBriefing.daily_limit };
      if (beforeBriefing.daily_limit !== nextBriefing.daily_limit) {
        diffs.push({
          field: 'briefing_daily_limit',
          label: FIELD_LABELS.briefing_daily_limit,
          before: beforeBriefing.daily_limit,
          after: nextBriefing.daily_limit,
        });
      }
    }

    // 7.6 Model pricing (CNY per 1M tokens)
    if (changes.model_pricing !== undefined && this.deps.pricing) {
      const activeModel = changes.llm_model ?? effectiveBefore.llm_model;
      const targetKey = (changes.model_pricing.model || activeModel).trim().toLowerCase();
      const prevOverride = this.deps.pricing.overrides()[targetKey] ?? null;
      const result = this.deps.pricing.set(activeModel, changes.model_pricing, 'assistant');
      before.pricing = { model: result.targetModel, override: prevOverride };
      after.pricing = { model: result.targetModel, override: result.next };
      const formatRate = (entry: ModelPricingEntry | null) => {
        if (!entry) return '未定价';
        const base = `输入 ¥${entry.input_per_million_cny} / 缓存 ¥${entry.cache_read_per_million_cny} / 输出 ¥${entry.output_per_million_cny}`;
        const rules = entry.time_rules?.length ? `（含 ${entry.time_rules.length} 条分时规则）` : '';
        return base + rules;
      };
      diffs.push({
        field: 'model_pricing',
        label: `${FIELD_LABELS.model_pricing}（${result.targetModel}）`,
        before: formatRate(result.previous),
        after: formatRate(result.next),
      });
    }

    // 8. App settings (Tier 1 & Tier 2)
    const settingMap: Array<[keyof ConfigureChanges, keyof RuntimeSettings]> = [
      ['user_name', 'user_name'],
      ['pet_name', 'pet_name'],
      ['pet_click_feedback_enabled', 'pet_click_feedback_enabled'],
      ['pet_clock_enabled', 'pet_clock_enabled'],
      ['pet_clock_show_seconds', 'pet_clock_show_seconds'],
      ['pet_exp_bar_enabled', 'pet_exp_bar_enabled'],
      ['pet_idle_after_minutes', 'pet_idle_after_minutes'],
      ['pet_sleepy_start_hour', 'pet_sleepy_start_hour'],
      ['pet_sleepy_end_hour', 'pet_sleepy_end_hour'],
      ['daily_greeting_enabled', 'daily_greeting_enabled'],
      ['chat_message_time_enabled', 'chat_message_time_enabled'],
      ['chat_time_divider_enabled', 'chat_time_divider_enabled'],
      ['conversation_timeline_enabled', 'conversation_timeline_enabled'],
      ['focus_default_minutes', 'focus_default_minutes'],
      ['focus_break_minutes', 'focus_break_minutes'],
      ['task_timeout', 'task_timeout'],
      ['execution_max_tool_calls_per_task', 'execution_max_tool_calls_per_task'],
      ['execution_max_tool_result_chars', 'execution_max_tool_result_chars'],
      ['skill_auto_candidate_enabled', 'skill_auto_candidate_enabled'],
      ['memory_profile_inject_enabled', 'memory_profile_inject_enabled'],
      ['memory_gateway_min_confidence', 'memory_gateway_min_confidence'],
      ['llm_model', 'llm_model'],
      ['llm_base_url', 'llm_base_url'],
      ['execution_local_tools_enabled', 'execution_local_tools_enabled'],
      ['memory_session_search_enabled', 'memory_session_search_enabled'],
      ['memory_session_search_default_scope', 'memory_session_search_default_scope'],
      ['jev_mode', 'jev_mode'],
    ];
    const settingsPatch: Record<string, JsonValue> = {};
    const settingsBefore: Record<string, JsonValue> = {};
    for (const [changeKey, settingKey] of settingMap) {
      const nextValue = changes[changeKey];
      if (nextValue === undefined) continue;
      settingsPatch[settingKey] = nextValue as JsonValue;
      settingsBefore[settingKey] = effectiveBefore[settingKey] as JsonValue;
      if (effectiveBefore[settingKey] !== nextValue) {
        diffs.push({
          field: changeKey,
          label: FIELD_LABELS[changeKey],
          before: effectiveBefore[settingKey] as JsonValue,
          after: nextValue as JsonValue,
        });
      }
    }
    let restartRequired = false;
    if (Object.keys(settingsPatch).length > 0) {
      before.settings = settingsBefore;
      after.settings = settingsPatch;
      if ('jev_mode' in settingsPatch) await this.deps.stopJev();
      const view = this.deps.settings.patch({ values: settingsPatch });
      this.deps.knowledge.bootstrap();
      restartRequired = view.restart_required;
    }

    const summary = diffs.length
      ? diffs.map(item => item.label).join('、')
      : keys.map(key => FIELD_LABELS[key]).join('、');

    const id = randomUUID();
    const now = Date.now() / 1000;
    this.deps.store.run(
      'INSERT INTO config_change_log(id,session_id,turn_id,tier,summary,reason,before_json,after_json,changes_json,created_at,reverted_at) VALUES(?,?,?,?,?,?,?,?,?,?,NULL)',
      id,
      state.session_id,
      state.turn_id,
      tier,
      summary.slice(0, 300),
      parsed.reason.slice(0, 300),
      JSON.stringify(before),
      JSON.stringify(after),
      JSON.stringify(diffs),
      now,
    );

    this.emitChanged('configure', { change_id: id, tier, restart_required: restartRequired }, state.session_id, state.turn_id);

    return JSON.stringify({
      applied: true,
      change_id: id,
      tier,
      restart_required: restartRequired,
      summary,
      changes: diffs,
    });
  }

  listChanges(sessionId = '', limit = 30): ConfigChangeRecord[] {
    const rows = sessionId
      ? this.deps.store.connection
          .prepare('SELECT * FROM config_change_log WHERE session_id=? ORDER BY created_at DESC LIMIT ?')
          .all(sessionId, limit)
      : this.deps.store.connection
          .prepare('SELECT * FROM config_change_log ORDER BY created_at DESC LIMIT ?')
          .all(limit);
    return rows.map(row => this.parseRow(row));
  }

  async revertChange(changeId: string): Promise<{ reverted: boolean; record: ConfigChangeRecord }> {
    const row = this.deps.store.connection.prepare('SELECT * FROM config_change_log WHERE id=?').get(changeId);
    if (!row) throw Error('找不到该条配置变更记录');
    const existing = this.parseRow(row);
    if (existing.reverted_at !== null) throw Error('该条配置变更已经撤销');

    const before = parseStoredJson(String(row.before_json)) as Snapshot;

    if (before.ui) {
      this.setUiPreferences(before.ui, false);
    }
    if (before.appearance) {
      await this.deps.appearance.save(CompanionPreferencesSchema.parse(before.appearance));
    }
    if (before.companionship) {
      this.deps.companionship.configure(CompanionPolicySchema.parse(before.companionship));
    }
    if (before.care) {
      this.deps.care.configure(CarePolicySchema.parse({
        ...this.deps.care.policy,
        enabled: before.care.enabled,
        start_hour: before.care.start_hour,
        end_hour: before.care.end_hour,
        timezone: before.care.timezone,
      }), randomUUID());
    }
    if (before.discovery) {
      const currentDisc = this.deps.discovery.view().policy;
      this.deps.discovery.configure(randomUUID(), {
        revision: currentDisc.revision,
        enabled: before.discovery.enabled,
        interests: before.discovery.interests,
        repositories: before.discovery.repositories,
      });
    }
    if (before.focus) {
      if (before.focus.state === 'idle' || before.focus.state === 'finished') this.deps.focus.stop();
      else if (before.focus.state === 'paused') this.deps.focus.pause();
      else if (before.focus.state === 'focusing') this.deps.focus.resume();
    }
    if (before.learning) {
      await this.deps.learning.configure(LearningPolicySchema.parse({
        ...this.deps.learning.policy,
        ...before.learning,
      }));
    }
    if (before.briefing && this.deps.watchlist) {
      this.deps.watchlist.configurePreferences({ daily_limit: before.briefing.daily_limit });
    }
    if (before.pricing && this.deps.pricing) {
      this.deps.pricing.restoreOverride(before.pricing.model, before.pricing.override);
    }
    if (before.settings && Object.keys(before.settings).length > 0) {
      if ('jev_mode' in before.settings) await this.deps.stopJev();
      this.deps.settings.patch({ values: before.settings });
      this.deps.knowledge.bootstrap();
    }

    const revertedAt = Date.now() / 1000;
    this.deps.store.run('UPDATE config_change_log SET reverted_at=? WHERE id=?', revertedAt, changeId);
    const updated = this.parseRow(this.deps.store.connection.prepare('SELECT * FROM config_change_log WHERE id=?').get(changeId)!);
    this.emitChanged('revert', { change_id: changeId }, updated.session_id, updated.turn_id);
    return { reverted: true, record: updated };
  }

  private parseRow(row: Record<string, unknown>): ConfigChangeRecord {
    const changes = parseStoredJson(String(row.changes_json)) as ConfigChangeDiff[];
    return ConfigChangeRecordSchema.parse({
      id: String(row.id),
      session_id: String(row.session_id ?? ''),
      turn_id: String(row.turn_id ?? ''),
      tier: Number(row.tier) === 2 ? 2 : 1,
      summary: String(row.summary),
      reason: String(row.reason ?? ''),
      changes,
      created_at: Number(row.created_at),
      reverted_at: row.reverted_at === null || row.reverted_at === undefined ? null : Number(row.reverted_at),
      revertible: row.reverted_at === null || row.reverted_at === undefined,
    });
  }
}
