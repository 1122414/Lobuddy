import { useEffect, useState } from 'react';
import type { Character, CompanionPreferences } from '../../../shared/desktop-protocol';
import { request } from '../api';
import { PetBody } from './PetBody';
import { GrowthDialog } from './GrowthDialog';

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
  return <>
    <button type="button" className="desk-corner" aria-label="查看相处记录" aria-haspopup="dialog"
      title={name+' · 相处记录'} data-interest={character?.interest} data-manner={character?.manner}
      onClick={()=>setOpen(true)}>
      <span className="lake-view" aria-hidden="true"/>
      <span className="room-floor" aria-hidden="true"/>
      <PetBody preferences={{...preferences,scale:1.04}} activity="quiet" character={character}
        pastime={character?.interest ? {scene:'read',progress:.44} : undefined}
        keyboard={{active:false,tier:0,intensity:'idle',pulseId:0}}/>
      <span aria-hidden="true" className="toy book"/>
      <span className="desk-records">相处记录</span>
    </button>
    {open && <GrowthDialog sessionId={sessionId} onClose={()=>setOpen(false)} />}
  </>;
}
