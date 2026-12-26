const { setTimeout: delay } = require('node:timers/promises');
const { writeFileSync, cpSync, symlinkSync } = require('node:fs');
const { resolve, join } = require('node:path');

// Isolate Chromium selection/storage as well as the business database. Keep the
// production entrypoint and app path, including its real permission handlers.
function isolatedDesktopArgs(directory, appPath = resolve(__dirname, '..'), fixture) {
  const bootstrap = join(directory, 'desktop-bootstrap.cjs');
  writeFileSync(bootstrap, `const { app } = require('electron');
app.setPath('userData', ${JSON.stringify(join(directory, 'electron'))});
app.setAppPath(${JSON.stringify(appPath)});
${fixture ? 'require('+JSON.stringify(fixture)+')();' : ''}
require(${JSON.stringify(resolve(__dirname, '../dist-electron/desktop/electron/main.js'))});
`, { mode: 0o600 });
  return [bootstrap];
}

// Offline UI tests use a temporary app root as well as private data and userData.
// Development startup otherwise reads the project's real .env and model binaries.
async function offlineOptions(root) {
  const { SECRET_FIELDS } = await import('@lobuddy/service');
  const appPath = join(root,'app/desktop');
  cpSync(resolve(__dirname,'../dist'), join(appPath,'dist'), {recursive:true});
  symlinkSync(resolve(__dirname,'../../packages'), join(root,'app/packages'), 'dir');
  return {
    args: [...isolatedDesktopArgs(root,appPath), '--use-mock-keychain'], cwd: root,
    env: {
      HOME: root, PATH: process.env.PATH, TMPDIR: require('node:os').tmpdir(),
      LOBUDDY_DATA_DIR: join(root,'data'), LOBUDDY_WORKSPACE: join(root,'workspace'),
      LOBUDDY_DISABLE_UPDATE_CHECK: '1', LOBUDDY_DISABLE_TYPING: '1', LOBUDDY_DISABLE_ACTIVITY_CAPTURE: '1',
      ...Object.fromEntries(SECRET_FIELDS.map(field => [field.toUpperCase(), 'synthetic-not-used'])),
    },
  };
}

// BrowserWindow creation precedes navigation. Resolve the owned surface by its
// complete URL so the always-first pet cannot be mistaken for the house or reader.
async function surface(app, name) {
  const url = 'lobuddy://app/index.html' + (name === 'manage' ? '' : '?surface=' + name);
  const until = Date.now() + 30000;
  while (Date.now() < until) {
    const page = app.windows().find(window => window.url() === url);
    if (page) {
      await page.waitForLoadState('domcontentloaded', { timeout:12000 });
      return page;
    }
    await delay(50);
  }
  throw Error(name + ' surface did not load');
}

async function openHouse(app) {
  const pet = await surface(app, 'pet');
  await pet.locator('.pet-touch').waitFor();
  await pet.evaluate(() => window.lobuddy.windowAction('manage'));
  const page = await surface(app, 'manage');
  await page.locator('.shell[data-view="daily-report"] .connection .connected').waitFor();
  return page;
}

async function openReader(app, source) {
  await source.evaluate(() => window.lobuddy.windowAction('reader'));
  const quick = await surface(app, 'quick');
  await quick.locator('[data-layout="reader"] .conversation').waitFor();
  return quick;
}

async function newConversation(quick) {
  await quick.getByRole('button', { name: '最近对话', exact: true }).click();
  await quick.getByRole('button', { name: '新对话', exact: true }).click();
  await quick.getByRole('group', { name: '快捷开场' }).waitFor();
}

module.exports = { isolatedDesktopArgs, offlineOptions, surface, openHouse, openReader, newConversation };
