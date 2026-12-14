import { expect, mock, test } from 'bun:test';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const app = Object.assign(new EventEmitter(), { isHidden: () => hidden });
const ipcMain = new EventEmitter();
let hidden = false;
let windows = [];
class Window extends EventEmitter {
  constructor(options = {}) {
    super();
    this.options = options;
    this.visible = options.show !== false;
    this.focused = false;
    this.dead = false;
    this.messages = [];
    this.webContents = { send: (channel, value) => this.messages.push([channel, value]) };
    windows.push(this);
  }
  static getAllWindows() { return windows.filter(window => !window.dead); }
  isDestroyed() { return this.dead; }
  isVisible() { return this.visible; }
  isMinimized() { return false; }
  isFocused() { return this.focused; }
  showInactive() { this.visible = true; }
  hide() { this.visible = false; }
  destroy() { this.dead = true; this.emit('closed'); }
  loadURL() {}
  setAlwaysOnTop() {}
  setVisibleOnAllWorkspaces(visible, options) { (this.workspaceCalls ??= []).push({ visible, options }); }
  setBounds() {}
}
const display = { workArea: { x: 0, y: 0, width: 1440, height: 900 } };
mock.module('electron', () => ({ app, BrowserWindow: Window, ipcMain, nativeImage: {}, screen: Object.assign(new EventEmitter(), { getPrimaryDisplay: () => display, getAllDisplays: () => [display] }) }));
const { createCompanionController } = await import('./companion.mjs');

const setup = () => {
  hidden = false;
  windows = [];
  const main = new Window();
  main.focused = true;
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'companion-controller-'));
  const controller = createCompanionController({ assetsDir: new URL('./resources/companion', import.meta.url).pathname, preloadPath: '', dataDir });
  const activate = (active) => {
    main.focused = active;
    main.emit(active ? 'focus' : 'blur');
    app.emit(active ? 'browser-window-focus' : 'browser-window-blur', {}, main);
  };
  const companion = () => windows.find(window => window.__ocCompanion && !window.dead);
  const mood = () => {
    const target = companion();
    ipcMain.emit('openchamber:companion-ready', { sender: target.webContents });
    return target.messages.filter(([channel]) => channel === 'openchamber:companion-state').at(-1)[1].mood;
  };
  return { controller, main, dataDir, activate, companion, mood, cleanup: () => { controller.destroy(); fs.rmSync(dataDir, { recursive: true }); } };
};
const snapshot = (status, unseen = 0) => ({ sessions: [{ id: 's1', title: 'Work', status, unseen }] });
const errorSnapshot = () => ({ sessions: [{ id: 's1', title: 'Work', status: 'idle', unseen: 1, hasError: true }] });

test('new work outranks an earlier error but a fresh inactive error interrupts it', () => {
  const fixture = setup();
  try {
    fixture.controller.updateSnapshot(snapshot('busy'));
    fixture.activate(false);
    fixture.controller.updateSnapshot(errorSnapshot());
    expect(fixture.mood()).toBe('alert');
    const running = { id: 's2', title: 'New work', status: 'busy' };
    fixture.controller.updateSnapshot({ sessions: [...errorSnapshot().sessions, running] });
    expect(fixture.mood()).toBe('working');
    fixture.controller.updateSnapshot({ sessions: [...errorSnapshot().sessions, running, { id: 's3', status: 'busy' }] });
    fixture.controller.updateSnapshot({ sessions: [...errorSnapshot().sessions, running, { id: 's3', status: 'idle', hasError: true }] });
    expect(fixture.mood()).toBe('alert');
  } finally { fixture.cleanup(); }
});

test('only new inactive errors alert and returning to the app clears them permanently', () => {
  const fixture = setup();
  try {
    fixture.controller.updateSnapshot(errorSnapshot());
    fixture.activate(false);
    expect(fixture.mood()).toBe('idle');
    fixture.controller.updateSnapshot(snapshot('busy'));
    fixture.controller.updateSnapshot(errorSnapshot());
    expect(fixture.mood()).toBe('alert');
    fixture.activate(true);
    fixture.activate(false);
    fixture.controller.updateSnapshot(errorSnapshot());
    expect(fixture.mood()).toBe('idle');
    fixture.activate(true);
    fixture.controller.updateSnapshot(snapshot('busy'));
    fixture.controller.updateSnapshot(errorSnapshot());
    fixture.activate(false);
    expect(fixture.mood()).toBe('idle');
  } finally { fixture.cleanup(); }
});

test('inactive error expires after ten minutes without another snapshot and stays expired', () => {
  const original = Date.now;
  const originalTimeout = globalThis.setTimeout;
  const originalClearTimeout = globalThis.clearTimeout;
  const timers = new Map();
  globalThis.setTimeout = (callback, delay) => {
    const timer = {};
    timers.set(timer, { callback, delay });
    return timer;
  };
  globalThis.clearTimeout = timer => { timers.delete(timer); };
  let now = 1_000_000;
  Date.now = () => now;
  const fixture = setup();
  try {
    fixture.controller.updateSnapshot(snapshot('busy'));
    fixture.activate(false);
    fixture.controller.updateSnapshot(errorSnapshot());
    expect(fixture.mood()).toBe('alert');
    const expiry = [...timers.values()].find(timer => timer.delay === 600_000);
    expect(expiry).toBeDefined();
    now += 600_000;
    expiry.callback();
    expect(fixture.mood()).toBe('idle');
    fixture.controller.updateSnapshot(errorSnapshot());
    expect(fixture.mood()).toBe('idle');
  } finally {
    fixture.cleanup();
    Date.now = original;
    globalThis.setTimeout = originalTimeout;
    globalThis.clearTimeout = originalClearTimeout;
  }
});

test('companion workspace visibility preserves the macOS application process type', () => {
  const fixture = setup();
  try {
    fixture.activate(false);
    const window = fixture.companion();
    expect(window.options.focusable).toBe(false);
    if (process.platform === 'darwin') {
      expect(window.workspaceCalls.length).toBeGreaterThan(0);
      for (const call of window.workspaceCalls) {
        expect(call.visible).toBe(true);
        expect(call.options.visibleOnFullScreen).toBe(true);
        expect(call.options.skipTransformProcessType).toBe(true);
      }
    }
  } finally { fixture.cleanup(); }
});

test('inactive app shows companion without focus, activation and app hiding hide it', () => {
  const fixture = setup();
  try {
    fixture.activate(false);
    expect(fixture.companion()?.visible).toBe(true);
    expect(fixture.companion()?.focused).toBe(false);
    fixture.activate(true);
    expect(fixture.companion()?.visible).toBe(false);
    hidden = true;
    fixture.activate(false);
    app.emit('hide');
    expect(fixture.companion()?.visible).toBe(false);
  } finally { fixture.cleanup(); }
});

test('returning to app clears completions and old unseen sessions do not restore them', () => {
  const fixture = setup();
  try {
    fixture.controller.updateSnapshot(snapshot('busy'));
    fixture.activate(false);
    fixture.controller.updateSnapshot(snapshot('idle', 1));
    fixture.controller.setMainWindowHidden(true);
    expect(fixture.mood()).toBe('celebrate');
    fixture.activate(true);
    fixture.activate(false);
    fixture.controller.updateSnapshot(snapshot('idle', 1));
    fixture.controller.setMainWindowHidden(true);
    expect(fixture.mood()).toBe('idle');
  } finally { fixture.cleanup(); }
});

test('completion expires after ten minutes without another snapshot', () => {
  const original = Date.now;
  const originalTimeout = globalThis.setTimeout;
  const originalClearTimeout = globalThis.clearTimeout;
  const timers = new Map();
  globalThis.setTimeout = (callback, delay) => {
    const timer = {};
    timers.set(timer, { callback, delay });
    return timer;
  };
  globalThis.clearTimeout = timer => { timers.delete(timer); };
  let now = 1_000_000;
  Date.now = () => now;
  const fixture = setup();
  try {
    fixture.controller.updateSnapshot(snapshot('busy'));
    fixture.activate(false);
    fixture.controller.updateSnapshot(snapshot('idle', 1));
    fixture.controller.setMainWindowHidden(true);
    expect(fixture.mood()).toBe('celebrate');
    const expiry = [...timers.values()].find(timer => timer.delay === 600_000);
    expect(expiry).toBeDefined();
    now += 600_000;
    expiry.callback();
    expect(fixture.companion().messages.filter(([channel]) => channel === 'openchamber:companion-state').at(-1)[1].mood).toBe('idle');
  } finally {
    fixture.cleanup();
    Date.now = original;
    globalThis.setTimeout = originalTimeout;
    globalThis.clearTimeout = originalClearTimeout;
  }
});

test('startup unread and foreground completions never celebrate', () => {
  const fixture = setup();
  try {
    fixture.controller.updateSnapshot(snapshot('idle', 5));
    fixture.activate(false);
    expect(fixture.mood()).toBe('idle');
    fixture.activate(true);
    fixture.controller.updateSnapshot(snapshot('busy'));
    fixture.controller.updateSnapshot(snapshot('idle', 6));
    fixture.activate(false);
    expect(fixture.mood()).toBe('idle');
  } finally { fixture.cleanup(); }
});

test('menu checkbox saves enabled preference and applies it immediately', () => {
  const fixture = setup();
  try {
    fixture.activate(false);
    const item = fixture.controller.menuItem();
    expect(item.type).toBe('checkbox');
    expect(item.checked).toBe(true);
    item.click({ checked: false });
    expect(JSON.parse(fs.readFileSync(path.join(fixture.dataDir, 'companion/settings.json'), 'utf8')).enabled).toBe(false);
    expect(fixture.companion()?.visible).not.toBe(true);
    expect(fixture.controller.menuItem().checked).toBe(false);
    fixture.controller.menuItem().click({ checked: true });
    expect(fixture.companion()?.visible).toBe(true);
  } finally { fixture.cleanup(); }
});
