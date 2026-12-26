// Isolated main process only. Keep production invite, encryption, power,
// IPC and GL paths. No real clipboard, network Relay or keyboard access.
module.exports=function visitFixture(){
  const {app,clipboard,Notification,powerMonitor}=require('electron');
  const base='../dist-electron/desktop/electron/';
  const {TypingTracker}=require(base+'typing-tracker');
  const relay=require(base+'visit-relay');
  const state=globalThis.visitFixture={focus:[],widths:[],ticket:''};
  clipboard.writeText=value=>{state.ticket=value;};
  clipboard.readText=()=>'';
  Notification.isSupported=()=>false;
  powerMonitor.getSystemIdleTime=()=>0;
  powerMonitor.getSystemIdleState=()=>'active';
  relay.dialRelay=require('./visit-relay.cjs').loopbackDial(Number(process.env.VISIT_LOOPBACK_PORT));
  app.on('browser-window-created',(_,win)=>{
    win.on('focus',()=>state.focus.push(win.id));
    win.on('resize',()=>{
      if (win.webContents.getURL().endsWith('surface=pet')) state.widths.push(win.getBounds().width);
    });
  });
  const get=TypingTracker.prototype.getState;
  TypingTracker.prototype.getState=function(){
    state.typing=(tier,pulseId)=>{
      this.currentState={...get.call(this),enabled:true,available:true,keyDetailAccess:true,
        tier,pulseId,isTyping:!!tier,intensity:tier?'steady':'idle',kpm:tier?177:0,
        todayCount:726531,pressedKeys:tier?['T']:[],lastKey:tier?{code:'T',label:'T',side:'left'}:undefined};
      this.options.onState(get.call(this));
    };
    return get.call(this);
  };
};
