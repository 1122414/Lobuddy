import { z } from 'zod';
import { AxReader } from './ax-reader';
import { HARD_BLOCKED_APPS, isAppBlocked, type AxGeometry } from './computer-use';
import { readFrontApplication, type FrontApplication } from './front-application';
import { resolvePetEdgeDock, type PetDockEdge, type Rect } from './geometry';

export type PerchDisplay = { bounds:Rect; workArea:Rect };
export type Landing = { bounds:Rect; perched:boolean; edge:PetDockEdge; concealed:boolean };

const geometrySchema=z.strictObject({
  bounds:z.strictObject({x:z.number().int(),y:z.number().int(),width:z.number().int().positive(),height:z.number().int().positive()}),
  fullScreen:z.boolean(),
}).or(z.strictObject({fullScreen:z.literal(true)}));
const right=(r:Rect)=>r.x+r.width;
const bottom=(r:Rect)=>r.y+r.height;
const overlap=(a:Rect,b:Rect)=>Math.max(0,Math.min(right(a),right(b))-Math.max(a.x,b.x))
  *Math.max(0,Math.min(bottom(a),bottom(b))-Math.max(a.y,b.y));

// AX and Electron use top-left logical points on macOS, including displays
// above or left of the primary. Never multiply by a display's backing scale.
export function edgeLanding(pet:Rect, areas:Rect[], corner=false, side?:PetDockEdge):Landing {
  const {bounds,displayIndex}=resolvePetEdgeDock(pet,areas);
  const area=areas[displayIndex]!;
  const edge=side ?? (bounds.x+bounds.width/2<area.x+area.width/2 ? 'left':'right');
  bounds.x=edge==='left' ? area.x : right(area)-bounds.width;
  if (corner) bounds.y=bottom(area)-bounds.height;
  return {bounds,perched:false,edge,concealed:false};
}

// The stage moves the normally empty speech space below the feet. The hip
// is 38 model units above the floor of the 223-unit orthographic frame.
export const seatInset=(scale:number)=>Math.round(10+126*scale);
export const perchLift=(height:number,scale:number)=>Math.max(0,Math.round(height-51-156*scale));

export function windowLanding(raw:AxGeometry | undefined, pet:Rect, displays:PerchDisplay[],scale=1):Landing {
  const parsed=geometrySchema.safeParse(raw);
  if (!parsed.success) return edgeLanding(pet,displays.map(d=>d.workArea),true);
  // A full-screen flag can survive loss of geometry. Without a known
  // display there is no safe alternative corner to show the pet on.
  if (!('bounds' in parsed.data)) return {...edgeLanding(pet,displays.map(d=>d.workArea),true),concealed:true};
  const {bounds:box,fullScreen}=parsed.data;
  const byArea=[...displays].sort((a,b)=>overlap(box,b.bounds)-overlap(box,a.bounds));
  const primary=byArea[0]!;
  if (!overlap(box,primary.bounds)) return {...edgeLanding(pet,displays.map(d=>d.workArea),true),concealed:fullScreen};
  const covers=({bounds:d}:PerchDisplay)=>box.x<=d.x+1 && box.y<=d.y+1 &&
    right(box)>=right(d)-1 && bottom(box)>=bottom(d)-1;
  if (fullScreen || displays.some(covers)) {
    const other=byArea.find(d=>d!==primary && !overlap(box,d.bounds));
    // Also cover borderless video outside a dedicated macOS fullscreen Space.
    return {...edgeLanding(pet,[(other ?? primary).workArea],true),concealed:!other};
  }
  const half=pet.width/2;
  const y=box.y-seatInset(scale);
  // Prefer the rightmost visible segment, reserving the traffic lights on
  // the left and a margin on the right. Keep the *whole* panel on one display.
  for (const {workArea:area} of byArea.sort((a,b)=>b.workArea.x-a.workArea.x)) {
    if (box.height<100 || y<area.y || y+pet.height>bottom(area) || box.y>=bottom(area)) continue;
    const left=Math.max(area.x+half,box.x+80+52*scale);
    const end=Math.min(right(area)-half,right(box)-72*scale);
    if (end<left) continue;
    return {bounds:{...pet,x:Math.round(end-half),y},edge:null,perched:true,concealed:false};
  }
  return edgeLanding(pet,[primary.workArea],true);
}

export function canPerchOn(app:FrontApplication,blocked:readonly string[]) {
  if (!Number.isSafeInteger(app.pid) || app.pid<=0 || app.pid===process.pid || !app.name.trim() || !app.bundleId?.trim()) return false;
  const protectedApps=[...HARD_BLOCKED_APPS,...blocked,'loginwindow','authorizationhost','screensaverengine','securityagent',
    'CoreAuthUI','UserNotificationCenter','OSDUIHelper','com.apple.systempreferences','com.apple.Passwords'];
  return ![app.name,app.bundleId].some(name=>isAppBlocked(name,protectedApps));
}

interface Sources {
  blocked:()=>readonly string[];
  update:(geometry?:AxGeometry)=>void;
  front?:typeof readFrontApplication;
  reader?:Pick<AxReader,'geometry'|'close'>;
}

// Lightweight foreground changes preempt the 330 ms geometry cadence. The
// previous read may still be in AX when focus moves or the surface disappears.
export class WindowPerch {
  private readonly reader;
  private readonly front;
  private timer?:ReturnType<typeof setInterval>;
  private generation=0;
  private running=false;
  private pid=0;
  private next=0;
  constructor(private readonly sources:Sources) {
    this.reader=sources.reader ?? new AxReader();
    this.front=sources.front ?? readFrontApplication;
  }
  start() {
    if (this.timer) return;
    if (!this.sources.front && process.env.LOBUDDY_DISABLE_ACTIVITY_CAPTURE==='1') {
      this.sources.update();
      return;
    }
    this.timer=setInterval(()=>void this.sample(),110);
    this.timer.unref();
    void this.sample();
  }
  stop() {
    clearInterval(this.timer);
    this.timer=undefined;
    ++this.generation;
    this.running=false;
    this.next=this.pid=0;
    this.reader.close();
  }
  async sample(now=performance.now()) {
    if (this.running) return;
    const generation=this.generation;
    this.running=true;
    try {
      const app=await this.front();
      if (generation!==this.generation) return;
      const allowed=canPerchOn(app,this.sources.blocked());
      const pid=allowed ? app.pid : 0;
      if (pid===this.pid && now<this.next) return;
      this.pid=pid;
      this.next=now+320;
      if (!allowed) { this.sources.update(); return; }
      const geometry=await this.reader.geometry(pid);
      if (generation!==this.generation) return;
      const current=await this.front(pid);
      if (generation!==this.generation) return;
      if (current.pid!==pid || current.bundleId!==app.bundleId || !canPerchOn(current,this.sources.blocked())) {
        this.next=0;
        this.sources.update();
      } else this.sources.update(geometry);
    } catch {
      if (generation===this.generation) this.sources.update();
    } finally { if (generation===this.generation) this.running=false; }
  }
}
