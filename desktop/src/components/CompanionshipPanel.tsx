import { DialoguePanel } from './DialoguePanel';
import { DiscoveryPanel } from './DiscoveryPanel';
import { CarePanel } from './CarePanel';
import { useEffect, useState } from 'react';
import type { CompanionPolicy } from '../../../shared/desktop-protocol';
import { errorText, request } from '../api';
import { usePetPresence } from '../usePetPresence';
import type { PetPresenceConfig } from '../../../shared/desktop-api';
import { Icon } from './Icon';
import { Actions, Card, Field, PageShell, Row } from './ui';

const fields = { nickname: ['如何称呼你', '相处 · 称呼'], tone: ['你喜欢的表达方式', '相处 · 表达偏好'], boundary: ['你希望我尊重的边界', '相处 · 边界'], shared: ['想一起记住的经历', '相处 · 共同经历'] } as const;
type Preference = keyof typeof fields;
export function CompanionshipPanel({ sessionId = "" }: { sessionId?: string }) {
  const presence = usePetPresence();
  const [savingPresence, setSavingPresence] = useState(false);
  const configurePresence = async (patch: Partial<PetPresenceConfig>) => {
    setSavingPresence(true);
    try { await window.lobuddy!.petPresenceConfigure(patch); }
    catch { setNotice('陪伴设置未保存，请重试。'); }
    finally { setSavingPresence(false); }
  };
  const [policy, setPolicy] = useState<CompanionPolicy>({});
  const [preferences, setPreferences] = useState<Record<Preference, string>>({ nickname: '', tone: '', boundary: '', shared: '' });
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => { let alive = true;
    void Promise.all([request('companionship.get', {}), request('memory.list', { query: '相处 ·' })]).then(([config, memories]) => {
      if (!alive) return; setPolicy(config); setLoaded(true);
      setPreferences(Object.fromEntries(Object.entries(fields).map(([key, [, title]]) => [key, memories.find(item => item.title === title)?.content || ''])) as Record<Preference, string>);
    }).catch(error => { if (alive) setNotice(errorText(error)); });
    return () => { alive = false; };
  }, []);
  const save = async () => { setBusy(true); try { setPolicy(await request('companionship.configure', policy)); setNotice('陪伴设置已保存。'); } catch (error) { setNotice(errorText(error)); } finally { setBusy(false); } };
  const off = !loaded || busy;
  const rhythm = presence?.rhythm ?? 'off';
  const status = !policy.enabled || policy.do_not_disturb || policy.daily_limit===0 ? '已暂停' :
    ({off:'',unavailable:'需开启应用记录及学习',waiting:'等待工作',working:'专注中',pause:'停顿中',snoozed:'安静中'})[rhythm];
  return <PageShell title="偶尔主动，也懂得安静" className="companionship-settings">
    <Card title="桌面感知" actions={rhythm !== 'off' && <span className="rhythm-status" role="status">
      <Icon name={rhythm==='working' ? 'focus' : 'clock'} size={14}/>{status}
    </span>}>
      <div className="rows">
        <Row label={<><Icon name="sun" size={16}/> 日常关怀</>} hint="早安、久坐和夜间提醒"><input type="checkbox" disabled={!presence || savingPresence}
          checked={presence?.config.proactiveCareEnabled ?? false} onChange={event=>void configurePresence({proactiveCareEnabled:event.target.checked})} /></Row>
        <Row label={<><Icon name="clock" size={16}/> 学习工作节奏</>} hint="仅在本机记工作类别、时段和时长。关闭即清除。">
          <input aria-label="学习工作节奏" type="checkbox" disabled={!presence?.config.proactiveCareEnabled || savingPresence}
            checked={Boolean(presence?.config.workRhythmEnabled)} onChange={event=>void configurePresence({workRhythmEnabled:event.target.checked})}/>
        </Row>
        <Row label={<><Icon name="attach" size={16}/> 剪贴板与截图</>} hint="仅在支持的应用和公开资料页预览，确认后发送。">
          <input type="checkbox" disabled={!presence || savingPresence} checked={presence?.config.clipboardAssistEnabled ?? false}
            onChange={event=>void configurePresence({clipboardAssistEnabled:event.target.checked})}/>
        </Row>
      </div>
    </Card>
    <Card title="主动聊天" actions={<button className="secondary-btn" aria-label="保存陪伴设置" disabled={off} onClick={() => { void save(); }}>保存</button>}>
      <div className="rows">
        <Row label="允许主动找你聊天"><input disabled={off} type="checkbox" checked={policy.enabled ?? true} onChange={event => setPolicy({ ...policy, enabled: event.target.checked })} /></Row>
        <Row label="免打扰"><input disabled={off} type="checkbox" checked={policy.do_not_disturb ?? false} onChange={event => setPolicy({ ...policy, do_not_disturb: event.target.checked })} /></Row>
        <details className="rhythm-frequency"><summary>频率</summary>
        <Row label="每天最多几次"><input disabled={off} type="number" min="0" max="10" value={policy.daily_limit ?? 3} onChange={event => setPolicy({ ...policy, daily_limit: Number(event.target.value) })} /></Row>
        <Row label="最短间隔（分钟）"><input disabled={off} type="number" min="1" max="1440" value={policy.interval_minutes ?? 60} onChange={event => setPolicy({ ...policy, interval_minutes: Number(event.target.value) })} /></Row>
        <Row label="没回应后安静多久（分钟）"><input disabled={off} type="number" min="1" max="10080" value={policy.ignore_minutes ?? 120} onChange={event => setPolicy({ ...policy, ignore_minutes: Number(event.target.value) })} /></Row>
        </details>
      </div>
    </Card>
    <DialoguePanel sessionId={sessionId} />
    <Card title="相处偏好" description="清空再保存即可忘记。">
      <div className="card-grid">{(Object.entries(fields) as [Preference, readonly [string, string]][]).map(([key, [label]]) => <div className="detail-stack" key={key}>
        <Field label={label}><textarea aria-label={label} rows={3} disabled={off} maxLength={1000} value={preferences[key]} onChange={event => setPreferences({ ...preferences, [key]: event.target.value })} /></Field>
        <Actions><button className="secondary-btn" disabled={off} onClick={() => { setBusy(true); void request('preference.save', { kind: key, content: preferences[key] }).then(() => setNotice(preferences[key].trim() ? '这条相处偏好已记住。' : '这条相处记录已忘记。')).catch(error => setNotice(errorText(error))).finally(() => setBusy(false)); }}>保存{label}</button></Actions>
      </div>)}</div>
    </Card>
    <CarePanel onPresetApplied={() => { void request('companionship.get',{}).then(setPolicy).catch(e => setNotice(errorText(e))); }} /><DiscoveryPanel />
    {notice && <p role="status" className="notice-banner page-toast">{notice}</p>}
  </PageShell>;
}
