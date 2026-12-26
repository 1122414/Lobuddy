// Only loaded by isolatedDesktopArgs. Substitute the physical inputs before
// main starts; keep actual permissions, windows, service and renderer ownership.
module.exports=function sensesFixture(){
  const {app,Notification,systemPreferences,powerMonitor,screen}=require('electron');
  const base='../dist-electron/desktop/electron/';
  const front=require(base+'front-application');
  const {AxReader}=require(base+'ax-reader');
  const {MediaRhythm}=require(base+'media-rhythm');
  const {ServiceClient}=require(base+'service-client');
  const tracking=require(base+'window-perch');
  const state=globalThis.senses={
    name:'Finder',pid:50201,bundleId:'com.apple.finder',reads:0,focus:[],playing:false,media:null,speaking:false,
  };
  state.nativeProbe=async({pid,bounds})=>{
    const reader=new AxReader();
    try {
      if (pid===process.pid) throw Error('AX requires a separate target process');
      const active=(await front.readFrontApplication(pid)).pid===pid;
      const result=await reader.geometry(pid);
      const aligned=result && Object.entries(bounds).every(([k,v])=>Math.abs(v-result.bounds[k])<=1);
      return {trusted:systemPreferences.isTrustedAccessibilityClient(false),active,aligned:!!aligned,
        geometry:!!result,onlyGeometry:!result || Object.keys(result).every(k=>['bounds','fullScreen'].includes(k))};
    } finally {reader.close();}
  };
  tracking.WindowPerch=class extends tracking.WindowPerch {
    constructor(sources) {
      const reader=new AxReader();
      super({...sources,
        front:async()=>({name:state.name,pid:state.pid,bundleId:state.bundleId}),
        reader:{
          geometry:async pid=>{
            state.reads++;
            if (pid!==state.pid) return;
            return state.nativePid===pid ? reader.geometry(pid) : state.geometry;
          },
          close:()=>reader.close(),
        },
      });
    }
  };
  MediaRhythm.prototype.start=function(){
    state.media=this;
    this.set(state.playing);
  };
  const stop=MediaRhythm.prototype.stop;
  MediaRhythm.prototype.stop=function(){state.media=null;stop.call(this);};
  const request=ServiceClient.prototype.request;
  ServiceClient.prototype.request=async function(method,...args){
    const result=await request.call(this,method,...args);
    if (method==='voice.get' && state.speaking) return {...result,voice_id:'test',state:'speaking'};
    return result;
  };
  app.whenReady().then(()=>{
    const cursor=screen.getCursorScreenPoint.bind(screen);
    screen.getCursorScreenPoint=()=>state.cursor ?? cursor();
  });
  powerMonitor.getSystemIdleTime=()=>0;
  powerMonitor.getSystemIdleState=()=>'active';
  Notification.isSupported=()=>false;
  app.on('browser-window-created',(_,win)=>{
    const focus=win.focus.bind(win);
    win.focus=()=>{state.focus.push(win.id);focus();};
    win.on('focus',()=>state.focus.push(win.id));
  });
};
