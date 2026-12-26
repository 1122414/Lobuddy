import { randomInt } from 'node:crypto';
import {
  GuestFrameSchema, HostFrameSchema, MotionSchema, VisitCommandSchema, VisitViewSchema,
  type VisitEntry, type VisitEvent, type VisitGesture, type VisitMember, type VisitMode, type VisitMotion, type VisitView,
} from '../../shared/desktop-visit';
import { invite, join, type Accept, type Invitation, type Link } from './courtyard-link';
import { relayInvite, relayJoin, relayOrigin, type Dial } from './visit-relay';

type Environment={
  relay?:string;
  dial?:Dial;
  copy:(code:string)=>void;
  observe:()=>VisitMotion;
  changed:(view:VisitView)=>void;
  gesture:(event:VisitEvent)=>void;
  remember:(nickname:string)=>Promise<void>;
};
type Cooldown={nextAction:number;nextNote:number};
type Peer=Cooldown & {link:Link;last:number;member?:VisitMember};
type Notice=VisitView['notice'];
const idle:VisitMotion={activity:'idle',typingTier:0,keyPulse:false};
const away:VisitMotion={...idle,activity:'away'};
const unavailable=()=>Error('无法连接，请检查连接方式并使用新的邀请码');
const equal=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);

function allowGesture(peer:Cooldown,gesture:VisitGesture) {
  const now=performance.now();
  if (now<peer.nextAction || gesture.kind==='short_note' && now<peer.nextNote) return false;
  peer.nextAction=now+900;
  if (gesture.kind==='short_note') peer.nextNote=now+6000;
  return true;
}

function home(config?:string):VisitView {
  return {role:'home',mode:'device',revision:0,seatId:0,ends:0,invitationEnds:0,room:'',notice:null,
    relayReady:!!relayOrigin(config),stealth:false,muted:false,members:[],connected:false,canInvite:false};
}

// One local coordinator, up to three independently authenticated visitors.
// All credentials, links, timing and routing stay in the native owner.
export class DesktopVisit {
  private state:VisitView;
  private self?:VisitMember;
  private readonly peers=new Map<number,Peer>();
  private host?:Peer;
  private ticket?:Invitation;
  private pending?:AbortController;
  private timer?:ReturnType<typeof setInterval>;
  private lastDial=-Infinity;
  private local={nextAction:0,nextNote:0};
  private heartbeat=0;
  private dirty=false;
  private remember=false;
  private readonly recorded=new Set<string>();
  constructor(private readonly env:Environment) {this.state=home(env.relay);}
  get view() {return this.state;}
  private emit(patch:Partial<VisitView>={}) {
    this.state=VisitViewSchema.parse({...this.state,...patch,revision:this.state.revision+1});
    this.env.changed(this.view);
  }
  private record(member:VisitMember) {
    if (!this.remember || this.state.stealth || this.recorded.size>=3 || this.recorded.has(member.nickname)) return;
    this.recorded.add(member.nickname);
    void this.env.remember(member.nickname).catch(()=>{});
  }
  private start(role:'host'|'guest',entry:VisitEntry) {
    this.self={seatId:0,nickname:entry.nickname,preset:entry.preset,...idle};
    this.remember=entry.remember;
    this.heartbeat=Date.now()+10_000;
    this.timer=setInterval(()=>this.tick(),250);
    this.timer.unref();
    this.emit({role,mode:entry.mode,ends:Date.now()+entry.minutes*60_000,notice:null});
  }
  private revoke() {
    this.ticket?.revoke();
    this.ticket=undefined;
    this.state={...this.state,invitationEnds:0,room:''};
  }
  stop(notice:Notice=null) {
    if (!this.timer && !this.pending && this.state.role==='home') return;
    clearInterval(this.timer);
    this.timer=undefined;
    this.pending?.abort();
    this.pending=undefined;
    this.revoke();
    this.host?.link.close();
    this.host=undefined;
    for (const peer of this.peers.values()) peer.link.close();
    this.peers.clear();
    this.self=undefined;
    this.local={nextAction:0,nextNote:0};
    this.recorded.clear();
    this.dirty=this.remember=false;
    this.emit({...home(this.env.relay),notice});
  }

  async command(input:unknown):Promise<VisitView> {
    const result=VisitCommandSchema.safeParse(input);
    if (!result.success) throw Error('请检查邀请码、昵称或气泡内容，请勿填写敏感信息');
    const cmd=result.data;
    if (cmd.op==='read') return this.view;
    if (cmd.op==='leave') this.stop();
    else if (this.pending && cmd.op!=='stealth' && cmd.op!=='mute') throw unavailable();
    else if (cmd.op==='host' || cmd.op==='join' || cmd.op==='invite') {
      const again=cmd.op==='invite';
      if (again ? !this.state.canInvite || this.state.stealth : this.state.role!=='home') throw unavailable();
      const mode=again ? this.state.mode : cmd.mode;
      if (mode==='relay' && !this.state.relayReady) throw Error('请先配置中继地址');
      const now=performance.now();
      if (now-this.lastDial<1000) throw Error('请稍后再连接');
      this.lastDial=now;
      const control=this.pending=new AbortController();
      try {
        if (cmd.op==='join') await this.enter(cmd,control.signal);
        else await this.open(mode,again?undefined:cmd,control.signal);
      } catch {
        if (this.pending===control && !again) this.stop('lost');
        throw unavailable();
      } finally {if (this.pending===control) this.pending=undefined;}
    } else if (cmd.op==='copy' && this.ticket && Date.now()<this.state.invitationEnds) {
      this.env.copy(this.ticket.code);
    } else if (cmd.op==='revoke' && this.ticket) {
      this.revoke();
      if (!this.peers.size) this.stop();
      else this.publish();
    } else if (this.self && cmd.op==='stealth') {
      if (cmd.enabled && this.state.role==='host') {
        this.pending?.abort();
        this.revoke();
      }
      this.emit({stealth:cmd.enabled,members:[]});
      this.sample(true);
    } else if (this.self && cmd.op==='mute') this.emit({muted:cmd.enabled});
    else if (this.self && cmd.op==='send' && !this.state.stealth && !this.state.muted &&
        this.state.members.some(m=>m.seatId===cmd.to)) {
      if (!allowGesture(this.local,cmd.gesture)) throw Error('让上一份心意先送到吧');
      if (this.host) this.host.link.send(cmd);
      else {
        const peer=this.peers.get(cmd.to);
        if (!peer?.member || peer.member.activity==='away') throw unavailable();
        peer.link.send({op:'event',from:0,to:cmd.to,gesture:cmd.gesture});
      }
      this.env.gesture({op:'event',from:this.self.seatId,to:cmd.to,gesture:cmd.gesture});
    } else throw unavailable();
    return this.view;
  }

  private async open(mode:VisitMode,entry:VisitEntry|undefined,signal:AbortSignal) {
    const accept:Accept=link=>{
      if (signal.aborted || this.ticket!==ticket || Date.now()>=this.state.invitationEnds || this.peers.size>=3) throw unavailable();
      this.revoke();
      let id=randomInt(1,0x80000000);
      while (this.peers.has(id)) id=randomInt(1,0x80000000);
      const peer:Peer={link,last:Date.now(),nextAction:0,nextNote:0};
      this.peers.set(id,peer);
      this.emit({canInvite:false});
      return {
        message:value=>{
          if (this.peers.get(id)!==peer) return;
          const frame=GuestFrameSchema.parse(value);
          peer.last=Date.now();
          if (frame.op==='hello' && !peer.member) {
            peer.member={seatId:id,nickname:frame.nickname,preset:frame.preset,...idle};
            this.record(peer.member);
            this.publish();
          } else if (!peer.member || frame.op==='hello') throw unavailable();
          else if (frame.op==='motion') {
            const {activity,keyPulse,typingTier}=frame;
            peer.member={...peer.member,activity,keyPulse,typingTier};
            this.dirty=true;
          } else if (frame.op==='send') {
            const {to,gesture}=frame;
            if (to===id) throw unavailable();
            if (peer.member.activity==='away' || !allowGesture(peer,gesture)) return;
            const event:VisitEvent={op:'event',from:id,to,gesture};
            if (to===0) {
              if (!this.state.stealth && !this.state.muted) this.env.gesture(event);
            } else {
              const receiver=this.peers.get(to);
              if (receiver?.member && receiver.member.activity!=='away') receiver.link.send(event);
            }
          }
        },
        closed:()=>{
          if (this.peers.get(id)!==peer) return;
          this.peers.delete(id);
          if (!this.peers.size && !this.ticket && !this.pending) this.stop('lost');
          else this.publish();
        },
      };
    };
    const lost=()=>{
      if (this.ticket!==ticket) return;
      this.revoke();
      if (!this.peers.size) this.stop('lost');
      else this.publish();
    };
    const ticket:Invitation=mode==='relay' ? await relayInvite(this.env.relay!,signal,accept,lost,this.env.dial)
      : await invite(mode,signal,accept,'visit');
    if (signal.aborted) {ticket.revoke();throw unavailable();}
    if (entry) this.start('host',entry);
    this.ticket=ticket;
    this.emit({invitationEnds:Math.min(Date.now()+300_000,this.state.ends),canInvite:false,
      room:mode==='relay'?ticket.code.slice(5,11):''});
  }

  private async enter(entry:Extract<VisitEntry,{op:'join'}>,signal:AbortSignal) {
    return new Promise<void>((resolve,reject)=>{
      // A busy guest must not consume another seat's note allowance.
      const senders=new Map<number,Cooldown>();
      const accept:Accept=link=>{
        if (signal.aborted) throw unavailable();
        this.start('guest',entry);
        const peer=this.host={link,last:Date.now(),nextAction:0,nextNote:0};
        link.send({op:'hello',nickname:entry.nickname,preset:entry.preset});
        return {
          message:value=>{
            if (this.host!==peer || !this.self) return;
            const frame=HostFrameSchema.parse(value);
            peer.last=Date.now();
            if (frame.op==='roster') {
              if (this.self.seatId!==0 && this.self.seatId!==frame.seatId) throw unavailable();
              this.self.seatId=frame.seatId;
              const members=this.state.stealth?[]:frame.members;
              for (const id of senders.keys()) if (!members.some(m=>m.seatId===id)) senders.delete(id);
              for (const member of members) {
                if (!senders.has(member.seatId)) senders.set(member.seatId,{nextAction:0,nextNote:0});
                const prior=this.state.members.find(m=>m.seatId===member.seatId);
                if (prior && (prior.nickname!==member.nickname || prior.preset!==member.preset)) throw unavailable();
                this.record(member);
              }
              this.emit({connected:true,seatId:frame.seatId,members});
              resolve();
            } else if (frame.op==='event') {
              if (!this.state.connected || frame.to!==this.self.seatId) throw unavailable();
              const sender=senders.get(frame.from);
              if (!sender || this.state.stealth || this.state.muted) return;
              if (allowGesture(sender,frame.gesture)) this.env.gesture(frame);
            } else if (!this.state.connected) throw unavailable();
          },
          closed:()=>{
            if (this.host===peer) this.stop('lost');
            reject(unavailable());
          },
        };
      };
      const dialing=entry.mode==='relay' ? relayJoin(this.env.relay!,entry.code,signal,accept,this.env.dial)
        : join(entry.mode,entry.code,signal,accept,'visit');
      void dialing.catch(reject);
    });
  }

  // Publish at most one combined roster per sample. No raw counts or exact
  // key timing. The coordinator only forwards commands to the addressed seat.
  private publish() {
    if (!this.self || this.state.role!=='host') return;
    this.dirty=false;
    const all=[this.self];
    for (const peer of this.peers.values()) if (peer.member) all.push(peer.member);
    const visible=all.filter(m=>m.activity!=='away');
    const members=this.state.stealth ? [] : visible.filter(m=>m.seatId!==0);
    const canInvite=!this.state.stealth && !this.ticket && this.peers.size<3 && all.length===this.peers.size+1;
    if (!equal(this.state.members,members) || this.state.canInvite!==canInvite || this.state.connected!==(all.length>1))
      this.emit({members,canInvite,connected:all.length>1});
    for (const [seatId,peer] of this.peers) {
      if (!peer.member) continue;
      peer.link.send({op:'roster',seatId,members:peer.member.activity==='away'?[]:visible.filter(m=>m.seatId!==seatId)});
    }
  }

  private sample(force=false) {
    if (!this.self || this.host && !this.state.connected) return;
    const waiting=!this.host && !this.peers.size;
    const motion=this.state.stealth ? away : waiting ? idle : MotionSchema.parse(this.env.observe());
    const next={...this.self,...motion};
    if (force || !equal(next,this.self)) {
      this.self=next;
      if (this.host) this.host.link.send({op:'motion',...motion});
      else this.dirty=true;
    }
    if (this.dirty) this.publish();
  }

  private tick() {
    const now=Date.now();
    try {
      if (now>=this.state.ends) {this.stop('timeout');return;}
      if (this.ticket && now>=this.state.invitationEnds) {
        this.revoke();
        if (!this.peers.size) {this.stop('expired');return;}
        this.publish();
      }
      const heartbeat=now>=this.heartbeat;
      if (heartbeat) this.heartbeat=now+10_000;
      for (const peer of this.host?[this.host]:this.peers.values()) {
        const admitted=peer===this.host?this.state.connected:!!peer.member;
        if (now-peer.last>=(admitted?30_000:5000)) peer.link.close();
        else if (heartbeat && admitted) peer.link.send({op:'alive'});
      }
      this.sample();
    } catch {this.stop('lost');}
  }
}
