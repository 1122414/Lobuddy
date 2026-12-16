import { useEffect, useState } from 'react';
import type { Character, CompanionPreferences } from '../../../shared/desktop-protocol';
import { request } from '../api';
import { CompanionAvatar } from './CompanionAvatar';
import { GrowthDialog } from './GrowthDialog';

function Hobby({ interest }: { interest?: Character['interest'] }) {
  if (interest === 'drawing') return <g transform="translate(47 65)">
    <path d="M26 0 8 55M28 0l21 55M28 4v48" strokeWidth="3" stroke="#86633d" />
    <rect x="2" y="6" width="53" height="39" rx="2" fill="#fff6df" />
    <path d="M7 39 20 19l11 14 6-5 13 11Z" fill="#569881" stroke="none" />
    <circle cx="39" cy="17" r="6" fill="#dc7556" stroke="none" />
    <path d="M0 46h56" strokeWidth="3.5" stroke="#86633d" />
  </g>;
  if (interest === 'writing') return <g transform="translate(38 79)">
    <path d="m7 38 8-27 45 4 6 25Z" fill="#cb6957" />
    <path d="m9 34 9-28q14-3 21 6 8-7 22-2l4 25q-17-3-27 4-10-9-29-5Z" fill="#fffbeb" />
    <path d="m39 12-1 27M21 16l10 2m-12 4 12 2m14-5 11-1m-10 7 9-1" />
    <path d="m7 34 16-37 4 2-17 36Z" fill="#edb544" />
  </g>;
  if (interest === 'making') return <g transform="translate(39 78)">
    <rect x="5" y="9" width="52" height="33" rx="6" fill="#8fc4b2" />
    <rect x="11" y="15" width="29" height="20" rx="3" fill="#294d46" />
    <path d="M14 26h4l3-5 5 10 4-7h6" stroke="#f7d486" />
    <circle cx="48" cy="21" r="4" fill="#fbdb8f" /><circle cx="48" cy="32" r="1.8" fill="#c86149" />
    <path d="m17 9 7-18m7 18 12-26" />
  </g>;
  if (interest === 'collecting') return <g transform="translate(44 72)">
    <path d="M12 5h28v11q12 4 10 26 0 7-9 7H11q-9-1-9-8 0-22 10-25Z" fill="#e2f3e7" />
    <path d="M11 5h30l-1 7H12Z" fill="#ce9366"/>
    <path d="M7 43q-1-17 15-14 4 1 8 6l11-12 5 21Z" fill="#e4b740"/>
    <circle cx="16" cy="39" r="6" fill="#cf6955"/><path d="m27 45-7-24 12 2-2 14 8 6Z" fill="#559a7c"/>
  </g>;
  return <g transform="translate(49 76)">
    <path d="M7 31H50l-2 11H8Z" fill="#dea45d" />
    <path d="M10 37h38M13 25H46v6H13Z" fill="#fef6d6" />
    <path d="M36 7q17-4 11 9-3 4-10 3" strokeWidth="2"/>
    <path d="M13 4h24q1 21-7 21H20q-7 0-7-21Z" fill="#fffdf4"/>
    <path d="M18 11q4 1 5 7 0-7 8-8" stroke="#458565" strokeWidth="2"/>
    <path className="desk-steam" d="M21-2q-4-5 1-10t1-10m7 19q-3-3 0-6t0-7" stroke="#769187" />
  </g>;
}

export function DeskCorner({ sessionId, preferences, name }:{
  sessionId:string; preferences?:CompanionPreferences; name:string;
}) {
  const [open,setOpen] = useState(false);
  const [character,setCharacter] = useState<Character|null>(null);
  useEffect(() => {
    let alive = true;
    if (!open) {
      void request('growth.character',sessionId ? {session_id:sessionId} : {}).then(value=>{
        if (alive) setCharacter(value);
      }).catch(()=>{ if (alive) setCharacter(null); });
    }
    return ()=>{ alive = false; };
  },[sessionId,open]);
  const night = new Date().getHours() < 6 || new Date().getHours() >= 19;
  return <>
    <button type="button" className="desk-corner" aria-label="查看相处记录" aria-haspopup="dialog"
      title="相处记录" data-interest={character?.interest} data-manner={character?.manner}
      onClick={()=>setOpen(true)}>
      <svg viewBox="0 0 300 144" aria-hidden="true" fill="none" stroke="#324e44" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">
        <path d="M72 116V81a78 78 0 0 1 156 0v35Z" fill={night?'#344c58':'#dcebe3'} stroke="none" />
        {night ? <g fill="#ffe3a0" stroke="none">
          <path d="M175 19a16 16 0 1 0 20 20 17 17 0 0 1-20-20Z"/>
          <circle cx="115" cy="33" r="2"/><circle cx="147" cy="15" r="1.6"/><circle cx="202" cy="59" r="1.5"/>
        </g> : <>
          <circle cx="175" cy="34" r="16" fill="#f1ab62" stroke="none"/>
          <path d="M96 43h42q-3-7-10-6-6-14-17-1-11-2-15 7Zm63 9h43q-3-7-13-6-8-9-14-1-12-3-16 7Z" fill="#fffdf6" stroke="none" />
        </>}
        <path d="M72 92Q111 31 171 75t57 9v26H72Z" stroke="none" fill={night?'#497066':'#a5c8aa'} />
        <path d="M97 109q83-66 131-36v39Z" fill={night?'#295849':'#7aad91'} stroke="none" />
        <path d="M104 43q3 0 6 3 2-4 5-4m9-13q3 1 5 4 1-4 6-4" stroke="#4f796a" />
        <path d="M39 119q101-4 221 0l-5 6H43Z" fill="#d09861" />
        <path d="M59 126v8m178-8v8" strokeWidth="4" stroke="#a77b50" />
        <Hobby interest={character?.interest}/>
        <g className="desk-leaves">
          <path d="M229 95q15-30 2-54m0 45q-4-17-17-21m19 20q7-13 21-17"/>
          <path d="M231 78q-26 2-26-20 22-1 26 20ZM233 59q-20-8-12-28 20 7 12 28Z" fill="#4f9772"/>
          <path d="M234 87q5-25 31-22-7 24-31 22Zm1-20q-1-20 15-25 6 17-15 25Z" fill="#91b86d"/>
          <path d="m228 74-15-11m26 19 16-12m-25-18-5-12" strokeWidth="1.2"/>
        </g>
        <path d="M214 92h36l-5 25h-26Z" fill="#df805d"/>
        <path d="M212 89h40v7h-40Z" fill="#f1aa79"/>
        <path d="m221 105 5 5 6-5 6 5 5-5" stroke="#ffe2b4"/>
        <ellipse cx="148" cy="119" rx="38" ry="3" fill="#795231" opacity=".17" stroke="none"/>
        <path d="M117 118q-3-12 7-12h48q10 1 6 12Z" fill="#e5b462"/>
        <path d="M114 135h48m7 0h11" stroke="#859b85" opacity=".6"/>
      </svg>
      <CompanionAvatar preferences={preferences} name={name} size="lg" className="desk-resident"/>
    </button>
    {open && <GrowthDialog sessionId={sessionId} onClose={()=>setOpen(false)} />}
  </>;
}
