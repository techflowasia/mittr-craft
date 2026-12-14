import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  COMPANION_MOODS,
  COMPANION_NOTIFICATION_TTL_MS,
  COMPANION_SLEEPY_AFTER_MS,
  deriveCompanionState,
} from './companion-state.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

test('all companion mood sprites (frame 1 and frame 2) exist as non-empty PNGs', () => {
  const dir = path.join(__dirname, 'resources', 'companion');
  for (const mood of COMPANION_MOODS) {
    for (const suffix of ['', '-2']) {
      const file = path.join(dir, `${mood}${suffix}.png`);
      assert.equal(fs.existsSync(file), true, `missing sprite ${mood}${suffix}.png`);
      assert.ok(fs.statSync(file).size > 1000, `sprite ${mood}${suffix}.png unexpectedly small`);
    }
  }
});

test('pending permission approval takes top priority with Thai copy and inline approval metadata', () => {
  const state = deriveCompanionState({
    snapshot: {
      sessions: [{ id: 's1', title: 'Build API', status: 'busy', unseen: 0, hasError: true, directory: '/repo' }],
      approvals: [
        { kind: 'permission', id: 'p1', sessionId: 's1', sessionTitle: 'Build API', label: 'Run npm test', directory: '/repo' },
      ],
    },
    notification: { title: 'Done', body: 'Finished', receivedAt: 1000 },
    nowMs: 2000,
  });

  assert.equal(state.mood, 'asking');
  assert.equal(state.badge, 'ขออนุญาต');
  assert.equal(state.title, 'Build API');
  assert.equal(state.detail, 'ขออนุมัติ: Run npm test');
  assert.deepEqual(state.approval, { id: 'p1', sessionId: 's1', kind: 'permission' });
});

test('fresh notification surfaces celebrate or alert until TTL expires', () => {
  const ok = deriveCompanionState({
    snapshot: { sessions: [], approvals: [] },
    notification: { title: 'Deploy complete', body: 'All checks passed', sessionId: 's2', receivedAt: 1000 },
    nowMs: 1000 + COMPANION_NOTIFICATION_TTL_MS - 100,
  });
  assert.equal(ok.mood, 'celebrate');
  assert.equal(ok.sessionId, 's2');

  const err = deriveCompanionState({
    snapshot: { sessions: [], approvals: [] },
    notification: { title: 'Build failed', body: 'Exit code 1', receivedAt: 1000 },
    nowMs: 2000,
  });
  assert.equal(err.mood, 'alert');

  const expired = deriveCompanionState({
    snapshot: { sessions: [], approvals: [] },
    notification: { title: 'Deploy complete', body: 'All checks passed', receivedAt: 1000 },
    nowMs: 1000 + COMPANION_NOTIFICATION_TTL_MS + 1,
  });
  assert.equal(expired.mood, 'idle');
});

test('working, error, unseen, idle, and sleepy moods follow priority order and show context', () => {
  const errored = deriveCompanionState({
    snapshot: {
      sessions: [
        { id: 's1', title: 'Refactor', status: 'busy', unseen: 0, hasError: false, directory: '/a' },
        { id: 's2', title: 'Migration', status: 'idle', unseen: 0, hasError: true, directory: '/b' },
      ],
      approvals: [],
    },
  });
  assert.equal(errored.mood, 'working');
  assert.equal(errored.sessionId, 's1');

  const working = deriveCompanionState({
    snapshot: {
      sessions: [
        { id: 's1', title: 'Refactor', subtitle: 'workspace · main', status: 'busy', unseen: 0, hasError: false, directory: '/a' },
        { id: 's2', title: 'Tests', status: 'retry', unseen: 0, hasError: false, directory: '/b' },
      ],
      approvals: [],
    },
  });
  assert.equal(working.mood, 'working');
  assert.equal(working.badge, 'กำลังทำงาน');
  assert.match(working.detail, /workspace · main/);
  assert.match(working.detail, /\+อีก 1 งาน/);

  const done = deriveCompanionState({
    snapshot: {
      sessions: [{ id: 's3', title: 'Docs', status: 'idle', unseen: 2, hasError: false, directory: '/c' }],
      approvals: [],
    },
  });
  assert.equal(done.mood, 'celebrate');
  assert.equal(done.sessionId, 's3');

  const sleepy = deriveCompanionState({
    snapshot: { sessions: [], approvals: [] },
    idleSinceMs: 1000,
    nowMs: 1000 + COMPANION_SLEEPY_AFTER_MS,
  });
  assert.equal(sleepy.mood, 'sleepy');
});
