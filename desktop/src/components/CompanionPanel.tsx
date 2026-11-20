import { useEffect, useState } from 'react';
import type { CompanionPreferences, ThemeView } from '../../../shared/desktop-protocol';
import type { WindowStatus } from '../../../shared/desktop-api';
import { errorText, request } from '../api';
import { PET_ACTIVITY_LABELS, PetSprite, useCompanion, type PetActivity } from '../companion';
import {
  ATMOSPHERE_THEMES,
  applyThemeTokens,
  atmospherePreviewBackground,
  isCodex8x11Atlas,
  readPetAtlasConfig,
  readUiThemePrefs,
  setThemePreview,
  subscribeUiPrefs,
  THEME_PRESETS,
  writePetAtlasConfig,
  writeUiThemePrefs,
  type ColorMode,
  type PetAtlasConfig,
  type PetAtlasMode,
} from '../theme';
import { Icon } from './Icon';

const previewStates: PetActivity[] = ['quiet', 'listening', 'thinking', 'speaking', 'executing', 'approval', 'error'];

export function CompanionPanel() {
  const [themes, setThemes] = useState<ThemeView[]>([]);
  const [themeName, setThemeName] = useState('我的主题');
  const [draft, setDraft] = useState<CompanionPreferences>({});
  const [status, setStatus] = useState<WindowStatus>();
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [previewActivity, setPreviewActivity] = useState<PetActivity>('quiet');
  const [uiPrefs, setUiPrefs] = useState(() => readUiThemePrefs());
  const [atlas, setAtlas] = useState<PetAtlasConfig>(() => readPetAtlasConfig(undefined));
  const [imageDims, setImageDims] = useState<{ width: number; height: number } | null>(null);

  useEffect(() => {
    let alive = true;
    void request('theme.list', {}).then(value => { if (alive) setThemes(value); }).catch(error => { if (alive) setNotice(errorText(error)); });
    void request('companion.get', {}).then(value => {
      if (alive) {
        setDraft(value);
        setAtlas(readPetAtlasConfig(value.image_id));
      }
    }).catch(error => { if (alive) setNotice(errorText(error)); });
    void window.lobuddy?.windowStatus().then(value => { if (alive) setStatus(value); });
    const unsub = subscribeUiPrefs(() => setUiPrefs(readUiThemePrefs()));
    return () => { alive = false; unsub(); setThemePreview(null); };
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

  const classicPrefs = () => {
    if (!uiPrefs.atmosphereId) return uiPrefs;
    const next = writeUiThemePrefs({ atmosphereId: '' });
    setUiPrefs(next);
    return next;
  };

  const applyClassic = (next: CompanionPreferences) => {
    setDraft(next);
    applyThemeTokens(next, classicPrefs());
  };

  const updateColorMode = (mode: ColorMode) => {
    const next = writeUiThemePrefs({ colorMode: mode, atmosphereId: '' });
    setUiPrefs(next);
    applyThemeTokens(draft, next);
  };

  const applyAtmosphere = (atmosphereId: string) => {
    const next = writeUiThemePrefs({ atmosphereId });
    setUiPrefs(next);
    applyThemeTokens(draft, next);
    const theme = ATMOSPHERE_THEMES.find(item => item.id === atmosphereId);
    setNotice(theme ? `已切换到「${theme.name}」，所有窗口即时生效。` : '已回到经典外观。');
  };

  const applyPreset = (presetId: string) => {
    const preset = THEME_PRESETS.find(item => item.id === presetId);
    if (!preset) return;
    const nextUi = writeUiThemePrefs({ presetId: preset.id, atmosphereId: '' });
    setUiPrefs(nextUi);
    const nextDraft = { ...draft, accent: preset.accent, side: preset.side };
    setDraft(nextDraft);
    setThemePreview(nextDraft);
    applyThemeTokens(nextDraft, nextUi);
    setNotice(`已预览「${preset.name}」配色，点击保存外观即可同步到所有窗口。`);
  };

  const updateAtlas = (patch: Partial<PetAtlasConfig>) => {
    const next = { ...atlas, ...patch };
    setAtlas(next);
    if (draft.image_id) {
      writePetAtlasConfig(draft.image_id, next);
      setNotice('自定义图片播放方式已更新并同步到桌宠。');
    }
  };

  const save = async () => {
    setBusy(true);
    try {
      const saved = await request('companion.save', draft);
      setDraft(saved);
      setThemePreview(null);
      applyThemeTokens(saved, uiPrefs);
      setNotice('外观已保存，桌宠会立即更新。');
    } catch (error) {
      setNotice(errorText(error));
    } finally {
      setBusy(false);
    }
  };

  const autoIs8x11 = Boolean(imageDims && isCodex8x11Atlas(imageDims.width, imageDims.height));

  return (
    <section className="management-panel">
      <div className="panel-intro">
        <h2>让陪伴更像你喜欢的样子</h2>
        <p className="quiet">支持自由切换桌宠外观、动画精灵图与全局主题皮肤；性格从你们的相处中慢慢形成。</p>
      </div>

      <div className="studio-card">
        <div className="appearance-preview">
          <PetSprite preferences={draft} activity={previewActivity} atlasOverride={atlas} />
        </div>
        <div className="state-preview-bar" role="group" aria-label="动作预览状态">
          {previewStates.map(state => (
            <button
              key={state}
              type="button"
              className={previewActivity === state ? 'pill-btn active' : 'pill-btn'}
              onClick={() => setPreviewActivity(state)}
            >
              {PET_ACTIVITY_LABELS[state]}
            </button>
          ))}
        </div>
      </div>

      <div className="knowledge-card">
        <h3>桌宠形态与动图支持</h3>
        <p className="quiet">
          支持 <strong>Codex / GPT 生成的 8×11 精灵图</strong>（自动识别并驱动 7 种状态动画），以及 <strong>GIF / 动态 WebP / APNG / PNG / JPEG</strong>（最多 5 MB）。
        </p>

        <label className="setting-field">
          <span>宠物外观</span>
          <select
            aria-label="宠物外观"
            value={draft.sprite || 'skadi-v2'}
            onChange={event => setDraft({ ...draft, sprite: event.target.value as CompanionPreferences['sprite'] })}
          >
            <option value="skadi-v2">浊蒂 · 完整动画（8×11）</option>
            <option value="skadi">浊蒂 · 经典</option>
            {draft.image_id && <option value="custom">自定义图片 / 精灵图</option>}
          </select>
        </label>

        <div className="panel-actions compact-actions">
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
                    setNotice('自定义外观已保存。若上传的是 8×11 精灵图将自动按多状态播放。');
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
            <label className="setting-field">
              <span>自定义素材播放模式</span>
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
            </label>
            {atlas.mode === 'atlas-custom' && (
              <div className="atlas-grid-inputs">
                <label className="setting-field">
                  <span>列数（Cols）</span>
                  <input type="number" min="1" max="32" value={atlas.cols} onChange={event => updateAtlas({ cols: Number(event.target.value) })} />
                </label>
                <label className="setting-field">
                  <span>行数（Rows）</span>
                  <input type="number" min="1" max="32" value={atlas.rows} onChange={event => updateAtlas({ rows: Number(event.target.value) })} />
                </label>
                <label className="setting-field">
                  <span>帧率（FPS）</span>
                  <input type="number" min="1" max="30" value={atlas.fps} onChange={event => updateAtlas({ fps: Number(event.target.value) })} />
                </label>
              </div>
            )}
          </div>
        )}

        <label className="setting-field">
          <span>大小 · {Math.round((draft.scale ?? 1) * 100)}%</span>
          <input type="range" min="0.5" max="2" step="0.05" value={draft.scale ?? 1} onChange={event => setDraft({ ...draft, scale: Number(event.target.value) })} />
        </label>
        <label className="setting-field">
          <span>不透明度 · {Math.round((draft.opacity ?? 1) * 100)}%</span>
          <input type="range" min="0.3" max="1" step="0.05" value={draft.opacity ?? 1} onChange={event => setDraft({ ...draft, opacity: Number(event.target.value) })} />
        </label>
        <label className="setting-field">
          <span>桌宠保持在最前</span>
          <input type="checkbox" className="toggle" checked={draft.always_on_top ?? true} onChange={event => setDraft({ ...draft, always_on_top: event.target.checked })} />
        </label>
      </div>

      <div className="knowledge-card">
        <h3>沉浸氛围主题</h3>
        <p className="quiet">取自油画般的情绪光影：暗处安放文字，光晕留在边角，绚烂之余也保证每个字清晰可读。沉浸主题自带明暗，切换明暗模式或经典配色会回到经典外观。</p>
        <div className="atmosphere-grid" role="group" aria-label="沉浸氛围主题">
          <button
            type="button"
            className={uiPrefs.atmosphereId ? 'preset-card atmosphere-card' : 'preset-card atmosphere-card active'}
            aria-pressed={!uiPrefs.atmosphereId}
            onClick={() => applyAtmosphere('')}
          >
            <div className="atmosphere-thumb classic">经典</div>
            <div className="preset-copy">
              <strong>经典外观</strong>
              <small>使用下方明暗模式与配色</small>
            </div>
          </button>
          {ATMOSPHERE_THEMES.map(theme => {
            const active = uiPrefs.atmosphereId === theme.id;
            return (
              <button
                key={theme.id}
                type="button"
                className={active ? 'preset-card atmosphere-card active' : 'preset-card atmosphere-card'}
                aria-pressed={active}
                onClick={() => applyAtmosphere(theme.id)}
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
      </div>

      <div className="knowledge-card">
        <h3>主题与外观皮肤</h3>
        <p className="quiet">支持浅色 / 深色 / 跟随系统，提供多套柔和预设，也支持自定义色值或从喜欢的图片提取配色。</p>

        <div className="setting-field">
          <span>界面明暗模式</span>
          <div className="segmented-control" role="group" aria-label="界面明暗模式">
            {([
              ['system', '跟随系统', 'monitor'],
              ['light', '浅色', 'sun'],
              ['dark', '深色', 'moon'],
            ] as const).map(([mode, label, icon]) => (
              <button
                key={mode}
                type="button"
                className={!uiPrefs.atmosphereId && uiPrefs.colorMode === mode ? 'active' : ''}
                onClick={() => updateColorMode(mode)}
              >
                <Icon name={icon} size={14} />
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="preset-grid" role="group" aria-label="内置主题预设">
          {THEME_PRESETS.map(preset => {
            const active = !uiPrefs.atmosphereId && (draft.accent || '#367572').toLowerCase() === preset.accent.toLowerCase();
            return (
              <button
                key={preset.id}
                type="button"
                className={active ? 'preset-card active' : 'preset-card'}
                onClick={() => applyPreset(preset.id)}
              >
                <span className="preset-swatches" aria-hidden="true">
                  <span style={{ background: preset.accent }} />
                  <span style={{ background: preset.side }} />
                  <span style={{ background: preset.darkSide }} />
                </span>
                <div className="preset-copy">
                  <strong>{preset.name}</strong>
                  <small>{preset.description}</small>
                </div>
              </button>
            );
          })}
        </div>

        <label className="setting-field">
          <span>主题强调色</span>
          <input
            type="color"
            value={draft.accent || '#367572'}
            onChange={event => {
              const next = { ...draft, accent: event.target.value };
              applyClassic(next);
            }}
          />
        </label>
        <label className="setting-field">
          <span>侧栏背景</span>
          <input
            type="color"
            value={draft.side || '#deebec'}
            onChange={event => {
              const next = { ...draft, side: event.target.value };
              applyClassic(next);
            }}
          />
        </label>

        <div className="panel-actions">
          <button type="button" className="primary" disabled={busy} onClick={() => { void save(); }}>保存外观</button>
          <button
            type="button"
            className="secondary-btn"
            disabled={busy}
            onClick={() => {
              setBusy(true);
              void window.lobuddy?.pickImage()
                .then(async image => {
                  if (image) {
                    const colors = await request('theme.from_image', { image_id: image.image_id });
                    const next = { ...draft, accent: colors.accent, side: colors.side };
                    applyClassic(next);
                    setNotice('图片配色已生成，保存外观后生效。');
                  }
                })
                .catch(error => setNotice(errorText(error)))
                .finally(() => setBusy(false));
            }}
          >
            <Icon name="palette" size={16} />
            从图片提取配色
          </button>
          <button
            type="button"
            className="secondary-btn"
            disabled={busy}
            onClick={() => {
              const next = { ...draft, accent: '#367572', side: '#deebec' };
              applyClassic(next);
            }}
          >
            恢复默认配色
          </button>
        </div>
        {notice && <p className="notice-banner" role="status">{notice}</p>}
      </div>

      <div className="knowledge-card">
        <h3>我保存的主题</h3>
        <p className="quiet">将当前配色收藏下来，随时一键切换。</p>
        <label className="setting-field">
          <span>主题名称</span>
          <input value={themeName} maxLength={80} onChange={event => setThemeName(event.target.value)} />
        </label>
        <div className="panel-actions compact-actions">
          <button
            type="button"
            className="secondary-btn"
            disabled={busy || !themeName.trim()}
            onClick={() => {
              setBusy(true);
              void request('theme.save', { name: themeName.trim(), accent: draft.accent || '#367572', side: draft.side || '#deebec' })
                .then(() => request('theme.list', {}))
                .then(setThemes)
                .catch(error => setNotice(errorText(error)))
                .finally(() => setBusy(false));
            }}
          >
            存为主题
          </button>
        </div>
        {themes.map(theme => (
          <div className="saved-theme" key={theme.theme_id}>
            <span className="theme-swatch" style={{ background: theme.accent }} />
            <span>{theme.name}</span>
            <button
              type="button"
              className="secondary-btn"
              disabled={busy}
              onClick={() => {
                setBusy(true);
                void request('theme.apply', { theme_id: theme.theme_id })
                  .then(() => request('companion.get', {}))
                  .then(applyClassic)
                  .catch(error => setNotice(errorText(error)))
                  .finally(() => setBusy(false));
              }}
            >
              应用
            </button>
            <button
              type="button"
              className="ghost-danger"
              disabled={busy}
              onClick={() => {
                setBusy(true);
                void request('theme.delete', { theme_id: theme.theme_id })
                  .then(() => request('theme.list', {}))
                  .then(setThemes)
                  .catch(error => setNotice(errorText(error)))
                  .finally(() => setBusy(false));
              }}
            >
              删除
            </button>
          </div>
        ))}
      </div>

      <div className="knowledge-card">
        <h3>全局快捷键</h3>
        <dl className="shortcut-list">
          {Object.entries(status?.shortcuts || {}).map(([key, registered]) => (
            <div key={key}>
              <dt>{key.replace('CommandOrControl', '⌘ / Ctrl').replaceAll('+', ' + ')}</dt>
              <dd>{key.endsWith('Space') ? '快速聊天' : key.endsWith('L') ? '管理窗口' : '开始 / 暂停专注'} · {registered ? '已启用' : '被占用，可使用托盘'}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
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
    <section className="management-panel focus-panel">
      <div className="focus-hero knowledge-card">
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
            <label className="setting-field">
              <span>专注时长（分钟）</span>
              <input type="number" min="1" max="240" value={minutes} onChange={event => setMinutes(Number(event.target.value))} />
            </label>
          </>
        )}
        <div className="panel-actions focus-actions">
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
      </div>
    </section>
  );
}
