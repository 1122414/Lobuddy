import { useState } from 'react';
import type {
  CheckinRhythm,
  CompanionPreferences,
  OnboardingView,
  OnboardingWatchSeed,
  PersonaPreset,
  ScheduleRhythm,
  WatchSourceKind,
} from '../../../shared/desktop-protocol';
import { errorText, request } from '../api';
import { CompanionAvatar } from './CompanionAvatar';
import { Icon } from './Icon';

const PERSONA_OPTIONS: Array<{ id: PersonaPreset; title: string; tag: string; sample: string }> = [
  {
    id: 'banter',
    title: '松弛损友',
    tag: '熟人吐槽 · 不端着',
    sample: '“写不动了？来吐槽两句，别自己对着屏幕硬熬。”',
  },
  {
    id: 'buddy',
    title: '日常搭子',
    tag: '温和自然 · 会接话',
    sample: '“在呢，刚刷到个有意思的东西，忙完喊我聊聊呀。”',
  },
  {
    id: 'calm',
    title: '冷静老友',
    tag: '言简意赅 · 稳重利落',
    sample: '“嗯，说重点就行，剩下的交给我盯着。”',
  },
];

const FOCUS_TAGS = [
  '独立开发',
  '编程与 AI',
  '游戏与攻略',
  '设计创作',
  '求职与成长',
  '阅读与效率',
  '数码科技',
  '日常摸鱼吐槽',
];

const SCHEDULE_OPTIONS: Array<{ id: ScheduleRhythm; label: string; hint: string }> = [
  { id: 'early', label: '早起型', hint: '22:00 后尽量安静' },
  { id: 'regular', label: '常规作息', hint: '23:00 后减少打扰' },
  { id: 'night_owl', label: '夜猫子', hint: '凌晨前都可以偶尔冒泡' },
];

const CHECKIN_OPTIONS: Array<{ id: CheckinRhythm; label: string; hint: string }> = [
  { id: 'quiet', label: '安静为主', hint: '每天最多 2 次，只提重要事' },
  { id: 'twice_daily', label: '早晚碰头', hint: '每天约 3 次，间隔更从容' },
  { id: 'casual', label: '随缘聊几句', hint: '有新鲜事或惦记就轻轻碰你' },
];

const PRESET_WATCH_SEEDS: Array<OnboardingWatchSeed & { desc: string }> = [
  {
    title: 'Hacker News 科技热榜',
    domain: '科技',
    kind: 'rss_atom',
    target: 'https://hnrss.org/frontpage',
    keywords: [],
    desc: 'RSS 公开源 · 每天挑高赞技术与产品动态',
  },
  {
    title: 'AI 与开源新动态',
    domain: 'AI',
    kind: 'web_search',
    target: 'AI 开源模型 工具 发布',
    keywords: ['AI', '开源'],
    desc: '公开检索 · 跟踪近期热门开源与模型更新',
  },
  {
    title: '游戏新版本与活动资讯',
    domain: '游戏',
    kind: 'web_search',
    target: '热门游戏 新版本 活动 攻略',
    keywords: ['活动', '攻略'],
    desc: '公开检索 · 盯紧新活动与社区讨论',
  },
];

export function OnboardingWizard({
  initial,
  preferences,
  mode = 'inline',
  onDone,
  onSkip,
}: {
  initial: OnboardingView;
  preferences?: CompanionPreferences;
  mode?: 'inline' | 'modal';
  onDone: (updated: OnboardingView) => void;
  onSkip: () => void;
}) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [petName, setPetName] = useState(initial.pet_name || 'Lobuddy');
  const [userName, setUserName] = useState(initial.user_name || '');
  const [persona, setPersona] = useState<PersonaPreset>(initial.profile.persona_preset || 'buddy');
  const [personaNote, setPersonaNote] = useState(initial.profile.persona_note || '');
  const [shortCasual, setShortCasual] = useState(initial.profile.short_casual_chat ?? true);
  const [userFocus, setUserFocus] = useState<string[]>(initial.profile.user_focus || []);
  const [userBio, setUserBio] = useState(initial.profile.user_bio || '');
  const [schedule, setSchedule] = useState<ScheduleRhythm>(initial.profile.schedule_rhythm || 'regular');
  const [checkin, setCheckin] = useState<CheckinRhythm>(initial.profile.checkin_rhythm || 'casual');
  const [selectedSeeds, setSelectedSeeds] = useState<string[]>(
    initial.watchlist_count === 0 ? [PRESET_WATCH_SEEDS[0]!.title] : [],
  );
  const [customTitle, setCustomTitle] = useState('');
  const [customKind, setCustomKind] = useState<WatchSourceKind>('rss_atom');
  const [customTarget, setCustomTarget] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const toggleFocus = (tag: string) => {
    setUserFocus(current =>
      current.includes(tag) ? current.filter(item => item !== tag) : current.length < 8 ? [...current, tag] : current,
    );
  };

  const toggleSeed = (title: string) => {
    setSelectedSeeds(current =>
      current.includes(title) ? current.filter(item => item !== title) : [...current, title],
    );
  };

  const handleSkip = async () => {
    setSaving(true);
    setError('');
    try {
      if (mode === 'inline' && !initial.profile.completed) {
        await request('profile.onboarding.save', {
          completed: false,
          dismissed: true,
          persona_preset: persona,
          persona_note: personaNote,
          user_focus: userFocus,
          user_bio: userBio,
          schedule_rhythm: schedule,
          checkin_rhythm: checkin,
          short_casual_chat: shortCasual,
          watch_seeds: [],
        });
      }
      onSkip();
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setSaving(false);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    setError('');
    try {
      const watchSeeds: OnboardingWatchSeed[] = PRESET_WATCH_SEEDS
        .filter(item => selectedSeeds.includes(item.title))
        .map(({ desc: _desc, ...rest }) => rest);
      if (customTitle.trim() && customTarget.trim()) {
        watchSeeds.push({
          title: customTitle.trim(),
          domain: userFocus[0] || '自定义',
          kind: customKind,
          target: customTarget.trim(),
          keywords: [],
        });
      }
      const updated = await request('profile.onboarding.save', {
        completed: true,
        dismissed: false,
        pet_name: petName.trim() || initial.pet_name || 'Lobuddy',
        user_name: userName.trim(),
        persona_preset: persona,
        persona_note: personaNote.trim(),
        user_focus: userFocus,
        user_bio: userBio.trim(),
        schedule_rhythm: schedule,
        checkin_rhythm: checkin,
        short_casual_chat: shortCasual,
        watch_seeds: watchSeeds,
      });
      onDone(updated);
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setSaving(false);
    }
  };

  const content = (
    <section className={`onboarding-card ${mode === 'modal' ? 'onboarding-modal-card' : ''}`} aria-label="初始画像引导">
      <header className="onboarding-head">
        <div className="onboarding-head-left">
          <CompanionAvatar preferences={preferences} name={petName || initial.pet_name} size="lg" />
          <div>
            <span className="eyebrow-pill"><Icon name="sparkles" size={13} />30 秒初始画像 · 第 {step} / 3 步</span>
            <h2>{step === 1 ? '先认识一下，定个相处气质' : step === 2 ? '告诉我你最近在忙啥' : '勾 1–2 个你常看的方向'}</h2>
            <p className="quiet">
              {step === 1
                ? '确认名字和朋友底色，之后聊起来会继续自然磨合，随时可以在「记忆与画像」修改。'
                : step === 2
                  ? '不用写长文，点几个标签就好，让我知道什么时候冒泡比较合拍。'
                  : '保存后立刻拉取第一批动态放进管家简报，也可以跳过稍后再加。'}
            </p>
          </div>
        </div>
        <button type="button" className="ghost-link" disabled={saving} onClick={() => void handleSkip()}>
          {mode === 'modal' ? '关闭' : '先跳过'}
        </button>
      </header>

      <div className="onboarding-steps" role="tablist" aria-label="引导步骤">
        {([
          [1, '1. 认识一下'],
          [2, '2. 近况与节奏'],
          [3, '3. 首批关注'],
        ] as const).map(([idx, label]) => (
          <button
            key={idx}
            type="button"
            role="tab"
            aria-selected={step === idx}
            className={step === idx ? 'pill-btn active' : 'pill-btn'}
            onClick={() => setStep(idx)}
          >
            {label}
          </button>
        ))}
      </div>

      {error && <p className="error" role="alert">{error}</p>}

      {step === 1 && (
        <div className="onboarding-body">
          <div className="onboarding-two-col">
            <label className="onboarding-field">
              <span>伙伴名字</span>
              <input
                type="text"
                maxLength={32}
                value={petName}
                placeholder="给桌宠起个名字"
                onChange={event => setPetName(event.target.value)}
              />
            </label>
            <label className="onboarding-field">
              <span>希望怎么称呼你（可选）</span>
              <input
                type="text"
                maxLength={32}
                value={userName}
                placeholder="比如：小陈 / 你的昵称"
                onChange={event => setUserName(event.target.value)}
              />
            </label>
          </div>

          <div className="onboarding-section">
            <span className="onboarding-label">选择朋友底色</span>
            <div className="persona-grid" role="radiogroup" aria-label="朋友底色">
              {PERSONA_OPTIONS.map(option => (
                <button
                  key={option.id}
                  type="button"
                  role="radio"
                  aria-checked={persona === option.id}
                  className={persona === option.id ? 'persona-card active' : 'persona-card'}
                  onClick={() => setPersona(option.id)}
                >
                  <div className="persona-card-head">
                    <strong>{option.title}</strong>
                    <small>{option.tag}</small>
                  </div>
                  <p>{option.sample}</p>
                </button>
              ))}
            </div>
          </div>

          <label className="onboarding-field">
            <span>补充一句偏好（可选）</span>
            <input
              type="text"
              maxLength={200}
              value={personaNote}
              placeholder="比如：平时少客套、聊技术可以直接给结论"
              onChange={event => setPersonaNote(event.target.value)}
            />
          </label>

          <label className="onboarding-check">
            <input
              type="checkbox"
              checked={shortCasual}
              onChange={event => setShortCasual(event.target.checked)}
            />
            <span>日常闲聊默认微信式 1–3 句短口语（不主动列长篇 1.2.3. 模板，要求整理时再展开）</span>
          </label>
        </div>
      )}

      {step === 2 && (
        <div className="onboarding-body">
          <div className="onboarding-section">
            <span className="onboarding-label">最近主要在忙或关心什么（可多选）</span>
            <div className="tag-picker">
              {FOCUS_TAGS.map(tag => (
                <button
                  key={tag}
                  type="button"
                  aria-pressed={userFocus.includes(tag)}
                  className={userFocus.includes(tag) ? 'pill-btn active' : 'pill-btn'}
                  onClick={() => toggleFocus(tag)}
                >
                  {tag}
                </button>
              ))}
            </div>
          </div>

          <label className="onboarding-field">
            <span>一句话近况（可选）</span>
            <input
              type="text"
              maxLength={300}
              value={userBio}
              placeholder="比如：正在折腾自己的独立项目，晚上会玩会儿游戏"
              onChange={event => setUserBio(event.target.value)}
            />
          </label>

          <div className="onboarding-two-col">
            <div className="onboarding-section">
              <span className="onboarding-label">你的作息习惯</span>
              <div className="option-stack">
                {SCHEDULE_OPTIONS.map(opt => (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={schedule === opt.id}
                    className={schedule === opt.id ? 'option-row active' : 'option-row'}
                    onClick={() => setSchedule(opt.id)}
                  >
                    <strong>{opt.label}</strong>
                    <small>{opt.hint}</small>
                  </button>
                ))}
              </div>
            </div>

            <div className="onboarding-section">
              <span className="onboarding-label">主动冒泡节奏</span>
              <div className="option-stack">
                {CHECKIN_OPTIONS.map(opt => (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={checkin === opt.id}
                    className={checkin === opt.id ? 'option-row active' : 'option-row'}
                    onClick={() => setCheckin(opt.id)}
                  >
                    <strong>{opt.label}</strong>
                    <small>{opt.hint}</small>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {step === 3 && (
        <div className="onboarding-body">
          <div className="onboarding-section">
            <span className="onboarding-label">
              勾选首批关注源（可选，现有 {initial.watchlist_count} 项关注）
            </span>
            <div className="option-stack">
              {PRESET_WATCH_SEEDS.map(seed => {
                const picked = selectedSeeds.includes(seed.title);
                return (
                  <button
                    key={seed.title}
                    type="button"
                    aria-pressed={picked}
                    className={picked ? 'option-row active' : 'option-row'}
                    onClick={() => toggleSeed(seed.title)}
                  >
                    <div>
                      <strong>{seed.title}</strong>
                      <small>{seed.desc}</small>
                    </div>
                    {picked && <Icon name="check" size={16} />}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="onboarding-section">
            <span className="onboarding-label">或者顺手加一个你自己的关注（可选）</span>
            <div className="onboarding-custom-watch">
              <input
                type="text"
                maxLength={80}
                placeholder="名称（如：某游戏攻略 / 某开源库）"
                value={customTitle}
                onChange={event => setCustomTitle(event.target.value)}
              />
              <select
                aria-label="自定义关注类型"
                value={customKind}
                onChange={event => setCustomKind(event.target.value as WatchSourceKind)}
              >
                <option value="rss_atom">RSS / Atom</option>
                <option value="web_search">公开检索</option>
                <option value="github_releases">GitHub 发布</option>
                <option value="media_lens_profile">B站/抖音创作者</option>
              </select>
              <input
                type="text"
                maxLength={512}
                placeholder={
                  customKind === 'rss_atom'
                    ? 'https://example.com/feed.xml'
                    : customKind === 'github_releases'
                      ? 'owner/repo'
                      : customKind === 'media_lens_profile'
                        ? '创作者主页 URL 或 UID'
                        : '关键词'
                }
                value={customTarget}
                onChange={event => setCustomTarget(event.target.value)}
              />
            </div>
          </div>
        </div>
      )}

      <footer className="onboarding-footer">
        <div>
          {step > 1 && (
            <button type="button" className="secondary-btn" disabled={saving} onClick={() => setStep(step === 3 ? 2 : 1)}>
              上一步
            </button>
          )}
        </div>
        <div className="onboarding-footer-right">
          {step < 3 ? (
            <button type="button" className="primary" disabled={saving} onClick={() => setStep(step === 1 ? 2 : 3)}>
              下一步
            </button>
          ) : (
            <button type="button" className="primary" disabled={saving} onClick={() => void handleSave()}>
              {saving ? '保存中…' : '完成并开始相处'}
            </button>
          )}
        </div>
      </footer>
    </section>
  );

  if (mode === 'modal') {
    return (
      <div className="onboarding-backdrop" role="dialog" aria-modal="true" aria-label="编辑初始画像">
        {content}
      </div>
    );
  }
  return content;
}
