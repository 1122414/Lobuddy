// Preserve Node's resolved dependency graph without relying on workspace hoisting.
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { access, cp, mkdir, readFile, realpath, symlink, readlink } from 'node:fs/promises';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';

const rawArgs = process.argv.slice(2);
const positional = [];
const excluded = new Set();
let pruneDarwinArm64 = false;

for (const arg of rawArgs) {
  if (arg === '--prune-darwin-arm64') {
    pruneDarwinArm64 = true;
  } else if (arg.startsWith('--exclude=')) {
    for (const item of arg.slice('--exclude='.length).split(',')) {
      const trimmed = item.trim();
      if (trimmed) excluded.add(trimmed);
    }
  } else {
    positional.push(arg);
  }
}

const [manifest, packageName, output] = positional;
if (!manifest || !packageName || !output) throw new Error('Expected MANIFEST PACKAGE OUTPUT');
const modules = resolve(output);
const copied = new Map();

function shouldKeepFile(pkgName, pkgDir, candidatePath) {
  if (candidatePath === join(pkgDir, 'node_modules')) return false;
  if (!pruneDarwinArm64) return true;
  const rel = relative(pkgDir, candidatePath).split(sep).join('/');
  if (!rel || rel === 'package.json') return true;
  const name = basename(candidatePath);
  const lower = name.toLowerCase();

  // Always preserve license / legal notice files.
  if (/^(license|notice|copying)/i.test(name)) return true;

  // Strip compile-time declarations, source maps, build info and non-license markdown docs.
  if (
    lower.endsWith('.map')
    || lower.endsWith('.d.ts')
    || lower.endsWith('.d.mts')
    || lower.endsWith('.d.cts')
    || lower.endsWith('.tsbuildinfo')
    || lower.endsWith('.md')
  ) {
    return false;
  }

  // Strip test files and raw TS sources from internal @lobuddy/* packages (dist/ is runtime).
  if (pkgName.startsWith('@lobuddy/')) {
    if (rel === 'src' || rel.startsWith('src/')) return false;
    if (/\.test\.(?:[cm]?js|ts)$/.test(lower)) return false;
  }

  // Keep only macOS arm64 native binaries inside onnxruntime-node.
  if (pkgName === 'onnxruntime-node') {
    if (/^bin\/napi-v\d+\/(?:win32|linux)(?:\/|$)/.test(rel)) return false;
    if (/^bin\/napi-v\d+\/darwin\/(?!arm64(?:\/|$))/.test(rel)) return false;
    if (rel === 'types' || rel.startsWith('types/')) return false;
  }

  // Keep only Node runtime bundles inside @huggingface/transformers (drop web/browser/src/types).
  if (pkgName === '@huggingface/transformers') {
    if (rel === 'src' || rel.startsWith('src/') || rel === 'types' || rel.startsWith('types/')) return false;
    if (/^dist\/(?:transformers\.(?:web|min)?\.(?:m?js|cjs)|transformers\.(?:m?js|js)|ort-wasm)/.test(rel)) return false;
  }

  // Keep only macOS arm64 prebuild inside koffi and drop C++ build sources/docs (preserve src/koffi/*.js runtime loader).
  if (pkgName === 'koffi') {
    if (/^build\/koffi\/(?!darwin_arm64(?:\/|$))/.test(rel)) return false;
    if (rel === 'vendor' || rel.startsWith('vendor/') || rel === 'doc' || rel.startsWith('doc/')) return false;
    if (rel.startsWith('src/') && /\.(?:c|cc|cpp|h|hh|hpp|hh|S|asm|txt|py|cmake|gyp)$/i.test(lower)) return false;
  }

  // Strip non-macOS-arm64 prebuilds generically across native addons.
  if (/^prebuilds\/(?:win32|linux|freebsd|openbsd|android|darwin[-_]x64)/i.test(rel)) return false;

  return true;
}

async function locate(name, from) {
  if (!/^(@[a-z0-9_.-]+\/)?[a-z0-9_.-]+$/i.test(name)) throw new Error('Invalid package name');
  for (const directory of createRequire(from).resolve.paths(name) ?? []) {
    const candidate = join(directory, name, 'package.json');
    try { await access(candidate); return await realpath(candidate); } catch { /* Continue Node lookup. */ }
  }
  throw new Error(`Missing runtime dependency: ${name}`);
}

async function link(target, path) {
  await mkdir(dirname(path), { recursive: true });
  const destination = relative(dirname(path), target);
  try { await symlink(destination, path, 'dir'); }
  catch (error) {
    if (error.code !== 'EEXIST' || await readlink(path) !== destination) throw error;
  }
}

async function copy(source) {
  if (copied.has(source)) return copied.get(source);
  if (copied.size >= 1000) throw new Error('Runtime dependency closure exceeds bound');
  const metadata = JSON.parse(await readFile(source, 'utf8'));
  const pkgName = typeof metadata.name === 'string' ? metadata.name : '';
  const pkgDir = dirname(source);
  // Installed location distinguishes equal versions with different peer resolutions.
  const lockRoot = resolve(manifest, '..');
  const identity = createHash('sha256').update(relative(lockRoot, source)).digest('hex').slice(0, 24);
  const target = join(modules, '.lobuddy-runtime', identity);
  copied.set(source, target);
  await mkdir(dirname(target), { recursive: true });
  await cp(pkgDir, target, {
    recursive: true,
    filter: candidate => shouldKeepFile(pkgName, pkgDir, candidate),
  });
  const dependencies = { ...metadata.dependencies, ...metadata.peerDependencies, ...metadata.optionalDependencies };
  for (const dependency of Object.keys(dependencies)) {
    if (excluded.has(dependency)) continue;
    const optional = Object.hasOwn(metadata.optionalDependencies ?? {}, dependency) || metadata.peerDependenciesMeta?.[dependency]?.optional;
    let resolved;
    try { resolved = await locate(dependency, source); }
    catch (error) { if (optional) continue; throw error; }
    await link(await copy(resolved), join(target, 'node_modules', dependency));
  }
  return target;
}

for (const name of packageName.split(',')) {
  if (excluded.has(name)) continue;
  await link(await copy(await locate(name, resolve(manifest))), join(modules, name));
}
console.log(`Copied ${copied.size} distinct runtime packages from the installed lock.`);
