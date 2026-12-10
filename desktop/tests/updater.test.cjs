const test = require('node:test');
const assert = require('node:assert/strict');
const {
  AppUpdater,
  compareSemver,
  isTrustedReleaseDownloadUrl,
  parseSha256Digest,
  parseSha256Sums,
  pickMacArm64Asset,
} = require('../dist-electron/desktop/electron/updater');

test('semver comparison, trusted GitHub URL policy, and asset checksum parsing enforce strict bounds', () => {
  assert.equal(compareSemver('0.1.0', '0.2.0'), -1);
  assert.equal(compareSemver('v0.2.0', '0.2.0'), 0);
  assert.equal(compareSemver('0.2.1', '0.2.0'), 1);
  assert.equal(compareSemver('0.2.0-beta.1', '0.2.0'), -1);

  assert.equal(isTrustedReleaseDownloadUrl('https://github.com/1122414/Lobuddy/releases/download/v0.2.0/Lobuddy-v0.2.0-darwin-arm64.zip'), true);
  assert.equal(isTrustedReleaseDownloadUrl('https://release-assets.githubusercontent.com/github-production-release-asset/123'), true);
  assert.equal(isTrustedReleaseDownloadUrl('http://github.com/1122414/Lobuddy/releases/download/v0.2.0/a.zip'), false);
  assert.equal(isTrustedReleaseDownloadUrl('https://evil.example.com/Lobuddy.zip'), false);
  assert.equal(isTrustedReleaseDownloadUrl('https://user:pass@github.com/a.zip'), false);

  const sha = 'a'.repeat(64);
  assert.equal(parseSha256Digest(`sha256:${sha.toUpperCase()}`), sha);
  assert.equal(parseSha256Digest('md5:1234'), undefined);
  assert.equal(parseSha256Sums(`${sha}  Lobuddy-v0.2.0-darwin-arm64.zip\n`, 'Lobuddy-v0.2.0-darwin-arm64.zip'), sha);

  const picked = pickMacArm64Asset({
    tag_name: 'v0.2.0',
    assets: [
      { name: 'notes.txt', browser_download_url: 'https://github.com/1122414/Lobuddy/releases/download/v0.2.0/notes.txt', size: 10 },
      { name: 'Lobuddy-v0.2.0-darwin-arm64.zip', browser_download_url: 'https://github.com/1122414/Lobuddy/releases/download/v0.2.0/Lobuddy-v0.2.0-darwin-arm64.zip', size: 12345, digest: `sha256:${sha}` },
      { name: 'SHA256SUMS.txt', browser_download_url: 'https://github.com/1122414/Lobuddy/releases/download/v0.2.0/SHA256SUMS.txt', size: 90 },
    ],
  });
  assert.ok(picked);
  assert.equal(picked.name, 'Lobuddy-v0.2.0-darwin-arm64.zip');
  assert.equal(picked.sha256, sha);
  assert.equal(picked.checksumsUrl, 'https://github.com/1122414/Lobuddy/releases/download/v0.2.0/SHA256SUMS.txt');
});

test('AppUpdater detects newer release, rejects untrusted redirects and rejects corrupted SHA-256 downloads', async () => {
  const events = [];
  const expectedSha = 'b'.repeat(64);
  let mode = 'corrupt';
  const fakeFetch = async url => {
    if (String(url).includes('/releases/latest')) {
      return new Response(JSON.stringify({
        tag_name: 'v0.2.0',
        name: 'Lobuddy v0.2.0',
        body: '新增远程更新与打字陪伴',
        html_url: 'https://github.com/1122414/Lobuddy/releases/tag/v0.2.0',
        published_at: '2026-12-03T03:00:00Z',
        assets: [{
          name: 'Lobuddy-v0.2.0-darwin-arm64.zip',
          browser_download_url: 'https://github.com/1122414/Lobuddy/releases/download/v0.2.0/Lobuddy-v0.2.0-darwin-arm64.zip',
          size: 5,
          digest: `sha256:${expectedSha}`,
        }],
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (mode === 'bad-redirect') {
      return new Response(null, { status: 302, headers: { location: 'https://evil.example.com/hijack.zip' } });
    }
    return new Response(Buffer.from('hello'), { status: 200, headers: { 'Content-Length': '5' } });
  };

  const updater = new AppUpdater({
    currentVersion: '0.1.0',
    isPackaged: false,
    execPath: process.execPath,
    fetchImpl: fakeFetch,
    onState: state => events.push(state.status),
  });

  const checked = await updater.checkForUpdates();
  assert.equal(checked.status, 'available');
  assert.equal(checked.latestVersion, '0.2.0');
  assert.equal(checked.assetName, 'Lobuddy-v0.2.0-darwin-arm64.zip');

  // Untrusted redirect must be blocked
  mode = 'bad-redirect';
  const badRedirect = await updater.downloadUpdate();
  assert.equal(badRedirect.status, 'error');
  assert.match(badRedirect.error, /受信任/);

  // SHA-256 mismatch must abort before extraction
  mode = 'corrupt';
  const badHash = await updater.downloadUpdate();
  assert.equal(badHash.status, 'error');
  assert.match(badHash.error, /SHA-256/);

  // Same version reports up-to-date
  const upToDateUpdater = new AppUpdater({
    currentVersion: '0.2.0',
    isPackaged: false,
    execPath: process.execPath,
    fetchImpl: fakeFetch,
    onState: () => undefined,
  });
  const latest = await upToDateUpdater.checkForUpdates();
  assert.equal(latest.status, 'up-to-date');
});

test('AppUpdater falls back to GitHub releases/latest redirect when REST API returns 403 rate limit', async () => {
  const sha = 'c'.repeat(64);
  const fakeFetch = async url => {
    const u = String(url);
    if (u.includes('api.github.com')) {
      return new Response(JSON.stringify({ message: 'API rate limit exceeded' }), { status: 403 });
    }
    if (u === 'https://github.com/1122414/Lobuddy/releases/latest') {
      return new Response(null, {
        status: 302,
        headers: { location: 'https://github.com/1122414/Lobuddy/releases/tag/v0.6.1' },
      });
    }
    if (u.endsWith('/SHA256SUMS.txt')) {
      return new Response(`${sha}  Lobuddy-v0.6.1-darwin-arm64.zip\n`, { status: 200 });
    }
    return new Response('Not found', { status: 404 });
  };

  const updater = new AppUpdater({
    currentVersion: '0.6.0',
    isPackaged: true,
    execPath: process.execPath,
    fetchImpl: fakeFetch,
    onState: () => undefined,
  });
  const checked = await updater.checkForUpdates();
  assert.equal(checked.status, 'available');
  assert.equal(checked.latestVersion, '0.6.1');
  assert.equal(checked.assetName, 'Lobuddy-v0.6.1-darwin-arm64.zip');
  assert.equal(checked.releaseUrl, 'https://github.com/1122414/Lobuddy/releases/tag/v0.6.1');
});
