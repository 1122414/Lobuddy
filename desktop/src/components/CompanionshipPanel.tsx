import { DialoguePanel } from './DialoguePanel';
import { DiscoveryPanel } from './DiscoveryPanel';
import { CarePanel } from './CarePanel';
import { useEffect, useState } from 'react';
import type { CompanionPolicy } from '../../../shared/desktop-protocol';
import { errorText, request } from '../api';
import { usePetPresence } from '../usePetPresence';
import type { PetPresenceConfig } from '../../../shared/desktop-api';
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
  return <PageShell title="偶尔主动，也懂得安静" description="选择什么时候可以打个招呼，以及哪些本地活动可以用于陪伴。">
    <Card title="主动节律" actions={<button className="primary" disabled={off} onClick={() => { void save(); }}>保存陪伴设置</button>}>
      <div className="rows">
        <Row label="允许主动找你聊天"><input disabled={off} type="checkbox" checked={policy.enabled ?? true} onChange={event => setPolicy({ ...policy, enabled: event.target.checked })} /></Row>
        <Row label="免打扰"><input disabled={off} type="checkbox" checked={policy.do_not_disturb ?? false} onChange={event => setPolicy({ ...policy, do_not_disturb: event.target.checked })} /></Row>
        <Row label="每天最多几次"><input disabled={off} type="number" min="0" max="10" value={policy.daily_limit ?? 3} onChange={event => setPolicy({ ...policy, daily_limit: Number(event.target.value) })} /></Row>
        <Row label="最短间隔（分钟）"><input disabled={off} type="number" min="1" max="1440" value={policy.interval_minutes ?? 60} onChange={event => setPolicy({ ...policy, interval_minutes: Number(event.target.value) })} /></Row>
        <Row label="没回应后安静多久（分钟）"><input disabled={off} type="number" min="1" max="10080" value={policy.ignore_minutes ?? 120} onChange={event => setPolicy({ ...policy, ignore_minutes: Number(event.target.value) })} /></Row>
      </div>
    </Card>
    <Card title="情境感知与主动陪伴">
      <div className="rows">
        <Row label="情境感知与早安、久坐、熬夜轻关怀"><input type="checkbox" disabled={!presence || savingPresence}
          checked={presence?.config.proactiveCareEnabled ?? false} onChange={event => void configurePresence({ proactiveCareEnabled: event.target.checked })} /></Row>
        <Row label="剪贴板与截图微助手" hint="仅在支持的本地应用和公开资料页检测，自动过滤敏感内容。草稿只在内存中预览，由你确认发送。"><input type="checkbox" disabled={!presence || savingPresence}
          checked={presence?.config.clipboardAssistEnabled ?? false} onChange={event => void configurePresence({ clipboardAssistEnabled: event.target.checked })} /></Row>
      </div>
      {presence && <p className="quiet">{presence.config.proactiveCareEnabled
        ? `当前时段：${{ morning: '清晨', day: '白天', evening: '傍晚', late_night: '深夜' }[presence.circadian]} · 状态：${{ calm: '平静', deep_work: '深度专注', browsing: '浏览调研', chilling: '放松', late_night_care: '深夜陪伴', sleepy: '困倦' }[presence.mood]} · 连续 ${presence.continuousMinutes} 分钟`
        : '情境感知已关闭'}</p>}
    </Card>
    <DialoguePanel sessionId={sessionId} />
    <Card title="你来告诉我，怎样相处更舒服" description="明确说出的偏好优先。清空后保存即可忘记；也可以在「记忆」中查看、修改和删除。">
      <div className="card-grid">{(Object.entries(fields) as [Preference, readonly [string, string]][]).map(([key, [label]]) => <div className="detail-stack" key={key}>
        <Field label={label}><textarea aria-label={label} rows={3} disabled={off} maxLength={1000} value={preferences[key]} onChange={event => setPreferences({ ...preferences, [key]: event.target.value })} /></Field>
        <Actions><button className="secondary-btn" disabled={off} onClick={() => { setBusy(true); void request('preference.save', { kind: key, content: preferences[key] }).then(() => setNotice(preferences[key].trim() ? '这条相处偏好已记住。' : '这条相处记录已忘记。')).catch(error => setNotice(errorText(error))).finally(() => setBusy(false)); }}>保存{label}</button></Actions>
      </div>)}</div>
    </Card>
    <CarePanel onPresetApplied={() => { void request('companionship.get',{}).then(setPolicy).catch(e => setNotice(errorText(e))); }} /><DiscoveryPanel />
    {notice && <p role="status" className="notice-banner page-toast">{notice}</p>}
  </PageShell>;
}
