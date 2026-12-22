import { useEffect, useState } from 'react';
import type { JsonValue, SettingsView } from '../../../shared/desktop-protocol';
import { errorText, request } from '../api';
import { AboutSettings } from './AboutSettings';
import { ComputerUseSettings } from './ComputerUseSettings';
import { ExternalMcpSettings } from './ExternalMcpSettings';
import { JevSettings } from './JevSettings';
import { LearningSettings } from './LearningSettings';
import { MediaLensSettings } from './MediaLensSettings';
import { PricingAndLocksSettings } from './PricingAndLocksSettings';
import { SelfEvolutionSettings } from './SelfEvolutionSettings';
import { VoiceSettings } from './VoiceSettings';
import { Actions, Card, Chip, Disclosure, Row } from './ui';

const common: Record<string, string> = {
  user_name: '怎么称呼你',
  pet_name: '伙伴的名字',
  llm_model: '对话模型',
  llm_base_url: '模型服务地址',
  task_timeout: '任务超时（秒）',
  execution_local_tools_enabled: '查找与打开本地应用',
  execution_max_tool_calls_per_task: '每轮最多工具调用',
  execution_max_local_lookup_calls: '每轮最多本地查找',
  execution_max_tool_result_chars: '单次工具结果字数上限',
  hitl_approval_timeout_seconds: '审批等待时间（秒）',
  memory_session_search_enabled: '允许助手检索对话历史',
  memory_session_search_default_scope: '历史检索范围',
  memory_gateway_min_confidence: '记忆候选最低可信度',
  skill_auto_candidate_enabled: '从已完成任务提议技能',
  focus_default_minutes: '默认专注时长（分钟）',
  focus_break_minutes: '休息时长（分钟）',
  log_level: '日志级别',
};

const credentials = {
  llm_api_key: '模型服务',
  bocha_api_key: '博查搜索（中文推荐）',
  tavily_api_key: 'Tavily 搜索（联网）',
  fish_api_key: 'Fish Audio 声音',
  typesafe_api_key: 'TypeSafe Jev',
  llm_multimodal_api_key: '旧版图片模型',
} as const;

type SettingsSection = 'general' | 'credentials' | 'desktop' | 'plugins' | 'advanced';

const SECTIONS: Array<{ id: SettingsSection; label: string; hint: string }> = [
  { id: 'general', label: '常规与模型', hint: '称呼、模型、远程更新' },
  { id: 'credentials', label: '凭据与费用', hint: '钥匙串与定价保护锁' },
  { id: 'desktop', label: '桌面操控与语音', hint: '桌面操控、语音、媒体透镜' },
  { id: 'plugins', label: '插件与自演进', hint: 'MCP、自演进与学习' },
  { id: 'advanced', label: '保护锁与高级', hint: 'Jev、高级参数与数据目录' },
];

function SettingField({
  name,
  label,
  value,
  schema,
  change,
}: {
  name: string;
  label: string;
  value: JsonValue;
  schema: JsonValue;
  change: (value: JsonValue) => void;
}) {
  const descriptor = (schema && typeof schema === 'object' && !Array.isArray(schema) ? schema : {}) as Record<string, JsonValue>;
  const choices = descriptor.enum;
  return (
    <Row label={label}>
      {typeof value === 'boolean' ? (
        <input
          aria-label={label}
          type="checkbox"
          checked={value}
          onChange={event => change(event.target.checked)}
        />
      ) : Array.isArray(choices) ? (
        <select aria-label={label} value={String(value ?? '')} onChange={event => change(event.target.value)}>
          {choices.map(choice => <option key={String(choice)}>{String(choice)}</option>)}
        </select>
      ) : (
        <input
          aria-label={label}
          name={name}
          type={typeof value === 'number' ? 'number' : 'text'}
          value={String(value ?? '')}
          step="any"
          onChange={event => change(typeof value === 'number' ? Number(event.target.value) : event.target.value)}
        />
      )}
    </Row>
  );
}

export function SettingsPanel() {
  const [data, setData] = useState<SettingsView | null>(null);
  const [patch, setPatch] = useState<Record<string, JsonValue>>({});
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState('');
  const [section, setSection] = useState<SettingsSection>('general');

  const refresh = async () => setData(await request('settings.get', {}));
  useEffect(() => {
    let alive = true;
    const load = () => {
      void request('settings.get', {}).then(value => { if (alive) setData(value); }).catch(error => { if (alive) setError(errorText(error)); });
    };
    load();
    const stopEvents = window.lobuddy?.subscribe(event => {
      if (event.kind === 'config.changed') load();
    });
    return () => { alive = false; stopEvents?.(); };
  }, []);

  const save = async () => {
    setBusy(true);
    setError('');
    try {
      const saved = await request('settings.patch', { values: patch });
      setData(saved);
      setPatch({});
      setNotice(saved.restart_required ? '设置已保存，重新启动后生效。' : '设置已保存，已立即生效。');
    } catch (error) {
      setError(errorText(error));
    } finally {
      setBusy(false);
    }
  };

  const configure = async (account: keyof typeof credentials) => {
    setBusy(true);
    setError('');
    try {
      if (!window.lobuddy) throw Error('请在桌面应用中使用');
      const result = await window.lobuddy.configureCredential(account);
      await refresh();
      setNotice(result.saved ? '已保存到钥匙串，重新启动后使用新凭据。' : '已取消输入。');
    } catch (error) {
      setError(errorText(error));
    } finally {
      setBusy(false);
    }
  };

  const field = (name: string) =>
    data && (
      <SettingField
        key={name}
        name={name}
        label={common[name] || name}
        value={patch[name] ?? data.values[name]}
        schema={data.schema_fields[name]}
        change={value => setPatch(previous => ({ ...previous, [name]: value }))}
      />
    );

  const extraKeys = data
    ? Object.keys(data.values).filter(key => !(key in common) && !key.startsWith('jev_') && !key.startsWith('nanobot_') && key.includes(filter))
    : [];
  const legacyKeys = data
    ? Object.keys(data.values).filter(key => key.startsWith('nanobot_') && key.includes(filter))
    : [];

  return (
    <section className="management-panel page settings-dual" aria-label="设置">
      <nav className="settings-side-nav" aria-label="设置分组">
        {SECTIONS.map(item => (
          <button
            key={item.id}
            type="button"
            className={section === item.id ? 'active' : ''}
            aria-current={section === item.id ? 'page' : undefined}
            onClick={() => setSection(item.id)}
          >
            <strong>{item.label}</strong>
            <small>{item.hint}</small>
          </button>
        ))}
      </nav>

      <div className="settings-main-col">
        <div className="settings-scroll">
          <header className="page-intro">
            <div>
              <h2>按你的习惯相处</h2>
              <p>密钥存储在 macOS 钥匙串中；模型与执行设置在重新启动后生效。</p>
            </div>
          </header>

          {error && <p className="error" role="alert">{error}</p>}
          {notice && <p className="notice-banner" role="status">{notice}</p>}

          {section === 'general' && (
            <>
              <AboutSettings />
              {data && (
                <form className="detail-stack" onSubmit={event => { event.preventDefault(); void save(); }}>
                  <Card title="常用设置">
                    <fieldset disabled={busy} className="rows plain-fieldset">
                      {Object.keys(common).filter(key => key in data.values).map(field)}
                    </fieldset>
                  </Card>
                </form>
              )}
            </>
          )}

          {section === 'credentials' && data && (
            <>
              <Card title="服务凭据" description="在系统密码输入框中填写，仅保存在本机 macOS 钥匙串，不写入明文配置。配置博查或 Tavily 可显著提升聊天联网搜索与关注速报准确度；未配置时自动使用免费公开检索。">
                <div className="rows">
                  {Object.entries(credentials).map(([key, label]) => (
                    <div className="row credential-row" key={key}>
                      <div className="credential-line">
                        <span className="row-label">{label}</span>
                        <Chip tone={data.credentials[key] ? 'success' : 'neutral'}>{data.credentials[key] ? '已配置' : '未配置'}</Chip>
                        <button
                          type="button"
                          className="secondary-btn"
                          disabled={busy}
                          onClick={() => void configure(key as keyof typeof credentials)}
                        >
                          设置{label}凭据
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </Card>
              <PricingAndLocksSettings />
            </>
          )}

          {section === 'desktop' && (
            <>
              <ComputerUseSettings />
              <VoiceSettings />
              <MediaLensSettings />
            </>
          )}

          {section === 'plugins' && (
            <>
              <ExternalMcpSettings />
              <SelfEvolutionSettings />
              <LearningSettings />
            </>
          )}

          {section === 'advanced' && data && (
            <>
              <JevSettings />
              <form className="detail-stack" onSubmit={event => { event.preventDefault(); void save(); }}>
                <Disclosure className="card-disclosure" summary="全部兼容与高级设置">
                  <p className="quiet">高级运行参数与历史兼容字段；一般无需手动修改。</p>
                  <input
                    className="settings-filter"
                    aria-label="查找设置"
                    type="search"
                    placeholder="按配置名称筛选"
                    value={filter}
                    onChange={event => setFilter(event.target.value)}
                  />
                  <div className="rows">{extraKeys.map(field)}</div>
                  {legacyKeys.length > 0 && (
                    <Disclosure summary={<>旧版引擎遗留键（{legacyKeys.length} 项，仅用于兼容迁移）</>}>
                      <div className="rows">{legacyKeys.map(field)}</div>
                    </Disclosure>
                  )}
                </Disclosure>
              </form>
            </>
          )}
        </div>

        {data && (
          <div className={Object.keys(patch).length ? 'settings-savebar dirty' : 'settings-savebar'}>
            <span className="meta">{Object.keys(patch).length ? `${Object.keys(patch).length} 项修改待保存` : '没有未保存的修改'}</span>
            <Actions>
              {data.restart_required && (
                <button type="button" className="secondary-btn" disabled={busy} onClick={() => void window.lobuddy?.restart()}>重新启动</button>
              )}
              <button className="primary" type="button" disabled={busy || !Object.keys(patch).length} onClick={() => void save()}>保存设置</button>
            </Actions>
          </div>
        )}
      </div>
    </section>
  );
}
