import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { registerHooks } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const app = new EventEmitter();
const ipcMain = new EventEmitter();
const windows = [];
class BrowserWindow extends EventEmitter {
  constructor(options = {}) {
    super();
    this.options = options;
    this.visible = options.show !== false;
    this.minimized = false;
    this.destroyed = false;
    this.messages = [];
    this.webContents = { send: (...args) => this.messages.push(args) };
    windows.push(this);
    app.emit('browser-window-created', {}, this);
  }
  static getAllWindows() { return windows.filter((window) => !window.destroyed); }
  isDestroyed() { return this.destroyed; }
  isVisible() { return this.visible; }
  isMinimized() { return this.minimized; }
  showInactive() { this.visible = true; this.emit('show'); }
  hide() { this.visible = false; this.emit('hide'); }
  setAlwaysOnTop() {}
  setVisibleOnAllWorkspaces() {}
  async loadURL(url) { this.html = decodeURIComponent(url.split(',').slice(1).join(',')); }
  destroy() { this.destroyed = true; this.emit('closed'); }
}

globalThis.__companionElectron = {
  app, ipcMain, BrowserWindow,
  screen: { getPrimaryDisplay: () => ({ workArea: { x: 0, y: 0, width: 1280, height: 800 } }) },
};
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'electron') return { url: 'companion:electron', shortCircuit: true };
    return next(specifier, context);
  },
  load(url, context, next) {
    if (url === 'companion:electron') return {
      format: 'module', shortCircuit: true,
      source: 'export const { app, ipcMain, BrowserWindow, screen } = globalThis.__companionElectron;',
    };
    return next(url, context);
  },
});
const { createCompanionController } = await import('../../packages/electron/companion.mjs');
hooks.deregister();

test('controller tracks all app windows, routes actions, and destroys its window after the last app window closes', async (t) => {
  const main = new BrowserWindow();
  const second = new BrowserWindow();
  const actions = [];
  const controller = createCompanionController({
    assetsDir: path.join(root, 'packages/electron/resources/companion'),
    preloadPath: path.join(root, 'packages/electron/companion-preload.mjs'),
    onAction: (action) => actions.push(action),
  });
  t.after(() => { controller.destroy(); main.destroy(); second.destroy(); });
  await Promise.resolve();
  main.hide();
  assert.equal(windows.length, 2);
  second.minimized = true;
  second.emit('minimize');
  const companion = windows.at(-1);
  assert.equal(companion.__ocCompanion, true);
  assert.equal(companion.visible, true);
  assert.doesNotMatch(companion.html.replace(/<script>[\s\S]*?<\/script>/g, ''), /OpenChamber|OpenCode/i);
  main.showInactive();
  assert.equal(companion.visible, false);
  main.hide();
  assert.equal(companion.visible, true);
  ipcMain.emit('openchamber:companion-ready', { sender: companion.webContents });
  controller.updateSnapshot({ sessions: [], approvals: [{ kind: 'permission', id: 'p1', sessionId: 's1', label: 'Run tests' }] });
  assert.equal(companion.messages.at(-1)[1].mood, 'asking');
  const action = { type: 'respond-permission', id: 'p1', sessionId: 's1', response: 'once' };
  ipcMain.emit('openchamber:companion-action', { sender: main.webContents }, action);
  assert.deepEqual(actions, []);
  ipcMain.emit('openchamber:companion-action', { sender: companion.webContents }, action);
  assert.deepEqual(actions, [action]);
  ipcMain.emit('openchamber:companion-action', { sender: companion.webContents }, { type: 'open', sessionId: 's1', directory: '/project' });
  assert.deepEqual(actions.at(-1), { type: 'open', sessionId: 's1', directory: '/project' });
  main.destroy();
  assert.equal(companion.destroyed, false);
  second.destroy();
  assert.equal(companion.destroyed, true);
  controller.destroy();
  assert.equal(ipcMain.listenerCount('openchamber:companion-action'), 0);
  assert.equal(app.listenerCount('browser-window-created'), 0);
});
