import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import * as companion from './companion-state.mjs';

const window = ({ visible = true, minimized = false, auxiliary = false, destroyed = false } = {}) =>
  Object.assign(new EventEmitter(), {
    __ocCompanion: auxiliary,
    isDestroyed: () => destroyed,
    isVisible: () => visible,
    isMinimized: () => minimized,
  });

test('companion appears only when every live app window is hidden or minimized', () => {
  assert.equal(typeof companion.hasVisibleCompanionAppWindow, 'function');
  const cases = [
    [[], false],
    [[window()], true],
    [[window({ visible: false })], false],
    [[window({ minimized: true })], false],
    [[window({ visible: false }), window()], true],
    [[window({ minimized: true }), window({ auxiliary: true })], false],
    [[window({ destroyed: true })], false],
  ];
  for (const [windows, expected] of cases) {
    assert.equal(companion.hasVisibleCompanionAppWindow(windows), expected);
  }
});

test('companion is excluded from last app window count', () => {
  assert.equal(typeof companion.isCompanionAppWindow, 'function');
  const auxiliary = window({ auxiliary: true });
  assert.equal([auxiliary].filter(companion.isCompanionAppWindow).length, 0);
  assert.equal([window(), auxiliary].filter(companion.isCompanionAppWindow).length, 1);
  assert.equal([window({ destroyed: true }), auxiliary].filter(companion.isCompanionAppWindow).length, 0);
});
