// Only the isolated development bootstrap imports this fixture. The real
// IPC ownership, profile gates, pet renderer and draft transfer stay intact.
const presence = require('../dist-electron/desktop/electron/companion-presence.js');
const inputs = {now:new Date(2026,11,1,13).getTime(),idleSeconds:0};
presence.CompanionPresenceService = class TestPresence extends presence.CompanionPresenceService {
  constructor(options) {
    super({...options,now:()=>inputs.now,signals:()=>({
      ...options.signals(),currentApp:'Synthetic Editor',category:'效率写作',isTyping:false,kpm:0,idleSeconds:inputs.idleSeconds,
    }),observeClipboard:()=>null,readClipboard:async()=>null});
  }
  start() {
    globalThis.syntheticRhythm = {
      ready:()=>{const s = this.options.signals();return !!s.rhythmAllowed && s.visible && !s.focusing;},
      simulate:async()=>{
        const kinds = [];
        for (const day of [1,2,3,4]) {
          inputs.now = new Date(2026,11,day,13).getTime();
          inputs.idleSeconds=0;
          for (let i=0;i<=60;i++) {
            await this.pollOnce();
            inputs.now+=20_000;
          }
          const held = this.deferringConversation;
          inputs.idleSeconds=24;
          inputs.now+=4000;
          await this.pollOnce();
          kinds.push([held,this.status().activeOffer?.kind ?? null]);
        }
        inputs.idleSeconds=0;
        return kinds;
      },
    };
  }
};
