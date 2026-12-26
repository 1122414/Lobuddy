// No participant records. Each live socket has only a deadline and a byte/frame budget.
export function route(url) {
  const {pathname,search}=new URL(url);
  const match=!search && /^\/visit\/(\d{6})\/(host|guest)$/.exec(pathname);
  return match ? {room:match[1],role:match[2]} : null;
}

export function admit(role,sockets,now) {
  if (role==='host') return sockets.length===0;
  return role==='guest' && sockets.length===1 && sockets[0].readyState===1 &&
    sockets[0].deserializeAttachment().waitingUntil>now;
}

export function initial(now) {
  return {waitingUntil:now+300_000,ends:now+7200_000,start:now,count:0};
}

export function paired(host) {
  host.serializeAttachment({...host.deserializeAttachment(),waitingUntil:0});
}

export function forward(socket,message,peers,now) {
  const state=socket.deserializeAttachment();
  if (now-state.start>=1000) {state.start=now;state.count=0;}
  const other=peers.find(p=>p!==socket && p.readyState===1);
  if (peers.length!==2 || !other || !(message instanceof ArrayBuffer) ||
      message.byteLength<19 || message.byteLength>770 || now>=state.ends || ++state.count>12) {
    socket.close(1008,'Unavailable');
    return;
  }
  socket.serializeAttachment(state);
  try {other.send(message);} catch {socket.close(1011,'Unavailable');}
}
