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
