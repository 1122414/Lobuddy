import { BrowserWindow, screen } from 'electron';

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/**
 * Codex-style translucent top-center pill overlay indicating active desktop control.
 * Protected from screen capture (`setContentProtection(true)`) so it never confuses
 * the vision model, and exposes a single clickable "停止" kill button.
 */
export class ComputerUseOverlay {
  private win?: BrowserWindow;
  private visible = false;

  constructor(private readonly onStopClick: () => void) {}

  show(params: { companionName?: string; appName?: string; reason?: string }): void {
    const label = params.companionName || 'Lobuddy';
    const appPart = params.appName ? ` [${params.appName}]` : '';
    const reasonPart = params.reason ? ` · ${params.reason}` : '';
    const text = `${label} 正在操作你的 Mac${appPart}${reasonPart}`;

    if (!this.win || this.win.isDestroyed()) {
      const display = screen.getPrimaryDisplay();
      const width = Math.min(680, Math.max(460, display.workArea.width - 80));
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
        this.win = undefined;
        this.visible = false;
      });
      this.win = win;
    }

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
    padding: 0 10px 0 14px;
    border-radius: 999px;
    background: rgba(16, 20, 32, 0.88);
    border: 1px solid rgba(139, 178, 255, 0.52);
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.32), 0 0 0 1px rgba(255, 255, 255, 0.06) inset;
    color: #f4f7ff;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    font-size: 12.5px;
  }
  .left {
    display: flex; align-items: center; gap: 9px;
    min-width: 0; flex: 1;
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
      <span class="dot"></span>
      <span class="title">${escapeHtml(text)}</span>
    </div>
    <span class="hint">按 Esc 或动鼠标随时接管</span>
    <a class="stop" href="lobuddy-overlay://stop">停止</a>
  </div>
</body>
</html>`;

    void this.win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`).catch(() => undefined);
    if (!this.visible) {
      this.win.showInactive();
      this.visible = true;
    }
  }

  hide(): void {
    if (this.win && !this.win.isDestroyed()) {
      this.win.hide();
    }
    this.visible = false;
  }

  destroy(): void {
    if (this.win && !this.win.isDestroyed()) {
      this.win.destroy();
    }
    this.win = undefined;
    this.visible = false;
  }
}
