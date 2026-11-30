import assert from 'node:assert/strict';
import test from 'node:test';

import express from 'express';

import { createMittrSettings } from './mittr-settings.js';
import { registerGoalSettingsRoutes } from './goal-settings-routes.js';
import { serve, tempDataDir } from './test-helpers.js';

const ROUTE = '/api/mittr/goal/settings';
const quiet = { log: () => {}, warn: () => {}, error: () => {} };

const setUp = async (t, { scope = 'local', settings } = {}) => {
  const app = express();
  const mittrSettings = settings ?? createMittrSettings({ dataDir: tempDataDir(t), logger: quiet });
  registerGoalSettingsRoutes(app, { express, host: {}, requestScope: () => scope, mittrSettings, logger: quiet });
  return { call: await serve(t, app), mittrSettings };
};

test('GET answers the stuck-goal minutes and whether this request may change them', async (t) => {
  const { call } = await setUp(t);
  assert.deepEqual(await call('GET', ROUTE), { status: 200, body: { stallMinutes: 30, canChange: true } });

  const remote = await setUp(t, { scope: 'tunnel' });
  assert.deepEqual((await remote.call('GET', ROUTE)).body, { stallMinutes: 30, canChange: false });
});

test('PUT stores minutes from 0 to 1440 from this Mac only, and refuses the rest', async (t) => {
  const { call, mittrSettings } = await setUp(t);
  assert.deepEqual(await call('PUT', ROUTE, { stallMinutes: 45 }), { status: 200, body: { stallMinutes: 45, canChange: true } });
  assert.equal((await mittrSettings.read()).goal.stallMinutes, 45);
  assert.deepEqual((await call('PUT', ROUTE, { stallMinutes: 0 })).body, { stallMinutes: 0, canChange: true });

  for (const body of [{ stallMinutes: -1 }, { stallMinutes: 1441 }, { stallMinutes: 2.5 }, { stallMinutes: '30' }, { stallMinutes: 30, other: 1 }, {}]) {
    assert.equal((await call('PUT', ROUTE, body)).status, 400, JSON.stringify(body));
  }
  assert.equal((await mittrSettings.read()).goal.stallMinutes, 0);

  const remote = await setUp(t, { scope: 'tunnel' });
  assert.equal((await remote.call('PUT', ROUTE, { stallMinutes: 5 })).status, 403);
});

test('settings that cannot be read or stored answer a JSON error', async (t) => {
  const broken = { read: async () => { throw new Error('disk'); }, update: async () => { throw new Error('disk'); } };
  const { call } = await setUp(t, { settings: broken });
  assert.equal((await call('GET', ROUTE)).status, 500);
  assert.equal((await call('PUT', ROUTE, { stallMinutes: 10 })).status, 500);
});
