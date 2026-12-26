// Exercise the reference Worker's routing, pairing and forwarding with
// real local WebSocket streams. Production cannot select a loopback Relay.
const {WebSocket,WebSocketServer}=require('ws');
const {once}=require('node:events');

async function mockRelay() {
  const {route,initial,admit,paired,forward}=await import('../../relay/room.mjs');
  const rooms=new Map(),frames=[];
  const server=new WebSocketServer({host:'127.0.0.1',port:0,maxPayload:770,perMessageDeflate:false});
  await once(server,'listening');
  server.on('connection',(socket,request)=>{
    const target=route('http://localhost'+request.url);
    if (!target) return socket.terminate();
    const {room,role}=target;
    const peers=rooms.get(room) ?? [];
    if (!admit(role,peers,Date.now())) return socket.terminate();
    let state=initial(Date.now());
    socket.serializeAttachment=value=>{state=structuredClone(value);};
    socket.deserializeAttachment=()=>structuredClone(state);
    if (role==='guest') paired(peers[0]);
    peers.push(socket);
    rooms.set(room,peers);
    socket.on('error',()=>socket.terminate());
    socket.on('message',(data,binary)=>{
      if (frames.length<512) frames.push(Buffer.from(data));
      forward(socket,binary?Uint8Array.from(data).buffer:String(data),peers,Date.now());
    });
    socket.on('close',()=>{
      if (rooms.get(room)!==peers) return;
      rooms.delete(room);
      for (const peer of peers) if (peer!==socket) peer.terminate();
    });
  });
  const port=server.address().port;
  return {port,rooms,frames,dial:loopbackDial(port),
    disconnect(){for (const socket of server.clients) socket.terminate();},
    close(){this.disconnect();return new Promise(resolve=>server.close(resolve));},
  };
}
function loopbackDial(port) {
  return async(_,room,role,signal)=>{
    const socket=new WebSocket('ws://127.0.0.1:'+port+'/visit/'+room+'/'+role,{maxPayload:770,perMessageDeflate:false});
    socket.on('error',()=>socket.terminate());
    signal.addEventListener('abort',()=>socket.terminate(),{once:true});
    await once(socket,'open',{signal});
    return socket;
  };
}
module.exports={mockRelay,loopbackDial};
