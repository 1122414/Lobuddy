import { createRequire } from 'node:module';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { z } from 'zod';

const sourceSchema=z.enum(['music','spotify','netease','qq','browser']);
type Source=z.infer<typeof sourceSchema>;
const stateSchema=z.discriminatedUnion('status',[
  z.strictObject({status:z.literal('stopped')}),
  z.strictObject({status:z.enum(['playing','paused']),source:sourceSchema}),
]);
export type MediaState=z.infer<typeof stateSchema>;
type Output={source:Source;active:boolean};

export function audioSource(bundle:string):Source | undefined {
  if (/^com\.apple\.Music$/i.test(bundle)) return 'music';
  if (/^com\.spotify\.client(?:\.helper.*)?$/i.test(bundle)) return 'spotify';
  if (/^com\.netease\.(?:163music|cloudmusic)(?:\..*)?$/i.test(bundle)) return 'netease';
  if (/^com\.tencent\.qqmusic(?:mac)?(?:\..*)?$/i.test(bundle)) return 'qq';
  if (/^(?:com\.apple\.(?:safari|webkit\.(?:gpu|webcontent))|com\.google\.chrome|com\.microsoft\.edgemac|org\.mozilla\.firefox|company\.thebrowser\.browser|com\.brave\.browser|org\.chromium\.chromium|com\.vivaldi\.vivaldi)(?:\..*)?$/i.test(bundle)) return 'browser';
}

// HAL exposes output activity, not transport commands. Idle is a pause only
// while the previously playing source is still present. No historical state.
export function mediaState(outputs:readonly Output[], previous:MediaState):MediaState {
  const active=outputs.find(o=>o.active && o.source!=='browser') ?? outputs.find(o=>o.active);
  if (active) return {status:'playing',source:active.source};
  if (previous.status!=='stopped' && outputs.some(o=>o.source===previous.source))
    return {status:'paused',source:previous.source};
  return {status:'stopped'};
}

const fourCC=(code:string)=>Buffer.from(code,'ascii').readUInt32BE();
const address=(selector:string)=>new Uint32Array([fourCC(selector),fourCC('glob'),0]);

// Public macOS 14.2+ process properties only. No tap, device capture,
// automation, media metadata, private framework or now-playing dictionary.
function coreAudio() {
  const koffi:typeof import('koffi', {with:{'resolution-mode':'import'}})=createRequire(require.resolve('@lobuddy/service'))('koffi');
  const audio=koffi.load('/System/Library/Frameworks/CoreAudio.framework/CoreAudio');
  const cf=koffi.load('/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation');
  const args=['uint32','void *','uint32','void *','void *'];
  const size=audio.func('AudioObjectGetPropertyDataSize','int32',args);
  const read=audio.func('AudioObjectGetPropertyData','int32',[...args,'void *']);
  const readRef=audio.func('AudioObjectGetPropertyData','int32',[...args,'_Out_ void **']);
  const release=cf.func('CFRelease','void',['void *']);
  const type=cf.func('CFGetTypeID','uint64',['void *']);
  const stringType=cf.func('CFStringGetTypeID','uint64',[])();
  const string=cf.func('CFStringGetCString','bool',['void *','void *','long','uint32']);
  const list=address('prs#'),bundle=address('pbid'),running=address('piro');
  const length=new Uint32Array(1),output=new Uint32Array(1),buf=Buffer.alloc(512);
  return (previous:MediaState)=>{
    const outputs:Output[]=[];
    if (size(1,list,0,null,length)!==0 || length[0]===0 || length[0]>4096 || length[0]%4) return outputs;
    const ids=new Uint32Array(length[0]/4);
    if (read(1,list,0,null,length,ids)!==0) return outputs;
    for (const id of ids.subarray(0,length[0]/4)) {
      length[0]=4;
      if (read(id,running,0,null,length,output)!==0 || length[0]!==4) continue;
      // While stopped, never request a bundle id for an idle output.
      // After playback only the previous category can represent a pause.
      if (output[0]!==1 && (output[0]!==0 || previous.status==='stopped')) continue;
      const ref=[null];
      length[0]=koffi.sizeof('void *');
      if (readRef(id,bundle,0,null,length,ref)!==0 || !ref[0]) continue;
      try {
        if (type(ref[0])!==stringType || !string(ref[0],buf,buf.length,0x08000100)) continue;
        const source=audioSource(buf.toString('utf8',0,buf.indexOf(0)));
        if (source && (output[0]===1 || (previous.status!=='stopped' && source===previous.source)))
          outputs.push({source,active:output[0]===1});
      } finally { release(ref[0]); }
    }
    return outputs;
  };
}

const workerKey='lobuddy-media-output';
if (!isMainThread && workerData===workerKey) {
  let state:MediaState={status:'stopped'};
  let sample:ReturnType<typeof coreAudio> | undefined;
  try { sample=coreAudio(); } catch { /* Unsupported HAL. */ }
  parentPort?.on('message',()=>{
    try { state=mediaState(sample?.(state) ?? [],state); }
    catch { state={status:'stopped'}; }
    parentPort?.postMessage(state);
  });
}

export class MediaRhythm {
  private worker?:Worker;
  private timer?:ReturnType<typeof setTimeout>;
  private active=false;
  constructor(private readonly update:(playing:boolean)=>void) {}
  private set(playing:boolean) {
    if (playing===this.active) return;
    this.active=playing;
    this.update(playing);
  }
  start() {
    if (this.worker || process.platform!=='darwin' || process.env.LOBUDDY_DISABLE_ACTIVITY_CAPTURE==='1') return;
    try {
      const worker=this.worker=new Worker(__filename,{workerData:workerKey});
      const stop=()=>{if (this.worker===worker) this.stop();};
      const poll=()=>{
        this.timer=setTimeout(stop,3000);
        worker.postMessage(null);
      };
      worker.on('error',stop);
      worker.on('exit',stop);
      worker.on('message',(value:unknown)=>{
        if (this.worker!==worker) return;
        clearTimeout(this.timer);
        this.set(stateSchema.safeParse(value).data?.status==='playing');
        this.timer=setTimeout(poll,850);
      });
      worker.unref();
      poll();
    } catch { this.stop(); }
  }
  stop() {
    clearTimeout(this.timer);
    const worker=this.worker;
    this.worker=undefined;
    void worker?.terminate();
    this.set(false);
  }
}
