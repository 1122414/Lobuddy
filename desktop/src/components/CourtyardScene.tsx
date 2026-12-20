import { useEffect, useRef, useState } from 'react';
import type { CourtyardView, Detail, Moment, Piece, Seat } from '../../../shared/courtyard';
import type { CompanionPreferences } from '../../../shared/desktop-protocol';
import { PetBody, type PetActivity } from './PetBody';
import { CourtyardLandscape } from './CourtyardLandscape';

const aliases = ['松松','棉团','栗子','蓝莓'];
const alias = (view:CourtyardView,seat:Seat)=>view.role==='neighbor' && seat===1 ? '小满' : aliases[seat];
export const titles = {painting:'海边小画',garden:'花盆',boat:'纸船',kite:'风筝'};
export const motifs = {sun:'太阳',moon:'月亮',star:'星星',petal:'小花'};
const offers = {painting:'一起画海吧？',garden:'一起种点什么？',boat:'折只纸船吧？',kite:'要不要扎只风筝？'};
const ideas = {painting:'我更想画海。',garden:'要不种花吧？',boat:'我想试试纸船。',kite:'要不扎个风筝？'};
const replies = {sun:'我来添个太阳。',moon:'那我画个月亮。',star:'我想加一颗星。',petal:'添朵小花吧。'};

function Motif({detail}:{detail:Detail}) {
  if (detail==='moon') return <path d="M4-13Q-6 2 13 6A14 14 0 1 1 4-13Z" fill="#f9c955"/>;
  if (detail==='star') return <path d="M0-15 5-5 15-4 8 4 10 14 0 9-10 14-8 4-15-4-5-5Z" fill="#ffd763"/>;
  if (detail==='petal') return <g fill="#ff9464">
    {[0,72,144,216,288].map(r=><circle key={r} cy="-9" r="6" transform={'rotate('+r+')'}/>)}<circle r="5" fill="#ffdf77"/>
  </g>;
  return <g stroke="#b25a34" fill="#ffad49"><circle r="10"/>
    {[0,45,90,135].map(r=><path key={r} d="M0-13v-3M0 13v3" transform={'rotate('+r+')'}/>)}
  </g>;
}

export function Souvenir({piece,detail}:{piece:Piece;detail?:Detail}) {
  const mark = detail && <g className="yard-mark"><Motif detail={detail}/></g>;
  return <svg viewBox="0 0 110 110" fill="none" stroke="#414838" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {piece==='painting' ? <>
      <path strokeWidth="6" d="M18 105 55 11l37 94M55 13v86" stroke="#885d3d"/>
      <path fill="#cc8758" d="M5 21h100v65H5Z"/>
      <path fill="#fff2d9" d="M10 25h90v56H10Z" strokeWidth="1.8"/>
      <g className="yard-ink">
      <path fill="#8dd2ce" stroke="none" d="M16 31h78v44H16Z"/>
      <path fill="#498776" stroke="none" d="m16 65 19-23 18 18 10-9 19 20H16Z"/>
      <path fill="#488d9c" stroke="none" d="M16 61q8 3 28 2t50-1v13H16Z"/>
      <path d="M29 69h12m10-4h16m-3 5h17" strokeWidth="2" stroke="#fff6df"/>
      </g>
      <path fill="#ad6d40" d="M3 85h104v7H3Z"/>
      <g transform="translate(73 46) scale(.77)">{mark}</g>
    </> : piece==='garden' ? <>
      <g className="yard-ink">
      <path fill="#559267" d="M51 56Q14 55 13 25q33 0 38 31Zm4-2q0-28 32-36Q87 52 55 54Z"/>
      <path d="M55 68 46 16"/>
      <g transform="translate(47 21)" fill="#ee8752">
        {[0,72,144,216,288].map(r=><circle key={r} cy="-12" r="9" transform={'rotate('+r+')'}/>)}
        <circle r="9" fill="#ffd36c"/>
      </g>
      </g>
      <path d="M21 60h68l-9 44H30Z" fill="#e99769"/>
      <path d="M17 54h76v12H17Z" fill="#c5694a"/>
      <g transform="translate(55 85)">{mark}</g>
    </> : piece==='boat' ? <>
      <path d="M17 68 55 21l36 47Z" fill="#fff5cf"/>
      <path d="M55 22v57l35-11Z" fill="#f2c891"/>
      <path d="m3 51 53 18 51-18-18 42H21Z" fill="#fff0d9"/>
      <path d="M4 52 89 93H21Z" fill="#e2846a"/>
      <g transform="translate(78 73) scale(.68)">{mark}</g>
      <path d="M13 101h60m9 0h12" stroke="#489493" strokeWidth="4"/>
    </> : <>
      <path d="M63 80q8 23-13 23T16 95" strokeWidth="2"/>
      <path d="m40 91-7 10-7-6 8-10Z" fill="#efa950"/>
      <path d="M53 4 99 32 63 86 15 42Z" fill="#ffefd2"/>
      <path d="M53 4 15 42l43-5ZM99 32 58 37l5 49Z" fill="#ed825a"/>
      <g transform="translate(57 38) scale(1.45)" strokeWidth="2">{mark}</g>
    </>}
  </svg>;
}

// The remote seat is a local drawing. No names, sprite files or image requests cross between devices.
function Visitor({seat,busy,waving,local}:{seat:Seat;busy:boolean;waving:boolean;local:boolean}) {
  const coat = ['#ea975c','#fff3d8','#b87950','#496783'][seat];
  const scarf = ['#478b73',local?'#e67b50':'#639eb0','#79a9a5','#efb350'][seat];
  const ink = '#493d34';
  return <svg viewBox="0 0 150 160" stroke={ink} strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round"
    fill={coat} className="yard-visitor" aria-hidden="true">
    <path d="M48 142q-2 14 13 14 11 0 10-12m10-4q-2 14 10 15 15 1 12-14"/>
    <path d="M115 113q20-31 20-3t-24 24Z" fill={seat===1?'#fff8e9':coat}/>
    <path d="M48 94Q30 128 46 143q28 13 57 1 15-12 0-49Z"/>
    <path d="M49 139q12-43 40-17l10 18q-18 12-50-1Z" stroke="none" fill="#fff0d5"/>
    <path d="M51 103q-9 23 43 12l12-14m-48 8-15 20 18-4 7-16" fill={scarf}/>
    <g className="yard-head">
      {seat===1 ? <>
        <path d="M45 51Q19 4 39 2q15-3 24 42m19 0Q92-10 111 5q17 7-7 51"/>
        <path d="M44 19q6 3 9 22m48-23-7 24" fill="none" stroke="#f2a18c" strokeWidth="8"/>
      </> : seat===0 ? <path d="M25 67 27 19 63 49m22-6 34-23 4 49"/> : seat===2 ? <>
        <circle cx="40" cy="46" r="21"/><circle cx="106" cy="46" r="21"/>
        <circle cx="40" cy="46" r="11" fill="#704631"/><circle cx="106" cy="46" r="11" fill="#704631"/>
      </> : <path d="M70 54Q45 17 75 40q9-34 11 10"/>}
      <path d="M20 78Q18 36 72 36t54 44q7 34-52 32Q13 112 20 78Z"/>
      <path d={seat===3?'M30 92Q28 42 65 61 109 38 118 89q-8 20-45 19-34 1-43-16Z':
        'M24 82q5-11 21-6 26 11 45 2 23-12 31 7-4 22-45 23-49 0-52-26Z'} fill="#fff5df" stroke="none"/>
      <g fill="#352f30" stroke="none" className="yard-eyes">
        <ellipse cx="43" cy="77" rx="4.4" ry="6.6"/><ellipse cx="89" cy="77" rx="4.4" ry="6.6"/>
      </g>
      <ellipse cx="34" cy="88" rx="8" ry="4" fill="#ef9983" stroke="none"/>
      <ellipse cx="101" cy="88" rx="8" ry="4" fill="#ef9983" stroke="none"/>
      {seat===3 ? <path d="m58 85 7-5 9 6-9 6Z" fill="#eeb44e"/> : <>
        <path d="M62 83h7q-3 5-7 0Z" fill={ink}/>
        <path d="M58 88q3 5 8-2 3 6 8 1" fill="none" strokeWidth="2.7"/>
      </>}
      {seat===1 && !local ? <g fill="#669eb4">
        <path d="M72 38q-16-20-24-5t24 5Zm0 0q12-22 23-8t-23 8Z"/>
        <circle cx="72" cy="38" r="5" fill="#ecd47c"/>
      </g> : seat!==3 && <path fill="#659662" d="M75 38q-17-3-16-17 16 1 16 17 6-20 22-16-6 14-22 16Z"/>}
    </g>
    <g className={busy?'yard-paws':''}>
      <path d="M45 111q-18 10-9 18 7 8 21-7"/>
      <path className={waving?'yard-wave':''} d="M93 125q8 21 22 5 14-14 4-19-9-5-15 5"/>
      {busy && <g>
        <path d="M50 119 8 103l-2 6 40 15Z" fill="#e8a746" strokeWidth="2.6"/>
        <path d="m9 104-13 1 10 5Z" fill="#487467" strokeWidth="2.6"/>
      </g>}
    </g>
  </svg>;
}

function line(moment:Moment,who:Seat) {
  if (moment.kind==='wave' && moment.actor===who) return who===0?'嗨！':'来啦。';
  if (moment.kind==='think' && moment.lead===who) return '…';
  if (moment.kind==='offer' && moment.lead===who) return offers[moment.piece];
  if (moment.kind==='counter' && moment.friend===who) return ideas[moment.piece];
  if (moment.kind==='answer' && (moment.countered ? moment.lead : moment.friend)===who)
    return (moment.countered?'好，':'')+replies[moment.detail];
}

function slots(view:CourtyardView) {
  const {members,moment:m,paused} = view.scene;
  if ('lead' in m) return [Math.min(m.lead,m.friend),Math.max(m.lead,m.friend),...members.filter(s=>s!==m.lead && s!==m.friend)];
  return [...members].sort((a,b)=>Number(paused.includes(a))-Number(paused.includes(b)));
}

function DeskObjects({view}:{view:CourtyardView}) {
  const m = view.scene.moment, album = view.album?.learning ? view.album.items : [];
  const result = 'piece' in m ? {piece:m.piece,detail:'detail' in m ? m.detail : undefined} : view.role==='home' ? album[0] : null;
  const places = (['garden','kite','boat','painting'] as const)
    .map(piece=>piece!==result?.piece && album.find(s=>s.piece===piece));
  return <>
    {places.map(s=>s && <div className={'yard-made yard-made-'+s.piece} key={s.piece} title={titleOf(s.piece,s.detail)}>
      <Souvenir piece={s.piece} detail={s.detail}/>
    </div>)}
    <Table result={result}/>
  </>;
}
const titleOf = (piece:Piece,detail?:Detail) => (detail ? motifs[detail] : '')+titles[piece];

function Table({result}:{result?:{piece:Piece;detail?:Detail}|null}) {
  return <div className="yard-table">
    <svg viewBox="0 0 145 58" fill="#cc8753" stroke="#584837" strokeWidth="3" strokeLinejoin="round" aria-hidden="true">
      <path d="M15 25v29h10l3-29Zm99 0 4 29h10V25Z"/>
      <path fill="#ac6741" d="M2 22h141v12H2Z"/>
      <path fill="#f0c27e" d="m2 22 14-20h111l16 20Z"/>
      <path d="M27 10h25m29 5h37" strokeWidth="2.4" stroke="#c2894e"/>
    </svg>
    {result ? <div className="yard-result" key={result.piece} title={titleOf(result.piece,result.detail)}>
      <Souvenir piece={result.piece} detail={result.detail}/>
    </div> : <svg viewBox="0 0 116 69" className="yard-tools" stroke="#4d4736" strokeWidth="3" strokeLinejoin="round" aria-hidden="true">
      <path fill="#eda64e" d="m70 50-8-38 6-6 4 7 6 36Zm18-2 13-36 5 1-10 38Z"/>
      <path fill="#658b73" d="m65 30 6 34h23l7-34Z"/>
      <path fill="none" d="M45 40q20-8 11 9-3 5-13 4"/>
      <path fill="#fff8e5" d="M9 35h37q1 31-18 29Q8 64 9 35Z"/>
      <path stroke="#c66b48" fill="none" d="m18 44 6 7 5-7 7 7"/>
    </svg>}
  </div>;
}

export function CourtyardScene({view,name,preferences}:{
  view:CourtyardView;name:string;preferences?:CompanionPreferences;
}) {
  const canvas = useRef<HTMLDivElement>(null);
  const [width,setWidth] = useState(850);
  const [hour,setHour] = useState(()=>new Date().getHours());
  useEffect(()=>{
    const observer = new ResizeObserver(([entry])=>setWidth(entry.contentRect.width));
    observer.observe(canvas.current!);
    const clock = window.setInterval(()=>setHour(new Date().getHours()),60_000);
    return ()=>{observer.disconnect();window.clearInterval(clock);};
  },[]);
  const {moment:m,members,paused} = view.scene;
  const order = slots(view), night = hour<6 || hour>=19;
  return <div ref={canvas} className="yard-stage" data-night={night} data-moment={m.kind} role="group" aria-label="小院里的伙伴">
    <CourtyardLandscape/>
    <DeskObjects view={view}/>
    {members.map(seat=>{
      const index = order.indexOf(seat), mine=seat===view.seat;
      const resting = paused.includes(seat), nameTag=mine?name:alias(view,seat);
      const words = line(m,seat), acting = index<2 && m.kind==='make';
      const speaking = !!words && m.kind!=='think';
      const activity:PetActivity = acting ? 'executing' : speaking ? 'speaking' : words ? 'thinking' : 'quiet';
      const x = [acting?38:35,acting?62:65,15,85][index];
      return <div key={seat} className="yard-resident" data-me={mine} data-resting={resting}
        data-acting={acting} data-outer={index>1} style={{left:x+'%'}}>
        {words && <span className="yard-speech" key={m.kind}>{words}</span>}
        {resting && <span className="yard-snooze">z Z</span>}
        <div className="yard-figure">
          {mine && preferences ? <PetBody preferences={{...preferences,scale:Math.max(.25,width*.00106),opacity:1}}
            turn={x>50?-.31:.37} facing={x>50?'left':'right'} activity={activity} sleepy={resting}
            keyboard={{active:false,intensity:'idle',tier:0,pulseId:0}}/> :
            <div className="yard-facing" data-right={x<50}>
              <Visitor seat={seat} local={view.role==='neighbor'} busy={acting} waving={m.kind==='wave' && m.actor===seat}/>
            </div>}
        </div>
        <span className="yard-name" title={mine && view.role!=='home' ? '在朋友眼里是'+aliases[seat] : nameTag}>{nameTag}</span>
      </div>;
    })}
    <span className="quiet-label" role="status">
      {members.map(seat=>line(m,seat) && (seat===view.seat ? name : alias(view,seat))+'说，'+line(m,seat))}
      {m.kind==='make' && '一起动手'}{m.kind==='finish' && '做好了'+motifs[m.detail]+titles[m.piece]}
    </span>
  </div>;
}
