import {
  CompanionChatterRequestSchema,
  CompanionChatterResponseSchema,
  type CompanionChatterRequest,
  type CompanionChatterResponse,
  type PersonaPreset,
} from '@lobuddy/contracts';
import { codepointSlice, sanitizeMemory, SECRETS } from '@lobuddy/domain';
import type { Store } from '../storage/database.js';
import { PetRepository } from '../storage/pet.js';
import { readCompanionProfile } from '../knowledge/onboarding.js';

const SECRET_TOKEN_RE = /\b(?:sk|tvly|ghp|gho|xox[baprs])-[A-Za-z0-9_-]{16,}\b|bearer\s+[A-Za-z0-9._-]{16,}/iu;
const DEFAULT_AI_COOLDOWN_MS = 90_000;
const DEFAULT_DAILY_AI_LIMIT = 24;
const AI_TIMEOUT_MS = 4500;

type TimeBucket = 'morning' | 'forenoon' | 'noon' | 'afternoon' | 'evening' | 'late_night';

function timeBucketFor(hour: number): { bucket: TimeBucket; label: string } {
  if (hour >= 5 && hour < 9) return { bucket: 'morning', label: '清晨' };
  if (hour >= 9 && hour < 12) return { bucket: 'forenoon', label: '上午' };
  if (hour >= 12 && hour < 14) return { bucket: 'noon', label: '中午' };
  if (hour >= 14 && hour < 18) return { bucket: 'afternoon', label: '下午' };
  if (hour >= 18 && hour < 23) return { bucket: 'evening', label: '晚上' };
  return { bucket: 'late_night', label: '深夜' };
}

function localDay(nowMs: number): string {
  const date = new Date(nowMs);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export function parseChatterModelOutput(raw: string): string | null {
  const trimmed = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  let candidate = '';
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed) && typeof (parsed as Record<string, unknown>).text === 'string') {
      candidate = String((parsed as Record<string, unknown>).text);
    }
  } catch {
    const match = /"text"\s*:\s*"([^"\n]{4,120})"/.exec(trimmed);
    if (match?.[1]) candidate = match[1];
  }
  const cleaned = sanitizeMemory(candidate)
    .replace(/^[\s"'“”「」『』]+|[\s"'“”「」『』]+$/gu, '')
    .replace(/\s+/gu, ' ')
    .trim();
  const len = [...cleaned].length;
  if (len < 4 || len > 64) return null;
  if (SECRETS.test(cleaned) || SECRET_TOKEN_RE.test(cleaned)) return null;
  return cleaned;
}

export function pickLocalChatter(options: {
  kind: CompanionChatterRequest['kind'];
  persona: PersonaPreset;
  hour: number;
  appName?: string;
  typingCount?: number;
  continuousMinutes?: number;
  recentLines?: readonly string[];
  random?: () => number;
}): string {
  const rand = options.random ?? Math.random;
  const recent = options.recentLines ?? [];
  const { bucket } = timeBucketFor(options.hour);
  const app = options.appName ? codepointSlice(sanitizeMemory(options.appName).trim(), 32) : '';

  const pickFrom = (pool: readonly string[]): string => {
    const fresh = pool.filter(line => !recent.includes(line));
    const list = fresh.length > 0 ? fresh : pool;
    const idx = Math.min(list.length - 1, Math.floor(rand() * list.length));
    return list[idx] ?? pool[0]!;
  };

  if (options.kind === 'app_peek' && app) {
    const lower = app.toLowerCase();
    const isCode = /cursor|code|xcode|terminal|iterm|warp|ghostty|antigravity|idea|终端/.test(lower);
    const isBrowser = /chrome|safari|firefox|arc|edge|浏览器/.test(lower);
    const isChat = /wechat|weixin|微信|qq|slack|telegram|discord|飞书|企业微信/.test(lower);
    const isMusic = /music|spotify|网易云|qq音乐|播客/.test(lower);

    const byPersona: Record<PersonaPreset, string[]> = {
      banter: [
        ...(isCode ? [`蹲在 ${app} 图标旁监工，这行代码写顺了没？`, `凑近 ${app} 瞅一眼，今天 Bug 少一点吧！`] : []),
        ...(isBrowser ? [`扒着 ${app} 图标看看，你又开了多少标签页？`, `在 ${app} 旁边围观，发现啥好玩的没？`] : []),
        ...(isChat ? [`跑到 ${app} 旁边蹲会儿，有没有啥热闹消息？`, `在 ${app} 图标旁打个转，别漏回重要消息呀。`] : []),
        ...(isMusic ? [`凑到 ${app} 旁边蹭歌听，今天是什么 BGM？`] : []),
        `溜达到 ${app} 图标旁边瞅两眼，挺有意思的嘛。`,
        `在 ${app} 旁边歇个脚，看看你在忙啥。`,
      ],
      buddy: [
        ...(isCode ? [`跑到 ${app} 图标旁边悄悄给你打气，写累了记得歇会儿～`, `在 ${app} 旁边看看你干活，需要帮忙随时喊我呀。`] : []),
        ...(isBrowser ? [`凑近 ${app} 图标探个头，今天逛到什么有意思的啦？`] : []),
        ...(isChat ? [`在 ${app} 图标旁边蹲一会儿，我乖乖不打扰你回消息。`] : []),
        ...(isMusic ? [`跑到 ${app} 旁边蹭点旋律，听歌干活更舒服呢～`] : []),
        `好奇地跑到 ${app} 图标旁边瞅瞅～`,
        `在 ${app} 旁边呆一会儿，视野还挺不错。`,
      ],
      calm: [
        ...(isCode ? [`在 ${app} 图标旁静静看着，不打扰你思路。`] : []),
        ...(isBrowser ? [`路过 ${app} 图标，停下来看一眼。`] : []),
        ...(isChat ? [`在 ${app} 旁边短暂停留，慢慢回消息就好。`] : []),
        ...(isMusic ? [`在 ${app} 图标旁听一会儿背景音。`] : []),
        `有点好奇 ${app}，过来看看。`,
        `停在 ${app} 旁边安静待一会儿。`,
      ],
    };
    return pickFrom(byPersona[options.persona]);
  }

  if (options.kind === 'typing_milestone') {
    const count = options.typingCount ?? 0;
    const countLabel = count > 0 ? count.toLocaleString('zh-CN') : '好多';
    const high = count >= 3000;
    const byPersona: Record<PersonaPreset, readonly string[]> = {
      banter: high
        ? [
            `今日已狂敲 ${countLabel} 键！键盘都要冒火星了，快甩甩手腕！`,
            `${countLabel} 键达成！我小键盘都快跟不上你的手速啦！`,
          ]
        : [
            `今天已经敲了 ${countLabel} 下啦，我也掏出小键盘陪你一起敲！`,
            `不知不觉敲到 ${countLabel} 键了，这波输出效率挺顶啊。`,
          ],
      buddy: high
        ? [
            `哇，今天已经敲了 ${countLabel} 键啦！超级高产，记得活动一下手腕和肩膀哦～`,
            `陪你一起敲到 ${countLabel} 键了，辛苦啦，倒杯水润润喉吧！`,
          ]
        : [
            `已经敲了 ${countLabel} 键啦！我也搬出我的小键盘陪你同步敲～`,
            `今日 ${countLabel} 键达成！手感很顺呢，我就在桌角陪你一起输出。`,
          ],
      calm: high
        ? [
            `今日已达 ${countLabel} 键，产出很稳。歇半分钟放松下手腕吧。`,
            `${countLabel} 键了，节奏很好，注意保护眼睛和手腕。`,
          ]
        : [
            `今天已经敲了 ${countLabel} 键，我拿出小键盘安静陪你一起。`,
            `今日 ${countLabel} 键，继续按你的节奏来就好。`,
          ],
    };
    return pickFrom(byPersona[options.persona]);
  }

  if (options.kind === 'rest_reminder') {
    const mins = Math.max(1, options.continuousMinutes ?? 50);
    const appPart = app ? `在 ${app} 里` : '在电脑前';
    const keys = options.typingCount && options.typingCount >= 500 ? `、敲了 ${options.typingCount.toLocaleString('zh-CN')} 键` : '';
    const byPersona: Record<PersonaPreset, readonly string[]> = {
      banter: [
        `${appPart}连轴转了 ${mins} 分钟${keys}，眼睛和手腕都在举白旗啦，歇 5 分钟？`,
        `连续肝了 ${mins} 分钟啦！再不起来喝口水活动下脖子，我要替你按暂停键咯。`,
        `已经连着专注 ${mins} 分钟了${keys}，起身伸个懒腰，回来效率更高！`,
      ],
      buddy: [
        `${appPart}连续忙了 ${mins} 分钟啦${keys}，要不要歇 5 分钟、喝口水放松下眼睛？`,
        `不知不觉已经连着工作 ${mins} 分钟了，辛苦啦～站起来活动下肩膀吧。`,
        `陪你连轴转了 ${mins} 分钟，眨眨眼看看远处，歇一小会儿再继续呀～`,
      ],
      calm: [
        `${appPart}已连续专注 ${mins} 分钟${keys}。建议休息 5 分钟，放松眼部与肩颈。`,
        `连续工作满 ${mins} 分钟，停下来喝口水、远眺一会儿会更稳。`,
        `专注节奏很好，已经 ${mins} 分钟了，先小休片刻再继续。`,
      ],
    };
    return pickFrom(byPersona[options.persona]);
  }

  if (options.kind === 'stroll') {
    const strollPool: Record<PersonaPreset, readonly string[]> = {
      banter: [
        '久坐不动脚都麻了，我先替你在桌面上散两步！',
        '换个地盘蹲着，这边风水看着更好。',
        '巡逻一圈桌面，确认没人偷偷摸鱼…除了我。',
        '活动一下腿脚，顺便提醒你肩膀别耸那么高。',
        '从左边溜达到右边，感觉桌面又变宽敞了点。',
        '走两步找个好位置，继续看你大显身手。',
      ],
      buddy: [
        '在桌面上慢慢溜达两步，换个角度陪你～',
        '挪个舒服的小角落，顺便提醒你喝口水呀。',
        '散个小步活动一下，你也可以眨眨眼放松下哦。',
        '刚刚看到这边光线不错，过来这边蹲会儿～',
        '巡逻完一圈桌面啦，一切平安！',
        '伸个懒腰走两步，等会儿想聊什么随时点我。',
      ],
      calm: [
        '换个位置安静待着，不挡你视线。',
        '在桌面边角转了一圈，顺便活动一下。',
        '挪到这边，视野清爽些。',
        '走两步停下来，继续安静陪你。',
        '桌面巡查完毕，一切如常。',
      ],
    };
    return pickFrom(strollPool[options.persona]);
  }

  // idle_musing: rich time-aware + random desktop pet thoughts
  const timeLines: Record<PersonaPreset, Record<TimeBucket, readonly string[]>> = {
    banter: {
      morning: ['早起的人运气不会差，先喝口温水醒醒神？', '新的一天开机啦，今天准备先收拾哪件大事？'],
      forenoon: ['上午精力最足，趁现在先把最难那块啃了吧。', '键盘敲得噼里啪啦的，听着像在干大事！'],
      noon: ['快到干饭/午休点啦，别光顾着盯屏幕忘了吃饭。', '中午犯困很正常，趴五分钟再战也不迟。'],
      afternoon: ['下午茶时间到！没奶茶至少也倒杯水续续命。', '感觉下午的空气都慢半拍，伸个大懒腰吧。'],
      evening: ['辛苦忙了一天，晚上记得留点时间给自己放松呀。', '天黑啦，屏幕亮度可以调柔和一点哦。'],
      late_night: ['这么晚还亮着屏，夜猫子记得早点收尾睡觉！', '深夜灵感虽好，但眼睛和脖子都在抗议啦。'],
    },
    buddy: {
      morning: ['早呀！今天也要顺顺利利的，我在桌角陪你开始～', '刚睡醒有点迷糊，先一起慢慢进入状态吧。'],
      forenoon: ['上午节奏挺稳的呢，记得偶尔抬头看看远处护眼哦。', '我在旁边发了会儿呆，想到什么好点子都可以丢给我。'],
      noon: ['中午啦，吃点好吃的再继续，别饿着自己呀～', '午后阳光暖洋洋的，感觉都要跟着犯困了。'],
      afternoon: ['下午容易走神，要不要倒杯水活动下肩膀？', '安静陪你敲键盘的下午，其实还挺治愈的。'],
      evening: ['傍晚啦，今天有没有哪件小事让你觉得挺开心的？', '忙完手头这一段，晚上好好歇一歇吧～'],
      late_night: ['夜深啦，我小声陪着你，做完这件就早点休息哦。', '这么晚还在坚持，记得眨眨眼、喝口温水。'],
    },
    calm: {
      morning: ['早。今天可以按自己的节奏慢慢推进。', '新的一天开始了，需要整理待办随时说。'],
      forenoon: ['上午适合处理需要专注的事，我在一旁安静待着。', '保持节奏，偶尔离开屏幕十秒放松眼睛。'],
      noon: ['中午了，记得按时吃饭和短暂休息。', '歇一会儿，下午效率会更高。'],
      afternoon: ['下午适合收束手头的事项，喝口水缓一下。', '安静陪着，卡壳了可以丢给我一起理理。'],
      evening: ['晚上节奏放慢些，没必要把所有事都挤在今天。', '一天快收尾了，辛苦。'],
      late_night: ['时间很晚了，剩下的明天处理会更省力。', '早点休息，熬夜容易掉节奏。'],
    },
  };

  const quirkyPool: Record<PersonaPreset, readonly string[]> = {
    banter: [
      '刚刚突然想到一个冷笑话…算了，怕冷到你写代码手抖。',
      '数了数我今天眨眼的次数，感觉自己是个称职的桌面吉祥物。',
      '你要是无聊了可以双击戳我一下，虽然也没红包就是了。',
      '在桌角发呆也能算在认真陪伴，这波不亏吧？',
    ],
    buddy: [
      '刚刚在心里悄悄盘点今天，感觉有你在屏幕前挺热闹的～',
      '突然想伸个大大的懒腰，你也可以一起活动一下脖子哦。',
      '如果突然刷到什么好玩的新闻或新角色，喊我帮你搜一搜呀。',
      '桌面角落风平浪静，我就乖乖蹲在这里等你随时找我聊。',
    ],
    calm: [
      '桌面很安静，适合安心做自己的事。',
      '随时可以点我记下灵感，或者帮你查点资料。',
      '偶尔深呼吸一次，肩膀会轻松很多。',
    ],
  };

  const combined = [...timeLines[options.persona][bucket], ...quirkyPool[options.persona]];
  return pickFrom(combined);
}

export interface CompanionChatterDeps {
  store: Store;
  analyze?: (prompt: string, signal: AbortSignal) => Promise<string>;
  canRunAi: () => boolean;
  clock?: () => number;
  aiCooldownMs?: number;
  dailyAiLimit?: number;
}

export class CompanionChatter {
  private lastAiAt = 0;
  private aiDay = '';
  private aiCount = 0;
  private inFlight = false;

  constructor(private readonly deps: CompanionChatterDeps) {}

  private now(): number {
    return this.deps.clock ? this.deps.clock() : Date.now();
  }

  async generate(raw: CompanionChatterRequest, signal?: AbortSignal): Promise<CompanionChatterResponse> {
    const params = CompanionChatterRequestSchema.parse(raw);
    const nowMs = this.now();
    const hour = new Date(nowMs).getHours();
    const profile = readCompanionProfile(this.deps.store);
    const persona = profile.persona_preset;
    const petName = new PetRepository(this.deps.store).getOrCreate().name || 'Lobuddy';
    const appName = params.app_name ? codepointSlice(sanitizeMemory(params.app_name).trim(), 32) : '';

    const cooldownMs = this.deps.aiCooldownMs ?? DEFAULT_AI_COOLDOWN_MS;
    const dailyLimit = this.deps.dailyAiLimit ?? DEFAULT_DAILY_AI_LIMIT;
    const today = localDay(nowMs);
    if (this.aiDay !== today) {
      this.aiDay = today;
      this.aiCount = 0;
    }

    const canCallAi =
      Boolean(this.deps.analyze) &&
      !this.inFlight &&
      this.deps.canRunAi() &&
      this.aiCount < dailyLimit &&
      (this.lastAiAt === 0 || nowMs - this.lastAiAt >= cooldownMs);

    if (canCallAi && this.deps.analyze) {
      this.inFlight = true;
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), AI_TIMEOUT_MS);
      const onParentAbort = () => controller.abort();
      signal?.addEventListener('abort', onParentAbort, { once: true });
      try {
        const { label: timeLabel } = timeBucketFor(hour);
        const personaDesc =
          persona === 'banter'
            ? '松弛损友（轻幽默、自然吐槽但暖心，不阴阳怪气）'
            : persona === 'calm'
              ? '冷静老友（克制简短、沉稳舒缓、不吵闹）'
              : '日常搭子（亲切自然、轻松陪伴、像好朋友）';
        const sceneDesc =
          params.kind === 'rest_reminder'
            ? `用户已经在电脑前${appName ? `（当前主要在用「${appName}」）` : ''}连续工作了 ${params.continuous_minutes ?? 50} 分钟${params.typing_count ? `，今日累计敲击 ${params.typing_count} 键` : ''}，你想温和自然地提醒对方歇 5 分钟、喝口水或放松下眼睛和肩颈`
            : params.kind === 'typing_milestone'
              ? `用户今天已经累计敲击键盘 ${params.typing_count ?? 0} 次，你刚原地掏出小键盘陪用户一起打字并庆祝这个小里程碑`
              : params.kind === 'app_peek' && appName
                ? `刚溜达到 macOS 桌面上的「${appName}」图标旁边好奇看了一眼`
                : params.kind === 'stroll'
                  ? '刚在桌面上悠闲地散了几步换了个舒服位置'
                  : '正安静待在桌角发呆、突然冒出一个生活小念头或随口关心';

        const instructions =
          '你是桌面虚拟宠物伙伴，需要生成一句极短的自然中文随口自言自语或搭话。' +
          '规则：1）只输出严格 JSON：{"text":"你的短句"}；2）长度控制在 10 到 38 个汉字，自然口语，像真实小伙伴随口说的话，不要书面腔、不要加引号或表情包堆砌；' +
          '3）不要编造未发生的事实、不要假装看到屏幕私密内容、不要连续追问、不要包含任何敏感信息；4）不要与 recent_lines 雷同。';
        const payload = JSON.stringify({
          pet_name: petName,
          persona: personaDesc,
          time_of_day: timeLabel,
          scene: sceneDesc,
          ...(appName ? { app_name: appName } : {}),
          ...(params.typing_count !== undefined ? { today_keystrokes: params.typing_count } : {}),
          ...(params.continuous_minutes !== undefined ? { continuous_work_minutes: params.continuous_minutes } : {}),
          recent_lines: params.recent_lines.slice(-3),
        });

        const rawOutput = await this.deps.analyze(`${instructions}\n${payload}`, controller.signal);
        const parsed = parseChatterModelOutput(rawOutput);
        if (parsed && !params.recent_lines.includes(parsed)) {
          this.lastAiAt = nowMs;
          this.aiCount += 1;
          return CompanionChatterResponseSchema.parse({ text: parsed, source: 'ai' });
        }
      } catch {
        // Fall through silently to rich local utterance pool.
      } finally {
        clearTimeout(timeout);
        signal?.removeEventListener('abort', onParentAbort);
        this.inFlight = false;
      }
    }

    const fallback = pickLocalChatter({
      kind: params.kind,
      persona,
      hour,
      appName: appName || undefined,
      typingCount: params.typing_count,
      continuousMinutes: params.continuous_minutes,
      recentLines: params.recent_lines,
    });
    return CompanionChatterResponseSchema.parse({ text: fallback, source: 'local' });
  }
}
