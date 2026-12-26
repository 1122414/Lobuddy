import { useEffect, useState } from 'react';
import { Box, Droplet, Expand, Footprints, Keyboard, Music2, Layers, Paintbrush, Pin, Sun, SunDim } from 'lucide-react';
import { PetStudio, RoomSlider } from './PetStudio';
import type { AtmosphereId, CompanionPreferences } from '../../../shared/desktop-protocol';
import type { PetTypingState, WindowStatus } from '../../../shared/desktop-api';
import { errorText, request } from '../api';
import { TYPING_TIER_LABELS, useCompanion } from '../companion';
import {
  ATMOSPHERE_THEMES,
  applyThemeTokens,
  activeAtmosphere,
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
import { Card, Field, PageShell } from './ui';

export function CompanionPanel() {
  const { name: companionName } = useCompanion();
  const [stored,setStored]=useState<CompanionPreferences>({});
  // The service broadcasts config.changed for theme, icon, focus and other saves.
  // Keep just the explicit edits above the latest snapshot until the form submits.
  const [edits,setEdits]=useState<Pick<CompanionPreferences,'sprite'|'scale'|'opacity'|'always_on_top'>>({});
  const draft={...stored,...edits};
  const [status, setStatus] = useState<WindowStatus>();
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [pastimes,setPastimes]=useState(readPastimePreference);
  const [model,setModel]=useState(readModelPreference);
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
          setStored(value);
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
      if (event.kind === 'config.changed' && ['companion.save','companion.import','companion.import_avatar','theme.apply','configure','revert'].includes(String(event.data.scope))) loadAppearance();
    });
    return () => { alive = false; unsub(); stopEvents?.(); stopTyping?.(); };
  }, []);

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

  const updateTheme = async (patch: Partial<UiThemePrefs>) => {
    if (busy && patch.atmosphereId) return;
    setNotice('');
    const picked = ATMOSPHERE_THEMES.find(item => item.id===patch.atmosphereId);
    if (picked) setBusy(true);
    try {
      const current = await request('config.ui.set', {
        ...(picked ? {atmosphere_id:picked.id as AtmosphereId} : {}),
        ...(patch.intensity!==undefined ? {intensity:patch.intensity} : {}),
        ...(patch.skadiBgOpacity!==undefined ? {bg_opacity:patch.skadiBgOpacity} : {}),
      });
      const ui = writeUiThemePrefs({
        atmosphereId: current.atmosphere_id,
        intensity: current.intensity,
        skadiBgOpacity: current.bg_opacity,
        ...(picked ? { skadiMode: 'classic' as const } : {}),
      });
      applyThemeTokens(ui);
      if (picked) {
        // Picking a scene must not also commit an unsaved change of avatar or size.
        const appearance=await request('companion.get',{});
        const colors={accent:picked.palette.accent,side:picked.palette.side};
        await request('companion.save',{...appearance,...colors});
        setStored(value=>({...value,...colors}));
        setTimeout(refreshAppIconPreview,220);
      }
    } catch (error) {
      setUiPrefs(readUiThemePrefs());
      setNotice(errorText(error));
    } finally {
      if (picked) setBusy(false);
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
      setNotice('播放方式已更新。');
    }
  };

  const save = async () => {
    setBusy(true);
    try {
      const latest=await request('companion.get',{});
      const saved=await request('companion.save',{...latest,...edits});
      setStored(saved);
      setEdits(current=>current===edits?{}:current);
      setTimeout(refreshAppIconPreview, 220);
      setNotice('外观已保存，桌宠与应用图标会立即更新。');
    } catch (error) {
      setNotice(errorText(error));
    } finally {
      setBusy(false);
    }
  };

  const toggle = async <K extends 'roam_enabled'|'typing_companion_enabled'|'dock_mode'|'media_rhythm'>(key:K,enabled:CompanionPreferences[K]) => {
    setBusy(true);
    try {
      const appearance=await request('companion.get',{});
      const saved=await request('companion.save',{...appearance,[key]:enabled});
      setStored(value=>({...value,[key]:saved[key]}));
      setNotice('');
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
          ? '已开启实时键位。'
          : '已打开「系统设置 → 隐私与安全性 → 输入监控」，请勾选 Lobuddy（部分 macOS 版本需重启应用生效）。',
      );
    } catch (error) {
      setNotice(errorText(error));
    } finally {
      setBusy(false);
    }
  };

  const selectedTheme=activeAtmosphere(uiPrefs);

  const autoIs8x11 = Boolean(imageDims && isCodex8x11Atlas(imageDims.width, imageDims.height));

  return (
    <PageShell className="room" label="外观">
      <form id="pet-appearance" className="pet-studio" aria-busy={busy}
        onSubmit={event=>{event.preventDefault(); if (!busy) void save();}}>
        <PetStudio draft={draft} atlas={atlas} model={model}/>
        <div className="room-controls">
          <section className="room-section">
            <h3>{uiPrefs.skadiMode === 'classic' ? selectedTheme.name : '浊蒂三时空'}</h3>
            {uiPrefs.skadiMode !== 'classic' ? (
              <>
                <p className="quiet">在侧栏切换三种时空，或点选下方风景回到经典外观。</p>
                <label className="room-adjust" style={{ marginTop: 8 }}>
                  <Layers size={15}/>背景透明度
                  <RoomSlider aria-label="背景透明度" min={0} max={1} step="0.01" value={uiPrefs.skadiBgOpacity}
                    onChange={event=>{
                      const skadiBgOpacity=Number(event.target.value);
                      const next=writeUiThemePrefs({skadiBgOpacity});
                      setUiPrefs(next);
                      applyThemeTokens(next);
                      void updateTheme({skadiBgOpacity});
                    }}/>
                  <span>{Math.round(uiPrefs.skadiBgOpacity*100)}%</span>
                </label>
                <label className="room-adjust">
                  <Droplet size={15}/>界面通透度
                  <RoomSlider aria-label="界面通透度" min={0.35} max={0.95} step="0.01" value={uiPrefs.skadiAlpha}
                    onChange={event=>{
                      const skadiAlpha=Number(event.target.value);
                      const next=writeUiThemePrefs({skadiAlpha});
                      setUiPrefs(next);
                      applyThemeTokens(next);
                    }}/>
                  <span>{Math.round(uiPrefs.skadiAlpha*100)}%</span>
                </label>
              </>
            ) : (
              <button
                type="button"
                className="secondary-btn"
                style={{ marginBottom: 10 }}
                onClick={() => {
                  const next = writeUiThemePrefs({ skadiMode: 'auto' });
                  setUiPrefs(next);
                  applyThemeTokens(next);
                }}
              >
                回到浊蒂三时空（自动）
              </button>
            )}
            <div className="room-views" role="group" aria-label="界面主题">
              {ATMOSPHERE_THEMES.map(theme=><button type="button" key={theme.id} disabled={busy}
                aria-label={theme.name} title={theme.name} aria-pressed={uiPrefs.skadiMode==='classic' && theme.id===selectedTheme.id}
                onClick={()=>{if (uiPrefs.skadiMode!=='classic' || theme.id!==selectedTheme.id) void updateTheme({atmosphereId:theme.id});}}>
                <span aria-hidden="true" className="lake-view" data-lake={theme.id}/>
                {uiPrefs.skadiMode==='classic' && theme.id===selectedTheme.id && <span className="scene-check"><Icon name="check" size={12}/></span>}
              </button>)}
            </div>
            <label className="room-light" title={'光晕强度 · '+Math.round(uiPrefs.intensity*100)+'%'}>
              <SunDim size={17}/>
              <RoomSlider aria-label="光晕强度" min={0} max={1} step="0.05"
                value={uiPrefs.intensity} onChange={event=>{
                  const intensity=Number(event.target.value);
                  setUiPrefs(value=>({...value,intensity}));
                  void updateTheme({intensity});
                }}/>
              <Sun size={17}/>
            </label>
          </section>
          <section className="room-section">
            <div className="room-line">
              <h3>{draft.sprite==='custom' ? companionName : '浊心斯卡蒂'}</h3>
              {draft.sprite!=='custom' && <div className="room-model" role="group" aria-label="桌宠显示方式">
                {([true,false] as const).map(value=><button key={String(value)} type="button"
                  aria-label={value?'立体 3D':'原画 2D'} title={value?'立体 3D':'原画 2D'} aria-pressed={model===value}
                  onClick={()=>{try {setModelPreference(value);} catch {setNotice('暂时无法保存显示方式。');}}}>
                  {value?'3D':'2D'}
                </button>)}
              </div>}
            </div>
            <div className="room-formats">
              <Box size={17}/>
              <select aria-label="宠物外观" value={draft.sprite || 'skadi-v2'}
                onChange={event=>setEdits({...edits,sprite:event.target.value as CompanionPreferences['sprite']})}>
                <option value="skadi-v2">浊蒂 · 完整动画</option>
                <option value="skadi">浊蒂 · 经典</option>
                {draft.image_id && <option value="custom">自定义图片 / 精灵图</option>}
              </select>
              <button
                type="button"
                className="icon-btn" aria-label="选择自定义图片" title="选择自定义图片"
                disabled={busy}
                onClick={() => {
                  setBusy(true);
                  void window.lobuddy?.pickPet()
                    .then(value => {
                      if (value) {
                        setStored(value);
                        setEdits(previous=>({...previous,sprite:'custom'}));
                        setTimeout(refreshAppIconPreview, 240);
                        setNotice('自定义外观已保存。');
                      }
                    })
                    .catch(error => setNotice(errorText(error)))
                    .finally(() => setBusy(false));
                }}
              >
                <Icon name="image" size={16} />
              </button>
            </div>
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

            <label className="room-adjust">
              <Expand size={15}/>大小
              <RoomSlider aria-label="桌宠大小" min={0.5} max={2} step="0.05" value={draft.scale ?? 1}
                onChange={event=>setEdits({...edits,scale:Number(event.target.value)})}/>
              <span>{Math.round((draft.scale ?? 1)*100)}%</span>
            </label>
            <label className="room-adjust">
              <Droplet size={15}/>不透明度
              <RoomSlider aria-label="桌宠不透明度" min={0.3} max={1} step="0.05" value={draft.opacity ?? 1}
                onChange={event=>setEdits({...edits,opacity:Number(event.target.value)})}/>
              <span>{Math.round((draft.opacity ?? 1)*100)}%</span>
            </label>
          </section>
          <section className="room-section switches">
            <div className="room-line room-docking">
              <span>停靠</span>
              <div className="room-model" role="group" aria-label="桌宠停靠方式">
                {(['free','edge','window_top'] as const).map(mode=>
                  <button key={mode} type="button" disabled={busy} aria-pressed={(draft.dock_mode ?? 'free')===mode}
                    onClick={()=>void toggle('dock_mode',mode)}>{{free:'自由',edge:'贴边',window_top:'窗口顶栏'}[mode]}</button>)}
              </div>
            </div>
            {draft.dock_mode==='window_top' && <small className="perch-note">只读取当前窗口的位置和大小。缺少辅助功能权限或上方空间不足时会回到屏幕边角。</small>}
            <label><Pin size={16}/>保持置顶
              <input type="checkbox" aria-label="桌宠保持在最前" checked={draft.always_on_top ?? true}
                onChange={event=>setEdits({...edits,always_on_top:event.target.checked})}/>
            </label>
            {draft.sprite!=='custom' && <label><Paintbrush size={16}/>空闲时做自己的小事
              <input type="checkbox" checked={pastimes} onChange={event=>{
                try {setPastimePreference(event.target.checked);} catch {setNotice('暂时无法保存小动作设置。');}
              }}/>
            </label>}
            <label title="仅感知本机播放器和浏览器的音频输出，不读取曲目。专注或勿扰时暂停。">
              <Music2 size={16}/>听歌律动<small>仅在本机感知播放</small>
              <input type="checkbox" aria-label="听歌律动" checked={draft.media_rhythm ?? true} disabled={busy}
                onChange={event=>void toggle('media_rhythm',event.target.checked)}/>
            </label>
            <label title="打字、对话和专注时会停下来"><Footprints size={16}/>桌面闲逛
              {draft.dock_mode && draft.dock_mode!=='free' && <small>自由停靠时生效</small>}
              <input type="checkbox" aria-label="桌面闲逛与好奇探索" disabled={busy} checked={draft.roam_enabled ?? true}
                onChange={event=>void toggle('roam_enabled',event.target.checked)}/>
            </label>
            <label><Keyboard size={16}/>打字陪伴
              {typingStatus && (draft.typing_companion_enabled ?? true) &&
                <small title={TYPING_TIER_LABELS[typingStatus.tier]}>今日 {typingStatus.todayCount.toLocaleString()} 键</small>}
              <input type="checkbox" aria-label="打字陪伴与今日按键统计" disabled={busy} checked={draft.typing_companion_enabled ?? true}
                onChange={event=>void toggle('typing_companion_enabled',event.target.checked)}/>
            </label>
            {typingStatus && (draft.typing_companion_enabled ?? true) && <div className="key-consent">
              {typingStatus.keyDetailAccess ? <span>实时键位已开启</span> :
                <button type="button" disabled={busy} onClick={()=>void requestKeyDetailAccess()}>开启实时键位显示</button>}
              <small>键位只用于动画，不保存。</small>
            </div>}
            {typingStatus && (draft.typing_companion_enabled ?? true) && (
              <ol className="keyboard-tiers" aria-label="五档键盘">
                {Object.values(TYPING_TIER_LABELS).map((name, tier) => (
                  <li key={name} aria-current={typingStatus.tier === tier ? 'step' : undefined}>{name}</li>
                ))}
              </ol>
            )}
            <div className="room-extras">
              <button type="button" onClick={()=>void window.lobuddy?.windowAction('pet')}><Icon name="monitor" size={16}/>显示桌宠</button>
              <button type="button" onClick={()=>void window.lobuddy?.windowAction('chat')}><Icon name="quick" size={16}/>打开指令胶囊</button>
            </div>
          </section>
          <details className="room-extra">
            <summary><Layers size={15}/>头像与图标</summary>
            <div className="avatar-config-box">
              <CompanionAvatar preferences={draft} name={companionName} size="lg" />
              <div className="avatar-config-copy">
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
                            setStored(value);
                            setNotice('聊天头像已更新。');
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
                        void request('companion.save', { ...stored, avatar_image_id: null })
                          .then(saved => {
                            setStored(saved);
                            setNotice('头像已跟随桌宠。');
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
                <strong>Dock 与菜单栏</strong><small>跟随桌宠与主题</small>
              </div>
            </div>

          </details>
          <details className="room-extra">
            <summary><Keyboard size={15}/>全局快捷键</summary>
            <dl className="shortcut-list">
              {Object.entries(status?.shortcuts || {}).map(([key, registered]) => (
                <div key={key}>
                  <dd>{key.endsWith('Space') ? '指令与语音' : key.endsWith('L') ? '今日手账' : '开始 / 暂停专注'} · {registered ? '已启用' : '被占用，可使用托盘'}</dd>
                  <dt>{key.replace('CommandOrControl', '⌘ / Ctrl').replaceAll('+', ' + ')}</dt>
                </div>
              ))}
            </dl>
          </details>
        </div>
        {notice && <button type="button" className="room-notice" title="关闭" onClick={()=>setNotice('')}>
          <span role="status">{notice}</span><Icon name="close" size={13}/>
        </button>}
      </form>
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
