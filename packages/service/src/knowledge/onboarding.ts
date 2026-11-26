import {
  CompanionProfileSchema,
  MemoryItemSchema,
  OnboardingSaveSchema,
  OnboardingViewSchema,
  localTimestamp,
  trimUserText,
  type CompanionProfile,
  type OnboardingSave,
  type OnboardingView,
  type PersonaPreset,
  type ScheduleRhythm,
} from '@lobuddy/contracts';
import { sanitizeMemory, stableIdentity } from '@lobuddy/domain';
import type { SettingsRepository } from '../config/settings.js';
import type { Companionship } from '../companion/policy.js';
import type { WatchlistService } from '../butler/watchlist.js';
import { Store } from '../storage/database.js';
import { PetRepository } from '../storage/pet.js';
import { Preferences } from '../storage/preferences.js';
import type { KnowledgeService } from './service.js';

const PROFILE_KEY = 'companion_profile';
const PERSONA_MEMORY_ID = stableIdentity('onboarding:persona');
const USER_PROFILE_MEMORY_ID = stableIdentity('onboarding:user-profile');

const PERSONA_LABELS: Record<PersonaPreset, string> = {
  banter: '松弛损友',
  buddy: '日常搭子',
  calm: '冷静老友',
};

const PERSONA_GUIDELINES: Record<PersonaPreset, string> = {
  banter: '你的相处底色是「松弛损友」：熟人感强、带一点恰到好处的轻调侃和吐槽、直来直去不端着，关键时刻靠谱兜底，绝不刻薄或阴阳怪气。',
  buddy: '你的相处底色是「日常搭子」：温和松弛、会自然接话、聊生活和手头事都顺手，像随时在线的真人朋友。',
  calm: '你的相处底色是「冷静老友」：情绪稳、话不多但句句在点上、不啰嗦不煽情，给建议和帮忙都利落干脆。',
};

const SCHEDULE_LABELS: Record<ScheduleRhythm, string> = {
  early: '早起型（通常 22:00 后休息）',
  regular: '常规作息（通常 23:00 后休息）',
  night_owl: '夜猫子（常在凌晨后才休息）',
};

export function readCompanionProfile(store: Store): CompanionProfile {
  const raw = new Preferences(store).json(PROFILE_KEY);
  const parsed = CompanionProfileSchema.safeParse(raw);
  return parsed.success ? parsed.data : CompanionProfileSchema.parse({});
}

export function buildFriendPersonaPrompt(profile: CompanionProfile, petName: string): string {
  const lines: string[] = [
    `你是用户的桌面伙伴「${petName || 'Lobuddy'}」，定位是像真人朋友一样长期陪在桌面角落的搭子，而不是冷冰冰的客服或机械工具。`,
    PERSONA_GUIDELINES[profile.persona_preset],
  ];
  if (profile.persona_note.trim()) {
    lines.push(`用户补充的相处气质要求：${profile.persona_note.trim()}`);
  }
  if (profile.user_focus.length > 0 || profile.user_bio.trim()) {
    const parts: string[] = [];
    if (profile.user_focus.length > 0) parts.push(`近期关注方向：${profile.user_focus.join('、')}`);
    if (profile.user_bio.trim()) parts.push(`近况：${profile.user_bio.trim()}`);
    lines.push(`用户初始画像（${SCHEDULE_LABELS[profile.schedule_rhythm]}）：${parts.join('；')}。`);
  }
  if (profile.short_casual_chat) {
    lines.push(
      '日常闲聊默认像真人朋友发微信一样：1到3句自然口语，直接接话或说重点，不主动套 Markdown 标题、分割线或 1.2.3. 编号清单，也不用“如果你还有什么需要随时告诉我”这类客服收尾；只有在用户明确要求整理、总结、列方案或写文档时再使用结构化排版。',
    );
  }
  return lines.join('\n');
}

export class OnboardingService {
  private readonly preferences: Preferences;
  private readonly pets: PetRepository;

  constructor(
    private readonly store: Store,
    private readonly deps: {
      settings: SettingsRepository;
      knowledge: KnowledgeService;
      companionship: Companionship;
      watchlist: WatchlistService;
      onChanged?: (scope: string) => void;
    },
  ) {
    this.preferences = new Preferences(store);
    this.pets = new PetRepository(store);
  }

  get(): OnboardingView {
    const profile = readCompanionProfile(this.store);
    const pet = this.pets.getOrCreate();
    const settings = this.deps.settings.effective();
    const petName = pet.name || settings.pet_name || 'Lobuddy';
    return OnboardingViewSchema.parse({
      profile,
      pet_name: petName,
      user_name: settings.user_name || '',
      watchlist_count: this.deps.watchlist.list().length,
    });
  }

  save(rawInput: OnboardingSave): OnboardingView {
    const input = OnboardingSaveSchema.parse(rawInput);
    const existing = readCompanionProfile(this.store);

    if (input.dismissed && !input.completed) {
      const next = CompanionProfileSchema.parse({
        ...existing,
        dismissed: true,
        updated_at: localTimestamp(),
      });
      this.preferences.set(PROFILE_KEY, JSON.stringify(next));
      this.deps.onChanged?.('profile.onboarding');
      return this.get();
    }

    const settingsPatch: Record<string, string> = {};
    const cleanedPetName = input.pet_name ? trimUserText(input.pet_name) : '';
    if (cleanedPetName) {
      settingsPatch.pet_name = cleanedPetName;
      const pet = this.pets.getOrCreate();
      this.pets.save({ ...pet, name: cleanedPetName, updated_at: localTimestamp() });
    }
    if (input.user_name !== undefined) {
      settingsPatch.user_name = trimUserText(input.user_name);
    }
    if (Object.keys(settingsPatch).length > 0) {
      this.deps.settings.patch({ values: settingsPatch });
      this.deps.knowledge.bootstrap();
    }

    const nextProfile = CompanionProfileSchema.parse({
      completed: input.completed,
      dismissed: input.dismissed,
      persona_preset: input.persona_preset,
      persona_note: sanitizeMemory(input.persona_note),
      user_focus: input.user_focus.map(tag => sanitizeMemory(tag)).filter(Boolean),
      user_bio: sanitizeMemory(input.user_bio),
      schedule_rhythm: input.schedule_rhythm,
      checkin_rhythm: input.checkin_rhythm,
      short_casual_chat: input.short_casual_chat,
      updated_at: localTimestamp(),
    });
    this.preferences.set(PROFILE_KEY, JSON.stringify(nextProfile));

    // Sync transparent, user-editable & forgettable memories via MemoryWriteGateway.
    const personaParts = [`朋友底色：${PERSONA_LABELS[nextProfile.persona_preset]}`];
    if (nextProfile.persona_note) personaParts.push(`补充风格：${nextProfile.persona_note}`);
    if (nextProfile.short_casual_chat) personaParts.push('闲聊默认短句口语，不套模板清单');
    this.deps.knowledge.gateway.saveManual(MemoryItemSchema.parse({
      ...(this.deps.knowledge.repo.get(PERSONA_MEMORY_ID) ?? { id: PERSONA_MEMORY_ID, memory_type: 'system_profile' }),
      memory_type: 'system_profile',
      title: '初始画像 · 相处风格',
      content: personaParts.join('；'),
      status: 'active',
      priority: 92,
    }));

    const userParts: string[] = [];
    if (nextProfile.user_focus.length > 0) userParts.push(`近期在忙/关注：${nextProfile.user_focus.join('、')}`);
    if (nextProfile.user_bio) userParts.push(`近况：${nextProfile.user_bio}`);
    userParts.push(`作息：${SCHEDULE_LABELS[nextProfile.schedule_rhythm]}`);
    if (nextProfile.user_focus.length > 0 || nextProfile.user_bio) {
      this.deps.knowledge.gateway.saveManual(MemoryItemSchema.parse({
        ...(this.deps.knowledge.repo.get(USER_PROFILE_MEMORY_ID) ?? { id: USER_PROFILE_MEMORY_ID, memory_type: 'user_profile' }),
        memory_type: 'user_profile',
        title: '初始画像 · 关于我',
        content: userParts.join('；'),
        status: 'active',
        priority: 91,
      }));
    } else if (this.deps.knowledge.repo.get(USER_PROFILE_MEMORY_ID)) {
      this.deps.knowledge.gateway.delete(USER_PROFILE_MEMORY_ID);
    }

    // Apply proactive cadence without clobbering user's DND toggle.
    const cadence = nextProfile.checkin_rhythm === 'quiet'
      ? { daily_limit: 2, interval_minutes: 120 }
      : nextProfile.checkin_rhythm === 'twice_daily'
        ? { daily_limit: 3, interval_minutes: 180 }
        : { daily_limit: 5, interval_minutes: 60 };
    this.deps.companionship.configure({
      ...this.deps.companionship.policy,
      ...cadence,
    });

    // Seed initial Watchlist items (deduplicated) and kick off an async refresh so briefing has real content.
    let addedWatches = 0;
    if (input.watch_seeds.length > 0) {
      const currentWatches = this.deps.watchlist.list();
      const seen = new Set(
        currentWatches.flatMap(item => [
          item.title.toLowerCase(),
          ...item.sources.map(source => `${source.kind}:${source.target.toLowerCase()}`),
        ]),
      );
      for (const seed of input.watch_seeds) {
        const key = `${seed.kind}:${seed.target.toLowerCase()}`;
        if (seen.has(seed.title.toLowerCase()) || seen.has(key)) continue;
        try {
          this.deps.watchlist.save({
            id: '',
            title: seed.title,
            domain: seed.domain || '通用',
            keywords: seed.keywords,
            sources: [{ kind: seed.kind, target: seed.target, label: seed.title }],
            enabled: true,
          });
          seen.add(seed.title.toLowerCase());
          seen.add(key);
          addedWatches += 1;
        } catch {
          // Ignore malformed individual seed without aborting onboarding save.
        }
      }
    }

    this.deps.knowledge.relationship.invalidate(true);
    this.deps.onChanged?.('profile.onboarding');

    if (addedWatches > 0) {
      void this.deps.watchlist.refresh().catch(() => {});
    }

    return this.get();
  }
}
