import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Bell, BellOff, Check, Clock3, Copy, Eye, EyeOff, Globe2, KeyRound,
  LogOut, Monitor, Radio, Send, ShieldCheck, Trash2, Wifi } from 'lucide-react';
import type { VisitCommand, VisitMode, VisitView } from '../../../shared/desktop-visit';
import type { ResultsByMethod } from '../../../shared/desktop-api';
import { useVisitView } from '../useVisitView';
import { activityName } from './VisitSeats';
import { errorText } from '../api';
import './visit.css';

type History=ResultsByMethod['visit.history'];
type Control={view:VisitView; busy:boolean; run:(command:VisitCommand)=>Promise<boolean>};
const modes=[
  ['lan','局域网',Wifi,'两台电脑连同一网络，直接传送加密动作。'],
  ['relay','异地中继',Globe2,'双方使用同一中继。六位房间码和口令合为一份邀请。'],
  ['device','本机',Monitor,'仅限这台电脑的两个独立实例。'],
] as const;
const notices={lost:'连接已断开，请使用新的邀请。',expired:'邀请已过期。',timeout:'本次串门时间已到。',
  locked:'锁屏或休眠后已自动离开。',closed:'桌宠已隐藏，房间已断开。'};
const clock=(ms:number)=>new Date(ms).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'});

function Postcard({view}:{view?:VisitView}) {
  const home=!view || view.role==='home';
  const away=view?.connected && !view.members.length;
  const status=home?'未连接':view.stealth?'隐身中':view.connected?'已连接':'等待朋友';
  return <header className="visit-postcard">
    <span className="lake-view" aria-hidden="true"/>
    <div className="visit-pair" aria-hidden="true">
      <svg viewBox="0 0 300 124" fill="none">
        <path d="M19 94C64 -1 180 -10 134 33C86 79 204 58 244 22" stroke="#fff" strokeWidth="2" strokeDasharray="4 6"/>
        <path d="M229 15L275 4L252 38L248 23Z" fill="#fffdfa"/>
        <path d="M248 23L275 4L243 21L244 35Z" fill="#90bbd0"/>
      </svg>
      <span/><span/>
    </div>
    <div className="visit-greeting">
      <div role="status" data-live={!home}><Radio size={15}/>{status}
        {!home && <span>· {modes.find(m=>m[0]===view.mode)?.[1]}</span>}</div>
      <h2>{home?'桌面串门':view.stealth?'暂时隐身':view.members.length?'并肩坐一会儿':away?'朋友暂离':'留了一个位置'}</h2>
      <p>{home?'邀请朋友的桌宠，来你的桌面坐坐。':view.stealth?'双方暂时看不到彼此的桌宠。':
        away?'朋友恢复展示后，桌宠会回到身边。':view.connected?'点朋友的桌宠，就能递杯咖啡或扔纸飞机。':
          view.role==='guest'?'正在连接朋友的桌面…':'把一次性邀请发给信任的朋友。'}</p>
    </div>
  </header>;
}

function Entrance({view,busy,run,learning}:Control & {learning:boolean}) {
  const [mode,select]=useState<VisitMode>('lan');
  const [join,setJoin]=useState(false);
  const [nickname,name]=useState('');
  const [preset,wear]=useState<'tide'|'classic'>('tide');
  const [minutes,duration]=useState<15|30|60|120>(120);
  const [remember,setRemember]=useState(false);
  const code=useRef<HTMLInputElement>(null);
  const unconfigured=mode==='relay' && !view.relayReady;
  return <form className="visit-entrance" autoComplete="off" onSubmit={e=>{
    e.preventDefault();
    const entry={mode,nickname:nickname.trim(),preset,minutes,remember:learning && remember};
    const value=code.current?.value.trim() ?? '';
    if (code.current) code.current.value='';
    void run(join?{op:'join',...entry,code:value}:{op:'host',...entry});
  }}>
    <section className="visit-connection">
      <div className="visit-tabs" role="group" aria-label="串门方式">
        {[false,true].map(item=><button type="button" key={String(item)} aria-pressed={join===item}
          onClick={()=>setJoin(item)}>{item?'加入':'建房'}</button>)}
      </div>
      <div className="visit-modes" role="group" aria-label="连接方式">
        {modes.map(([value,label,Icon])=><button type="button" key={value} aria-pressed={mode===value}
          onClick={()=>select(value)}><Icon size={17}/>{label}</button>)}
      </div>
      <p>{unconfigured?'使用前，请在两端配置 LOBUDDY_VISIT_RELAY 并重启。':modes.find(m=>m[0]===mode)?.[3]}</p>
      {join && <label className="visit-field"><KeyRound size={16}/>
        <input ref={code} key={mode} autoComplete="off" type="password" required maxLength={64}
          aria-label="邀请码" placeholder="粘贴完整的一次性邀请码"/></label>}
      <label className="visit-duration"><Clock3 size={16}/>自动离开
        <select aria-label="自动离开" value={minutes} onChange={e=>duration(Number(e.target.value) as typeof minutes)}>
          <option value={15}>15 分钟后</option><option value={30}>30 分钟后</option>
          <option value={60}>1 小时后</option><option value={120}>2 小时后</option>
        </select></label>
      <button type="submit" className="primary visit-submit" disabled={unconfigured || busy}>
        {busy?'连接中…':join?'加入房间':'邀请朋友'}<ArrowRight size={16}/>
      </button>
    </section>
    <section className="visit-profile">
      <h3>本次名片</h3>
      <label className="visit-field">
        <input required aria-label="昵称" value={nickname} autoComplete="off" maxLength={32}
          placeholder="给自己取个昵称" onChange={e=>name(e.target.value)}/>
        <small>{[...nickname].length} / 16</small>
      </label>
      <div className="visit-styles" role="group" aria-label="朋友看到的造型">
        {(['tide','classic'] as const).map(value=><button type="button" key={value} aria-pressed={value===preset}
          onClick={()=>wear(value)}><span data-skin={value}/>{value==='tide'?'潮汐':'经典'}
          {value===preset && <Check size={14}/>}</button>)}
      </div>
      <label className="visit-consent" title={learning?'仅在本机保留日期和昵称':'需要先在陪伴记忆中允许学习'}>
        <input type="checkbox" disabled={!learning} checked={learning && remember}
          onChange={e=>setRemember(e.target.checked)}/>
        {learning?'仅在本机记下朋友昵称和日期':'学习已关闭，串门不留印记'}
      </label>
    </section>
  </form>;
}

function Together({view,busy,run,recipient}:Control & {recipient?:{to:number}}) {
  const {members,muted,stealth,ends,invitationEnds}=view;
  const [copied,copy]=useState(false);
  const [sent,confirm]=useState(false);
  const [target,select]=useState(recipient?.to);
  const [draft,edit]=useState<{to:number;text:string}>();
  const input=useRef<HTMLInputElement>(null);
  const friend=target===undefined ? members[0] : members.find(m=>m.seatId===target);
  const text=friend && friend.seatId===draft?.to ? draft.text : '';
  const enabled=!!friend && !muted && !stealth;
  useEffect(()=>{
    if (recipient) {
      select(recipient.to);
      input.current?.focus();
    }
  },[recipient]);
  useEffect(()=>{edit(undefined);},[friend?.seatId,enabled]);
  useEffect(()=>{copy(false);},[invitationEnds]);
  useEffect(()=>{
    if (!sent) return;
    const timer=setTimeout(()=>confirm(false),6000);
    return ()=>clearTimeout(timer);
  },[sent]);
  return <div className="visit-together">
    <div className="visit-controls">
      <span><Clock3 size={15}/>{clock(ends)} 离开</span>
      <button aria-pressed={stealth} onClick={()=>void run({op:'stealth',enabled:!stealth})}>
        {stealth?<Eye size={16}/>:<EyeOff size={16}/>}{stealth?'恢复展示':'隐身暂停'}</button>
      <button aria-pressed={muted} onClick={()=>void run({op:'mute',enabled:!muted})}>
        {muted?<Bell size={16}/>:<BellOff size={16}/>}{muted?'恢复互动':'静音互动'}</button>
      <button className="visit-leave" onClick={()=>void run({op:'leave'})}><LogOut size={16}/>离开房间</button>
    </div>
    {!!invitationEnds && <div className="visit-invitation">
      <div>
        <h3>{view.room?'房间码':'一次性邀请'} {view.room && <strong>{view.room}</strong>}</h3>
        <p>仅限一人使用，{clock(invitationEnds)} 失效。{view.room?'请发送含口令的完整邀请。':''}</p>
      </div>
      <button className="primary" onClick={()=>void run({op:'copy'}).then(copy)}>
        {copied?<Check size={16}/>:<Copy size={16}/>}{copied?'已复制':'复制邀请码'}</button>
      <button onClick={()=>void run({op:'revoke'})}>撤销邀请</button>
    </div>}
    {!!members.length && <div className="visit-roster" role="group" aria-label="选择朋友">
      {members.map(m=><button key={m.seatId} aria-pressed={m===friend} onClick={()=>select(m.seatId)}>
        <span data-skin={m.preset}/><span><bdi>{m.nickname}</bdi><small>{activityName[m.activity]}</small></span>
      </button>)}
    </div>}
    {!friend && members.length>0 && <p>这位朋友已离开，请重新选择收件人。</p>}
    {enabled && <form className="visit-compose" autoComplete="off" onSubmit={e=>{
      e.preventDefault();
      void run({op:'send',to:friend.seatId,gesture:{kind:'short_note',text}}).then(ok=>{
        if (ok) {edit(undefined);confirm(true);}
      });
    }}>
      <label className="visit-field">
        <input ref={input} aria-label="短气泡" value={text} autoComplete="off" maxLength={240}
          placeholder={sent?'已送出 · 6 秒后消散':'给'+friend.nickname+'飘一句，6 秒后消散'}
          onChange={e=>edit({to:friend.seatId,text:e.target.value})}/>
        <small>{[...text].length>15?'仅发前 15 字':[...text].length+' / 15'}</small>
      </label>
      <button type="submit" className="primary" disabled={busy || !text.trim() || sent}><Send size={15}/>发送气泡</button>
    </form>}
    {view.canInvite && !stealth && <button className="visit-more" disabled={busy}
      onClick={()=>void run({op:'invite'})}>{view.connected?'再邀请一位朋友':'生成新邀请'}<ArrowRight size={14}/></button>}
  </div>;
}

export function DesktopVisit({recipient}:{recipient?:{to:number}}) {
  const view=useVisitView();
  const [history,setHistory]=useState<History>();
  const [error,report]=useState('');
  const [busy,wait]=useState(false);
  useEffect(()=>{
    let current=0,active=true;
    const refresh=()=>{
      const generation=++current;
      void window.lobuddy?.visitHistory({op:'read'}).then(value=>{
        if (active && generation===current) setHistory(value);
      }).catch(()=>{});
    };
    const off=window.lobuddy?.onVisitHistoryChanged(refresh);
    refresh();
    return ()=>{active=false;off?.();};
  },[]);
  const run=async(command:VisitCommand)=>{
    if (!window.lobuddy || busy && !['leave','stealth','mute'].includes(command.op)) return false;
    wait(true);report('');
    try {await window.lobuddy.visit(command);return true;}
    catch (reason) {report(errorText(reason));return false;}
    finally {wait(false);}
  };
  return <section className="visit-room" aria-label="桌面串门">
    <div className="visit-book">
      <div className="visit-card">
        <Postcard view={view}/>
        {view && (view.role==='home'?<Entrance view={view} busy={busy} run={run} learning={!!history?.learning}/>:
          <Together view={view} busy={busy} run={run} recipient={recipient}/>)}
        {!!(error || view?.notice) && <p className="visit-error" role="alert">
          {error || view?.notice && notices[view.notice]}</p>}
      </div>
      <p className="visit-privacy"><ShieldCheck size={16}/>端到端加密 · 只分享名片、动作和轻互动。按键内容、窗口、对话与记忆留在本机。锁屏或休眠会断开连接。</p>
      {!!history?.days.length && <details className="visit-history">
        <summary>串门印记 · {history.days.length}</summary>
        {history.days.map(({day,nickname})=><div key={day+nickname}>
          <time>{day}</time>与 <bdi>{nickname}</bdi> 共度一天
          <button title={'遗忘与'+nickname+'的所有印记'} onClick={()=>void window.lobuddy?.visitHistory({op:'forget',nickname})
            .then(setHistory).catch(()=>report('未能遗忘，请稍后重试。'))}><Trash2 size={14}/>遗忘此人</button>
        </div>)}
      </details>}
    </div>
  </section>;
}
