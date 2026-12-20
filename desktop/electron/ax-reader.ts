import { Worker, isMainThread, parentPort } from 'node:worker_threads';
import { readOnlyAxWindow, type AxWindow } from './computer-use';

// An unresponsive external app must not stall the main loop, Esc, or voice.
// The read-only worker owns no element IDs used by the action driver.
if (!isMainThread) {
  parentPort?.on('message',(pid:unknown) => {
    if (typeof pid !== 'number' || !Number.isSafeInteger(pid) || pid <= 0) return;
    try { parentPort?.postMessage(readOnlyAxWindow(pid)); }
    catch { parentPort?.postMessage(undefined); }
  });
}

export class AxReader {
  private worker?: Worker;
  private pending?: (result?:AxWindow) => void;

  async read(pid:number):Promise<AxWindow | undefined> {
    if (this.pending) return;
    if (!this.worker) {
      const worker = this.worker = new Worker(__filename);
      worker.unref();
      worker.on('message',result => { if (this.worker === worker) this.pending?.(result); });
      worker.on('error',() => { if (this.worker === worker) this.close(); });
      worker.on('exit',() => { if (this.worker === worker) this.close(); });
    }
    const worker = this.worker;
    return new Promise(resolve => {
      const timeout = setTimeout(() => this.close(),1250);
      this.pending = result => {
        clearTimeout(timeout);
        this.pending = undefined;
        resolve(result);
      };
      worker.postMessage(pid);
    });
  }

  close():void {
    const worker = this.worker;
    this.worker = undefined;
    this.pending?.();
    void worker?.terminate();
  }
}
