import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { registerHooks } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import test from 'node:test';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const app = new EventEmitter();
app.isHidden = () => false;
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
  isFocused() { return this.visible && !this.minimized && this.__ocCompanion !== true; }
  isMinimized() { return this.minimized; }
  showInactive() { this.visible = true; this.emit('show'); }
  hide() { this.visible = false; this.emit('hide'); }
  setAlwaysOnTop() {}
  setVisibleOnAllWorkspaces() {}
  getBounds() { return { x: this.options.x, y: this.options.y, width: this.options.width, height: this.options.height }; }
  setPosition(x, y) { this.options.x = x; this.options.y = y; }
  setBounds(bounds) { Object.assign(this.options, bounds); }
  async loadURL(url) { this.html = decodeURIComponent(url.split(',').slice(1).join(',')); }
  destroy() { this.destroyed = true; this.emit('closed'); }
}

globalThis.__companionElectron = {
  app, ipcMain, BrowserWindow,
  nativeImage: { createFromPath: (file) => ({ isEmpty: () => !fs.existsSync(file) || !(/^(89504e470d0a1a0a|474946383961)/.test(fs.readFileSync(file).toString('hex'))), getSize: () => ({ width: 8, height: 8 }) }) },
  screen: {
    getPrimaryDisplay: () => ({ id: 1, workArea: { x: 0, y: 0, width: 1280, height: 800 } }),
    getAllDisplays: () => [{ id: 1, workArea: { x: 0, y: 0, width: 1280, height: 800 } }],
    getCursorScreenPoint: () => ({ x: 100, y: 100 }),
    getDisplayMatching: () => ({ id: 1 }),
  },
};
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'electron') return { url: 'companion:electron', shortCircuit: true };
    return next(specifier, context);
  },
  load(url, context, next) {
    if (url === 'companion:electron') return {
      format: 'module', shortCircuit: true,
      source: 'export const { app, ipcMain, BrowserWindow, nativeImage, screen } = globalThis.__companionElectron;',
    };
    return next(url, context);
  },
});
const { createCompanionController } = await import('../../packages/electron/companion.mjs');
hooks.deregister();

test('controller tracks all app windows, routes actions, and remains available after the last app window closes', async (t) => {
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
  assert.equal(companion.destroyed, false);
  assert.equal(companion.visible, true);
  controller.destroy();
  assert.equal(ipcMain.listenerCount('openchamber:companion-action'), 0);
  assert.equal(app.listenerCount('browser-window-created'), 0);
});

test('companion applies off, custom pictures and name, and broken custom fallback live', async (t) => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'companion-live-'));
  t.after(() => fs.rmSync(dataDir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dataDir, 'companion/custom'), { recursive: true });
  const settingsFile = path.join(dataDir, 'companion/settings.json');
  fs.writeFileSync(settingsFile, JSON.stringify({ enabled: false }));
  const main = new BrowserWindow({ show: false });
  const controller = createCompanionController({ assetsDir: path.join(root, 'packages/electron/resources/companion'), preloadPath: '', dataDir });
  t.after(() => { controller.destroy(); main.destroy(); });
  await Promise.resolve();
  assert.equal(BrowserWindow.getAllWindows().some((window) => window.__ocCompanion), false);
  fs.cpSync(path.join(root, 'packages/electron/resources/companion'), path.join(dataDir, 'companion/custom'), { recursive: true });
  fs.unlinkSync(path.join(dataDir, 'companion/custom/idle-2.png'));
  fs.writeFileSync(settingsFile, JSON.stringify({ enabled: true, character: 'custom', name: 'Robin' }));
  await new Promise((resolve) => setTimeout(resolve, 350));
  let companion = BrowserWindow.getAllWindows().find((window) => window.__ocCompanion);
  assert.equal(companion?.visible, true);
  ipcMain.emit('openchamber:companion-ready', { sender: companion.webContents });
  const spriteSet = companion.messages.find(([channel]) => channel === 'openchamber:companion-sprites')[1];
  assert.equal(spriteSet.idle[0], spriteSet.idle[1]);
  fs.unlinkSync(path.join(dataDir, 'companion/custom/idle.png'));
  fs.writeFileSync(path.join(dataDir, 'companion/custom/idle.gif'), Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64'));
  await new Promise((resolve) => setTimeout(resolve, 350));
  companion = BrowserWindow.getAllWindows().find((window) => window.__ocCompanion);
  ipcMain.emit('openchamber:companion-ready', { sender: companion.webContents });
  const mixedSprites = companion.messages.find(([channel]) => channel === 'openchamber:companion-sprites')[1];
  assert.match(mixedSprites.idle[0], /^data:image\/gif;base64,/);
  assert.equal(mixedSprites.idle[0], mixedSprites.idle[1]);
  assert.match(mixedSprites.working[0], /^data:image\/png;base64,/);
  ipcMain.emit('openchamber:companion-ready', { sender: companion.webContents });
  assert.match(companion.messages.at(-1)[1].title, /Robin/);
  fs.writeFileSync(path.join(dataDir, 'companion/custom/idle.gif'), 'broken');
  await new Promise((resolve) => setTimeout(resolve, 350));
  companion = BrowserWindow.getAllWindows().find((window) => window.__ocCompanion);
  ipcMain.emit('openchamber:companion-ready', { sender: companion.webContents });
  assert.match(companion.messages.at(-1)[1].title, /Mittr/);
  fs.rmSync(path.join(dataDir, 'companion/custom'), { recursive: true });
  await new Promise((resolve) => setTimeout(resolve, 350));
  assert.equal(companion.isDestroyed(), false);
  fs.writeFileSync(settingsFile, JSON.stringify({ enabled: false, character: 'custom', name: 'Robin' }));
  await new Promise((resolve) => setTimeout(resolve, 350));
  assert.equal(BrowserWindow.getAllWindows().some((window) => window.__ocCompanion), false);
});

test('large sprite sets travel through the preload channel instead of the page URL', async (t) => {
  const assetsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'companion-large-'));
  const bytes = Buffer.alloc(400 * 1024, 1);
  for (const mood of ['idle', 'working', 'asking', 'alert', 'celebrate', 'sleepy']) fs.writeFileSync(path.join(assetsDir, `${mood}.png`), bytes);
  const main = new BrowserWindow({ show: false });
  const controller = createCompanionController({ assetsDir, preloadPath: '' });
  t.after(() => { controller.destroy(); main.destroy(); fs.rmSync(assetsDir, { recursive: true }); });
  const companion = BrowserWindow.getAllWindows().find((window) => window.__ocCompanion);
  assert.ok(companion.html.length < 100000);
  ipcMain.emit('openchamber:companion-ready', { sender: main.webContents });
  assert.equal(companion.messages.length, 0);
  ipcMain.emit('openchamber:companion-ready', { sender: companion.webContents });
  const sprites = companion.messages.find(([channel]) => channel === 'openchamber:companion-sprites')[1];
  assert.ok(JSON.stringify(sprites).length > 2 * 1024 * 1024);
  assert.equal(sprites.idle[0], `data:image/png;base64,${bytes.toString('base64')}`);
  const ipcRenderer = new EventEmitter();
  let bridge;
  const preload = fs.readFileSync(path.join(root, 'packages/electron/companion-preload.mjs'), 'utf8').replace(/^import .*;\n/, '');
  vm.runInNewContext(preload, { contextBridge: { exposeInMainWorld: (_name, value) => { bridge = value; } }, ipcRenderer });
  let received;
  const unsubscribe = bridge.onSprites((value) => { received = value; });
  ipcRenderer.emit('openchamber:companion-sprites', {}, sprites);
  assert.equal(received, sprites);
  unsubscribe();
  assert.equal(ipcRenderer.listenerCount('openchamber:companion-sprites'), 0);
  assert.ok(companion.html.indexOf('api?.onSprites') < companion.html.indexOf('api?.ready()'));
});

test('whole-app hiding never shows the companion and unhiding restores minimized behavior', (t) => {
  const main = new BrowserWindow();
  const controller = createCompanionController({ assetsDir: path.join(root, 'packages/electron/resources/companion'), preloadPath: '' });
  t.after(() => { app.isHidden = () => false; controller.destroy(); main.destroy(); });
  app.isHidden = () => true;
  app.emit('hide');
  main.hide();
  assert.equal(BrowserWindow.getAllWindows().some((window) => window.__ocCompanion && window.visible), false);
  app.isHidden = () => false;
  main.minimized = true;
  app.emit('show');
  assert.equal(BrowserWindow.getAllWindows().some((window) => window.__ocCompanion && window.visible), true);
});

test('native dragging and resizing persist across controller restart without opening the app or taking focus', async (t) => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'companion-geometry-'));
  const main = new BrowserWindow({ show: false });
  const actions = [];
  let cursor = { x: 100, y: 100 };
  globalThis.__companionElectron.screen.getCursorScreenPoint = () => cursor;
  const create = () => createCompanionController({ assetsDir: path.join(root, 'packages/electron/resources/companion'), preloadPath: '', dataDir, onAction: (action) => actions.push(action) });
  let controller = create();
  t.after(() => { controller.destroy(); main.destroy(); fs.rmSync(dataDir, { recursive: true }); });
  let companion = BrowserWindow.getAllWindows().find((window) => window.__ocCompanion);
  assert.equal(companion.options.focusable, false);
  const gesture = (phase, mode) => ipcMain.emit('openchamber:companion-gesture', { sender: companion.webContents }, { phase, mode });
  companion.setPosition(400, 300);
  companion.emit('moved');
  await new Promise(resolve => setTimeout(resolve, 200));
  const position = JSON.parse(fs.readFileSync(path.join(dataDir, 'companion/settings.json'), 'utf8')).position;
  assert.deepEqual(position, { x: 400, y: 300, displayId: 1 });
  assert.equal(actions.length, 0);
  const moved = companion.getBounds();
  gesture('start', 'resize');
  cursor = { x: 162, y: 162 };
  gesture('end');
  assert.equal(actions.length, 0);
  const saved = JSON.parse(fs.readFileSync(path.join(dataDir, 'companion/settings.json'), 'utf8'));
  assert.equal(saved.scale, 1.5);
  assert.equal(saved.position.x, moved.x);
  controller.destroy();
  controller = create();
  companion = BrowserWindow.getAllWindows().find((window) => window.__ocCompanion);
  assert.equal(companion.getBounds().width, 468);
  assert.equal(companion.getBounds().x, saved.position.x);
  gesture('start', 'move');
  gesture('end');
  assert.equal(actions.length, 0);
});

test('native drag regions leave the bubble clickable and resize interactive', (t) => {
  const main = new BrowserWindow({ show: false });
  const controller = createCompanionController({ assetsDir: path.join(root, 'packages/electron/resources/companion'), preloadPath: '' });
  t.after(() => { controller.destroy(); main.destroy(); });
  const companion = BrowserWindow.getAllWindows().find(window => window.__ocCompanion);
  assert.match(companion.html, /\.character-wrap\s*\{[^}]*-webkit-app-region:\s*drag/);
  assert.match(companion.html, /\.bubble[^}]*-webkit-app-region:\s*no-drag/);
  assert.match(companion.html, /\.resize-handle\s*\{[^}]*-webkit-app-region:\s*no-drag/);
});

test('bubble click still dispatches open for the displayed session', (t) => {
  const main = new BrowserWindow({ show: false });
  const actions = [];
  const controller = createCompanionController({ assetsDir: path.join(root, 'packages/electron/resources/companion'), preloadPath: '', onAction: action => actions.push(action) });
  t.after(() => { controller.destroy(); main.destroy(); });
  const companion = BrowserWindow.getAllWindows().find(window => window.__ocCompanion);
  const elements = new Map();
  const element = () => ({ style: {}, dataset: {}, classList: { add() {}, remove() {}, toggle() {} }, listeners: {}, addEventListener(name, callback) { this.listeners[name] = callback; }, setAttribute() {}, appendChild() {}, getContext: () => ({}), getBoundingClientRect: () => ({ width: 100, height: 100, left: 0, top: 0 }) });
  const document = { getElementById(id) { if (!elements.has(id)) elements.set(id, element()); return elements.get(id); }, createElement: element, addEventListener() {} };
  vm.runInNewContext(companion.html.match(/<script>([\s\S]*?)<\/script>/)[1], {
    document, window: { matchMedia: () => ({ matches: true }), addEventListener() {}, __OPENCHAMBER_COMPANION__: { onSprites() {}, onScale() {}, onState(callback) { callback({ mood: 'working', sessionId: 'busy', directory: '/project' }); }, ready() {}, sendAction(action) { ipcMain.emit('openchamber:companion-action', { sender: companion.webContents }, action); } } },
    performance: { now: () => 0 }, requestAnimationFrame() {}, setTimeout() {}, Math,
  });
  elements.get('bubble').listeners.click({ target: { closest: () => null } });
  assert.deepEqual(actions, [{ type: 'open', sessionId: 'busy', directory: '/project' }]);
});

test('both flavors ship the companion preload beside its sprites, outside the app archive', () => {
  for (const flavor of ['dev', 'prod']) {
    const config = JSON.parse(fs.readFileSync(path.join(root, `brand/electron-builder.${flavor}.json`), 'utf8'));
    assert.ok(!config.files.includes('companion-preload.mjs'), flavor);
    assert.ok(config.extraResources.some((entry) => entry.from === 'companion-preload.mjs' && entry.to === 'companion/companion-preload.mjs'), flavor);
  }
});
