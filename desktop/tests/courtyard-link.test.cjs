const {test} = require('node:test');
const assert = require('node:assert/strict');
const {once} = require('node:events');
const {connect} = require('node:net');
const {setTimeout:delay} = require('node:timers/promises');
const {invite,join,isNeighbor,localSites} = require('../dist-electron/desktop/electron/courtyard-link');
const {isSensitiveClipboardText} = require('../dist-electron/desktop/electron/companion-presence');
const {HostFrame,GuestFrame,CourtyardCommandSchema} = require('../dist-electron/shared/courtyard');

test('courtyard targets are numeric, private, on the selected local network and never guessed', async () => {
  const entry = (address,netmask='255.255.255.0')=>({address,netmask,family:'IPv4',internal:false});
  const sites = localSites('lan',{lo0:[entry('127.0.0.1')],utun2:[entry('10.0.0.1')],en7:[entry('192.168.1.4')],
    en0:[entry('203.0.113.1'),entry('169.254.89.11'),entry('10.5.4.3','0.0.0.0')]});
  assert.deepEqual(sites,[{address:'192.168.1.4',mask:'255.255.255.0'}]);
  assert.equal(isNeighbor(sites[0],'192.168.1.5'),true);
  for(const value of ['192.168.1.0','192.168.1.255','192.168.1.4','192.168.2.6','192.168.1.2:53','127.0.0.1','::1','example.invalid'])
    assert.equal(isNeighbor(sites[0],value),false);
  const endpoint = Buffer.alloc(38);
  endpoint.set([127,0,0,1]);endpoint.writeUInt16BE(443,4);
  const code = ()=>'LBY1.'+endpoint.toString('base64url');
  const signal = new AbortController().signal;
  await assert.rejects(join('device',code(),signal,assert.fail));
  endpoint.writeUInt16BE(62139,4);
  endpoint.set([203,0,113,1]);
  await assert.rejects(join('device',code(),signal,assert.fail));
});

test('courtyard proof, duplex records, revocation and exactly one admission on loopback', {timeout:8000}, async t=>{
  const control = new AbortController(), received = [], links = [];
  const accept = who=>link=>{
    links.push(link);
    link.send({op:who});
    return {message:message=>received.push([who,message]),closed(){}};
  };
  t.after(()=>{control.abort();links.forEach(l=>l.close());});
  const open = ()=>invite('device',control.signal,accept('host'));
  const enter = code=>join('device',code,control.signal,accept('guest'));
  const old = await open();
  old.revoke();
  await assert.rejects(enter(old.code));
  const live = await open();
  assert.ok(isSensitiveClipboardText('请来玩 '+live.code));
  const bytes = Buffer.from(live.code.slice(5),'base64url');
  bytes[7] ^= 1;
  await assert.rejects(enter('LBY1.'+bytes.toString('base64url')));
  assert.equal(links.length,0);
  const unfinished = connect({host:'127.0.0.1',port:bytes.readUInt16BE(4)});
  const closed = once(unfinished,'close');
  await once(unfinished,'data');
  await enter(live.code);
  await closed;
  await assert.rejects(enter(live.code));
  for (let i=0;i<100 && received.length<2;i++) await delay(10);
  assert.equal(links.length,2);
  assert.deepEqual(received.sort(),[['guest',{op:'host'}],['host',{op:'guest'}]]);
  links[0].send({op:'still here'});
  for (let i=0;i<100 && received.length<3;i++) await delay(10);
  assert.equal(received.at(-1)[1].op,'still here');
});

test('courtyard rejects injected text, a guest driving somebody else, invalid pairs and nested commands',()=>{
  const scene = {members:[0,1],paused:[],moment:{kind:'offer',lead:0,friend:1,piece:'boat'}};
  assert.ok(HostFrame.safeParse({seat:1,scene}).success);
  for (const patch of [{members:[0,0,1]},{members:[0,1,8]},{paused:[1]},{message:'hi'},{moment:{...scene.moment,lead:1}}])
    assert.equal(HostFrame.safeParse({seat:1,scene:{...scene,...patch}}).success,false);
  assert.ok(GuestFrame.safeParse({op:'answer',detail:'sun'}).success);
  assert.equal(GuestFrame.safeParse({op:'wave',seat:2}).success,false);
  assert.equal(GuestFrame.safeParse({op:'answer',detail:'sun',message:'hi'}).success,false);
  assert.equal(CourtyardCommandSchema.safeParse({op:'invite',scope:'lan',host:'example.invalid'}).success,false);
  assert.equal(CourtyardCommandSchema.safeParse({op:'keep',item:{piece:'boat',detail:'sun',with:'visitor'}}).success,false);
  assert.equal(CourtyardCommandSchema.safeParse({op:'join',scope:'device',code:'127.0.0.1'}).success,false);
});
