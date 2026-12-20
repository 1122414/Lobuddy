// Loaded exclusively by the isolated test bootstrap before production main.
// No OS activity, AX trust, key posting, browser automation or capture is needed.
module.exports = function syntheticWindow() {
  const base = '../dist-electron/desktop/electron/';
  const computer = require(base+'computer-use');
  const {BrowserWindow} = require('electron');
  const ignore = BrowserWindow.prototype.setIgnoreMouseEvents;
  BrowserWindow.prototype.setIgnoreMouseEvents = function (flag,...args) {
    this.testPassthrough = flag;
    return ignore.call(this,flag,...args);
  };
  const { AxReader } = require(base+'ax-reader');
  const { DailyJournalService } = require(base+'daily-journal');
  const { Windows } = require(base+'windows');
  const state = globalThis.lobuddyTestWindow = {app:'Code',pid:32123,phase:'Running tests',reads:0,actions:0,esc:false};
  const front = require(base+'front-application');
  const nativeFront = front.readFrontApplication;
  state.checkOwnApp = async () => {
    // A background test runner may not activate its own window. Check the OS
    // PID independently without ever fetching another app's name or controls.
    if (!front.macApplicationReader()) throw Error('Native application metadata unavailable');
    const lib=require('koffi').load('/usr/lib/libobjc.A.dylib');
    const cls=lib.func('objc_getClass','void *',['str']);
    const sel=lib.func('sel_registerName','void *',['str']);
    const obj=lib.func('objc_msgSend','void *',['void *','void *']);
    const num=lib.func('objc_msgSend','int',['void *','void *']);
    const ws=obj(cls('NSWorkspace'),sel('sharedWorkspace'));
    const active=obj(ws,sel('frontmostApplication'));
    const own=num(active,sel('processIdentifier'))===process.pid;
    const value=await nativeFront(process.pid);
    return {own,valid:own ? Boolean(value.pid===process.pid && value.name && value.bundleId) : value.pid===0 && value.name===''};

  };
  front.readFrontApplication = computer.queryFrontAppInfo = async () => ({name:state.app,pid:state.pid});
  Object.defineProperty(computer.ComputerUseController.prototype,'native',{get:()=>({
    isAccessibilityTrusted:()=>true,preflightScreenCapture:()=>false,isEscPressed:()=>state.esc,
  })});
  computer.ComputerUseController.prototype.execute = async () => { state.actions++; throw Error('No interaction permitted'); };
  Object.defineProperty(Windows.prototype,'screenAvailable',{get:()=>!state.locked});
  DailyJournalService.prototype.sampleOnce = async () => {};
  AxReader.prototype.read = async pid => {
    state.reads++;
    if (pid !== state.pid) return;
    return {windowTitle:'voice.ts — private-project-209',windowBounds:{x:10,y:10,width:1080,height:680},
      elements:[{id:1,role:'AXStaticText',title:state.phase,secure:false,x:30,y:50,w:110,h:25,cx:85,cy:62},
        {id:2,role:'AXStaticText',title:'DO_NOT_FORWARD_TITLES',secure:false,x:30,y:180,w:100,h:25,cx:80,cy:192},
        ...state.controls ?? []]};
  };
};
