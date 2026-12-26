// Keep real native registration, while allowing the isolated run to invoke the
// callback without sending a system-wide keystroke to another application.
module.exports = function observeShortcuts() {
  const { app, globalShortcut, systemPreferences } = require('electron');
  globalThis.petFirstFocus = new Set();
  app.on('browser-window-created', (_, win) => {
    const focus = win.focus.bind(win);
    win.focus = () => { globalThis.petFirstFocus.add(win.id); focus(); };
  });
  const register = globalShortcut.register.bind(globalShortcut);
  globalThis.petFirstShortcuts = new Map();
  globalShortcut.register = (key, callback) => {
    globalThis.petFirstShortcuts.set(key, callback);
    return register(key, callback);
  };
  // Replace only the physical observation, downstream of the real service
  // approval, DSH and private port. Never read this machine's foreground app.
  const { ComputerUseController } = require('../dist-electron/desktop/electron/computer-use');
  globalThis.petFirstObservations = 0;
  Object.defineProperty(ComputerUseController.prototype, 'native', { get: () => ({
    preflightScreenCapture: () => false, isAccessibilityTrusted: () => false, isEscPressed: () => false,
  }) });
  ComputerUseController.prototype.execute = async ({ action }) => {
    if (action !== 'observe') throw Error('Only synthetic observation is supported');
    globalThis.petFirstObservations++;
    return { ok: true, text: 'SYNTHETIC_DESKTOP_OK', frontApp: 'Test' };
  };
  // No OS microphone request, capture or speech service in the consent-denied case.
  systemPreferences.askForMediaAccess = async () => false;
};
