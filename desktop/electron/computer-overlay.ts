import { BrowserWindow, screen } from 'electron';
import type { GuideVisual } from './guide';
import { guideLayout } from './guide-layout';

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function safeDataImageUrl(url?: string | null): string {
  if (!url || !/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(url)) return '';
  return url;
}

export type ClickEffectKind = 'click' | 'double_click' | 'right_click' | 'drag' | 'type';

/**
 * Manages Codex-style visual overlays for active macOS Computer Use:
 * 1. Top-center control banner with a single clickable "停止" kill button.
 * 2. Controlled-app top-left mini-pet corner badge pinned to the active target window.
 * 3. Instant click/input ripple + bouncing custom mini-pet indicator at the exact target coordinate.
 *
 * All windows enable `setContentProtection(true)` so screenshots never capture the overlays.
 */
export class ComputerUseOverlay {
  private guideWin?: BrowserWindow;
  private barWin?: BrowserWindow;
  private barVisible = false;
  private badgeWin?: BrowserWindow;
  private badgeVisible = false;
  private cursorWin?: BrowserWindow;
  private cursorVisible = false;
  private cursorPetUrl = '';
  private clickWin?: BrowserWindow;
  private clickHideTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly onStopClick: () => void) {}

  hideGuide():void {
    if (this.guideWin && !this.guideWin.isDestroyed()) this.guideWin.destroy();
    this.guideWin = undefined;
  }

  async prepareGuide({target,pet,support}:GuideVisual):Promise<()=>boolean> {
    this.hideGuide();
    const area = target ? screen.getDisplayMatching(target).workArea : screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
    const layout = target && guideLayout(target,area);
    if (target && !layout) return () => false;
    const bounds = layout?.bounds ?? {x:Math.round(area.x+(area.width-208)/2),y:area.y+18,width:208,height:50};
    const win = this.guideWin = new BrowserWindow({
      ...bounds,frame:false,transparent:true,focusable:false,skipTaskbar:true,show:false,
      resizable:false,movable:false,hasShadow:false,alwaysOnTop:true,acceptFirstMouse:false,
      webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false,javascript:false},
    });
    win.setIgnoreMouseEvents(true);
    win.setContentProtection(true);
    win.setAlwaysOnTop(true,'screen-saver');
    win.setVisibleOnAllWorkspaces(true,{visibleOnFullScreen:true});
    win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
    win.webContents.on('will-navigate',event=>event.preventDefault());
    const url = safeDataImageUrl(pet);
    const icon = url ? `<img alt="" src="${url}">` : '<i></i>';
    const ring = layout?.ring, avatar = layout?.pet;
    const graphic = ring && avatar ? `
      <div id="ring" style="left:${ring.x}px;top:${ring.y}px;width:${ring.width}px;height:${ring.height}px"></div>
      <div id="companion" style="left:${avatar.x}px;top:${avatar.y}px;width:${avatar.size}px;height:${avatar.size}px">
        <div id="pointer" style="transform:rotate(${avatar.angle}deg)"></div>${icon}
      </div>` : `<div id="wait">${icon}<b>切回目标窗口</b><kbd>Esc</kbd></div>`;
    const html = `<!doctype html><html lang="zh"><head><meta charset="utf-8">
      <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:">
      <title>Lobuddy Guide</title><style>
      *{box-sizing:border-box}html,body{margin:0;background:transparent;overflow:hidden;pointer-events:none}
      #ring{position:absolute;border:3px solid #ffbf4a;border-radius:14px;
        box-shadow:0 0 0 1.5px #452f18bd,inset 0 0 0 1px #452f18ad,0 0 0 3px #fff9;
        animation:mark .32s cubic-bezier(.2,.8,.3,1)}
      #companion{position:absolute;display:grid;place-items:center;border-radius:50%;background:#fffbec;
        box-shadow:0 0 0 2px #ffbf4a,0 0 0 3px #452f18bd,0 3px 6px #0003;animation:arrive .34s ease-out}
      img{display:block;width:92%;height:92%;object-fit:contain;image-rendering:pixelated}
      i{display:block;width:19px;height:17px;border-radius:60% 60% 50% 50%;background:#264a42}
      #pointer{position:absolute;inset:0}
      #pointer:before{content:"";position:absolute;top:calc(50% - 5px);left:-11px;width:10px;height:10px;
        background:#ffbf4a;clip-path:polygon(0 50%,100% 0,100% 100%)}
      #wait{margin:4px auto;width:194px;height:40px;display:flex;align-items:center;justify-content:center;gap:10px;
        font:13px -apple-system,sans-serif;background:#18382ff2;color:#fff;border:1px solid #ffffff45;border-radius:20px}
      #wait img{width:28px;height:28px}kbd{padding:1px 5px;font:11px -apple-system,sans-serif;border:1px solid #fff6;border-radius:5px}
      @keyframes mark{from{transform:scale(1.12);opacity:.5}}@keyframes arrive{from{transform:translateY(7px);opacity:.25}}
      body.brief #ring,body.brief #companion{animation:none}
      body.step #ring{animation:mark .32s cubic-bezier(.2,.8,.3,1),remind .7s ease 4s}
      @keyframes remind{50%{transform:scale(1.04)}}
      @media(prefers-reduced-motion:reduce){#ring,#companion,body.step #ring{animation:none}}
      </style></head><body class="${support==='brief' ? 'brief' : support==='step' ? 'step' : 'normal'}">${graphic}</body></html>`;
    await win.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent(html));
    return () => {
      if (this.guideWin !== win || win.isDestroyed()) return false;
      const actual = win.getBounds();
      if (actual.x !== bounds.x || actual.y !== bounds.y) return false;
      win.showInactive();
      return true;
    };
  }

  show(params: { companionName?: string; appName?: string; reason?: string; petIconDataUrl?: string | null }): void {
    const label = params.companionName || 'Lobuddy';
    const appPart = params.appName ? ` [${params.appName}]` : '';
    const reasonPart = params.reason ? ` · ${params.reason}` : '';
    const text = `${label} 正在操作你的 Mac${appPart}${reasonPart}`;
    const avatar = safeDataImageUrl(params.petIconDataUrl);

    if (!this.barWin || this.barWin.isDestroyed()) {
      const display = screen.getPrimaryDisplay();
      const width = Math.min(700, Math.max(480, display.workArea.width - 80));
      const height = 52;
      const x = Math.round(display.workArea.x + (display.workArea.width - width) / 2);
      const y = Math.round(display.workArea.y + 10);

      const win = new BrowserWindow({
        width,
        height,
        x,
        y,
        frame: false,
        transparent: true,
        resizable: false,
        movable: false,
        focusable: false,
        skipTaskbar: true,
        hasShadow: false,
        alwaysOnTop: true,
        show: false,
        webPreferences: {
          sandbox: true,
          contextIsolation: true,
          nodeIntegration: false,
        },
      });
      win.setAlwaysOnTop(true, 'screen-saver');
      win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
      win.setContentProtection(true);
      win.webContents.on('will-navigate', (event, url) => {
        event.preventDefault();
        if (url === 'lobuddy-overlay://stop') {
          this.onStopClick();
        }
      });
      win.on('closed', () => {
        this.barWin = undefined;
        this.barVisible = false;
      });
      this.barWin = win;
    }

    const avatarHtml = avatar
      ? `<img class="avatar" src="${avatar}" alt="" />`
      : `<span class="dot"></span>`;

    const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  html, body {
    margin: 0; padding: 0; width: 100%; height: 100%;
    background: transparent; overflow: hidden;
    font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif;
    user-select: none; -webkit-user-select: none;
  }
  .bar {
    box-sizing: border-box;
    height: 40px;
    margin: 6px 8px;
    padding: 0 10px 0 10px;
    border-radius: 999px;
    background: rgba(16, 20, 32, 0.90);
    border: 1px solid rgba(139, 178, 255, 0.56);
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.34), 0 0 0 1px rgba(255, 255, 255, 0.06) inset;
    color: #f4f7ff;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    font-size: 12.5px;
  }
  .left {
    display: flex; align-items: center; gap: 8px;
    min-width: 0; flex: 1;
  }
  .avatar {
    width: 24px; height: 24px; border-radius: 50%;
    object-fit: cover; flex-shrink: 0;
    border: 1.5px solid rgba(96, 165, 250, 0.85);
    box-shadow: 0 0 8px rgba(96, 165, 250, 0.55);
  }
  .dot {
    width: 8px; height: 8px; border-radius: 50%;
    background: #60a5fa;
    box-shadow: 0 0 10px #60a5fa;
    flex-shrink: 0;
  }
  .title {
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
    font-weight: 500;
  }
  .hint {
    font-size: 11px; color: rgba(212, 224, 255, 0.72);
    white-space: nowrap; flex-shrink: 0;
  }
  .stop {
    display: inline-flex; align-items: center; justify-content: center;
    height: 26px; padding: 0 12px;
    border-radius: 999px;
    background: rgba(244, 63, 94, 0.92);
    color: #fff; font-size: 12px; font-weight: 600;
    text-decoration: none; flex-shrink: 0; cursor: pointer;
  }
  .stop:hover { background: #e11d48; }
</style>
</head>
<body>
  <div class="bar">
    <div class="left">
      ${avatarHtml}
      <span class="title">${escapeHtml(text)}</span>
    </div>
    <span class="hint">独立虚拟光标 · 实体鼠标自由用 · 按 Esc 停止</span>
    <a class="stop" href="lobuddy-overlay://stop">停止</a>
  </div>
</body>
</html>`;

    void this.barWin.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`).catch(() => undefined);
    if (!this.barVisible) {
      this.barWin.showInactive();
      this.barVisible = true;
    }
  }

  /**
   * Pins a click-through mini-pet badge right at the top-left corner of the controlled app's window.
   */
  showTargetBadge(params: {
    appName: string;
    bounds: { x: number; y: number; width: number; height: number };
    petIconDataUrl?: string | null;
  }): void {
    const appName = params.appName.trim();
    if (!appName || params.bounds.width < 40 || params.bounds.height < 40) return;

    const display = screen.getDisplayNearestPoint({
      x: Math.round(params.bounds.x + 20),
      y: Math.round(params.bounds.y + 20),
    });
    const badgeWidth = Math.min(240, Math.max(150, appName.length * 14 + 104));
    const badgeHeight = 40;
    const x = Math.max(
      display.workArea.x + 6,
      Math.min(display.workArea.x + display.workArea.width - badgeWidth - 6, Math.round(params.bounds.x + 8)),
    );
    // Place just above the window top-left edge if room exists; otherwise tuck neatly inside top-left.
    const aboveY = Math.round(params.bounds.y - badgeHeight - 2);
    const y = aboveY >= display.workArea.y + 4
      ? aboveY
      : Math.max(display.workArea.y + 4, Math.round(params.bounds.y + 6));

    if (!this.badgeWin || this.badgeWin.isDestroyed()) {
      const win = new BrowserWindow({
        width: badgeWidth,
        height: badgeHeight,
        x,
        y,
        frame: false,
        transparent: true,
        resizable: false,
        movable: false,
        focusable: false,
        skipTaskbar: true,
        hasShadow: false,
        alwaysOnTop: true,
        show: false,
        webPreferences: {
          sandbox: true,
          contextIsolation: true,
          nodeIntegration: false,
        },
      });
      win.setAlwaysOnTop(true, 'screen-saver');
      win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
      win.setIgnoreMouseEvents(true);
      win.setContentProtection(true);
      win.on('closed', () => {
        this.badgeWin = undefined;
        this.badgeVisible = false;
      });
      this.badgeWin = win;
    } else {
      this.badgeWin.setBounds({ x, y, width: badgeWidth, height: badgeHeight });
    }

    const avatar = safeDataImageUrl(params.petIconDataUrl);
    const avatarHtml = avatar
      ? `<img class="pet" src="${avatar}" alt="" />`
      : `<span class="dot"></span>`;

    const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  html, body {
    margin: 0; padding: 0; width: 100%; height: 100%;
    background: transparent; overflow: hidden;
    font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif;
    user-select: none;
  }
  .badge {
    box-sizing: border-box;
    height: 32px;
    margin: 4px;
    padding: 0 11px 0 5px;
    border-radius: 999px;
    background: rgba(15, 22, 38, 0.90);
    border: 1.5px solid rgba(96, 165, 250, 0.78);
    box-shadow: 0 4px 14px rgba(0, 0, 0, 0.32), 0 0 12px rgba(96, 165, 250, 0.28);
    display: inline-flex;
    align-items: center;
    gap: 7px;
    max-width: calc(100% - 8px);
    color: #eef4ff;
    font-size: 11.5px;
    font-weight: 600;
  }
  .pet {
    width: 22px; height: 22px; border-radius: 50%;
    object-fit: cover; flex-shrink: 0;
    border: 1px solid rgba(255, 255, 255, 0.45);
  }
  .pulse {
    width: 6px; height: 6px; border-radius: 50%;
    background: #34d399;
    box-shadow: 0 0 7px #34d399;
    flex-shrink: 0;
    animation: p 1.2s ease-in-out infinite;
  }
  @keyframes p { 0%, 100% { opacity: 0.45; } 50% { opacity: 1; } }
  .name {
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }
</style>
</head>
<body>
  <div class="badge">
    ${avatarHtml}
    <span class="pulse"></span>
    <span class="name">控制中 · ${escapeHtml(appName)}</span>
  </div>
</body>
</html>`;

    void this.badgeWin.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`).catch(() => undefined);
    if (!this.badgeVisible) {
      this.badgeWin.showInactive();
      this.badgeVisible = true;
    }
  }

  hideTargetBadge(): void {
    if (this.badgeWin && !this.badgeWin.isDestroyed()) {
      this.badgeWin.hide();
    }
    this.badgeVisible = false;
  }

  /**
   * Moves Maki's independent virtual mini-pet cursor to `(x, y)` without touching the user's physical mouse.
   */
  moveVirtualCursor(params: { x: number; y: number; petIconDataUrl?: string | null }): void {
    const size = 66;
    // Tip of the SVG pointer sits at (6, 4) inside the 66x66 window
    const wx = Math.round(params.x - 6);
    const wy = Math.round(params.y - 4);
    const avatar = safeDataImageUrl(params.petIconDataUrl);

    if (!this.cursorWin || this.cursorWin.isDestroyed()) {
      const win = new BrowserWindow({
        width: size,
        height: size,
        x: wx,
        y: wy,
        frame: false,
        transparent: true,
        resizable: false,
        movable: false,
        focusable: false,
        skipTaskbar: true,
        hasShadow: false,
        alwaysOnTop: true,
        show: false,
        webPreferences: {
          sandbox: true,
          contextIsolation: true,
          nodeIntegration: false,
        },
      });
      win.setAlwaysOnTop(true, 'screen-saver');
      win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
      win.setIgnoreMouseEvents(true);
      win.setContentProtection(true);
      win.on('closed', () => {
        this.cursorWin = undefined;
        this.cursorVisible = false;
        this.cursorPetUrl = '';
      });
      this.cursorWin = win;
    } else {
      this.cursorWin.setPosition(wx, wy, false);
    }

    if (this.cursorPetUrl !== avatar || !this.cursorVisible) {
      this.cursorPetUrl = avatar;
      const petHtml = avatar
        ? `<img class="pet" src="${avatar}" alt="" />`
        : `<div class="pet-dot"></div>`;
      const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  html, body { margin: 0; padding: 0; width: 100%; height: 100%; background: transparent; overflow: hidden; }
  .wrap { position: relative; width: 100%; height: 100%; }
  .arrow {
    position: absolute; left: 4px; top: 2px;
    filter: drop-shadow(0 2px 5px rgba(0, 0, 0, 0.55));
  }
  .pet {
    position: absolute; left: 24px; top: 22px;
    width: 32px; height: 32px; border-radius: 50%;
    object-fit: cover;
    border: 2px solid #60a5fa;
    background: rgba(15, 22, 38, 0.92);
    box-shadow: 0 3px 10px rgba(0, 0, 0, 0.4), 0 0 10px rgba(96, 165, 250, 0.55);
  }
  .pet-dot {
    position: absolute; left: 26px; top: 24px;
    width: 14px; height: 14px; border-radius: 50%;
    background: #60a5fa;
    border: 2px solid #fff;
    box-shadow: 0 0 10px #60a5fa;
  }
</style>
</head>
<body>
  <div class="wrap">
    <svg class="arrow" width="24" height="24" viewBox="0 0 24 24" fill="none">
      <path d="M4 3L20 11.5L12.5 13.5L9.5 21L4 3Z" fill="#60a5fa" stroke="#ffffff" stroke-width="2" stroke-linejoin="round"/>
    </svg>
    ${petHtml}
  </div>
</body>
</html>`;
      void this.cursorWin.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`).catch(() => undefined);
      if (!this.cursorVisible) {
        this.cursorWin.showInactive();
        this.cursorVisible = true;
      }
    }
  }

  hideVirtualCursor(): void {
    if (this.cursorWin && !this.cursorWin.isDestroyed()) {
      this.cursorWin.hide();
    }
    this.cursorVisible = false;
  }

  /**
   * Renders an animated click ripple + bouncing miniature custom pet directly at `(x, y)`.
   */
  showClickEffect(params: {
    x: number;
    y: number;
    kind: ClickEffectKind;
    label?: string;
    petIconDataUrl?: string | null;
  }): void {
    const size = 148;
    const x = Math.round(params.x - size / 2);
    const y = Math.round(params.y - size / 2);

    if (!this.clickWin || this.clickWin.isDestroyed()) {
      const win = new BrowserWindow({
        width: size,
        height: size,
        x,
        y,
        frame: false,
        transparent: true,
        resizable: false,
        movable: false,
        focusable: false,
        skipTaskbar: true,
        hasShadow: false,
        alwaysOnTop: true,
        show: false,
        webPreferences: {
          sandbox: true,
          contextIsolation: true,
          nodeIntegration: false,
        },
      });
      win.setAlwaysOnTop(true, 'screen-saver');
      win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
      win.setIgnoreMouseEvents(true);
      win.setContentProtection(true);
      win.on('closed', () => {
        this.clickWin = undefined;
      });
      this.clickWin = win;
    } else {
      this.clickWin.setBounds({ x, y, width: size, height: size });
    }

    const accent = params.kind === 'right_click'
      ? '#fbbf24'
      : params.kind === 'type'
        ? '#34d399'
        : params.kind === 'drag'
          ? '#c084fc'
          : '#60a5fa';
    const actionLabel = params.label || (
      params.kind === 'double_click' ? '双击'
        : params.kind === 'right_click' ? '右键'
          : params.kind === 'drag' ? '拖拽'
            : params.kind === 'type' ? '输入'
              : '点击'
    );
    const avatar = safeDataImageUrl(params.petIconDataUrl);
    const petHtml = avatar
      ? `<img class="mini-pet" src="${avatar}" alt="" />`
      : `<div class="mini-pet-fallback">✦</div>`;

    const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  html, body {
    margin: 0; padding: 0; width: 100%; height: 100%;
    background: transparent; overflow: hidden;
    font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif;
  }
  .stage {
    position: relative; width: 100%; height: 100%;
    animation: fadeOut 900ms ease-out forwards;
  }
  .ring {
    position: absolute; left: 50%; top: 50%;
    width: 18px; height: 18px;
    margin: -9px 0 0 -9px;
    border-radius: 50%;
    border: 2.5px solid ${accent};
    box-shadow: 0 0 14px ${accent};
    animation: ripple 720ms cubic-bezier(0.16, 1, 0.3, 1) forwards;
  }
  .ring.r2 {
    animation-delay: 130ms;
    border-width: 2px;
    opacity: 0.7;
  }
  .core {
    position: absolute; left: 50%; top: 50%;
    width: 10px; height: 10px;
    margin: -5px 0 0 -5px;
    border-radius: 50%;
    background: ${accent};
    box-shadow: 0 0 12px ${accent}, 0 0 0 2px rgba(255, 255, 255, 0.9);
    animation: pop 320ms ease-out forwards;
  }
  .pet-wrap {
    position: absolute;
    left: calc(50% + 14px);
    top: calc(50% - 42px);
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 2px;
    animation: hop 480ms cubic-bezier(0.22, 1, 0.36, 1) forwards;
  }
  .mini-pet, .mini-pet-fallback {
    width: 34px; height: 34px; border-radius: 50%;
    object-fit: cover;
    border: 2px solid ${accent};
    background: rgba(16, 20, 32, 0.92);
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.36);
  }
  .mini-pet-fallback {
    display: flex; align-items: center; justify-content: center;
    color: ${accent}; font-size: 16px;
  }
  .tag {
    padding: 1px 6px; border-radius: 999px;
    background: rgba(15, 22, 38, 0.92);
    border: 1px solid ${accent};
    color: #fff; font-size: 10px; font-weight: 600;
    white-space: nowrap;
  }
  @keyframes ripple {
    0% { transform: scale(0.4); opacity: 0.95; }
    100% { transform: scale(3.4); opacity: 0; }
  }
  @keyframes pop {
    0% { transform: scale(0.3); opacity: 1; }
    60% { transform: scale(1.25); opacity: 1; }
    100% { transform: scale(0.9); opacity: 0.85; }
  }
  @keyframes hop {
    0% { transform: translateY(10px) scale(0.7); opacity: 0; }
    45% { transform: translateY(-4px) scale(1.06); opacity: 1; }
    100% { transform: translateY(0) scale(1); opacity: 1; }
  }
  @keyframes fadeOut {
    0%, 72% { opacity: 1; }
    100% { opacity: 0; }
  }
</style>
</head>
<body>
  <div class="stage">
    <div class="ring"></div>
    <div class="ring r2"></div>
    <div class="core"></div>
    <div class="pet-wrap">
      ${petHtml}
      <span class="tag">${escapeHtml(actionLabel)}</span>
    </div>
  </div>
</body>
</html>`;

    void this.clickWin.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`).catch(() => undefined);
    this.clickWin.showInactive();

    if (this.clickHideTimer) clearTimeout(this.clickHideTimer);
    this.clickHideTimer = setTimeout(() => {
      if (this.clickWin && !this.clickWin.isDestroyed()) {
        this.clickWin.hide();
      }
      this.clickHideTimer = null;
    }, 920);
    this.clickHideTimer.unref?.();
  }

  hide(): void {
    if (this.barWin && !this.barWin.isDestroyed()) {
      this.barWin.hide();
    }
    this.barVisible = false;
    this.hideTargetBadge();
    this.hideVirtualCursor();
  }

  destroy(): void {
    this.hideGuide();
    if (this.clickHideTimer) {
      clearTimeout(this.clickHideTimer);
      this.clickHideTimer = null;
    }
    for (const win of [this.barWin, this.badgeWin, this.cursorWin, this.clickWin]) {
      if (win && !win.isDestroyed()) win.destroy();
    }
    this.barWin = undefined;
    this.badgeWin = undefined;
    this.cursorWin = undefined;
    this.clickWin = undefined;
    this.barVisible = false;
    this.badgeVisible = false;
    this.cursorVisible = false;
  }
}
