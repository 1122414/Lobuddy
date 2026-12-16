import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { BookHeart, Check, Copy, DoorOpen, Hand, House, LogIn, Monitor, Pause, Play, Trash2, UserRoundPlus, Wifi, X } from 'lucide-react';
import type { Album, CompanionPreferences, Keepsake } from '../../../shared/desktop-protocol';
import type { CourtyardCommand, CourtyardView, Scope } from '../../../shared/courtyard';
import { CourtyardScene, motifs, Souvenir, titles } from './CourtyardScene';
import '../courtyard.css';

type Panel = 'invite'|'join'|'album';
const labels = {invite:'邀请朋友',join:'加入小院',album:'小院收藏'};
const notices = {expired:'邀请已过期',lost:'连接已断开',closed:'今天先玩到这儿'};
const failed = {invite:'无法开放小院，请检查本地网络权限。',join:'没连上，请核对网络和邀请码。',forget:'暂时无法移除收藏。'};
const itemId = (s:Keepsake)=>[s.with,s.piece,s.detail].join('-');
const title = (s:Keepsake)=>motifs[s.detail]+titles[s.piece];

function Sheet({panel,close,children}:{panel:Panel;close:()=>void;children:ReactNode}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(()=>{
    const el = dialog.current!;
    el.showModal();
    return ()=>el.close();
  },[]);
  return <dialog className="yard-sheet" ref={dialog} onCancel={close} aria-labelledby="yard-title"
    onClick={e=>{if (e.target===e.currentTarget) close();}}>
    <div>
      <header><h2 id="yard-title">{labels[panel]}</h2>
        <button className="yard-icon" aria-label="关闭" title="关闭" onClick={close}><X size={17}/></button>
      </header>
      {children}
    </div>
  </dialog>;
}

function Collection({album,busy,forget}:{album:Album;busy:boolean;forget:(item:Keepsake)=>void}) {
  const [selection,select] = useState('');
  const [armed,arm] = useState('');
  const chosen = album.items.find(s=>itemId(s)===selection) ?? album.items[0];
  if (!chosen) return <p>还没有一起做的作品。</p>;
  const {piece,detail,first,latest,days} = chosen;
  const key = itemId(chosen), confirmation = [key,first,latest,days].join('/');
  const confirm = armed===confirmation;
  return <div className="yard-collection">
    <div className="yard-feature">
      <div className="yard-postage"><Souvenir piece={piece} detail={detail}/></div>
      <div>
        <strong>{title(chosen)}</strong>
        <p>{chosen.with==='neighbor'?'和小满':'和访客'} · {days} 天</p>
        <time>{first.replaceAll('-','.')}{latest!==first && ' — '+latest.replaceAll('-','.')}</time>
      </div>
      <button className={'yard-icon'+(confirm?' is-red':'')} aria-label={confirm?'确认忘记':'忘记这件作品'} title={confirm?'确认忘记':'忘记这件作品'}
        disabled={busy} onClick={()=>{
          // A new arrival can prepend to the album while this dialog is open.
          select(key);
          if (confirm) { arm('');forget({piece,detail,with:chosen.with}); }
          else arm(confirmation);
        }}>{confirm?<Check size={16}/>:<Trash2 size={16}/>}</button>
    </div>
    {album.items.length>1 && <div className="yard-stamps">
      {album.items.map(s=><button key={itemId(s)} type="button" title={title(s)} aria-label={title(s)+(s.with==='neighbor'?'，小满':'，访客')}
        aria-pressed={s===chosen} onClick={()=>{select(itemId(s));arm('');}}><Souvenir piece={s.piece} detail={s.detail}/></button>)}
    </div>}
  </div>;
}

export default function Courtyard({name,preferences}:{name:string;preferences?:CompanionPreferences}) {
  const [view,setView] = useState<CourtyardView>();
  const [panel,setPanel] = useState<Panel|null>(null);
  const [scope,setScope] = useState<Scope>('lan');
  const [error,setError] = useState('');
  const [busy,setBusy] = useState(false);
  const [copied,setCopied] = useState(false);
  const [now,setNow] = useState(Date.now);
  const update = useCallback((value:CourtyardView)=>setView(prev=>prev && prev.revision>=value.revision ? prev : value),[]);
  useEffect(()=>{
    if (!window.lobuddy) {setError('请在桌面版进入小院。');return;}
    let active = true;
    const stop = window.lobuddy.onCourtyard(update);
    void window.lobuddy.courtyard({op:'read'}).then(value=>{if(active) update(value);})
      .catch(()=>{if (active) setError('小院暂未开放。');});
    return ()=>{active=false;stop();};
  },[update]);
  useEffect(()=>{
    setCopied(false);
    if (!view?.invitationEnds) return;
    setNow(Date.now());
    const id = window.setInterval(()=>setNow(Date.now()),10_000);
    return ()=>window.clearInterval(id);
  },[view?.invitationEnds]);
  useEffect(()=>{
    if (!copied) return;
    const id = window.setTimeout(()=>setCopied(false),2200);
    return ()=>window.clearTimeout(id);
  },[copied]);

  const show = (value:Panel|null) => { setPanel(value);setError(''); };
  const send = async (command:CourtyardCommand) => {
    if (!window.lobuddy || (busy && command.op!=='leave')) return;
    setBusy(true);setError('');
    try {
      const result = await window.lobuddy.courtyard(command);
      update(result);
      if (command.op==='copy') setCopied(true);
      if (command.op!=='forget') show(null);
      else if (!result.album) setError(failed.forget);
    } catch {
      setError(command.op==='join' || command.op==='invite' || command.op==='forget' ? failed[command.op] : '暂时无法操作。');
    } finally { setBusy(false); }
  };

  if (!view) return <p className="yard-note" role="status">{error}</p>;
  const {role,album,scene,invitationEnds,seat} = view;
  const home = role==='home', paused = scene.paused.includes(seat);
  const status = home ? '只在本机' : role==='neighbor' ? '本机邻居' : (view.scope==='lan'?'局域网':'本机')+' · '+scene.members.length+'/4';
  const note = error || (view.notice && notices[view.notice]) || (album===null ? '暂时无法读取收藏。' : !album.learning ? '已暂停收藏' : '');
  const close = ()=>{
    if (busy && (panel==='join'||panel==='invite')) void send({op:'leave'});
    show(null);
  };
  const stamp = album?.items[0];

  return <section className="yard-page" data-role={role} aria-label="风铃小院">
    <div className="yard-frame">
      <div className="yard-heading">
        <h1>风铃小院</h1>
        <span className="yard-status" title={home?'邀请后才会连接':'一小时后散场，锁屏或关闭窗口会提前离开'}>{status}</span>
        {!!stamp && <button className="yard-btn yard-album" title="小院收藏" aria-label="小院收藏" onClick={()=>show('album')}>
          <span className="yard-mini"><Souvenir piece={stamp.piece} detail={stamp.detail}/></span>
          <BookHeart size={17}/>收藏
        </button>}
      </div>
      <CourtyardScene view={view} name={name} preferences={preferences}/>
      <div className="yard-actions">
        {home ? <>
          <button className="yard-btn is-main" title="小满是住在本机的邻居" disabled={busy} onClick={()=>void send({op:'neighbor'})}>
            <House size={16}/>请小满来玩
          </button>
          <button className="yard-btn" onClick={()=>show('invite')} disabled={busy}><UserRoundPlus size={16}/>邀请朋友</button>
          <button className="yard-btn" onClick={()=>show('join')} disabled={busy}><LogIn size={16}/>加入</button>
        </> : <>
          {invitationEnds>0 ? <>
            <span className="yard-expiry">{Math.max(1,Math.ceil((invitationEnds-now)/60000))} 分钟内有效</span>
            <button className="yard-btn is-main" disabled={busy} onClick={()=>void send({op:'copy'})}>
              {copied?<><Check size={16}/>已复制</>:<><Copy size={16}/>复制邀请码</>}
            </button>
            <button className="yard-icon" disabled={busy} onClick={()=>void send({op:'revoke'})} title="撤回邀请" aria-label="撤回邀请"><X size={17}/></button>
          </> : <>
            {scene.members.length>1 &&
              <button className="yard-icon" disabled={busy || paused || !['rest','finish'].includes(scene.moment.kind)} title="挥挥手" aria-label="挥挥手" onClick={()=>void send({op:'wave'})}><Hand size={17}/></button>}
            {role==='host' && scene.members.length<4 &&
              <button className="yard-btn" disabled={busy} onClick={()=>void send({op:'invite',scope:view.scope})}><UserRoundPlus size={16}/>邀请朋友</button>}
          </>}
          {scene.members.length>1 &&
            <button className="yard-icon" title={paused?'继续':'歇一会儿'} aria-label={paused?'继续':'歇一会儿'}
              onClick={()=>void send({op:'pause',paused:!paused})} disabled={busy}>{paused?<Play size={16}/>:<Pause size={16}/>}</button>}
          <button className="yard-btn" onClick={()=>void send({op:'leave'})}><DoorOpen size={17}/>离开</button>
        </>}
      </div>
      {!panel && note && <span className="yard-note" role="status">{note}</span>}
    </div>

    {panel && <Sheet panel={panel} close={close}>
      {panel==='album' ? album && <Collection album={album} busy={busy} forget={item=>void send({op:'forget',item})}/> :
        <form onSubmit={event=>{
          event.preventDefault();
          if (panel==='invite') void send({op:'invite',scope});
          else {
            const field = event.currentTarget.elements.namedItem('code') as HTMLInputElement;
            const code = field.value.trim();
            if (!code) return;
            field.value='';
            void send({op:'join',scope,code});
          }
        }}>
          <div className="yard-scope">
            <button type="button" aria-pressed={scope==='lan'} onClick={()=>setScope('lan')} disabled={busy}><Wifi size={16}/>同一局域网</button>
            <button type="button" aria-pressed={scope==='device'} onClick={()=>setScope('device')} disabled={busy}><Monitor size={16}/>仅本机</button>
          </div>
          {panel==='join' && <input name="code" type="password" autoComplete="off" placeholder="粘贴邀请码" aria-label="邀请码" spellCheck={false} maxLength={80} required disabled={busy}/>}
          <p>{scope==='lan'?'同网可见内网地址 · ':''}只交流动作 · 最多一小时</p>
          <button className="yard-btn is-main" type="submit" disabled={busy}>{busy?'连接中…':panel==='join'?'加入':'生成一次性邀请码'}</button>
        </form>}
      {error && <p className="yard-error" role="alert">{error}</p>}
    </Sheet>}
  </section>;
}
