import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
import * as routes from './session-alert-routes.js';
import { createMittrSettings } from './mittr-settings.js';
import { serve, tempDataDir } from './test-helpers.js';

const route = '/api/mittr/session-alerts';
const setup = async (t, scope = 'local') => {
  const app = express();
  const settings = createMittrSettings({ dataDir: tempDataDir(t), encrypt: (text) => Buffer.from(text), decrypt: (data) => data.toString() });
  const sent = [];
  routes.registerSessionAlertRoutes(app, { express, host: {}, requestScope: () => scope, mittrSettings: settings, alerts: { send: async (...args) => { sent.push(args); return true; } }, validateUrl: async () => {} });
  return { call: await serve(t, app), settings, sent };
};

test('settings endpoint persists toggles and secret without returning the secret', async (t) => {
  const { call, settings } = await setup(t);
  const response = await call('PUT', route, { webhookUrl: 'https://example.com', secret: 'shared-value', events: { 'session.idle': false } });
  assert.equal(response.status, 200);
  assert.equal(response.body.webhookUrl, 'https://example.com');
  assert.equal(response.body.hasSecret, true);
  assert.equal(response.body.events['session.idle'], false);
  assert.ok(!JSON.stringify(response.body).includes('shared-value'));
  assert.equal(await settings.readSessionAlertSecret(), 'shared-value');
  assert.equal((await call('GET', route)).body.hasSecret, true);
  assert.equal((await call('PUT', route, { secret: '' })).body.hasSecret, false);
});

test('test action bypasses event toggles and reports delivery', async (t) => {
  const { call, sent } = await setup(t);
  assert.equal((await call('POST', `${route}/test`, {})).status, 200);
  assert.equal(sent.length, 1);
  assert.equal(sent[0][0].event, 'session.idle');
  assert.deepEqual(sent[0][1], { test: true });
});

test('remote requests cannot change settings or trigger network calls', async (t) => {
  const { call, sent } = await setup(t, 'remote');
  assert.equal((await call('PUT', route, { webhookUrl: 'https://example.com' })).status, 403);
  assert.equal((await call('POST', `${route}/test`, {})).status, 403);
  assert.equal(sent.length, 0);
});

test('malformed settings return 400 without updating', async (t) => {
  const { call, settings } = await setup(t);
  for (const body of [{ bad: true }, { secret: 1 }, { events: { unknown: true } }, { webhookUrl: 'file:///etc/passwd' }]) assert.equal((await call('PUT', route, body)).status, 400);
  assert.equal((await settings.read()).sessionAlerts.webhookUrl, '');
});
