const test = require('node:test');
const assert = require('node:assert/strict');
const { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const {
  CompanionPresenceService, resolveCircadianPhase, resolvePresenceMood, isNaturalPauseWindow,
  isSensitiveClipboardText, classifyClipboardCandidate,
} = require('../dist-electron/desktop/electron/companion-presence');
const { DailyJournalService } = require('../dist-electron/desktop/electron/daily-journal');
const { readClipboardSample } = require('../dist-electron/desktop/electron/presence-clipboard');

const base = { isTyping: false, kpm: 0, idleSeconds: 3, dragging: false, focusing: false, continuousMinutes: 0, visible: true };
const paragraph = '这是一段用于本地预览的合成测试文字。'.repeat(12);
const editor = { revision: 1, frontApp: 'TextEdit', bundleId: 'com.apple.TextEdit' };

function fixture(t, hour = 12, overrides = {}) {
  const dataDir = mkdtempSync(join(tmpdir(), 'lobuddy-presence-'));
  const f = { now: new Date(2026, 11, 11, hour).getTime(), dataDir, signals: { ...base },
    source: { ...editor }, sample: { text: paragraph }, allowed: true, reads: 0, states: [] };
  const options = { dataDir, now: () => f.now, signals: () => f.signals,
    observeClipboard: () => ({ ...f.source }), browserAllowed: async () => f.allowed,
    readClipboard: async () => { f.reads++; return f.sample; }, onState: state => f.states.push(state), ...overrides };
  f.service = new CompanionPresenceService(options);
  f.restart = () => { f.service.stop(); f.service = new CompanionPresenceService(options); };
  f.poll = async () => { await f.service.pollOnce(); return f.service.status().activeOffer; };
  f.copy = async () => { f.source.revision++; return f.poll(); };
  t.after(() => { f.service.stop(); rmSync(dataDir, { recursive: true, force: true }); });
  return f;
}

test('local phases include the start of each interval and exclude its end', () => {
  for (const [hour, phase] of [[0,'late_night'],[4.99,'late_night'],[5,'morning'],[8.99,'morning'],[9,'day'],[17.99,'day'],[18,'evening'],[22.99,'evening'],[23,'late_night'],[23.99,'late_night']]) {
    assert.equal(resolveCircadianPhase(hour), phase);
  }
});

test('all six moods respect idle, late-night and category precedence', () => {
  const mood = patch => resolvePresenceMood({ ...base, circadian: 'day', ...patch });
  assert.equal(mood({ category: '效率写作', continuousMinutes: 39 }), 'calm');
  for (const category of ['效率写作', '编程开发']) assert.equal(mood({ category, continuousMinutes: 40 }), 'deep_work');
  assert.equal(mood({ category: '浏览调研' }), 'browsing');
  assert.equal(mood({ category: '影音娱乐', continuousMinutes: 60 }), 'chilling');
  assert.equal(mood({ circadian: 'late_night', isTyping: true }), 'late_night_care');
  assert.equal(mood({ circadian: 'late_night', continuousMinutes: 15 }), 'late_night_care');
  assert.equal(mood({ circadian: 'late_night', continuousMinutes: 15, idleSeconds: 60 }), 'sleepy');
  assert.equal(mood({ isTyping: true, idleSeconds: 180 }), 'sleepy');
});

test('only active pauses admit offers', () => {
  for (const patch of [{ isTyping: true }, { kpm: 25 }, { focusing: true }, { dragging: true }, { idleSeconds: 90 }, { idleSeconds: 1.9 }]) {
    assert.equal(isNaturalPauseWindow({ ...base, ...patch }), false);
  }
  for (const idleSeconds of [2, 89.99]) assert.equal(isNaturalPauseWindow({ ...base, idleSeconds, kpm: 24 }), true);
});

test('candidate bounds, URL-only items, mixed sensitive representations and protected apps', () => {
  for (const secret of ['sk-example', 'ghp_example', 'gho_example', 'xoxb-example', 'Bearer abc',
    '-----BEGIN OPENSSH PRIVATE KEY-----', 'AKIA' + 'X'.repeat(16), 'eyJmb28iOjF9.eyJhIjoxfQ.example',
    '4000000000000001', '4000 0000 0000 0001', 'password=hunter', 'secret = abc', '"token":"example"', 'API_KEY=foo']) {
    assert.equal(isSensitiveClipboardText(paragraph + secret), true, secret);
    assert.equal(classifyClipboardCandidate({ text: paragraph + secret, hasImage: true }), null);
  }
  for (const frontApp of ['1Password', 'Keychain Access', 'Bitwarden', 'Terminal', 'iTerm2', 'Warp', 'Ghostty', '招商银行']) {
    assert.equal(classifyClipboardCandidate({ text: paragraph, hasImage: true, frontApp }), null);
  }
  for (const n of [119, 120, 6000, 6001]) assert.equal(classifyClipboardCandidate({ text: '文'.repeat(n) }), n >= 120 && n <= 6000 ? 'text' : null);
  assert.equal(classifyClipboardCandidate({ text: 'https://example.test/' + 'a'.repeat(140) }), null);
  assert.equal(classifyClipboardCandidate({ hasImage: true }), 'image');
  assert.equal(classifyClipboardCandidate({ text: paragraph }), 'text');
});

test('morning brief survives restart, waits for a natural pause and rolls over on the local day', async t => {
  const f = fixture(t, 5);
  assert.equal(await f.poll(), null);
  f.now += 3600_000;
  f.signals.isTyping = true;
  assert.equal(await f.poll(), null);
  f.signals.isTyping = false;
  assert.equal((await f.poll()).kind, 'morning_brief');
  f.restart();
  assert.equal(await f.poll(), null);
  f.now = new Date(2026, 11, 12, 11, 30).getTime();
  assert.equal((await f.poll()).kind, 'morning_brief');
  f.now = new Date(2026, 11, 13, 11, 31).getTime();
  assert.equal(await f.poll(), null);
});

test('care waits for a break at 60 minutes and retains its 45 minute cooldown and four-per-day ceiling', async t => {
  const f = fixture(t);
  f.signals.continuousMinutes = 59;
  assert.equal(await f.poll(), null);
  f.signals.continuousMinutes++;
  for (const gate of ['focusing', 'dragging', 'isTyping']) {
    f.signals[gate] = true; assert.equal(await f.poll(), null); f.signals[gate] = false;
  }
  for (let i = 0; i < 4; i++) {
    const offer = await f.poll();
    assert.equal(offer.kind, 'long_focus_care');
    f.service.dismissOffer(offer.id);
    f.restart();
    f.now += 45 * 60_000 - 1;
    assert.equal(await f.poll(), null);
    f.now++;
  }
  assert.equal(await f.poll(), null);
  f.now = new Date(2026, 11, 12, 0, 1).getTime();
  f.signals.continuousMinutes = 0;
  f.signals.idleSeconds = 60;
  assert.equal(await f.poll(), null);
  f.signals.idleSeconds = 3;
  assert.equal((await f.poll()).kind, 'late_night_care');
});

test('clipboard assistance observes changes only; draft approval, one-time consumption and settings persistence', async t => {
  const f = fixture(t);
  assert.equal(await f.poll(), null);
  assert.equal(f.reads, 0);
  f.signals.isTyping = true;
  assert.equal(await f.copy(), null);
  f.signals.isTyping = false;
  const offer = await f.poll();
  assert.equal(offer.kind, 'clipboard_text');
  assert.equal(offer.ttlMs, 5500);
  assert.ok(!f.service.hasAcceptedHandoff(offer.handoffToken));
  assert.equal(await f.service.acceptHandoff(offer.handoffToken), true);
  assert.equal(f.service.consumeHandoff('invalid'), null);
  assert.deepEqual(f.service.consumeHandoff(offer.handoffToken), { kind: 'text', text: paragraph });
  assert.equal(f.service.consumeHandoff(offer.handoffToken), null);
  f.now += 60_000;
  assert.equal(await f.copy(), null); // identical SHA-256 even though pasteboard changed
  f.sample = { png: Buffer.from('synthetic image bytes') };
  const image = await f.copy();
  assert.equal(image.kind, 'clipboard_image');
  assert.equal(await f.service.acceptHandoff(image.handoffToken), true);
  assert.deepEqual(f.service.consumeHandoff(image.handoffToken), { kind: 'image', base64Data: f.sample.png.toString('base64') });
  f.service.configure({ clipboardAssistEnabled: false });
  f.restart();
  assert.equal(f.service.status().config.clipboardAssistEnabled, false);
  assert.deepEqual(readdirSync(f.dataDir), ['presence-config.json']);
  const path = join(f.dataDir, 'presence-config.json');
  assert.equal(statSync(path).mode & 0o777, 0o600);
  const disk = readFileSync(path, 'utf8');
  assert.deepEqual(Object.keys(JSON.parse(disk)).sort(), ['config', 'lastMorningBriefDay', 'careAt', 'careCount', 'clipAt', 'clipCount'].sort());
  for (const value of [paragraph, f.sample.png.toString('base64'), offer.handoffToken, image.handoffToken]) {
    assert.ok(!disk.includes(value));
  }
  assert.ok(!JSON.stringify(f.states).includes(paragraph));
  assert.ok(!JSON.stringify(f.states).includes(f.sample.png.toString('base64')));
});

test('expired, dismissed and disabled drafts cannot be claimed or replayed', async t => {
  const f = fixture(t);
  await f.poll();
  const first = await f.copy();
  f.now += 5500;
  assert.equal(await f.service.acceptHandoff(first.handoffToken), false);
  f.now += 54_500;
  assert.equal(f.service.consumeHandoff(first.handoffToken), null);
  assert.equal(await f.poll(), null);
  f.sample.text += '二';
  const second = await f.copy();
  f.service.dismissOffer(second.id);
  assert.equal(f.service.consumeHandoff(second.handoffToken), null);
  f.now += 60_000;
  f.sample.text += '三';
  const third = await f.copy();
  f.service.configure({ clipboardAssistEnabled: false });
  assert.equal(f.service.consumeHandoff(third.handoffToken), null);
  assert.throws(() => f.service.configure({ clipboardAssistEnabled: 'yes' }));
  assert.throws(() => f.service.configure({ unsafe: true }));
});

test('clipboard cooldown, daily cap and next-day reset survive restarts', async t => {
  const f = fixture(t);
  await f.poll();
  for (let i = 0; i < 12; i++) {
    f.sample = { text: paragraph + i };
    const offer = await f.copy();
    assert.equal(offer.kind, 'clipboard_text');
    f.service.dismissOffer(offer.id);
    f.restart();
    await f.poll();
    f.now += 59_999;
    f.sample = { text: paragraph + '新' + i };
    assert.equal(await f.copy(), null);
    f.now++;
  }
  f.sample = { text: paragraph + '限额' };
  assert.equal(await f.copy(), null);
  f.now += 86400_000;
  f.sample = { text: paragraph + '新的一天' };
  assert.equal((await f.copy()).kind, 'clipboard_text');
});

test('source checks reject protected apps and private tabs without replay after leaving them', async t => {
  const f = fixture(t);
  await f.poll();
  f.source = { frontApp: 'Terminal', bundleId: 'com.apple.Terminal', revision: 2 };
  await f.poll();
  assert.equal(await f.copy(), null);
  f.source = { ...editor, revision: f.source.revision };
  assert.equal(await f.poll(), null);
  assert.equal(f.reads, 0);
  f.allowed = false;
  f.source = { frontApp: 'Safari', bundleId: 'com.apple.Safari', revision: 4 };
  await f.poll();
  assert.equal(await f.copy(), null);
  assert.equal(f.reads, 0);
  f.allowed = true;
  assert.equal(await f.poll(), null);
  const offer = await f.copy();
  f.allowed = false;
  assert.equal(await f.service.acceptHandoff(offer.handoffToken), false);
  assert.equal(await f.poll(), null);
  assert.equal(f.service.consumeHandoff(offer.handoffToken), null);
});

test('disable during an asynchronous clipboard read invalidates its result; corrupted settings fail closed', async t => {
  const f = fixture(t);
  let finish, signalRead;
  const reading = new Promise(resolve => { signalRead = resolve; });
  const service = new CompanionPresenceService({ dataDir: f.dataDir, now: () => f.now, signals: () => base,
    observeClipboard: () => ({ ...f.source }), browserAllowed: async () => true, onState() {},
    readClipboard: () => { signalRead(); return new Promise(resolve => { finish = resolve; }); } });
  await service.pollOnce();
  f.source.revision++;
  const poll = service.pollOnce();
  await reading;
  service.configure({ clipboardAssistEnabled: false });
  finish({ text: paragraph });
  await poll;
  assert.equal(service.status().activeOffer, null);
  service.stop();
  writeFileSync(join(f.dataDir, 'presence-config.json'), '{');
  f.restart();
  assert.equal(f.service.status().config.clipboardAssistEnabled, false);
});

test('journal browser checks use a live tab and honor tracking settings, private sites and denied automation', async t => {
  const f = fixture(t);
  let tab, reads = 0;
  const journal = new DailyJournalService({ dataDir: f.dataDir, workspaceDir: f.dataDir,
    browserTabProbe: async () => { reads++; return tab; } });
  for (const url of ['https://mybank.example', 'https://chase.com/', 'https://developer.mozilla.org/login', 'file:///private', 'https://developer.mozilla.org/?token=test']) {
    tab = { url, title: '' };
    assert.equal(await journal.clipboardBrowserAllowed('Safari'), false);
  }
  tab = { url: 'https://developer.mozilla.org/en-US/docs/Web/API', title: 'Web APIs' };
  assert.equal(await journal.clipboardBrowserAllowed('Safari'), true);
  tab = { ...tab, title: '输入密码' };
  assert.equal(await journal.clipboardBrowserAllowed('Safari'), false);
  tab = { denied: true };
  assert.equal(await journal.clipboardBrowserAllowed('Safari'), false);
  journal.configure({ trackWebsites: false });
  const before = reads;
  assert.equal(await journal.clipboardBrowserAllowed('Safari'), false);
  assert.equal(reads, before);
});

test('Electron adapter ignores concealed formats and oversized data before decoding', async () => {
  const adapter = (types, blob) => ({ read: async () => [{ types, getType: async () => blob }] });
  for (const type of ['ConcealedType', 'TransientType', 'AutoGeneratedType', 'password', 'keychain']) {
    assert.equal(await readClipboardSample(adapter(['text/plain', 'application/org.nspasteboard.' + type], null)), null);
  }
  assert.equal(await readClipboardSample(adapter(['image/png'], { size: 20_000_001 })), null);
  assert.deepEqual(await readClipboardSample(adapter(['text/plain'], new Blob([paragraph]))), { text: paragraph });
});

test('continuous work counts elapsed writing/development time and breaks on entertainment, absence and sleep', async t => {
  const f = fixture(t);
  let app = 'Pages', idle = 3;
  const journal = new DailyJournalService({ dataDir: f.dataDir, workspaceDir: f.dataDir,
    now: () => f.now, getIdleSeconds: () => idle, frontAppProbe: async () => app, browserTabProbe: async () => null });
  t.after(() => journal.stop());
  await journal.sampleOnce();
  for (let i = 0; i < 360; i++) {
    f.now += 10_000;
    if (i === 180) app = 'Xcode';
    await journal.sampleOnce();
  }
  assert.deepEqual(journal.presenceActivity(), { currentApp: 'Xcode', category: '编程开发', continuousMinutes: 60 });
  f.now += 10_000;
  app = 'Spotify';
  await journal.sampleOnce();
  assert.equal(journal.presenceActivity().continuousMinutes, 0);
  f.now += 10_000;
  idle = 100;
  await journal.sampleOnce();
  assert.deepEqual(journal.presenceActivity(), { continuousMinutes: 0 });
  idle = 3; app = 'Pages';
  f.now += 7200_000;
  await journal.sampleOnce();
  assert.equal(journal.presenceActivity().continuousMinutes, 0);
});

test('PNG preview accepts a bounded screenshot and rejects invalid or oversized dimensions', async () => {
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j7n0AAAAASUVORK5CYII=', 'base64');
  const read = bytes => readClipboardSample({ read: async () => [{ types: ['image/png'], getType: async () => new Blob([bytes]) }] });
  assert.deepEqual((await read(png)).png, png);
  assert.equal(await read(Buffer.from('invalid')), null);
  png.writeUInt32BE(20000, 16);
  assert.equal(await read(png), null);
});

test('unavailable pet bubble space does not spend the morning reminder or inspect the clipboard', async t => {
  const f = fixture(t, 8);
  f.signals.visible = false;
  await f.poll();
  assert.equal(await f.copy(), null);
  assert.equal(f.reads, 0);
  assert.deepEqual(readdirSync(f.dataDir), []);
  f.signals.visible = true;
  assert.equal((await f.poll()).kind, 'morning_brief');
  assert.equal(f.reads, 0);
});

test('everyday native apps admit safe copies; a protected name or bundle blocks reads', async t => {
  const f = fixture(t);
  const apps = [['Cursor', 'com.todesktop.230313mzl4w4u92'], ['VS Code', 'com.microsoft.VSCode'],
    ['Snipaste', 'com.snipaste.Snipaste'], ['微信', 'com.tencent.xinWeChat'], ['飞书', 'com.bytedance.macos.feishu'],
    ['Notion', 'notion.id'], ['Slack', 'com.tinyspeck.slackmacgap'], ['Xcode', 'com.apple.dt.Xcode'],
    ['Antigravity', 'com.google.antigravity']];
  for (const [frontApp, bundleId] of apps) {
    f.source = { frontApp, bundleId, revision: f.source.revision };
    await f.poll();
    f.sample = { text: paragraph + frontApp };
    const offer = await f.copy();
    assert.equal(offer?.kind, 'clipboard_text', frontApp);
    f.service.dismissOffer(offer.id);
    f.now += 60_000;
  }
  const reads = f.reads;
  for (const [frontApp, bundleId] of [['本地工具', 'com.apple.systempreferences'], ['系统设置', 'example.settings'],
    ['本地工具', 'com.agilebits.onepassword7'], ['安全窗口', 'com.googlecode.iterm2'], ['System Settings', 'example.tool'],
    ['Private Browser', 'org.mozilla.firefox']]) {
    f.source = { frontApp, bundleId, revision: f.source.revision };
    f.allowed = false;
    assert.equal(await f.copy(), null, frontApp);
  }
  assert.equal(f.reads, reads);
});

test('browser admits public pages and ordinary queries; private hosts, credentials and encoded credentials stay blocked', async t => {
  const f = fixture(t);
  let tab;
  const journal = new DailyJournalService({ dataDir: f.dataDir, workspaceDir: f.dataDir, browserTabProbe: async () => tab });
  for (const [browser, url] of [['Safari','http://github.com/search?q=typescript&type=code'],
    ['Arc','https://www.zhihu.com/question/42'], ['Google Chrome','https://www.zhipin.com/web/geek/job?keyword=engineer'],
    ['Safari','https://blog.example.org:8443/articles?author=Alice'], ['Arc','https://arxiv.org/search/?query=systems']]) {
    tab = { url, title: '公开资料' };
    assert.equal(await journal.clipboardBrowserAllowed(browser), true, url);
  }
  for (const url of ['https://user:pw@github.com/project', 'https://mail.google.com/mail/u/0', 'https://console.cloud.google.com/home',
    'https://outlook.live.com/mail/0/inbox', 'https://console.aws.amazon.com/home', 'https://blog.example.org/?apiKey=value',
    'https://blog.example.org/read?access_%74oken=value', 'https://blog.example.org/read#key=value', 'https://tokens.example.org/',
    'https://blog.example.org/%E9%AA%8C%E8%AF%81%E7%A0%81', 'https://blog.example.org/wallet']) {
    tab = { url, title: '页面' };
    assert.equal(await journal.clipboardBrowserAllowed('Safari'), false, url);
  }
  tab = { url: 'https://blog.example.org/public', title: 'API key management' };
  assert.equal(await journal.clipboardBrowserAllowed('Safari'), false);
});

test('screenshot revision survives foreground changes while pending, presented and clicked', async t => {
  const f = fixture(t);
  f.source = { ...editor, frontApp: 'Cursor' };
  await f.poll();
  assert.equal(f.reads, 0);
  f.signals.isTyping = true;
  f.source = { frontApp: 'Snipaste', bundleId: 'com.snipaste.Snipaste', revision: f.source.revision };
  f.sample = { png: Buffer.from('synthetic screenshot') };
  assert.equal(await f.copy(), null);
  assert.equal(f.reads, 1);
  f.source = { ...editor, revision: f.source.revision };
  f.signals.isTyping = false;
  const offer = await f.poll();
  assert.equal(offer?.kind, 'clipboard_image');
  f.source = { frontApp: 'Slack', bundleId: 'com.tinyspeck.slackmacgap', revision: f.source.revision };
  assert.equal((await f.poll())?.id, offer.id);
  f.source = { frontApp: '微信', bundleId: 'com.tencent.xinWeChat', revision: f.source.revision };
  f.source.revision++;
  assert.equal(await f.service.acceptHandoff(offer.handoffToken), false);
  await f.poll();
  assert.equal(f.service.consumeHandoff(offer.handoffToken), null);
  f.now += 60_000;
  f.sample = { png: Buffer.from('another synthetic screenshot') };
  const next = await f.copy();
  f.source = { ...editor, revision: f.source.revision };
  assert.equal(await f.service.acceptHandoff(next.handoffToken), true);
  assert.deepEqual(f.service.consumeHandoff(next.handoffToken), { kind: 'image', base64Data: f.sample.png.toString('base64') });
  assert.equal(f.service.consumeHandoff(next.handoffToken), null);
});

test('morning brief cleans and limits the latest headline to 28 Unicode characters', async t => {
  let calls = 0;
  const f = fixture(t, 8, { getLatestReportHeadline: () => { calls++; return '\n进度\t\u0000  ' + '🌱'.repeat(40); } });
  f.signals.isTyping = true;
  await f.poll();
  assert.equal(calls, 0);
  f.signals.isTyping = false;
  const offer = await f.poll();
  assert.equal(offer.text, '早安！上次日报记下了「进度 ' + '🌱'.repeat(25) + '」，今天想先推进哪件事？');
  assert.equal(calls, 1);
});

test('missing, blank, private or unreadable report headlines use the default brief', async t => {
  for (const getLatestReportHeadline of [() => null, () => ' \n ', () => 'secret=example', () => { throw Error('unavailable'); }]) {
    const f = fixture(t, 8, { getLatestReportHeadline });
    const offer = await f.poll();
    assert.equal(offer?.text, '早安！今天想先推进哪件事？可以从日报里挑一件。');
  }
});

test('foreground changes during async reads revalidate the new context before publishing', async t => {
  for (const destination of ['Notes', 'Bitwarden', 'unprobeable browser', 'new revision']) {
    let f, tabChecks = 0;
    f = fixture(t, 12, {
      browserAllowed: async () => { tabChecks++; return false; },
      readClipboard: async () => {
        await Promise.resolve();
        f.source = { frontApp: destination, bundleId: 'example.destination',
          handlesWebUrls: destination === 'unprobeable browser',
          revision: f.source.revision + Number(destination === 'new revision') };
        return { text: paragraph };
      },
    });
    await f.poll();
    const offer = await f.copy();
    assert.equal(offer?.kind ?? null, destination === 'Notes' ? 'clipboard_text' : null, destination);
    assert.equal(tabChecks, Number(destination === 'unprobeable browser'));
  }
});

test('a click rechecks the current app, typing, drag, focus and visibility while the offer is live', async t => {
  const f = fixture(t);
  await f.poll();
  const { handoffToken } = await f.copy();
  for (const [key, blocked] of [['visible', false], ['isTyping', true], ['dragging', true], ['focusing', true]]) {
    f.signals[key] = blocked;
    assert.equal(await f.service.acceptHandoff(handoffToken), false, key);
    f.signals[key] = !blocked;
  }
  f.source.bundleId = 'com.apple.Terminal';
  assert.equal(await f.service.acceptHandoff(handoffToken), false);
  f.source.bundleId = 'notion.id';
  assert.deepEqual(await Promise.all([f.service.acceptHandoff(handoffToken), f.service.acceptHandoff(handoffToken)]), [true, false]);
});

function workday(f,day,{category='编程开发',hour=13,minutes=20,patch={}}={}) {
  const start = new Date(2026,11,day,hour).getTime();
  return (async ()=>{
    Object.assign(f.signals,base,{rhythmAllowed:true,protectedScreen:false,category,currentApp:'Synthetic Writer',idleSeconds:0,...patch});
    for (let seconds=0;seconds<=minutes*60;seconds+=20) {
      f.now = start+seconds*1000;
      await f.poll();
    }
    f.now += 24000; f.signals.idleSeconds = 24;
    return f.poll();
  })();
}
function enableRhythm(f) {
  f.service.configure({workRhythmEnabled:true,clipboardAssistEnabled:false});
  return () => JSON.parse(readFileSync(join(f.dataDir,'presence-config.json'),'utf8')).rhythm;
}

test('work rhythm always starts empty, blocks unapproved categories, and stores only scoped coarse samples', async t => {
  const f = fixture(t);
  const config = join(f.dataDir,'presence-config.json');
  writeFileSync(config,JSON.stringify({config:{proactiveCareEnabled:true,clipboardAssistEnabled:false}}));
  f.restart();
  assert.equal(f.service.status().config.workRhythmEnabled,false);
  await workday(f,1);
  assert.ok(!readFileSync(config,'utf8').includes('samples'));
  const read = enableRhythm(f);
  assert.throws(()=>f.service.configure({workRhythmEnabled:'yes'}));
  for (const patch of [{visible:false},{focusing:true},{protectedScreen:true},{rhythmAllowed:false},
    {dragging:true},{currentApp:'1Password'},{category:'影音娱乐'},{category:'沟通协作'}]) {
    await workday(f,2,{patch});
  }
  await workday(f,2,{minutes:9});
  assert.equal(read().samples.length,0);
  await workday(f,3,{minutes:23});
  assert.deepEqual(read().samples,[{day:'2026-12-03',kind:'code',period:'pm',minutes:25}]);
  assert.doesNotMatch(readFileSync(config,'utf8'),/Synthetic|1Password|paragraph|raw|URL|kpm|token|currentApp/);
  assert.equal(f.reads,0);
  f.restart();
  assert.equal(f.service.status().config.workRhythmEnabled,true);
  f.service.configure({workRhythmEnabled:false});
  assert.equal(read(),undefined);
  assert.equal(f.service.status().rhythm,'off');
  f.restart();
  assert.equal(f.service.status().config.workRhythmEnabled,false);
});

test('work rhythm waits for three comparable days, protects active work, and hands off just a local draft once', async t => {
  const f = fixture(t);
  const read = enableRhythm(f);
  for (const day of [1,2,3]) assert.equal(await workday(f,day),null);
  f.restart();
  assert.equal(await workday(f,4,{category:'效率写作'}),null);
  assert.equal(await workday(f,5,{hour:8}),null);
  assert.equal(await workday(f,6,{minutes:12}),null);
  f.now = new Date(2026,11,7,13).getTime();
  f.signals.isTyping = true; f.signals.idleSeconds = 0;
  for (let i=0;i<=60;i++) { await f.poll(); f.now+=20_000; }
  assert.equal(f.service.deferringConversation,true);
  f.signals.isTyping = false; f.signals.idleSeconds = 3;
  assert.equal(await f.poll(),null);
  assert.equal(f.service.status().quietWork,true);
  f.now+=21000; f.signals.idleSeconds = 24;
  const offer = await f.poll();
  assert.equal(offer.kind,'work_code');
  assert.equal(f.service.status().quietWork,false);
  assert.equal(read().offered,'2026-12-07');
  assert.equal(await f.service.acceptHandoff('not-a-token'),false);
  f.signals.idleSeconds = 0; // Moving the pointer to the button resets the OS idle counter.
  assert.equal(await f.service.acceptHandoff(offer.handoffToken),true);
  assert.equal(await f.service.acceptHandoff(offer.handoffToken),false);
  assert.deepEqual(f.service.consumeHandoff(offer.handoffToken),{kind:'work',text:'帮我看看下面的代码，先找一个能验证的改进点。'});
  assert.equal(f.service.consumeHandoff(offer.handoffToken),null);
  f.restart();
  assert.equal(await workday(f,7,{hour:16}),null);
  assert.equal(f.reads,0);
});

test('work rhythm separates dismissal from silence, respects locks, withdrawal, limits, and one opportunity per day', async t => {
  const f = fixture(t);
  const read = enableRhythm(f);
  const write = (d,patch={})=>workday(f,d,{category:'效率写作',patch});
  for (const d of [1,2,3]) await write(d);
  const first = await write(4);
  assert.equal(first.kind,'work_writing');
  f.service.dismissOffer('stale');
  assert.equal(read().skips,0);
  f.service.dismissOffer(first.id);
  assert.equal(read().skips,1);
  f.restart();
  assert.equal(await write(5),null);
  assert.equal(f.service.status().rhythm,'snoozed');
  const second = await write(6);
  f.service.dismissOffer(second.id);
  assert.equal(read().skips,2);
  for (const day of [7,8,9]) assert.equal(await write(day),null);
  const silent = await write(10);
  f.now += 11000;
  assert.equal(await f.poll(),null);
  assert.equal(await f.service.acceptHandoff(silent.handoffToken),false);
  assert.equal(read().skips,2);
  assert.equal(await write(11,{careLimit:0}),null);
  f.signals.careLimit = 3;
  const locked = await write(12);
  f.service.interrupt();
  assert.equal(await f.service.acceptHandoff(locked.handoffToken),false);
  const accepted = await write(13);
  assert.equal(await f.service.acceptHandoff(accepted.handoffToken),true);
  assert.equal(read().skips,0);
  f.service.configure({proactiveCareEnabled:false});
  assert.equal(f.service.consumeHandoff(accepted.handoffToken),null);
  assert.equal(read(),undefined);
  assert.throws(()=>f.service.configure({workRhythmEnabled:true}));
});

test('work rhythm discards interrupted spans, forged history and out-of-window observations', async t => {
  const f = fixture(t);
  const read = enableRhythm(f);
  f.signals = {...base,category:'编程开发',currentApp:'Synthetic Writer',rhythmAllowed:true};
  await f.poll(); f.now+=25*60_000; f.signals.idleSeconds=28;
  await f.poll();
  assert.equal(read().samples.length,0);
  await workday(f,1);
  await workday(f,35);
  assert.equal(read().samples.length,1);
  const path = join(f.dataDir,'presence-config.json');
  const record = JSON.parse(readFileSync(path,'utf8'));
  record.rhythm.samples[0].minutes = 333;
  writeFileSync(path,JSON.stringify(record));
  f.restart();
  assert.equal(f.service.status().config.workRhythmEnabled,false);
});

test('work draft checks current category and permissions again, including after the pet is clicked', async t => {
  const f = fixture(t);
  enableRhythm(f);
  for (const day of [1,2,3]) await workday(f,day);
  const offer = await workday(f,4);
  for (const patch of [{visible:false},{rhythmAllowed:false},{protectedScreen:true},{category:'效率写作'},
    {currentApp:'1Password'},{kpm:26},{isTyping:true},{dragging:true},{focusing:true},{idleSeconds:90}]) {
    const saved = f.signals;
    f.signals = {...saved,...patch};
    assert.equal(await f.service.acceptHandoff(offer.handoffToken),false);
    f.signals = saved;
  }
  assert.equal(await f.service.acceptHandoff(offer.handoffToken),true);
  f.now+=60_000;
  assert.equal(f.service.hasAcceptedHandoff(offer.handoffToken),false);
  assert.equal(f.service.consumeHandoff(offer.handoffToken),null);
  const next = await workday(f,5);
  assert.equal(await f.service.acceptHandoff(next.handoffToken),true);
  f.signals.rhythmAllowed = false;
  assert.equal(f.service.consumeHandoff(next.handoffToken),null);
  f.signals.rhythmAllowed = true;
  assert.equal(f.service.consumeHandoff(next.handoffToken),null);
});

const focus = {app:'Codex',kind:'测试',subject:'语音'};
function setTask(f,result='failed',patch={}) {
  const recent={focus,result,at:f.now-4000};
  Object.assign(f.signals,base,{currentApp:'Codex',category:'编程开发',rhythmAllowed:true,recent,idleSeconds:10,...patch});
  return recent;
}

test('repeated failures wait for a pause and can only hand off one editable question',async t=>{
  const checks=[];
  const f=fixture(t,13,{taskSupport:async target=>{checks.push(target);return 'step';}});
  setTask(f);
  assert.equal(await f.poll(),null);
  const read = enableRhythm(f);
  for (const patch of [{focusing:true},{dragging:true},{protectedScreen:true},{isTyping:true},{idleSeconds:9},
    {kpm:25},{visible:false},{rhythmAllowed:false},{currentApp:'Code'},{currentApp:'Terminal'},{careLimit:0}]) {
    setTask(f,'failed',{protectedScreen:false,careLimit:3,...patch});
    assert.equal(await f.poll(),null,JSON.stringify(patch));
  }
  assert.equal(checks.length,0);
  const recent=setTask(f,'failed',{careLimit:3});
  recent.at=f.now;
  assert.equal(await f.poll(),null);
  f.now+=3000;
  const offer=await f.poll();
  assert.equal(offer?.text,'一起看测试报错？');
  assert.deepEqual(checks,[focus]);
  assert.equal(offer.kind,'work_code');
  assert.equal(f.service.consumeHandoff(offer.handoffToken),null);
  f.signals.idleSeconds=0;
  assert.equal(await f.service.acceptHandoff(offer.handoffToken),true);
  assert.equal(checks.length,2);
  assert.deepEqual(f.service.consumeHandoff(offer.handoffToken),{kind:'work',text:'刚才的测试报错，我先查哪一步？'});
  assert.equal(f.service.consumeHandoff(offer.handoffToken),null);
  assert.equal(read().offered,'2026-12-11');
  assert.doesNotMatch(readFileSync(join(f.dataDir,'presence-config.json'),'utf8'),/Codex|语音|测试|failed/);
  f.now+=4*3600_000;
  f.restart(); setTask(f);
  assert.equal(await f.poll(),null);
});

test('a pause never outlives its window or permissions, early dismissal snoozes the next day',async t=>{
  let during, support='step', checks=0;
  const f=fixture(t,13,{taskSupport:async()=>{ checks++; during?.(); return support; }});
  const read=enableRhythm(f);
  for (const change of [()=>{f.signals.recent=undefined;},()=>{f.signals.isTyping=true;},
    ()=>{f.signals.idleSeconds=0;},()=>{f.service.interrupt();}]) {
    during=change; setTask(f);
    assert.equal(await f.poll(),null);
  }
  during=undefined; support='normal'; setTask(f);
  for (let i=0;i<10;i++) assert.equal(await f.poll(),null);
  assert.equal(checks,5);
  support='step'; setTask(f);
  const offer=await f.poll();
  during=()=>{f.signals.recent=undefined;};
  assert.equal(await f.service.acceptHandoff(offer.handoffToken),false);
  assert.equal(await f.poll(),null);
  during=undefined; f.now+=86_400_000;
  setTask(f);
  const second=await f.poll();
  f.service.dismissOffer(second.id);
  assert.equal(read().skips,1);
  f.now+=86_400_000;
  setTask(f);
  assert.equal(await f.poll(),null);
  assert.equal(f.service.status().rhythm,'snoozed');
});

test('a recent familiar success suppresses only the matching automatic work offer',async t=>{
  const f=fixture(t,13,{taskSupport:async()=> 'brief'});
  const read=enableRhythm(f);
  for (const day of [1,2,3]) assert.equal(await workday(f,day),null);
  const recent=setTask(f,'passed');
  assert.equal(await workday(f,4,{patch:{currentApp:'Codex',recent}}),null);
  assert.equal(read().offered,undefined);
  assert.equal((await workday(f,5,{patch:{currentApp:'Code',recent}}))?.text,'一起看代码？');
});
