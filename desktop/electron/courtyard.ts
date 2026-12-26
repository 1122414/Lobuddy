// Retired 2D implementation. Kept offline for compatibility tests only.
// No window, IPC or listener instantiates it. The reusable channel lives in courtyard-link.ts.
import { randomInt } from 'node:crypto';
import type { Album, AlbumRequest, Character } from '../../shared/desktop-protocol';
import { CourtyardCommandSchema, GuestFrame, HostFrame, SceneSchema, type CourtyardView,
  type Gesture, type Scene, type Scope, type Seat } from '../../shared/courtyard';
import { invite, join, type Invitation, type Link } from './courtyard-link';
import { actorFor, decide, nextPair, Participation, type Proposal } from './courtyard-life';

type Environment = {
  album:(request:AlbumRequest)=>Promise<Album>;
  character:()=>Promise<Character|null>;
  copy:(code:string)=>void;
  changed:(view:CourtyardView)=>void;
};
type Timer = ReturnType<typeof setTimeout>;
const seats:Seat[] = [0,1,2,3];
const home = ():CourtyardView => ({revision:0,role:'home',seat:0,scope:'device',ends:0,invitationEnds:0,album:null,notice:null,
  scene:{members:[0],paused:[],moment:{kind:'rest'}}});
const unavailable = () => Error('小院暂时无法连接');
const HOUR = 60*60*1000;
const INVITATION = 5*60*1000;

export class Courtyard {
  private state = home();
  private readonly participation = new Participation();
  private readonly visitors = new Map<Seat,Link>();
  private host?:Link;
  private pending?:AbortController;
  private ticket?:Invitation;
  private expiry?:Timer;
  private closing?:Timer;
  private action?:Timer;
  private deadline?:Timer;
  private paused = false;
  private albumVersion = 0;
  private lastJoin = 0;
  private previous?:Seat;
  private rounds = 0;
  constructor(private readonly env:Environment) {}

  private emit() {
    this.state = {...this.state,revision:this.state.revision+1};
    this.env.changed(this.state);
  }
  private async album(request:AlbumRequest) {
    const version = ++this.albumVersion;
    const album = await this.env.album(request).catch(()=>null);
    if (version!==this.albumVersion) return;
    this.state = {...this.state,album};
    this.emit();
  }
  private revoke() {
    clearTimeout(this.expiry);
    this.ticket?.revoke();
    this.ticket = undefined;
    this.state = {...this.state,invitationEnds:0};
  }
  private clearAction() {
    clearTimeout(this.action);
    clearTimeout(this.deadline);
    this.action = this.deadline = undefined;
  }
  stop(notice:CourtyardView['notice']=null) {
    this.pending?.abort();
    this.pending = undefined;
    this.revoke();
    this.clearAction();
    clearTimeout(this.closing);
    this.host?.close();
    this.host = undefined;
    for (const visitor of this.visitors.values()) visitor.close();
    this.visitors.clear();
    this.participation.reset();
    this.paused = false;
    this.previous = undefined;
    this.rounds = 0;
    this.state = {...home(),revision:this.state.revision,album:this.state.album,notice};
    this.emit();
  }
  private start(role:CourtyardView['role'],scope:Scope) {
    this.state = {...this.state,role,scope,ends:Date.now()+HOUR,notice:null};
    this.closing = setTimeout(()=>this.stop('closed'),HOUR);
  }

  async command(raw:unknown):Promise<CourtyardView> {
    const parsed = CourtyardCommandSchema.safeParse(raw);
    if (!parsed.success) throw Error('无效的小院操作');
    const command = parsed.data, {role,scene} = this.state;
    if (command.op==='leave') this.stop();
    else if (command.op==='read' || command.op==='forget') await this.album(command);
    else if (this.pending) throw unavailable();
    else if (command.op==='neighbor' && role==='home') {
      this.start('neighbor','device');
      this.change({members:[0,1],paused:[],moment:{kind:'wave',actor:1}});
    } else if (command.op==='invite' && (role==='home' || role==='host' && this.state.scope===command.scope)
      && !this.ticket && scene.members.length<4) {
      await this.open(command.scope);
    } else if (command.op==='copy' && this.ticket && Date.now()<this.state.invitationEnds) this.env.copy(this.ticket.code);
    else if (command.op==='revoke' && this.ticket) {
      this.revoke();
      if (!this.visitors.size) this.stop();
      else this.emit();
    } else if (command.op==='join' && role==='home') {
      if (Date.now()-this.lastJoin<1000) throw unavailable();
      this.lastJoin = Date.now();
      await this.enter(command.scope,command.code);
    } else if ((command.op==='wave' || command.op==='pause') && role!=='home') {
      if (command.op==='pause') {
        this.paused = command.paused;
        if (this.paused) this.participation.reset();
      }
      if (this.host) this.host.send(command);
      else this.receive(0,command);
    } else throw unavailable();
    return this.state;
  }

  private async open(scope:Scope) {
    const control = this.pending = new AbortController();
    try {
      const ticket = await invite(scope,control.signal,link=>{
        const seat = seats.find(s=>s!==0 && !this.visitors.has(s));
        if (seat===undefined || this.ticket!==ticket || Date.now()>=this.state.invitationEnds) throw unavailable();
        this.revoke();
        this.visitors.set(seat,link);
        this.roster([0,...this.visitors.keys()],this.state.scene.paused,seat);
        return {
          message:value=>{ if (this.visitors.get(seat)===link) this.receive(seat,GuestFrame.parse(value)); },
          closed:()=>{
            if (this.visitors.get(seat)!==link) return;
            this.visitors.delete(seat);
            this.roster([0,...this.visitors.keys()],this.state.scene.paused.filter(s=>s!==seat));
          },
        };
      });
      if (control.signal.aborted) { ticket.revoke();return; }
      this.ticket = ticket;
      if (this.state.role==='home') this.start('host',scope);
      this.state = {...this.state,invitationEnds:Math.min(Date.now()+INVITATION,this.state.ends),notice:null};
      this.expiry = setTimeout(()=>{
        this.revoke();
        if (!this.visitors.size) this.stop('expired');
        else this.emit();
      },this.state.invitationEnds-Date.now());
      this.emit();
    } finally { if (this.pending===control) this.pending = undefined; }
  }

  private async enter(scope:Scope,code:string) {
    const control = this.pending = new AbortController();
    try {
      await join(scope,code,control.signal,link=>{
        this.host = link;
        this.start('guest',scope);
        this.deadline = setTimeout(()=>link.close(),5000);
        return {
          message:value=>{
            if (this.host!==link) return;
            const {scene,seat} = HostFrame.parse(value);
            if (this.state.seat && this.state.seat!==seat) throw unavailable();
            this.state = {...this.state,seat};
            this.change(scene);
          },
          closed:()=>{ if (this.host===link) this.stop('lost'); },
        };
      });
    } finally { if (this.pending===control) this.pending = undefined; }
  }

  private receive(actor:Seat,gesture:Gesture) {
    const scene = this.state.scene, m = scene.moment;
    if (!scene.members.includes(actor)) return;
    if (gesture.op==='pause') {
      if (gesture.paused===scene.paused.includes(actor)) return;
      const paused = gesture.paused ? [...scene.paused,actor] : scene.paused.filter(s=>s!==actor);
      this.roster(scene.members,paused);
    } else if (!scene.paused.includes(actor)) {
      if (gesture.op==='wave' && (m.kind==='rest' || m.kind==='finish')) this.change({...scene,moment:{kind:'wave',actor}});
      if (gesture.op==='offer' && m.kind==='think' && actor===m.lead)
        this.change({...scene,moment:{...m,kind:'offer',piece:gesture.piece}});
      if (gesture.op==='counter' && m.kind==='offer' && actor===m.friend && gesture.piece!==m.piece)
        this.change({...scene,moment:{...m,kind:'counter',piece:gesture.piece}});
      if (gesture.op==='answer' && (m.kind==='offer' || m.kind==='counter') && actor===actorFor(m))
        this.change({...scene,moment:{...m,kind:'answer',countered:m.kind==='counter',detail:gesture.detail}});
    }
  }

  private roster(members:Seat[],paused:Seat[],arrival?:Seat) {
    const m = this.state.scene.moment;
    const active = (id:Seat)=>members.includes(id) && !paused.includes(id);
    const ongoing = 'lead' in m && m.kind!=='finish' && active(m.lead) && active(m.friend);
    this.change({members,paused,moment:ongoing ? m : arrival===undefined ? {kind:'rest'} : {kind:'wave',actor:arrival}});
  }

  private change(input:Scene) {
    const scene = SceneSchema.parse(input), m = scene.moment, prior = this.state.scene.moment;
    // A bystander arriving, pausing or leaving cannot restart someone else's work.
    const continuing = 'lead' in m && m.kind!=='finish' && JSON.stringify(m)===JSON.stringify(prior);
    if (continuing) scene.moment = prior;
    else this.clearAction();
    this.state = {...this.state,scene};
    const {role,seat} = this.state;
    for (const [id,link] of this.visitors) link.send({seat:id,scene});
    if (continuing) { this.emit(); return; }
    const item = this.participation.observe(seat,m,role==='neighbor' ? 'neighbor' : 'visitor');
    if (item && !this.paused) void this.album({op:'keep',item});
    this.emit();

    const later = (ms:number,act:()=>void) => {
      this.action = setTimeout(()=>{ if (this.state.scene.moment===m) act(); },ms);
    };
    const coordinator = role!=='guest';
    if (m.kind==='think' || m.kind==='offer' || m.kind==='counter') {
      const actor = actorFor(m);
      if (coordinator) this.deadline = setTimeout(()=>{
        if (this.state.scene.moment!==m) return;
        this.previous = m.lead;
        this.change({...this.state.scene,moment:{kind:'rest'}});
      },10_000);
      if (role==='neighbor' || (actor===seat && !this.paused))
        later(m.kind==='think' ? 680 : 2000,()=>void this.choose(m,actor));
    } else if (coordinator && scene.members.length-scene.paused.length>=2) {
      if (m.kind==='answer') later(2020,()=>this.change({...this.state.scene,moment:{...m,kind:'make'}}));
      else if (m.kind==='make') later(2600,()=>this.change({...this.state.scene,moment:{...m,kind:'finish'}}));
      else {
        if (m.kind==='finish') this.previous = m.lead;
        // Let everyone join in early. After that a wave can end a longer, quiet break.
        const rest = this.rounds<scene.members.length ? 20_000 : randomInt(90,181)*1000;
        const delay = m.kind==='finish' ? rest : 1800;
        if (this.state.ends-Date.now()>delay+15_000)
          later(delay,()=>this.change({...scene,moment:nextPair(scene,this.previous,this.rounds++)}));
      }
    }
  }

  private async choose(m:Proposal,actor:Seat) {
    const neighbor = this.state.role==='neighbor' && actor===1;
    const [portrait,album] = await Promise.all([
      neighbor ? {interest:'collecting',manner:'craft'} as const : this.env.character().catch(()=>null),
      this.env.album({op:'read'}).catch(()=>null),
    ]);
    if (this.state.scene.moment!==m || (this.paused && !neighbor)) return;
    const origin = this.state.role==='neighbor' ? 'neighbor' : 'visitor';
    const history = album?.learning ? album.items.filter(s=>s.with===origin) : [];
    const gesture = decide(m,portrait,history,randomInt(12));
    if (!neighbor) this.participation.choose(m,gesture);
    if (this.host) this.host.send(gesture);
    else this.receive(actor,gesture);
  }
}
