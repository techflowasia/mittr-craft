import assert from 'node:assert/strict';
import test from 'node:test';
import { clampCompanionScale, resolveCompanionBounds, companionGesture } from '../../packages/electron/companion-state.mjs';

test('companion size is finite and limited to fifty through two hundred percent', () => {
  assert.equal(clampCompanionScale(0.1), 0.5);
  assert.equal(clampCompanionScale(5), 2);
  assert.equal(clampCompanionScale(NaN), 1);
  assert.equal(clampCompanionScale(1.25), 1.25);
});

test('a missing display restores the primary corner while negative-coordinate displays remain usable', () => {
  const primary = { id: 1, workArea: { x: 0, y: 0, width: 1280, height: 800 } };
  const left = { id: 2, workArea: { x: -1280, y: 0, width: 1280, height: 800 } };
  assert.deepEqual(resolveCompanionBounds({ scale: 1, position: { x: -900, y: 200, displayId: 2 } }, [primary], primary), { x: 948, y: 536, width: 312, height: 244 });
  assert.equal(resolveCompanionBounds({ scale: 1, position: { x: -900, y: 200, displayId: 2 } }, [primary, left], primary).x, -900);
  const edge = resolveCompanionBounds({ scale: 1, position: { x: 1200, y: 750 } }, [primary], primary);
  assert.equal(edge.x, 968);
  assert.equal(edge.y, 556);
});

test('pointer movement crosses a drag threshold and cannot become a click again', () => {
  const start = { cursor: { x: 10, y: 20 }, bounds: { x: 100, y: 200 }, scale: 1, mode: 'move' };
  assert.equal(companionGesture(start, { x: 12, y: 21 }).dragged, false);
  const drag = companionGesture(start, { x: 40, y: 60 });
  assert.equal(drag.dragged, true);
  assert.equal(drag.x, 130);
  assert.equal(drag.y, 240);
  assert.equal(companionGesture({ ...start, dragged: true }, start.cursor).dragged, true);
  assert.equal(companionGesture({ ...start, mode: 'resize' }, { x: 10000, y: 10000 }).scale, 2);
  assert.equal(companionGesture({ ...start, mode: 'resize' }, { x: -114, y: 20 }).scale, 0.5);
});
