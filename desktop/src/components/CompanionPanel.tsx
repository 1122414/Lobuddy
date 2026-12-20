import { useEffect, useState } from 'react';
import type { AtmosphereId, CompanionPreferences } from '../../../shared/desktop-protocol';
import type { PetTypingState, PetTypingTier, WindowStatus } from '../../../shared/desktop-api';
import { errorText, request } from '../api';
import { PET_ACTIVITY_LABELS, PetBody, type PetActivity } from './PetBody';
import { TYPING_TIER_LABELS, useCompanion } from '../companion';
import {
  ATMOSPHERE_THEMES,
  applyThemeTokens,
  atmospherePreviewBackground,
  isCodex8x11Atlas,
  readModelPreference,
  readPastimePreference,
  setPastimePreference,
  setModelPreference,
  readPetAtlasConfig,
  readUiThemePrefs,
  subscribeUiPrefs,
  writePetAtlasConfig,
  writeUiThemePrefs,
  type PetAtlasConfig,
  type PetAtlasMode,
  type UiThemePrefs,
} from '../theme';
import { CompanionAvatar } from './CompanionAvatar';
import { Icon } from './Icon';
import { Actions, Card, Field, PageShell, Row } from './ui';

const previewStates: PetActivity[] = ['quiet', 'listening', 'thinking', 'speaking', 'executing', 'approval', 'error'];
const PREVIEW_TYPING_KEYS = [
  { code: 'L', label: 'L', side: 'right' as const },
  { code: 'O', label: 'O', side: 'right' as const },
  { code: 'B', label: 'B', side: 'left' as const },
  { code: 'U', label: 'U', side: 'right' as const },
  { code: 'D', label: 'D', side: 'left' as const },
  { code: 'D', label: 'D', side: 'left' as const },
  { code: 'Y', label: 'Y', side: 'right' as const },
  { code: 'SPACE', label: 'Space', side: 'center' as const },
  { code: 'A', label: 'A', side: 'left' as const },
  { code: 'K', label: 'K', side: 'right' as const },
  { code: 'S', label: 'S', side: 'left' as const },
  { code: 'ENTER', label: '↵', side: 'right' as const },
];

export function CompanionPanel() {
  const { name: companionName } = useCompanion();
  const [draft, setDraft] = useState<CompanionPreferences>({});
  const [status, setStatus] = useState<WindowStatus>();
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [previewActivity, setPreviewActivity] = useState<PetActivity>('quiet');
  const [previewTyping, setPreviewTyping] = useState(false);
  const [pastimes,setPastimes]=useState(readPastimePreference);
  const [model,setModel]=useState(readModelPreference);
  const [turn,setTurn]=useState(0);
  const [tier,setTier]=useState<PetTypingTier>(2);
  const [previewPulse, setPreviewPulse] = useState(0);
  const [typingStatus, setTypingStatus] = useState<PetTypingState | null>(null);
  const [uiPrefs, setUiPrefs] = useState(() => readUiThemePrefs());
  const [atlas, setAtlas] = useState<PetAtlasConfig>(() => readPetAtlasConfig(undefined));
  const [imageDims, setImageDims] = useState<{ width: number; height: number } | null>(null);
  const [appIconUrl, setAppIconUrl] = useState<string | null>(null);

  const refreshAppIconPreview = () => {
    void window.lobuddy?.petAppIconPreview()
      .then(url => { if (url) setAppIconUrl(url); })
      .catch(() => undefined);
  };

  useEffect(() => {
    let alive = true;
    const loadAppearance = () => {
      void request('companion.get', {}).then(value => {
        if (alive) {
          setDraft(value);
          setAtlas(readPetAtlasConfig(value.image_id));
          refreshAppIconPreview();
        }
      }).catch(error => { if (alive) setNotice(errorText(error)); });
    };
    loadAppearance();
    void window.lobuddy?.windowStatus().then(value => { if (alive) setStatus(value); });
    void window.lobuddy?.typingStatus().then(value => { if (alive) setTypingStatus(value); }).catch(() => undefined);
    const stopTyping = window.lobuddy?.onPetTyping(value => { if (alive) setTypingStatus(value); });
    const unsub = subscribeUiPrefs(() => { setUiPrefs(readUiThemePrefs()); setModel(readModelPreference()); setPastimes(readPastimePreference()); });
    const stopEvents = window.lobuddy?.subscribe(event => {
      if (event.kind === 'config.changed') loadAppearance();
    });
    return () => { alive = false; unsub(); stopEvents?.(); stopTyping?.(); };
  }, []);

  useEffect(() => {
    if (!previewTyping) return;
    const timer = setInterval(() => {
      setPreviewPulse(value => value + 1);
    }, 240);
    return () => clearInterval(timer);
  }, [previewTyping]);

  useEffect(() => {
    setAtlas(readPetAtlasConfig(draft.image_id));
    if (draft.sprite !== 'custom' || !draft.image_id) {
      setImageDims(null);
      return;
    }
    let alive = true;
    const probe = new window.Image();
    probe.onload = () => { if (alive) setImageDims({ width: probe.naturalWidth, height: probe.naturalHeight }); };
    probe.onerror = () => { if (alive) setImageDims(null); };
    probe.src = `lobuddy://pet-asset/${draft.image_id}`;
    return () => { alive = false; };
  }, [draft.sprite, draft.image_id]);

  const updateTheme = (patch: Partial<UiThemePrefs>) => {
    const next = writeUiThemePrefs(patch);
    setUiPrefs(next);
    applyThemeTokens(next);
    void request('config.ui.set', { atmosphere_id: next.atmosphereId as AtmosphereId, intensity: next.intensity }).catch(() => undefined);
    if (patch.atmosphereId) {
      const picked = ATMOSPHERE_THEMES.find(item => item.id === patch.atmosphereId);
      if (picked) {
        const nextDraft = { ...draft, accent: picked.palette.accent, side: picked.palette.side };
        setDraft(nextDraft);
        void request('companion.save', nextDraft)
          .then(saved => {
            setDraft(saved);
            setTimeout(refreshAppIconPreview, 220);
          })
          .catch(() => undefined);
      }
    }
  };

  const updateAtlas = (patch: Partial<PetAtlasConfig>) => {
    const next = { ...atlas, ...patch };
    setAtlas(next);
    if (draft.image_id) {
      writePetAtlasConfig(draft.image_id, next);
      void window.lobuddy?.setPetAtlasHint({
        imageId: draft.image_id,
        mode: next.mode,
        cols: next.cols,
        rows: next.rows,
      })
        .then(() => refreshAppIconPreview())
        .catch(() => undefined);
      setNotice('自定义图片播放方式已更新并同步到桌宠与应用图标。');
    }
  };

  const save = async () => {
    setBusy(true);
    try {
      const saved = await request('companion.save', draft);
      setDraft(saved);
      setTimeout(refreshAppIconPreview, 220);
      setNotice('外观已保存，桌宠与应用图标会立即更新。');
    } catch (error) {
      setNotice(errorText(error));
    } finally {
      setBusy(false);
    }
  };

  const toggleRoam = async (enabled: boolean) => {
    const nextDraft = { ...draft, roam_enabled: enabled };
    setDraft(nextDraft);
    setBusy(true);
    try {
      const saved = await request('companion.save', nextDraft);
      setDraft(saved);
      setNotice(enabled ? '已开启桌面闲逛：空闲时桌宠会散步并好奇凑近其他应用图标看看。' : '已关闭桌面闲逛：桌宠会安静待在当前位置。');
    } catch (error) {
      setNotice(errorText(error));
    } finally {
      setBusy(false);
    }
  };

  const toggleTyping = async (enabled: boolean) => {
    const nextDraft = { ...draft, typing_companion_enabled: enabled };
    setDraft(nextDraft);
    setBusy(true);
    try {
      const saved = await request('companion.save', nextDraft);
      setDraft(saved);
      setNotice(enabled ? '已开启打字陪伴：你打字时桌宠会原地掏出小键盘陪你一起敲，并统计今日按键数。' : '已关闭打字陪伴与后台按键统计。');
    } catch (error) {
      setNotice(errorText(error));
    } finally {
      setBusy(false);
    }
  };

  const requestKeyDetailAccess = async () => {
    setBusy(true);
    try {
      const res = await window.lobuddy?.requestTypingKeyAccess();
      const latest = await window.lobuddy?.typingStatus().catch(() => null);
      if (latest) setTypingStatus(latest);
      setNotice(
        res?.granted
          ? '已获得「输入监控」授权，小键盘将实时同步你按下的具体按键！'
          : '已打开「系统设置 → 隐私与安全性 → 输入监控」，请勾选 Lobuddy（部分 macOS 版本需重启应用生效）。',
      );
    } catch (error) {
      setNotice(errorText(error));
    } finally {
      setBusy(false);
    }
  };

  const previewKey = PREVIEW_TYPING_KEYS[previewPulse % PREVIEW_TYPING_KEYS.length]!;

  const autoIs8x11 = Boolean(imageDims && isCodex8x11Atlas(imageDims.width, imageDims.height));

  return (
    <PageShell title="外观">
      <Card title="界面主题">
        <div className="atmosphere-grid" role="group" aria-label="界面主题">
          {ATMOSPHERE_THEMES.map(theme => {
            const active = uiPrefs.atmosphereId === theme.id;
            return (
              <button
                key={theme.id}
                type="button"
                className={active ? 'preset-card atmosphere-card active' : 'preset-card atmosphere-card'}
                aria-pressed={active}
                onClick={() => updateTheme({ atmosphereId: theme.id })}
              >
                <div
                  className={`atmosphere-thumb ${theme.scheme}`}
                  style={{ backgroundColor: theme.palette.bg, backgroundImage: atmospherePreviewBackground(theme) }}
                >
                  {theme.motto}
                  {active && <div className="atmosphere-check"><Icon name="check" size={12} /></div>}
                </div>
                <div className="preset-copy">
                  <strong>{theme.name}</strong>
                  <small>{theme.description}</small>
                </div>
              </button>
            );
          })}
        </div>
        <div className="rows">
          <Row label={<>光晕强度 · {Math.round(uiPrefs.intensity * 100)}%</>}>
            <input
              type="range"
              aria-label="光晕强度"
              min="0"
              max="1"
              step="0.05"
              value={uiPrefs.intensity}
              onChange={event => updateTheme({ intensity: Number(event.target.value) })}
            />
          </Row>
        </div>
      </Card>

      <Card
        title="桌宠"
      >
        <div className="pet-studio">
          <div className="pet-stage">
            <div className="appearance-preview" style={{ position: 'relative' }}>
              <PetBody preferences={draft} atlasOverride={atlas}
                activity={previewTyping ? 'quiet' : previewActivity}
                turn={previewTyping ? 0 : turn*Math.PI/180}
                keyboard={{active:previewTyping, intensity:tier===4?'fever':'steady',
                  tier, pulseId:previewPulse, pressedKeys:[previewKey.code], lastKey:previewKey, keyDetailAccess:true}} />
            </div>
            {previewTyping ? <input type="range" min={0} max={4} step={1} value={tier}
              onChange={event=>setTier(Number(event.target.value) as PetTypingTier)}
              aria-label="键盘等级预览" title={TYPING_TIER_LABELS[tier]} aria-valuetext={TYPING_TIER_LABELS[tier]} />
              : model && draft.sprite!=='custom' && <input type="range" min={-180} max={180} step={1} value={turn}
                onChange={event=>setTurn(Number(event.target.value))} onDoubleClick={()=>setTurn(0)}
                aria-label="旋转桌宠" title="左右转身 · 双击回正" />}
            <div className="state-preview-bar" role="group" aria-label="动作预览状态">
              {previewStates.map(state => (
                <button
                  key={state}
                  type="button"
                  className={!previewTyping && previewActivity === state ? 'pill-btn active' : 'pill-btn'}
                  onClick={() => { setPreviewTyping(false); setPreviewActivity(state); }}
                >
                  {PET_ACTIVITY_LABELS[state]}
                </button>
              ))}
              <button
                type="button"
                className={previewTyping ? 'pill-btn active' : 'pill-btn'}
                onClick={() => setPreviewTyping(value => !value)}
              >
                敲键盘
              </button>
            </div>
          </div>

          <div className="detail-stack">
            {draft.sprite!=='custom' && <div className="state-preview-bar" role="group" aria-label="桌宠显示方式">
              {([true,false] as const).map(value=><button key={String(value)} type="button" aria-pressed={model===value}
                className={model===value?'pill-btn active':'pill-btn'}
                onClick={()=>{try {setModelPreference(value);} catch {setNotice('暂时无法保存显示方式。');}}}>
                {value?'立体 3D':'原画 2D'}
              </button>)}
            </div>}
            {draft.sprite!=='custom' && <label className="pet-idle-choice">
              <input type="checkbox" checked={pastimes} onChange={event=>{
                try {setPastimePreference(event.target.checked);} catch {setNotice('暂时无法保存小动作设置。');}
              }} />空闲时做自己的小事
            </label>}
            <Field label="宠物外观">
              <select
                aria-label="宠物外观"
                value={draft.sprite || 'skadi-v2'}
                onChange={event => setDraft({ ...draft, sprite: event.target.value as CompanionPreferences['sprite'] })}
              >
                <option value="skadi-v2">浊蒂 · 完整动画（8×11）</option>
                <option value="skadi">浊蒂 · 经典</option>
                {draft.image_id && <option value="custom">自定义图片 / 精灵图</option>}
              </select>
            </Field>

            <Actions>
              <button
                type="button"
                className="secondary-btn"
                disabled={busy}
                onClick={() => {
                  setBusy(true);
                  void window.lobuddy?.pickPet()
                    .then(value => {
                      if (value) {
                        setDraft(value);
                        setTimeout(refreshAppIconPreview, 240);
                        setNotice('自定义外观已保存，应用图标已同步更新。若上传的是 8×11 精灵图将自动按多状态播放。');
                      }
                    })
                    .catch(error => setNotice(errorText(error)))
                    .finally(() => setBusy(false));
                }}
              >
                <Icon name="image" size={16} />
                选择自定义图片
              </button>
              <button type="button" className="secondary-btn" onClick={() => { void window.lobuddy?.windowAction('pet'); }}>显示桌宠</button>
              <button type="button" className="secondary-btn" onClick={() => { void window.lobuddy?.windowAction('chat'); }}>打开快速聊天</button>
            </Actions>

            {draft.sprite === 'custom' && draft.image_id && (
              <div className="atlas-config-box">
                <div className="atlas-meta">
                  <span className="eyebrow-pill"><Icon name="grid" size={13} />自定义素材识别</span>
                  {imageDims && (
                    <small>
                      原始尺寸 {imageDims.width} × {imageDims.height} · {autoIs8x11 ? '已识别为标准 8×11 多状态精灵图' : '标准单图 / 原生动图'}
                    </small>
                  )}
                </div>
                <Field label="自定义素材播放模式">
                  <select
                    aria-label="自定义素材播放模式"
                    value={atlas.mode}
                    onChange={event => updateAtlas({ mode: event.target.value as PetAtlasMode })}
                  >
                    <option value="auto">自动识别（推荐：8×11 自动切帧，GIF/WebP/APNG 保留原帧）</option>
                    <option value="atlas-8x11">强制 8×11 精灵图（Codex / GPT 7 状态动画）</option>
                    <option value="single">单图 / 原生动图（GIF / Animated WebP / APNG）</option>
                    <option value="atlas-custom">自定义精灵网格（行列数）</option>
                  </select>
                </Field>
                {atlas.mode === 'atlas-custom' && (
                  <div className="atlas-grid-inputs">
                    <Field label="列数（Cols）"><input type="number" min="1" max="32" value={atlas.cols} onChange={event => updateAtlas({ cols: Number(event.target.value) })} /></Field>
                    <Field label="行数（Rows）"><input type="number" min="1" max="32" value={atlas.rows} onChange={event => updateAtlas({ rows: Number(event.target.value) })} /></Field>
                    <Field label="帧率（FPS）"><input type="number" min="1" max="30" value={atlas.fps} onChange={event => updateAtlas({ fps: Number(event.target.value) })} /></Field>
                  </div>
                )}
              </div>
            )}

            <div className="avatar-config-box">
              <CompanionAvatar preferences={draft} name={companionName} size="lg" />
              <div className="avatar-config-copy">
                <strong>聊天与侧栏头像</strong>
                <small>
                  {draft.avatar_image_id
                    ? '当前使用自定义聊天头像；清空后将自动截取当前桌宠形象。'
                    : `当前自动跟随桌宠形象；无图时兜底显示「${Array.from(companionName.trim())[0] || '伴'}」。`}
                </small>
                <div className="avatar-config-actions">
                  <button
                    type="button"
                    className="secondary-btn"
                    disabled={busy}
                    onClick={() => {
                      setBusy(true);
                      void window.lobuddy?.pickAvatar()
                        .then(value => {
                          if (value) {
                            setDraft(value);
                            setNotice('聊天头像已更新，所有对话窗口已立即生效。');
                          }
                        })
                        .catch(error => setNotice(errorText(error)))
                        .finally(() => setBusy(false));
                    }}
                  >
                    <Icon name="image" size={15} />
                    {draft.avatar_image_id ? '更换聊天头像' : '上传聊天头像'}
                  </button>
                  {draft.avatar_image_id && (
                    <button
                      type="button"
                      className="ghost-link"
                      disabled={busy}
                      onClick={() => {
                        setBusy(true);
                        void request('companion.save', { ...draft, avatar_image_id: null })
                          .then(saved => {
                            setDraft(saved);
                            setNotice('已恢复跟随当前桌宠形象作为头像。');
                          })
                          .catch(error => setNotice(errorText(error)))
                          .finally(() => setBusy(false));
                      }}
                    >
                      恢复跟随桌宠
                    </button>
                  )}
                </div>
              </div>
            </div>

            <div className="avatar-config-box">
              {appIconUrl ? (
                <img
                  src={appIconUrl}
                  alt="当前联动的应用图标"
                  width={56}
                  height={56}
                  draggable={false}
                  style={{ width: 56, height: 56, borderRadius: 12, flexShrink: 0 }}
                />
              ) : (
                <CompanionAvatar preferences={draft} name={companionName} size="lg" />
              )}
              <div className="avatar-config-copy">
                <strong>应用图标联动（Dock 与菜单栏）</strong>
                <small>
                  每个人的应用图标都会自动跟随当前虚拟宠物形象与情绪主题生成；切换宠物、上传自定义形象或更换主题后会即时更新。
                </small>
              </div>
            </div>

            <div className="rows">
              <Row label={<>大小 · {Math.round((draft.scale ?? 1) * 100)}%</>}>
                <input type="range" min="0.5" max="2" step="0.05" value={draft.scale ?? 1} onChange={event => setDraft({ ...draft, scale: Number(event.target.value) })} />
              </Row>
              <Row label={<>不透明度 · {Math.round((draft.opacity ?? 1) * 100)}%</>}>
                <input type="range" min="0.3" max="1" step="0.05" value={draft.opacity ?? 1} onChange={event => setDraft({ ...draft, opacity: Number(event.target.value) })} />
              </Row>
              <Row label="桌宠保持在最前">
                <input type="checkbox" checked={draft.always_on_top ?? true} onChange={event => setDraft({ ...draft, always_on_top: event.target.checked })} />
              </Row>
              <Row
                label="桌面闲逛与好奇探索"
                hint="空闲时在桌面散步，并好奇地跑到其他应用图标旁边凑近看看；专注、拖拽、悬停或对话时会自动停下。"
              >
                <input
                  type="checkbox"
                  aria-label="桌面闲逛与好奇探索"
                  disabled={busy}
                  checked={draft.roam_enabled ?? true}
                  onChange={event => { void toggleRoam(event.target.checked); }}
                />
              </Row>
              <Row
                label={
                  <>
                    打字陪伴与今日按键统计
                    {typingStatus && (draft.typing_companion_enabled ?? true) && (
                      <span className="eyebrow-pill" style={{ marginLeft: 8 }}>
                        今日 {typingStatus.todayCount} 键 · {TYPING_TIER_LABELS[typingStatus.tier]}
                      </span>
                    )}
                    {typingStatus?.keyDetailAccess && (draft.typing_companion_enabled ?? true) && (
                      <span className="eyebrow-pill" style={{ marginLeft: 6 }}>
                        实时键位已同步
                      </span>
                    )}
                  </>
                }
                hint="默认仅统计按键次数与节奏；授权 macOS「输入监控」后，小键盘可实时点亮你按下的具体键位，桌宠双手也会精准敲到对应按键（纯实时动画，绝不保存或上传任何按键内容）。"
              >
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
                  {(draft.typing_companion_enabled ?? true) && typingStatus && !typingStatus.keyDetailAccess && (
                    <button
                      type="button"
                      className="secondary-btn"
                      disabled={busy}
                      onClick={() => { void requestKeyDetailAccess(); }}
                    >
                      开启实时键位显示
                    </button>
                  )}
                  <input
                    type="checkbox"
                    aria-label="打字陪伴与今日按键统计"
                    disabled={busy}
                    checked={draft.typing_companion_enabled ?? true}
                    onChange={event => { void toggleTyping(event.target.checked); }}
                  />
                </div>
              </Row>
            </div>
            <Actions>
              <button type="button" className="primary" disabled={busy} onClick={() => { void save(); }}>保存外观</button>
            </Actions>
            {notice && <p className="notice-banner" role="status">{notice}</p>}
          </div>
        </div>
      </Card>

      <Card title="全局快捷键">
        <dl className="shortcut-list">
          {Object.entries(status?.shortcuts || {}).map(([key, registered]) => (
            <div key={key}>
              <dd>{key.endsWith('Space') ? '快速聊天' : key.endsWith('L') ? '管理窗口' : '开始 / 暂停专注'} · {registered ? '已启用' : '被占用，可使用托盘'}</dd>
              <dt>{key.replace('CommandOrControl', '⌘ / Ctrl').replaceAll('+', ' + ')}</dt>
            </div>
          ))}
        </dl>
      </Card>
    </PageShell>
  );
}

export function FocusPanel() {
  const { focus } = useCompanion();
  const [minutes, setMinutes] = useState(25);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  const action = async (method: 'focus.start' | 'focus.pause' | 'focus.resume' | 'focus.stop') => {
    setBusy(true);
    try {
      await request(method, method === 'focus.start' ? { minutes } : {});
      setNotice('');
    } catch (error) {
      setNotice(errorText(error));
    } finally {
      setBusy(false);
    }
  };

  const activeTimer = ['focusing', 'paused', 'break'].includes(focus.state);

  return (
    <PageShell className="focus-page">
      <Card className="focus-hero">
        <span className="eyebrow-pill">
          <Icon name="focus" size={14} />
          {{ focusing: '专注中', paused: '已暂停', break: '休息中', idle: '准备好了就开始' }[focus.state] || '本轮已结束'}
        </span>
        <h2>这一会儿，陪你专心</h2>
        <p className="quiet">计时期间安静陪伴，不弹非紧急主动气泡，随时可以暂停。</p>
        <div className="focus-clock" role="timer">
          {String(Math.floor(focus.seconds_remaining / 60)).padStart(2, '0')}:
          {String(focus.seconds_remaining % 60).padStart(2, '0')}
        </div>
        {!activeTimer && (
          <>
            <div className="focus-presets">
              {[15, 25, 45, 60].map(preset => (
                <button
                  key={preset}
                  type="button"
                  className={minutes === preset ? 'pill-btn active' : 'pill-btn'}
                  onClick={() => setMinutes(preset)}
                >
                  {preset} 分钟
                </button>
              ))}
            </div>
            <Field label="专注时长（分钟）">
              <input type="number" min="1" max="240" value={minutes} onChange={event => setMinutes(Number(event.target.value))} />
            </Field>
          </>
        )}
        <div className="actions focus-actions">
          {!activeTimer && (
            <button
              type="button"
              className="primary"
              disabled={busy || !Number.isInteger(minutes) || minutes < 1 || minutes > 240}
              onClick={() => { void action('focus.start'); }}
            >
              开始专注
            </button>
          )}
          {focus.state === 'focusing' && (
            <button type="button" className="primary" disabled={busy} onClick={() => { void action('focus.pause'); }}>暂停专注</button>
          )}
          {focus.state === 'paused' && (
            <button type="button" className="primary" disabled={busy} onClick={() => { void action('focus.resume'); }}>继续专注</button>
          )}
          {activeTimer && (
            <button type="button" className="secondary-btn" disabled={busy} onClick={() => { void action('focus.stop'); }}>结束专注</button>
          )}
        </div>
        {notice && <p role="alert" className="error">{notice}</p>}
      </Card>
    </PageShell>
  );
}
