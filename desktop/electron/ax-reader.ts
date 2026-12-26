import { Worker, isMainThread, parentPort } from 'node:worker_threads';
import { readOnlyAxWindow, readOnlyAxGeometry, type AxGeometry, type AxWindow } from './computer-use';

// An unresponsive external app must not stall the main loop, Esc, or voice.
// The read-only worker owns no element IDs used by the action driver.
if (!isMainThread) {
  parentPort?.on('message',(request:unknown) => {
    const geometry=typeof request==='object' && request && 'geometry' in request;
    const pid=geometry ? request.geometry : request;
    if (typeof pid !== 'number' || !Number.isSafeInteger(pid) || pid <= 0) return;
    try { parentPort?.postMessage(geometry ? readOnlyAxGeometry(pid) : readOnlyAxWindow(pid)); }
    catch { parentPort?.postMessage(undefined); }
  });
}

export class AxReader {
  private worker?: Worker;
  private pending?: (result?:AxWindow | AxGeometry) => void;

  read(pid:number) { return this.probe(pid,false); }
  geometry(pid:number) { return this.probe(pid,true); }

  private probe(pid:number,geometry:true):Promise<AxGeometry | undefined>;
  private probe(pid:number,geometry:false):Promise<AxWindow | undefined>;
  private async probe(pid:number,geometry:boolean):Promise<AxWindow | AxGeometry | undefined> {
    // AX resolves our own pid in process, entering AppKit on this worker
    // instead of the macOS main thread. Reject it before allocating a worker.
    if (this.pending || !Number.isSafeInteger(pid) || pid<=0 || pid===process.pid) return;
    if (!this.worker) {
      const worker = this.worker = new Worker(__filename);
      worker.unref();
      worker.on('message',result => { if (this.worker === worker) this.pending?.(result); });
      worker.on('error',() => { if (this.worker === worker) this.close(); });
      worker.on('exit',() => { if (this.worker === worker) this.close(); });
    }
    const worker = this.worker;
    return new Promise(resolve => {
      const timeout = setTimeout(() => this.close(),geometry ? 650 : 1250);
      this.pending = result => {
        clearTimeout(timeout);
        this.pending = undefined;
        resolve(result);
      };
      worker.postMessage(geometry ? {geometry:pid} : pid);
    });
  }

  close():void {
    const worker = this.worker;
    this.worker = undefined;
    this.pending?.();
    void worker?.terminate();
  }
}
