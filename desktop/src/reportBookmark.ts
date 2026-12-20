const seenKey='lobuddy-seen-daily-reports';

function seenDays():string[] {
  try {
    const raw:unknown=JSON.parse(localStorage.getItem(seenKey) || '[]');
    return Array.isArray(raw)?raw.filter((day):day is string=>typeof day==='string' && /^\d{4}-\d{2}-\d{2}$/u.test(day)):[];
  } catch { return []; }
}
export function isDailyReportSeen(day:string) {
  return seenDays().includes(day);
}
export function markDailyReportSeen(day:string) {
  const prior=seenDays();
  if(prior.includes(day)) return;
  try { localStorage.setItem(seenKey,JSON.stringify([...prior.slice(-30),day])); }
  catch { /* A storage outage should never prevent reading. */ }
}

export function onReportRead(listener:()=>void) {
  const receive=(event:StorageEvent)=>{ if(event.key===seenKey) listener(); };
  window.addEventListener('storage',receive);
  return ()=>window.removeEventListener('storage',receive);
}
