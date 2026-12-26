const assert = require('node:assert/strict');
const { waitFor } = require('./wait-for.cjs');

// Run the real permission handlers, AudioWorklet, service and local ONNX worker.
// Use a silent synthetic input so neither private audio nor Fish requests leave the test.
module.exports = async function checkVoice({app,surface,snap}) {
  const pet = await surface(app,'pet');
  const quick = await surface(app,'quick');
  const button = name => quick.getByRole('button',{name,exact:true});
  const status = () => pet.evaluate(() => window.lobuddy.request('voice.get',{},crypto.randomUUID()));
  assert.equal(await app.evaluate(({app})=>app.commandLine.hasSwitch('use-fake-device-for-media-stream')),true);
  assert.equal((await status()).model_ready,true);
  await assert.rejects(pet.evaluate(()=>window.lobuddy.voicePermission()));
  await assert.rejects(quick.evaluate(()=>window.lobuddy.voicePermission()));
  await app.evaluate(({systemPreferences}) => { systemPreferences.askForMediaAccess = async kind => kind === 'microphone'; });
  await pet.evaluate(()=>window.lobuddy.windowAction('chat'));
  await quick.evaluate(() => {
    window.testTracks = [];
    window.nativeStops = 0;
    window.lobuddy.onVoiceStop(()=>window.nativeStops++);
    window.captureFrames = 0;
    const Worklet = AudioWorkletNode;
    window.AudioWorkletNode = class extends Worklet {
      constructor(...args) {
        super(...args);
        this.port.addEventListener('message', () => window.captureFrames++);
        this.port.start();
      }
    };
    const capture = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async constraints => {
      const stream = await capture(constraints);
      for (const track of stream.getTracks()) track.enabled = false;
      window.testTracks.push(...stream.getTracks());
      return stream;
    };
  });
  await button('开启语音陪伴').click();
  await quick.getByText('我在听，直接说就好',{exact:true}).waitFor({timeout:30000});
  await quick.waitForFunction(() => window.captureFrames >= 5 && window.testTracks.length === 1);
  await snap(quick,'voice');
  assert.equal((await status()).state,'listening');
  await button('静音').click();
  await button('恢复麦克风').waitFor();
  assert.ok(await quick.evaluate(() => window.testTracks.every(t=>t.readyState === 'ended')));
  const frames = await quick.evaluate(() => window.captureFrames);
  await button('恢复麦克风').click();
  await quick.waitForFunction(n => window.captureFrames > n && window.testTracks.length === 2,frames);
  await app.evaluate(({BrowserWindow})=>{
    const quick=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('surface=quick'));
    globalThis.voiceHides = 0;
    quick.on('hide',()=>globalThis.voiceHides++);
  });
  await quick.keyboard.press('Escape');
  await waitFor(pet,async () => !(await window.lobuddy.request('voice.get',{},crypto.randomUUID())).voice_id);
  await waitFor(quick,() => window.testTracks.every(t=>t.readyState === 'ended'));
  await assert.rejects(quick.evaluate(()=>window.lobuddy.voicePermission()));
  assert.ok(await quick.evaluate(()=>window.nativeStops>0));
  console.log('Voice close events',{hides:await app.evaluate(()=>globalThis.voiceHides), stops:await quick.evaluate(()=>window.nativeStops)});
  await pet.evaluate(()=>window.lobuddy.windowAction('chat'));
  await quick.locator('[data-layout="line"]').waitFor({timeout:5000});
  assert.equal(await quick.locator('.voice-controls [role="alert"]').count(),0);
  const sessionId = await quick.evaluate(()=>localStorage.getItem('lobuddy-session'));
  assert.ok(sessionId);
  await assert.rejects(quick.evaluate(id=>window.lobuddy.request('voice.start',{session_id:id},crypto.randomUUID()),sessionId));
  assert.ok(!(await status()).voice_id);
  // An OS consent sheet may return after a hide/show cycle on the same webContents.
  await app.evaluate(({systemPreferences})=>{
    systemPreferences.askForMediaAccess = () => new Promise(resolve=>{ globalThis.completeVoiceConsent = resolve; });
  });
  await quick.evaluate(()=>{ window.consentResult = window.lobuddy.voicePermission(); });
  for (let i=0; i<50 && !(await app.evaluate(()=>!!globalThis.completeVoiceConsent)); i++) {
    await new Promise(resolve=>setTimeout(resolve,20));
  }
  await quick.evaluate(()=>window.lobuddy.windowAction('hide'));
  await pet.evaluate(()=>window.lobuddy.windowAction('chat'));
  await app.evaluate(()=>globalThis.completeVoiceConsent(true));
  assert.equal(await quick.evaluate(()=>window.consentResult),false);
  await assert.rejects(quick.evaluate(id=>window.lobuddy.request('voice.start',{session_id:id},crypto.randomUUID()),sessionId));
  await quick.evaluate(()=>window.lobuddy.windowAction('hide'));
  console.log('PASS native local ONNX and silent AudioWorklet, mute, resume, release on hide');
};
