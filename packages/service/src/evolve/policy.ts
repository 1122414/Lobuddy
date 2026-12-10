import { isAbsolute, normalize, relative, resolve, sep } from 'node:path';

/**
 * Immutable Kernel (Constitution):
 * Files & directories that Lobuddy's L3 Self-Evolution engine is STRICTLY forbidden
 * from modifying, overwriting, or deleting. Enforced in code, never solely by prompt.
 */
export const IMMUTABLE_KERNEL_RULES: readonly { pattern: string; reason: string; match: (relPosix: string) => boolean }[] = [
  {
    pattern: '.env* / credentials.json / *.db',
    reason: '禁止访问或修改凭据、密钥与本地数据库文件',
    match: p => /(?:^|\/)(?:\.env(?:\..*)?|credentials\.json|.*\.db(?:-.*)?)$/i.test(p),
  },
  {
    pattern: 'desktop/electron/credential-vault.ts',
    reason: '系统钥匙串与凭据存储模块不可修改',
    match: p => p === 'desktop/electron/credential-vault.ts',
  },
  {
    pattern: 'desktop/electron/evolve-watchdog.ts',
    reason: '自演进启动看门狗与崩溃自动回滚模块不可修改',
    match: p => p === 'desktop/electron/evolve-watchdog.ts',
  },
  {
    pattern: 'packages/service/src/evolve/**',
    reason: '自演进宪法策略与隔离执行引擎本身不可自改',
    match: p => p === 'packages/service/src/evolve' || p.startsWith('packages/service/src/evolve/'),
  },
  {
    pattern: 'packages/service/src/tools/(governed|files|commands|web|local|configure).ts',
    reason: '工具治理边界、路径沙箱、SSRF 防护与用户保护锁模块不可修改',
    match: p => /^packages\/service\/src\/tools\/(?:governed|files|commands|web|local|configure)\.ts$/.test(p),
  },
  {
    pattern: 'packages/service/src/tasks/approvals.ts',
    reason: '人工审批机制模块不可修改',
    match: p => p === 'packages/service/src/tasks/approvals.ts',
  },
  {
    pattern: 'packages/service/src/knowledge/gateway.ts',
    reason: '记忆写入网关模块不可修改',
    match: p => p === 'packages/service/src/knowledge/gateway.ts',
  },
  {
    pattern: 'scripts/ts/verify-*.mjs & packages/contracts/src/contracts.test.ts',
    reason: '固定验证门禁与契约测试集不可篡改',
    match: p => /^scripts\/ts\/verify-.*\.mjs$/.test(p) || p === 'packages/contracts/src/contracts.test.ts',
  },
  {
    pattern: 'migration/baseline/** & qualification/**',
    reason: '历史基线与原生依赖 provenance 清单不可修改',
    match: p => p.startsWith('migration/baseline/') || p.startsWith('qualification/'),
  },
  {
    pattern: 'AGENTS.md / package-lock.json / .git/**',
    reason: '项目宪法、锁文件与 Git 元数据不可修改',
    match: p => p === 'AGENTS.md' || p === 'package-lock.json' || p === '.git' || p.startsWith('.git/') || p.startsWith('.github/'),
  },
  {
    pattern: 'node_modules/** & dist/**',
    reason: '第三方依赖与编译产物不可直接手改',
    match: p => p.startsWith('node_modules/') || p.includes('/node_modules/') || /(?:^|\/)(?:dist|dist-electron|release)\//.test(p),
  },
];

export const IMMUTABLE_KERNEL_SUMMARY: readonly string[] = IMMUTABLE_KERNEL_RULES.map(
  rule => `${rule.pattern}（${rule.reason}）`,
);

export function normalizeRepoRelativePath(rawPath: string): string {
  const trimmed = rawPath.trim().replace(/\\/g, '/').replace(/^\/+/, '');
  if (!trimmed || trimmed.includes('\0')) throw Error('文件路径无效');
  if (isAbsolute(rawPath.trim())) throw Error('必须提供相对于仓库根目录的文件路径');
  const norm = normalize(trimmed).replace(/\\/g, '/');
  if (norm === '.' || norm === '..' || norm.startsWith('../') || norm.includes('/../')) {
    throw Error('禁止路径穿越仓库边界');
  }
  return norm;
}

export function assertPathReadable(rawPath: string): string {
  const rel = normalizeRepoRelativePath(rawPath);
  if (/(?:^|\/)(?:\.env(?:\..*)?|credentials\.json|.*\.db(?:-.*)?|\.git\/.*)$/i.test(rel)) {
    throw Error(`禁止读取敏感或受保护路径：${rel}`);
  }
  return rel;
}

export function assertPathMutable(rawPath: string): string {
  const rel = normalizeRepoRelativePath(rawPath);
  for (const rule of IMMUTABLE_KERNEL_RULES) {
    if (rule.match(rel)) {
      throw Error(`「${rel}」属于不可变内核（${rule.reason}），禁止自演进修改`);
    }
  }
  return rel;
}

export function resolveInsideRoot(rootDir: string, relPosixPath: string): string {
  const root = resolve(rootDir);
  const full = resolve(root, relPosixPath);
  const rel = relative(root, full);
  if (rel.startsWith('..') || isAbsolute(rel) || (rel && full !== root && !full.startsWith(root + sep))) {
    throw Error('解析路径超出隔离工作区边界');
  }
  return full;
}
