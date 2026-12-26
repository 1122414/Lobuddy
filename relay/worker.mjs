import { DurableObject } from 'cloudflare:workers';
import { admit, forward, initial, paired, route } from './room.mjs';

export default {
  fetch(request,env) {
    const target=route(request.url);
    if (!target || request.method!=='GET' || request.headers.get('Upgrade')?.toLowerCase()!=='websocket' ||
        request.headers.has('Origin')) return new Response(null,{status:404});
    return env.ROOMS.getByName(target.room).fetch(request);
  },
};

export class VisitRoom extends DurableObject {
  fetch(request) {
    const target=route(request.url);
    const peers=this.ctx.getWebSockets();
    if (!target || !admit(target.role,peers,Date.now())) return new Response(null,{status:409});
    const [client,server]=Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment(initial(Date.now()));
    if (target.role==='guest') paired(peers[0]);
    return new Response(null,{status:101,webSocket:client});
  }
  webSocketMessage(socket,message) {
    forward(socket,message,this.ctx.getWebSockets(),Date.now());
  }
  webSocketClose() {
    for (const peer of this.ctx.getWebSockets()) if (peer.readyState===1) peer.close(1000,'Closed');
  }
  webSocketError() {this.webSocketClose();}
}
