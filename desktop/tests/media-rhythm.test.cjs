const {test}=require('node:test');
const assert=require('node:assert/strict');
const {audioSource,mediaState}=require('../dist-electron/desktop/electron/media-rhythm');

test('only supported output bundles and helpers become source categories',()=>{
  for (const [id,expected] of Object.entries({
    'com.apple.Music':'music','com.spotify.client':'spotify','com.spotify.client.helper':'spotify',
    'com.netease.163music':'netease','com.tencent.QQMusicMac':'qq','com.tencent.QQMusic':'qq',
    'com.google.Chrome.helper':'browser','com.apple.WebKit.GPU':'browser','com.apple.Safari':'browser',
    'com.microsoft.edgemac.helper':'browser','org.mozilla.firefox':'browser','company.thebrowser.Browser':'browser',
  })) assert.equal(audioSource(id),expected);
  for (const id of ['','io.lobuddy','com.apple.systemsoundserverd','com.apple.MusicExtra','fake.com.spotify.client','com.apple.Siri'])
    assert.equal(audioSource(id),undefined);
});

test('running, dormant, departed and unavailable sources never convey track metadata',()=>{
  const stopped={status:'stopped'},idle={source:'music',active:false};
  assert.deepEqual(mediaState([idle],stopped),stopped);
  const active=mediaState([{source:'browser',active:true},{...idle,active:true,title:'discard',url:'discard'}],stopped);
  assert.deepEqual(active,{source:'music',status:'playing'});
  const pause=mediaState([idle],active);
  assert.deepEqual(pause,{source:'music',status:'paused'});
  assert.deepEqual(mediaState([idle],pause),pause);
  assert.deepEqual(mediaState([{source:'browser',active:true}],pause),{source:'browser',status:'playing'});
  assert.deepEqual(mediaState([],active),stopped);
  assert.deepEqual(mediaState([],pause),stopped);
});
