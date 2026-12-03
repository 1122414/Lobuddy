import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm, rename } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
const execute = promisify(execFile);
test('runtime copy preserves shared dependencies, cycles and nested versions after relocation', async () => {
  const temporary = await mkdtemp(join(tmpdir(), 'lobuddy-copy-test-'));
  const source = join(temporary, 'source');
  const target = join(temporary, 'target');
  const relocated = join(temporary, 'relocated');
  const make = async (path, metadata, code) => {
    await mkdir(path, { recursive: true });
    await writeFile(join(path, 'package.json'), JSON.stringify({ version: '1.0.0', main: 'index.cjs', ...metadata }));
    await writeFile(join(path, 'index.cjs'), code);
  };
  try {
    await make(source, { name: 'fixture' }, '');
    await make(join(source, 'node_modules/a'), { name: 'a', dependencies: { b: '*', c: '*' },
      optionalDependencies: { absent: '*' } }, 'exports.result=()=>[require("b").version,require("c"),require("b").cycle()];');
    await make(join(source, 'node_modules/b'), { name: 'b', dependencies: { a: '*' } },
      'exports.version=1; exports.cycle=()=>typeof require("a").result;');
    await make(join(source, 'node_modules/c'), { name: 'c', dependencies: { b: '*' } }, 'module.exports=require("b").version;');
    await make(join(source, 'node_modules/c/node_modules/b'), { name: 'b', version: '2.0.0' }, 'exports.version=2;');
    const copied = await execute(process.execPath, [fileURLToPath(new URL('./copy-runtime-dependencies.mjs', import.meta.url)),
      join(source, 'package.json'), 'a,c', join(target, 'node_modules')]);
    assert.match(copied.stdout, /Copied 4 distinct/);
    await writeFile(join(target, 'probe.cjs'), 'console.log(JSON.stringify([require("a").result(),require("c")]));');
    await rename(target, relocated);
    await rm(source, { recursive: true });
    const result = await execute(process.execPath, [join(relocated, 'probe.cjs')], { cwd: relocated });
    assert.deepEqual(JSON.parse(result.stdout), [[1, 2, 'function'],2]);
  } finally { await rm(temporary, { recursive: true, force: true }); }
});

test('runtime copy supports --exclude and --prune-darwin-arm64 while keeping runtime files and licenses', async () => {
  const temporary = await mkdtemp(join(tmpdir(), 'lobuddy-copy-prune-'));
  const source = join(temporary, 'source');
  const target = join(temporary, 'target');
  try {
    await mkdir(join(source, 'node_modules/app-pkg/prebuilds/win32-x64'), { recursive: true });
    await mkdir(join(source, 'node_modules/app-pkg/prebuilds/darwin-arm64'), { recursive: true });
    await mkdir(join(source, 'node_modules/skip-pkg'), { recursive: true });
    await writeFile(join(source, 'package.json'), JSON.stringify({ name: 'fixture', version: '1.0.0' }));
    await writeFile(join(source, 'node_modules/app-pkg/package.json'), JSON.stringify({ name: 'app-pkg', version: '1.0.0', main: 'index.cjs', dependencies: { 'skip-pkg': '*' } }));
    await writeFile(join(source, 'node_modules/app-pkg/index.cjs'), 'exports.ok = true;');
    await writeFile(join(source, 'node_modules/app-pkg/index.cjs.map'), '{}');
    await writeFile(join(source, 'node_modules/app-pkg/index.d.ts'), 'export const ok: boolean;');
    await writeFile(join(source, 'node_modules/app-pkg/README.md'), '# readme');
    await writeFile(join(source, 'node_modules/app-pkg/LICENSE.md'), 'MIT');
    await writeFile(join(source, 'node_modules/app-pkg/prebuilds/win32-x64/native.node'), 'win');
    await writeFile(join(source, 'node_modules/app-pkg/prebuilds/darwin-arm64/native.node'), 'mac');
    await writeFile(join(source, 'node_modules/skip-pkg/package.json'), JSON.stringify({ name: 'skip-pkg', version: '1.0.0' }));

    const copied = await execute(process.execPath, [
      fileURLToPath(new URL('./copy-runtime-dependencies.mjs', import.meta.url)),
      join(source, 'package.json'),
      'app-pkg',
      join(target, 'node_modules'),
      '--exclude=skip-pkg',
      '--prune-darwin-arm64',
    ]);
    assert.match(copied.stdout, /Copied 1 distinct/);
    const probe = await execute(process.execPath, [
      '-e',
      `const fs=require('node:fs'),p=require('node:path'),d=fs.realpathSync(${JSON.stringify(join(target, 'node_modules/app-pkg'))}); console.log(JSON.stringify({ ok: require(d).ok, map: fs.existsSync(p.join(d,'index.cjs.map')), dts: fs.existsSync(p.join(d,'index.d.ts')), readme: fs.existsSync(p.join(d,'README.md')), license: fs.existsSync(p.join(d,'LICENSE.md')), win: fs.existsSync(p.join(d,'prebuilds/win32-x64/native.node')), mac: fs.existsSync(p.join(d,'prebuilds/darwin-arm64/native.node')) }));`,
    ]);
    assert.deepEqual(JSON.parse(probe.stdout), { ok: true, map: false, dts: false, readme: false, license: true, win: false, mac: true });
  } finally { await rm(temporary, { recursive: true, force: true }); }
});
