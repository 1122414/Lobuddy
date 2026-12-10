import { accessSync, constants, createWriteStream, existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { mkdtemp } from 'node:fs/promises';
import { execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { promisify } from 'node:util';
import type { AppUpdateState } from '../../shared/desktop-api';

const execFileAsync = promisify(execFile);

export const UPDATE_REPO = '1122414/Lobuddy';
export const RELEASES_API_URL = `https://api.github.com/repos/${UPDATE_REPO}/releases/latest`;
export const RELEASES_LATEST_WEB_URL = `https://github.com/${UPDATE_REPO}/releases/latest`;
export const RELEASES_PAGE_URL = `https://github.com/${UPDATE_REPO}/releases`;
const EXPECTED_BUNDLE_ID = 'app.lobuddy.desktop';
const MAX_DOWNLOAD_BYTES = 1200 * 1024 * 1024;
const MAX_REDIRECTS = 5;

export interface GitHubReleaseAsset {
  name?: string;
  browser_download_url?: string;
  size?: number;
  digest?: string | null;
}

export interface GitHubReleasePayload {
  tag_name?: string;
  name?: string;
  body?: string;
  html_url?: string;
  published_at?: string;
  draft?: boolean;
  prerelease?: boolean;
  assets?: GitHubReleaseAsset[];
}

export interface ResolvedReleaseAsset {
  name: string;
  downloadUrl: string;
  size: number;
  sha256?: string;
  checksumsUrl?: string;
}

export function normalizeVersion(raw: string): string {
  return raw.trim().replace(/^v/i, '');
}

interface ParsedSemver {
  major: number;
  minor: number;
  patch: number;
  prerelease: string;
}

function parseSemver(raw: string): ParsedSemver | null {
  const clean = normalizeVersion(raw);
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?/.exec(clean);
  if (!match) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] ?? '',
  };
}

export function compareSemver(a: string, b: string): number {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) {
    const na = normalizeVersion(a);
    const nb = normalizeVersion(b);
    return na === nb ? 0 : na < nb ? -1 : 1;
  }
  if (pa.major !== pb.major) return pa.major < pb.major ? -1 : 1;
  if (pa.minor !== pb.minor) return pa.minor < pb.minor ? -1 : 1;
  if (pa.patch !== pb.patch) return pa.patch < pb.patch ? -1 : 1;
  if (!pa.prerelease && !pb.prerelease) return 0;
  if (!pa.prerelease) return 1;
  if (!pb.prerelease) return -1;
  return pa.prerelease === pb.prerelease ? 0 : pa.prerelease < pb.prerelease ? -1 : 1;
}

export function isTrustedReleaseDownloadUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.port) return false;
    const host = parsed.hostname.toLowerCase();
    return (
      host === 'github.com'
      || host === 'api.github.com'
      || host === 'objects.githubusercontent.com'
      || host === 'release-assets.githubusercontent.com'
      || host.endsWith('.githubusercontent.com')
    );
  } catch {
    return false;
  }
}

export function parseSha256Digest(raw: string | null | undefined): string | undefined {
  if (!raw) return undefined;
  const match = /^sha256:([a-f0-9]{64})$/i.exec(raw.trim());
  return match ? match[1]!.toLowerCase() : undefined;
}

export function parseSha256Sums(content: string, assetName: string): string | undefined {
  for (const line of content.split(/\r?\n/)) {
    const match = /^([a-f0-9]{64})\s+\*?(.+)$/i.exec(line.trim());
    if (match && match[2]!.trim() === assetName) {
      return match[1]!.toLowerCase();
    }
  }
  return undefined;
}

export function pickMacArm64Asset(release: GitHubReleasePayload): ResolvedReleaseAsset | null {
  const assets = Array.isArray(release.assets) ? release.assets : [];
  const checksums = assets.find(
    item => typeof item.name === 'string' && /^sha256sums(?:\.txt)?$/i.test(item.name) && typeof item.browser_download_url === 'string' && isTrustedReleaseDownloadUrl(item.browser_download_url),
  );
  const candidate = assets.find(item => {
    if (typeof item.name !== 'string' || typeof item.browser_download_url !== 'string') return false;
    const lower = item.name.toLowerCase();
    if (!lower.endsWith('.zip')) return false;
    if (!isTrustedReleaseDownloadUrl(item.browser_download_url)) return false;
    return lower.includes('darwin-arm64') || (lower.includes('arm64') && (lower.includes('mac') || lower.includes('darwin')));
  });
  if (!candidate || !candidate.name || !candidate.browser_download_url) return null;
  return {
    name: candidate.name,
    downloadUrl: candidate.browser_download_url,
    size: typeof candidate.size === 'number' && Number.isFinite(candidate.size) && candidate.size >= 0 ? candidate.size : 0,
    sha256: parseSha256Digest(candidate.digest),
    checksumsUrl: checksums?.browser_download_url,
  };
}

export function resolvePackagedAppBundlePath(execPath: string, isPackaged: boolean): string | null {
  if (process.platform !== 'darwin' || !isPackaged || !execPath) return null;
  const bundlePath = resolve(dirname(execPath), '../..');
  if (!bundlePath.endsWith('.app')) return null;
  if (!existsSync(join(bundlePath, 'Contents/Info.plist'))) return null;
  return bundlePath;
}

function isWritableBundle(bundlePath: string | null): boolean {
  if (!bundlePath) return false;
  try {
    accessSync(dirname(bundlePath), constants.W_OK);
    accessSync(bundlePath, constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

async function fetchTrusted(
  url: string,
  headers: Record<string, string>,
  signal: AbortSignal,
  fetchImpl: typeof fetch,
): Promise<Response> {
  let current = url;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    if (!isTrustedReleaseDownloadUrl(current)) {
      throw Error('更新下载地址不在受信任的 GitHub 域名范围内');
    }
    const response = await fetchImpl(current, {
      headers,
      redirect: 'manual',
      signal,
    });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (!location) throw Error('更新重定向缺少目标地址');
      current = new URL(location, current).href;
      continue;
    }
    if (!response.ok) {
      throw Error(`更新服务返回状态 ${response.status}`);
    }
    return response;
  }
  throw Error('更新下载重定向次数过多');
}

async function fetchLatestReleaseViaRedirect(
  userAgent: string,
  signal: AbortSignal,
  fetchImpl: typeof fetch,
): Promise<GitHubReleasePayload> {
  const response = await fetchImpl(RELEASES_LATEST_WEB_URL, {
    headers: { 'User-Agent': userAgent },
    redirect: 'manual',
    signal,
  });
  let targetUrl = response.headers.get('location') || '';
  if (!targetUrl && response.ok && response.url) {
    targetUrl = response.url;
  }
  if (!targetUrl) {
    throw Error(`更新页面返回状态 ${response.status}，未解析到最新版本标签`);
  }
  const resolved = new URL(targetUrl, RELEASES_LATEST_WEB_URL).href;
  if (!isTrustedReleaseDownloadUrl(resolved)) {
    throw Error('更新发布页地址不在受信任的 GitHub 域名范围内');
  }
  const tagMatch = /\/releases\/tag\/([^/?#]+)/i.exec(resolved);
  const tag = tagMatch ? decodeURIComponent(tagMatch[1]!) : '';
  if (!tag) throw Error('未能从 GitHub 发布页解析最新版本号');

  const checksumsUrl = `https://github.com/${UPDATE_REPO}/releases/download/${encodeURIComponent(tag)}/SHA256SUMS.txt`;
  let assetName = `Lobuddy-${tag}-darwin-arm64.zip`;
  let sha256: string | undefined;
  try {
    const sumsResp = await fetchTrusted(checksumsUrl, { 'User-Agent': userAgent }, signal, fetchImpl);
    const sumsText = await sumsResp.text();
    for (const line of sumsText.split(/\r?\n/)) {
      const m = /^([a-f0-9]{64})\s+\*?(.+\.zip)$/i.exec(line.trim());
      if (m && m[2]!.toLowerCase().includes('arm64')) {
        sha256 = m[1]!.toLowerCase();
        assetName = m[2]!.trim();
        break;
      }
    }
  } catch {
    /* Optional checksum fetch fallback; default asset name still applies. */
  }

  return {
    tag_name: tag,
    name: `Lobuddy ${tag}`,
    body: '',
    html_url: resolved,
    assets: [
      {
        name: assetName,
        browser_download_url: `https://github.com/${UPDATE_REPO}/releases/download/${encodeURIComponent(tag)}/${encodeURIComponent(assetName)}`,
        size: 0,
        digest: sha256 ? `sha256:${sha256}` : null,
      },
      {
        name: 'SHA256SUMS.txt',
        browser_download_url: checksumsUrl,
        size: 0,
      },
    ],
  };
}

export interface AppUpdaterOptions {
  currentVersion: string;
  isPackaged: boolean;
  execPath: string;
  onState: (state: AppUpdateState) => void;
  fetchImpl?: typeof fetch;
  apiUrl?: string;
}

export class AppUpdater {
  private state: AppUpdateState;
  private latestAsset: ResolvedReleaseAsset | null = null;
  private stageDir: string | null = null;
  private downloadedZipPath: string | null = null;
  private stagedAppPath: string | null = null;
  private inflightCheck?: Promise<AppUpdateState>;
  private inflightDownload?: Promise<AppUpdateState>;
  private readonly fetchImpl: typeof fetch;
  private readonly apiUrl: string;

  constructor(private readonly options: AppUpdaterOptions) {
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.apiUrl = options.apiUrl ?? RELEASES_API_URL;
    const installPath = resolvePackagedAppBundlePath(options.execPath, options.isPackaged);
    this.state = {
      currentVersion: normalizeVersion(options.currentVersion || '0.0.0'),
      isPackaged: options.isPackaged,
      installPath,
      canAutoInstall: process.platform === 'darwin' && isWritableBundle(installPath),
      repo: UPDATE_REPO,
      status: 'idle',
      releaseUrl: RELEASES_PAGE_URL,
    };
  }

  getState(): AppUpdateState {
    return { ...this.state };
  }

  getDownloadedPath(): string | null {
    return this.stagedAppPath || this.downloadedZipPath;
  }

  private updateState(patch: Partial<AppUpdateState>): AppUpdateState {
    this.state = { ...this.state, ...patch };
    this.options.onState({ ...this.state });
    return this.getState();
  }

  async checkForUpdates(): Promise<AppUpdateState> {
    if (this.inflightCheck) return this.inflightCheck;
    if (this.state.status === 'downloading' || this.state.status === 'verifying' || this.state.status === 'installing') {
      return this.getState();
    }
    this.inflightCheck = (async () => {
      this.updateState({ status: 'checking', error: undefined });
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 15_000);
      try {
        const userAgent = `Lobuddy-Updater/${this.state.currentVersion}`;
        let release: GitHubReleasePayload;
        try {
          const response = await fetchTrusted(
            this.apiUrl,
            {
              Accept: 'application/vnd.github+json',
              'User-Agent': userAgent,
            },
            controller.signal,
            this.fetchImpl,
          );
          release = (await response.json()) as GitHubReleasePayload;
        } catch (apiError) {
          const msg = apiError instanceof Error ? apiError.message : '';
          if (msg.includes('403') || msg.includes('429')) {
            release = await fetchLatestReleaseViaRedirect(userAgent, controller.signal, this.fetchImpl);
          } else {
            throw apiError;
          }
        }
        const latestVersion = normalizeVersion(release.tag_name || '');
        if (!latestVersion) throw Error('未获取到有效的发布版本号');
        const asset = pickMacArm64Asset(release);
        this.latestAsset = asset;
        const isNewer = compareSemver(this.state.currentVersion, latestVersion) < 0;
        const releaseUrl = release.html_url && isTrustedReleaseDownloadUrl(release.html_url)
          ? release.html_url
          : RELEASES_PAGE_URL;
        const checkedAt = new Date().toISOString();

        if (!isNewer) {
          return this.updateState({
            status: 'up-to-date',
            latestVersion,
            releaseName: release.name || `v${latestVersion}`,
            releaseNotes: (release.body || '').trim().slice(0, 4000),
            releaseUrl,
            publishedAt: release.published_at,
            assetName: asset?.name,
            assetSize: asset?.size,
            checkedAt,
            error: undefined,
          });
        }

        if (!asset) {
          return this.updateState({
            status: 'error',
            latestVersion,
            releaseName: release.name || `v${latestVersion}`,
            releaseNotes: (release.body || '').trim().slice(0, 4000),
            releaseUrl,
            publishedAt: release.published_at,
            checkedAt,
            error: `发现新版本 v${latestVersion}，但发布页暂未包含 macOS arm64 安装包。`,
          });
        }

        const alreadyReady = Boolean(
          this.stagedAppPath && existsSync(this.stagedAppPath) && this.state.assetName === asset.name,
        );
        return this.updateState({
          status: alreadyReady ? 'ready' : 'available',
          latestVersion,
          releaseName: release.name || `v${latestVersion}`,
          releaseNotes: (release.body || '').trim().slice(0, 4000),
          releaseUrl,
          publishedAt: release.published_at,
          assetName: asset.name,
          assetSize: asset.size,
          checkedAt,
          error: undefined,
        });
      } catch (error) {
        const message = error instanceof Error && error.name === 'AbortError'
          ? '连接 GitHub 检查更新超时，请稍后重试。'
          : `检查更新失败：${error instanceof Error ? error.message : '网络暂不可达'}`;
        return this.updateState({
          status: 'error',
          checkedAt: new Date().toISOString(),
          error: message,
        });
      } finally {
        clearTimeout(timeout);
        this.inflightCheck = undefined;
      }
    })();
    return this.inflightCheck;
  }

  async downloadUpdate(): Promise<AppUpdateState> {
    if (this.inflightDownload) return this.inflightDownload;
    if (!this.latestAsset) {
      const checked = await this.checkForUpdates();
      if (checked.status !== 'available' || !this.latestAsset) return checked;
    }
    const asset = this.latestAsset!;
    this.inflightDownload = (async () => {
      this.cleanupStage();
      const stageDir = await mkdtemp(join(tmpdir(), 'lobuddy-update-'));
      this.stageDir = stageDir;
      const zipPath = join(stageDir, asset.name.replace(/[^A-Za-z0-9._-]/g, '_'));
      const extractDir = join(stageDir, 'extracted');
      mkdirSync(extractDir, { recursive: true });
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 10 * 60 * 1000);

      try {
        this.updateState({
          status: 'downloading',
          downloadedBytes: 0,
          progress: 0,
          error: undefined,
        });

        let expectedSha = asset.sha256;
        if (!expectedSha && asset.checksumsUrl) {
          try {
            const sumsResp = await fetchTrusted(
              asset.checksumsUrl,
              { 'User-Agent': `Lobuddy-Updater/${this.state.currentVersion}` },
              controller.signal,
              this.fetchImpl,
            );
            expectedSha = parseSha256Sums(await sumsResp.text(), asset.name);
          } catch {
            /* Optional checksum file failure falls back to bundle verification. */
          }
        }

        const response = await fetchTrusted(
          asset.downloadUrl,
          {
            Accept: 'application/octet-stream',
            'User-Agent': `Lobuddy-Updater/${this.state.currentVersion}`,
          },
          controller.signal,
          this.fetchImpl,
        );
        if (!response.body) throw Error('更新包响应为空');

        const totalBytes = Number(response.headers.get('content-length') || asset.size || 0);
        const hash = createHash('sha256');
        const out = createWriteStream(zipPath, { mode: 0o600 });
        let downloaded = 0;
        let lastEmitAt = 0;

        try {
          const reader = response.body.getReader();
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            downloaded += value.byteLength;
            if (downloaded > MAX_DOWNLOAD_BYTES) {
              throw Error('更新包体积超过安全限制');
            }
            hash.update(value);
            if (!out.write(value)) {
              await new Promise<void>(resolveDrain => out.once('drain', resolveDrain));
            }
            const now = Date.now();
            if (now - lastEmitAt >= 180) {
              lastEmitAt = now;
              const progress = totalBytes > 0 ? Math.min(99, Math.round((downloaded / totalBytes) * 100)) : 0;
              this.updateState({
                status: 'downloading',
                downloadedBytes: downloaded,
                assetSize: totalBytes || asset.size,
                progress,
              });
            }
          }
        } finally {
          await new Promise<void>((resolveEnd, rejectEnd) => {
            out.on('error', rejectEnd);
            out.end(() => resolveEnd());
          });
        }

        this.downloadedZipPath = zipPath;
        this.updateState({
          status: 'verifying',
          downloadedBytes: downloaded,
          assetSize: totalBytes || downloaded,
          progress: 100,
        });

        const actualSha = hash.digest('hex');
        if (expectedSha && actualSha !== expectedSha) {
          throw Error('更新包 SHA-256 校验不匹配，已中止安装');
        }

        if (process.platform === 'darwin') {
          await execFileAsync('/usr/bin/ditto', ['-x', '-k', zipPath, extractDir], { timeout: 120_000 });
          const appEntry = readdirSync(extractDir).find(name => name.endsWith('.app'));
          if (!appEntry) throw Error('更新压缩包中未找到 .app 应用目录');
          const extractedApp = join(extractDir, appEntry);
          const exePath = join(extractedApp, 'Contents/MacOS/Lobuddy');
          const plistPath = join(extractedApp, 'Contents/Info.plist');
          const dshPath = join(extractedApp, 'Contents/Resources/app/assets/dsh-runtime');
          if (!existsSync(exePath) || !statSync(exePath).isFile() || !existsSync(plistPath) || !existsSync(dshPath)) {
            throw Error('更新包结构校验未通过，已拒绝安装');
          }
          const { stdout } = await execFileAsync('/usr/bin/plutil', ['-extract', 'CFBundleIdentifier', 'raw', plistPath], { timeout: 10_000 });
          if (stdout.trim() !== EXPECTED_BUNDLE_ID) {
            throw Error(`更新包应用标识不匹配（${stdout.trim()}），已拒绝安装`);
          }
          this.stagedAppPath = extractedApp;
        }

        return this.updateState({
          status: 'ready',
          downloadedBytes: downloaded,
          progress: 100,
          error: undefined,
        });
      } catch (error) {
        this.cleanupStage();
        const message = error instanceof Error && error.name === 'AbortError'
          ? '下载更新超时，请检查网络后重试。'
          : `下载或校验更新失败：${error instanceof Error ? error.message : '未知错误'}`;
        return this.updateState({
          status: 'error',
          progress: undefined,
          error: message,
        });
      } finally {
        clearTimeout(timeout);
        this.inflightDownload = undefined;
      }
    })();
    return this.inflightDownload;
  }

  installAndRestart(onQuit: () => void): { started: boolean } {
    if (
      process.platform !== 'darwin'
      || !this.state.canAutoInstall
      || !this.state.installPath
      || !this.stagedAppPath
      || !this.stageDir
      || !existsSync(this.stagedAppPath)
    ) {
      return { started: false };
    }

    const scriptPath = join(this.stageDir, 'apply-update.sh');
    const script = [
      '#!/bin/sh',
      'set -eu',
      'PID="$1"',
      'STAGED="$2"',
      'TARGET="$3"',
      'STAGE_DIR="$4"',
      'BACKUP="${TARGET}.update-backup.$$"',
      'i=0',
      'while kill -0 "$PID" 2>/dev/null; do',
      '  i=$((i + 1))',
      '  if [ "$i" -ge 150 ]; then',
      '    exit 1',
      '  fi',
      '  sleep 0.1',
      'done',
      'mv "$TARGET" "$BACKUP"',
      'if mv "$STAGED" "$TARGET"; then',
      '  xattr -dr com.apple.quarantine "$TARGET" 2>/dev/null || true',
      '  rm -rf "$BACKUP" "$STAGE_DIR" 2>/dev/null || true',
      '  /usr/bin/open "$TARGET"',
      'else',
      '  mv "$BACKUP" "$TARGET" 2>/dev/null || true',
      '  exit 1',
      'fi',
      '',
    ].join('\n');
    writeFileSync(scriptPath, script, { mode: 0o700 });
    this.updateState({ status: 'installing', error: undefined });

    const child = spawn(
      '/bin/sh',
      [scriptPath, String(process.pid), this.stagedAppPath, this.state.installPath, this.stageDir],
      { detached: true, stdio: 'ignore' },
    );
    child.unref();
    onQuit();
    return { started: true };
  }

  cleanupStage(): void {
    if (this.stageDir && existsSync(this.stageDir)) {
      try {
        rmSync(this.stageDir, { recursive: true, force: true });
      } catch {
        /* Best-effort cleanup of temp staging dir. */
      }
    }
    this.stageDir = null;
    this.downloadedZipPath = null;
    this.stagedAppPath = null;
  }
}
