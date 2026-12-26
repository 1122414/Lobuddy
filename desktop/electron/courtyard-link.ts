import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { createServer, isIPv4, Socket } from 'node:net';
import type { Duplex } from 'node:stream';
import { networkInterfaces } from 'node:os';
import { TicketSchema, type Scope } from '../../shared/courtyard';

const LOOPBACK = '127.0.0.1';
const FIRST_PORT = 49152;
const LIMIT = 768;
const labels={
  courtyard:Buffer.from('Lobuddy/courtyard/1'),
  visit:Buffer.from('Lobuddy/desktop-visit/1'),
  relay:Buffer.from('Lobuddy/desktop-visit/relay/1'),
};
const AUTH_SIZE = 64;
const invalid = () => Error('小院暂时无法连接');
type Site = {address:string;mask:string};
function privateIP(ip:string) {
  return isIPv4(ip) && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip);
}
export function localSites(scope:Scope,interfaces?:ReturnType<typeof networkInterfaces>):Site[] {
  if (scope === 'device') return [{address:LOOPBACK,mask:'255.255.255.255'}];
  return Object.entries(interfaces ?? networkInterfaces()).flatMap(([name,all]) =>
    /^en\d+$/.test(name) ? (all ?? []).filter(i=>i.family==='IPv4' && !i.internal && privateIP(i.address) &&
      isIPv4(i.netmask) && i.netmask.startsWith('255.')).map(i=>({address:i.address,mask:i.netmask})) : []);
}
const numberOf = (ip:string) => ip.split('.').reduce((value,n)=>value*256+Number(n),0);
export function isNeighbor(site:Site,peer:string):boolean {
  if (site.address===LOOPBACK) return peer===LOOPBACK;
  if (!privateIP(peer) || peer===site.address) return false;
  const mask = numberOf(site.mask), host = numberOf(peer);
  return (host & mask)===(numberOf(site.address) & mask) && (host & ~mask)!==0 && (host & ~mask)!==~mask;
}

export type Link = {send:(message:unknown)=>void;close:()=>void};
export type Receiver = {message:(value:unknown)=>void;closed:()=>void};
export type Accept = (link:Link)=>Receiver;
export type Invitation = {code:string;revoke:()=>void};

// The code is a one-use random capability. Both sides prove possession before
// exchanging scenes. Fresh nonces bind directional keys to this one connection.
function proof(secret:Buffer,label:Buffer,...parts:Buffer[]) {
  const mac = createHmac('sha256',secret).update(label);
  for (const part of parts) mac.update(part);
  return mac.digest();
}
function direction(secret:Buffer,label:Buffer,salt:Buffer,role:'host'|'guest') {
  const key = Buffer.from(hkdfSync('sha256',secret,salt,Buffer.concat([label,Buffer.from(role)]),32));
  let counter = 0;
  return () => {
    if (++counter>65536) throw invalid();
    const iv = Buffer.alloc(12);
    iv.writeUInt32BE(counter,8);
    return {key,iv};
  };
}

// A relay uses the identical authenticated records over a bounded binary
// WebSocket duplex. The dialing guest sends the first proof in that mode.
export function channel(socket:Duplex,secret:Buffer,hosting:boolean,accept:Accept,protocol:keyof typeof labels) {
  const label=labels[protocol];
  const nonce = randomBytes(32);
  let incoming:ReturnType<typeof direction>,outgoing:ReturnType<typeof direction>;
  let receiver:Receiver|undefined;
  const close = () => socket.destroy();
  const send = (value:unknown) => {
    if (socket.destroyed) return;
    try {
      const {key,iv} = outgoing();
      const cipher = createCipheriv('aes-256-gcm',key,iv,{authTagLength:16});
      const body = Buffer.concat([cipher.update(JSON.stringify(value),'utf8'),cipher.final(),cipher.getAuthTag()]);
      if (body.length>LIMIT || socket.writableLength>4*LIMIT) throw invalid();
      const header = Buffer.alloc(2);
      header.writeUInt16BE(body.length);
      socket.write(Buffer.concat([header,body]));
    } catch { close(); }
  };
  const authenticate = (frame:Buffer) => {
    const other = frame.subarray(0,32), tag = frame.subarray(32);
    const salt = hosting ? Buffer.concat([nonce,other]) : Buffer.concat([other,nonce]);
    if (!timingSafeEqual(tag,proof(secret,label,hosting ? salt : other))) throw invalid();
    if (!hosting) socket.write(Buffer.concat([nonce,proof(secret,label,salt)]));
    incoming = direction(secret,label,salt,hosting ? 'guest' : 'host');
    outgoing = direction(secret,label,salt,hosting ? 'host' : 'guest');
    receiver = accept({close,send});
  };
  let pending = Buffer.alloc(0), since = Date.now(), count = 0;
  // A WebSocket Duplex reports remote closure as readable EOF first and
  // can otherwise keep the writable half and its seat alive indefinitely.
  socket.on('error',close).once('end',close).once('close',()=>receiver?.closed());
  if (socket instanceof Socket) {
    socket.setNoDelay(true);
    socket.setKeepAlive(true,15_000);
  }
  // A waiting relay host has a separate short-lived invitation timer.
  let deadline = protocol==='relay' && !hosting ? undefined : setTimeout(close,5000);
  socket.once('close',()=>clearTimeout(deadline));
  socket.on('data',chunk=>{
    if (socket.destroyed) return;
    try {
      if (!receiver && !deadline) deadline=setTimeout(close,5000);
      if (chunk.length+pending.length>8*LIMIT) throw invalid();
      pending = Buffer.concat([pending,chunk]);
      if (!receiver) {
        if (pending.length<AUTH_SIZE) return;
        authenticate(pending.subarray(0,AUTH_SIZE));
        clearTimeout(deadline);
        pending = pending.subarray(AUTH_SIZE);
      }
      while (pending.length>=2 && !socket.destroyed) {
        const length = pending.readUInt16BE();
        if (length<17 || length>LIMIT) throw invalid();
        if (pending.length<length+2) return;
        if (Date.now()-since>=1000) { since = Date.now(); count = 0; }
        if (++count>12) throw invalid();
        const {key,iv} = incoming();
        const decipher = createDecipheriv('aes-256-gcm',key,iv,{authTagLength:16});
        const body = pending.subarray(2,2+length);
        decipher.setAuthTag(body.subarray(-16));
        const bytes = Buffer.concat([decipher.update(body.subarray(0,-16)),decipher.final()]);
        pending = pending.subarray(2+length);
        receiver!.message(JSON.parse(bytes.toString('utf8')));
      }
    } catch { close(); }
  });
  if (hosting) socket.write(Buffer.concat([nonce,proof(secret,label,nonce)]));
}

// Bind a single selected address only while an invitation is outstanding.
// No discovery, DNS, outbound retry or wildcard listeners.
export async function invite(scope:Scope,signal:AbortSignal,accept:Accept,protocol:'courtyard'|'visit'='courtyard'):Promise<Invitation> {
  const site = localSites(scope)[0];
  if (!site) throw invalid();
  const secret = randomBytes(32), pending = new Set<Socket>();
  let available = true;
  const server = createServer(socket=>{
    if (!available || !isNeighbor(site,socket.remoteAddress ?? '')) { socket.destroy(); return; }
    pending.add(socket);
    socket.once('close',()=>pending.delete(socket));
    channel(socket,secret,true,link=>{
      if (!available || signal.aborted) throw invalid();
      pending.delete(socket);
      revoke();
      return accept(link);
    },protocol);
  });
  server.maxConnections = 6;
  const revoke = () => {
    available = false;
    signal.removeEventListener('abort',revoke);
    for (const socket of pending) socket.destroy();
    if (server.listening) server.close();
    secret.fill(0);
  };
  for (let attempt=0;attempt<4;attempt++) {
    const port = randomInt(FIRST_PORT,65536);
    if (signal.aborted) throw invalid();
    try {
      await new Promise<void>((resolve,reject)=>{
        const fail = (err:Error) => { server.off('listening',ready);reject(err); };
        const ready = () => { server.off('error',fail);resolve(); };
        server.once('error',fail).once('listening',ready).listen({host:site.address,port,exclusive:true});
      });
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code==='EADDRINUSE') continue;
      throw invalid();
    }
    server.on('error',revoke);
    if (signal.aborted) { revoke();throw invalid(); }
    signal.addEventListener('abort',revoke,{once:true});
    const endpoint = Buffer.alloc(6);
    endpoint.set(site.address.split('.').map(Number));
    endpoint.writeUInt16BE(port,4);
    return {code:(protocol==='visit'?'LBV1.':'LBY1.')+Buffer.concat([endpoint,secret]).toString('base64url'),revoke};
  }
  throw invalid();
}

export async function join(scope:Scope,code:string,signal:AbortSignal,accept:Accept,protocol:'courtyard'|'visit'='courtyard') {
  const valid=protocol==='visit' ? /^LBV1\.[A-Za-z0-9_-]{51}$/.test(code) : TicketSchema.safeParse(code).success;
  if (signal.aborted || !valid) throw invalid();
  const payload = Buffer.from(code.slice(5),'base64url');
  if (payload.length!==38 || payload.toString('base64url')!==code.slice(5)) throw invalid();
  const host = payload.subarray(0,4).join('.'), port = payload.readUInt16BE(4);
  const site = localSites(scope).find(s=>isNeighbor(s,host));
  if (!site || port<FIRST_PORT) throw invalid();
  return new Promise<void>((resolve,reject)=>{
    const socket = new Socket();
    const cancel = () => socket.destroy();
    signal.addEventListener('abort',cancel,{once:true});
    socket.once('close',()=>{
      signal.removeEventListener('abort',cancel);
      reject(invalid());
    });
    channel(socket,payload.subarray(6),false,link=>{
      if (signal.aborted) throw invalid();
      const receiver = accept(link);
      resolve();
      return receiver;
    },protocol);
    socket.connect({host,port,family:4,localAddress:site.address});
  });
}
