import { randomBytes, randomInt } from 'node:crypto';
import type { LookupFunction } from 'node:net';
import WebSocket, { createWebSocketStream } from 'ws';
import { channel, type Accept, type Invitation } from './courtyard-link';

const unavailable=()=>Error('中继暂时无法连接');
export function relayOrigin(value?:string) {
  // Only local configuration selects a server. Never use an invitation,
  // redirect, credential, query parameter or arbitrary port as a destination.
  if (!value || value.length>260 || !/^wss:\/\/(?:[a-z0-9][a-z0-9-]{0,62}\.)+[a-z]{2,63}(?::443)?\/?$/i.test(value)) return;
  try {
    const url=new URL(value);
    if (url.hostname.endsWith('.localhost') || url.hostname.endsWith('.local')) return;
    return url.origin;
  } catch { return; }
}

type Resolve=(host:string)=>Promise<{address:string;family:number}[]>;
export async function relayTarget(config:string,resolve?:Resolve) {
  const origin=relayOrigin(config);
  if (!origin) throw unavailable();
  const {publicAddress}=await import('@lobuddy/service');
  const {address,family,host}=await publicAddress(origin.replace(/^wss:/,'https:'),resolve);
  // Keep the original hostname for Host, SNI and certificate verification.
  // The transport must use the checked IP even if DNS changes immediately.
  const lookup:LookupFunction=(requested,options,done)=>{
    if (requested!==host) return done(unavailable(),'',0);
    if (options.all) done(null,[{address,family}]);
    else done(null,address,family);
  };
  return {origin,family,lookup};
}

export type Dial=(config:string,room:string,role:'host'|'guest',signal:AbortSignal)=>Promise<WebSocket>;
export const dialRelay:Dial=async(config,room,role,signal)=>{
  const budget=AbortSignal.any([signal,AbortSignal.timeout(8000)]);
  budget.throwIfAborted();
  const cancelled=new Promise<never>((_,reject)=>budget.addEventListener('abort',()=>reject(unavailable()),{once:true}));
  const {origin,family,lookup}=await Promise.race([relayTarget(config),cancelled]);
  budget.throwIfAborted();
  return new Promise((resolve,reject)=>{
    const socket=new WebSocket(origin+'/visit/'+room+'/'+role,{
      family,lookup,agent:false,followRedirects:false,perMessageDeflate:false,
      handshakeTimeout:5000,maxPayload:770,maxFragments:8,maxBufferedChunks:16,rejectUnauthorized:true,
    });
    const fail=()=>{socket.terminate();reject(unavailable());};
    budget.addEventListener('abort',fail,{once:true});
    socket.on('error',fail);
    socket.once('close',()=>{budget.removeEventListener('abort',fail);reject(unavailable());});
    socket.once('open',()=>{
      budget.removeEventListener('abort',fail);
      if (budget.aborted) fail();
      else resolve(socket);
    });
  });
};

function binary(socket:WebSocket) {
  const stream=createWebSocketStream(socket,{highWaterMark:3072});
  socket.prependListener('message',(data,isBinary)=>{
    if (!isBinary || !Buffer.isBuffer(data) || data.length>770 || data.length<19) stream.destroy();
  });
  return stream;
}

export async function relayInvite(config:string,signal:AbortSignal,accept:Accept,
    unavailableRoom:()=>void,dial:Dial=dialRelay):Promise<Invitation> {
  const room=String(randomInt(100000,1000000));
  const socket=await dial(config,room,'host',signal);
  if (signal.aborted) {socket.terminate();throw unavailable();}
  const secret=randomBytes(32);
  const code='LBV1.'+room+'.'+secret.toString('base64url');
  let pending=true;
  const release=()=>{
    pending=false;
    signal.removeEventListener('abort',revoke);
    secret.fill(0);
  };
  const revoke=()=>{
    if (!pending) return;
    release();
    socket.terminate();
  };
  socket.once('close',()=>{if (pending) {release();unavailableRoom();}});
  signal.addEventListener('abort',revoke,{once:true});
  channel(binary(socket),secret,false,link=>{
    if (!pending || signal.aborted) throw unavailable();
    release();
    return accept(link);
  },'relay');
  return {code,revoke};
}

export async function relayJoin(config:string,code:string,signal:AbortSignal,accept:Accept,dial:Dial=dialRelay) {
  if (!/^LBV1\.\d{6}\.[A-Za-z0-9_-]{43}$/.test(code)) throw unavailable();
  const [,room,key]=code.split('.');
  const secret=Buffer.from(key,'base64url');
  if (secret.length!==32 || secret.toString('base64url')!==key) throw unavailable();
  const socket=await dial(config,room,'guest',signal);
  if (signal.aborted) {socket.terminate();throw unavailable();}
  return new Promise<void>((resolve,reject)=>{
    const cancel=()=>socket.terminate();
    signal.addEventListener('abort',cancel,{once:true});
    socket.once('close',()=>{
      secret.fill(0);
      signal.removeEventListener('abort',cancel);
      reject(unavailable());
    });
    channel(binary(socket),secret,true,link=>{
      if (signal.aborted) throw unavailable();
      const receiver=accept(link);
      secret.fill(0);
      resolve();
      return receiver;
    },'relay');
  });
}
