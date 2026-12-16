import { closeSync, constants, fstatSync, lstatSync, openSync, readSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { createServer, type Socket } from 'node:net';
import { timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { DeskPair, type DeskOptions } from './desk-pair.js';
import { Identity } from './desk-budget.js';

const Permit = z.strictObject({ key: Identity, mode: z.enum(['direct','social']) });
function permission(dir: string) {
  try {
    const parent = lstatSync(dir);
    if (!parent.isDirectory() || parent.mode & 0o077 || parent.uid !== process.getuid!()) return;
    const fd = openSync(join(dir,'permit'),constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      const s = fstatSync(fd);
      if (!s.isFile() || (s.mode & 0o077) || s.nlink !== 1 || s.uid !== process.getuid!() || s.size > 512) return;
      const buf = Buffer.alloc(513);
      if (readSync(fd,buf,0,513,0) !== s.size) return;
      return Permit.parse(JSON.parse(buf.toString('utf8',0,s.size)));
    } finally { closeSync(fd); }
  } catch { return; }
}

// opt-in, one authenticated local request per socket. Never expose an RPC for arbitrary prompts or tools.
export async function openDeskLink(data: string, options: DeskOptions) {
  const dir = join(data,'desk-link'), path = join(dir,'peer.sock');
  const permit = permission(dir);
  if (!permit || Buffer.byteLength(path) > 103) return;
  try {
    const stale = lstatSync(path);
    if (!stale.isSocket() || stale.uid !== process.getuid!()) return;
    unlinkSync(path); // The service already owns the exclusive store lease.
  } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') return; }
  const sockets = new Set<Socket>(), work = new Set<Promise<void>>();
  const lifetime = new AbortController();
  const pair = new DeskPair({ ...options, state: () => {
    const current = permission(dir), status = options.state();
    const allowed = !lifetime.signal.aborted && current?.key === permit.key;
    return { ...status, connected: allowed && status.connected,
      social: allowed && current?.mode === 'social' && status.social };
  } });
  const server = createServer(socket => {
    if (sockets.size >= 6 || lifetime.signal.aborted) { socket.destroy(); return; }
    sockets.add(socket);
    const cancellation = new AbortController();
    socket.once('close',() => { cancellation.abort(); sockets.delete(socket); });
    socket.on('error',() => socket.destroy());
    socket.setTimeout(2500,() => socket.destroy());
    let frame = '', received = false;
    socket.setEncoding('utf8');
    socket.on('data',(chunk: string) => {
      if (received) { socket.destroy(); return; }
      frame += chunk;
      if (Buffer.byteLength(frame) > 12288) { socket.destroy(); return; }
      if (!frame.includes('\n')) return;
      received = true;
      socket.setTimeout(100_000);
      const task = (async () => {
        try {
          const envelope = z.strictObject({ key: Identity, request: z.unknown() }).parse(JSON.parse(frame));
          if (!timingSafeEqual(Buffer.from(envelope.key),Buffer.from(permit.key)) ||
              permission(dir)?.key !== permit.key) throw Error('Denied');
          const value = await pair.handle(envelope.request,AbortSignal.any([cancellation.signal,lifetime.signal]));
          socket.end(JSON.stringify(permission(dir)?.key === permit.key ? value : null) + '\n');
        } catch { socket.end('null\n'); }
      })();
      work.add(task);
      void task.finally(() => work.delete(task));
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error',reject);
    server.listen(path,() => { server.off('error',reject); resolve(); });
  });
  server.on('error',() => { lifetime.abort(); for (const socket of sockets) socket.destroy(); });
  return {
    context: (input: string) => pair.context(input),
    async close() {
      lifetime.abort();
      for (const socket of sockets) socket.destroy();
      await Promise.allSettled([...work, new Promise<void>(resolve => server.close(() => resolve()))]);
    },
  };
}
