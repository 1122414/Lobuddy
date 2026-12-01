export type PersonaPreset = 'banter' | 'buddy' | 'calm';
export type ScheduleRhythm = 'early' | 'regular' | 'night_owl';
export type ReactionKind = 'poke' | 'shake' | 'focus_done' | 'late_night';

const REACTIONS: Record<PersonaPreset, Record<ReactionKind, readonly string[]>> = {
  banter: {
    poke: [
      '干嘛，戳我两下就想白嫖聊天？',
      '在呢在呢，别戳了，有事快说。',
      '哟，终于想起角落里还有个活物了？',
      '戳我也没红包，不过可以听你吐槽两句。',
      '手痒了？要不直接点我开聊。',
      '咋了，写不动了来找我摸鱼？',
    ],
    shake: [
      '喂喂喂，轻点拎，晕了晕了！',
      '干嘛甩我，我又不是解压球。',
      '把我放回舒服点的角落行不行。',
      '好了好了，换个地儿蹲着就是了。',
    ],
    focus_done: [
      '居然真坚持下来了，行啊你，去喝口水吧。',
      '收工！歇会儿，别立刻又扑回屏幕。',
      '这轮稳稳拿下，奖励自己摸五分钟鱼。',
    ],
    late_night: [
      '都这点了还不睡，明天起不来别找我哭。',
      '夜猫子，再不收尾屏幕都要替你困了。',
      '熬这么晚，记得喝口水，早点收工。',
    ],
  },
  buddy: {
    poke: [
      '在呢，刚发了会儿呆，怎么啦？',
      '戳我干嘛，想聊两句还是歇会儿？',
      '我在桌角蹲着呢，随时喊我。',
      '忙累了吧，伸个懒腰再继续？',
      '点我一下就能直接开聊，我在。',
      '嘿，刚才想到什么好玩的了？',
    ],
    shake: [
      '哇，换个位置看你干活也不错。',
      '轻点拎呀，差点站不稳啦。',
      '好嘞，我就蹲在这边陪你。',
      '挪好啦，这个角落视野挺好。',
    ],
    focus_done: [
      '辛苦啦，这轮专注完成，起来活动下肩膀吧。',
      '刚刚那会儿挺稳的，去倒杯水歇一会？',
      '结束啦，慢慢缓口气再决定下一步。',
    ],
    late_night: [
      '已经挺晚啦，手头收个尾早点休息吧。',
      '还在忙呀，记得眨眨眼、别太熬了。',
      '夜深了，我安静陪你一会儿，做完就去睡哦。',
    ],
  },
  calm: {
    poke: [
      '在。有事直接说。',
      '嗯？喘口气再继续。',
      '我在，随时可以开聊。',
      '手头卡壳了？可以丢给我一起理理。',
      '在听，不急。',
      '歇一分钟也耽误不了事。',
    ],
    shake: [
      '放这儿就行，不挡你视线。',
      '位置换好了。',
      '稳住，别把我甩出屏幕。',
    ],
    focus_done: [
      '这轮收尾了，离开屏幕两分钟吧。',
      '节奏不错，喝口水缓一下。',
      '专注完成，不用急着立刻开下一轮。',
    ],
    late_night: [
      '时间不早了，剩下的明天处理效率更高。',
      '太晚了，收个尾早点睡。',
      '熬夜容易掉节奏，差不多可以停了。',
    ],
  },
};

export function isLateNight(hour: number, rhythm: ScheduleRhythm = 'regular'): boolean {
  if (rhythm === 'early') return hour >= 22 || hour < 5;
  if (rhythm === 'night_owl') return hour >= 1 && hour < 6;
  return hour >= 23 || hour < 5;
}

export function pickReaction(
  kind: ReactionKind,
  persona: PersonaPreset = 'buddy',
  recent: readonly string[] = [],
  random: () => number = Math.random,
): string {
  const pool = REACTIONS[persona]?.[kind] ?? REACTIONS.buddy[kind];
  const filtered = pool.filter(line => !recent.includes(line));
  const candidates = filtered.length > 0 ? filtered : pool;
  const index = Math.min(candidates.length - 1, Math.floor(random() * candidates.length));
  return candidates[index] ?? pool[0]!;
}

type AppCategory = 'browser' | 'code' | 'chat' | 'music' | 'notes' | 'finder' | 'general';

function classifyApp(appName: string): AppCategory {
  const lower = appName.toLowerCase();
  if (/chrome|safari|firefox|arc|edge|brave|opera|browser|浏览器/.test(lower)) return 'browser';
  if (/cursor|code|xcode|terminal|iterm|warp|ghostty|antigravity|idea|pycharm|webstorm|终端|goland/.test(lower)) return 'code';
  if (/wechat|weixin|微信|qq|slack|telegram|discord|feishu|飞书|钉钉|dingtalk|企业微信|mail|邮件/.test(lower)) return 'chat';
  if (/music|spotify|网易云|qq音乐|apple music|itunes|soundcloud|播客|podcast/.test(lower)) return 'music';
  if (/obsidian|notion|notes|备忘录|预览|preview|文本编辑|textedit|pages|word|figma|craft/.test(lower)) return 'notes';
  if (/finder|访达/.test(lower)) return 'finder';
  return 'general';
}

export function pickAppCuriosityLine(
  appName: string,
  persona: PersonaPreset = 'buddy',
  recent: readonly string[] = [],
  random: () => number = Math.random,
): string {
  const clean = appName.trim() || '这个应用';
  const category = classifyApp(clean);
  const pools: Record<PersonaPreset, Record<AppCategory, readonly string[]>> = {
    banter: {
      browser: [`溜达到 ${clean} 旁边瞅一眼，开了多少标签页了？`, `趴在 ${clean} 图标旁围观，别又摸鱼刷太久哦。`],
      code: [`凑近 ${clean} 看看，这会儿是在写神仙代码还是改 Bug？`, `蹲在 ${clean} 图标旁边监工一下～`],
      chat: [`跑到 ${clean} 旁边听墙角…咳，看看有啥热闹消息没。`, `在 ${clean} 图标旁蹲一会儿，记得别漏回重要消息。`],
      music: [`跑到 ${clean} 旁边蹭歌听，这首听着挺带感嘛。`, `在 ${clean} 图标旁晃悠，今天是什么 BGM？`],
      notes: [`凑到 ${clean} 旁边偷瞄一眼，又记了啥大计划？`, `在 ${clean} 图标旁打个转，灵感挺足呀。`],
      finder: [`扒着 ${clean} 图标瞅两眼，桌面文件整理好了没？`, `在 ${clean} 旁边巡逻一圈，安全！`],
      general: [`咦，这是 ${clean} 吗？跑过来近距离围观一下。`, `在 ${clean} 图标旁边蹲一会儿，看看它在忙啥。`],
    },
    buddy: {
      browser: [`好奇地跑到 ${clean} 图标旁边探个头，今天逛到什么有意思的啦？`, `在 ${clean} 旁边停下来看看，发现新东西记得叫我一起聊～`],
      code: [`跑到 ${clean} 图标旁边悄悄看你工作，加油呀！`, `凑近 ${clean} 看看，写累了随时戳我歇一会儿。`],
      chat: [`在 ${clean} 图标旁边蹲一会儿，今天大家聊得开心吗？`, `跑到 ${clean} 旁边瞅两眼，我乖乖不打扰你回消息。`],
      music: [`凑到 ${clean} 图标旁边蹭点旋律，听歌干活更舒服呢～`, `在 ${clean} 旁边跟着节拍轻轻晃一会儿。`],
      notes: [`好奇地看看 ${clean} 图标，里面一定藏着不少好想法吧。`, `跑到 ${clean} 旁边呆一会儿，需要帮忙整理随时喊我。`],
      finder: [`在 ${clean} 图标旁边转悠，里面装了好多你的宝贝资料呀。`, `凑近 ${clean} 瞅瞅，帮你在桌角巡个逻～`],
      general: [`咦，对 ${clean} 有点好奇，跑过来旁边看两眼～`, `在 ${clean} 图标旁边蹲会儿，感觉挺有趣的。`],
    },
    calm: {
      browser: [`路过 ${clean} 图标，停下来看一眼。`, `在 ${clean} 旁边安静待一会儿。`],
      code: [`在 ${clean} 图标旁静静看着，不打扰你思路。`, `凑近 ${clean} 看了一眼，节奏很稳。`],
      chat: [`停在 ${clean} 图标旁边，慢慢处理消息就好。`, `在 ${clean} 旁边短暂停留。`],
      music: [`在 ${clean} 图标旁听一会儿背景音。`, `路过 ${clean}，挺安静的氛围。`],
      notes: [`在 ${clean} 图标旁边看两眼，很专注。`, `停在 ${clean} 旁边，安静陪着。`],
      finder: [`巡查到 ${clean} 图标附近。`, `在 ${clean} 旁边转了一圈。`],
      general: [`有点好奇 ${clean}，过来看看。`, `在 ${clean} 图标旁边安静观察一会儿。`],
    },
  };

  const pool = pools[persona]?.[category] ?? pools.buddy[category];
  const filtered = pool.filter(line => !recent.includes(line));
  const candidates = filtered.length > 0 ? filtered : pool;
  const index = Math.min(candidates.length - 1, Math.floor(random() * candidates.length));
  return candidates[index] ?? pool[0]!;
}
