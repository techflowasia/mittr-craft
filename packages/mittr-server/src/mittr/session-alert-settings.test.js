import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { createMittrSettings } from './mittr-settings.js';
import { tempDataDir } from './test-helpers.js';

test('session alerts default to no URL and retain independent toggles across unrelated updates', async (t) => {
  const settings = createMittrSettings({ dataDir: tempDataDir(t) });
  const defaults = (await settings.read()).sessionAlerts;
  assert.equal(defaults?.webhookUrl, '');
  assert.equal(Object.keys(defaults.events).length, 5);
  await settings.update({ sessionAlerts: { webhookUrl: 'https://example.com', events: { 'form.created': false } } });
  await settings.update({ sidebarSide: 'right' });
  const stored = (await settings.read()).sessionAlerts;
  assert.equal(stored.webhookUrl, 'https://example.com');
  assert.equal(stored.events['form.created'], false);
  assert.equal(stored.events['permission.asked'], true);
  for (const patch of [{ webhookUrl: 1 }, { events: { bad: true } }, { events: { 'session.idle': 'yes' } }, { secret: 'not-here' }, { webhookUrl: 'file:///etc/passwd' }]) {
    await assert.rejects(settings.update({ sessionAlerts: patch }), TypeError);
  }
});

test('shared secret is sealed separately, private on disk and never returned by settings', async (t) => {
  const dataDir = tempDataDir(t);
  const settings = createMittrSettings({ dataDir, encrypt: (text) => Buffer.from(`sealed:${text}`), decrypt: (buffer) => buffer.toString().slice(7) });
  assert.equal(await settings.readSessionAlertSecret(), '');
  await settings.writeSessionAlertSecret('shared-value');
  assert.equal(await settings.readSessionAlertSecret(), 'shared-value');
  const file = path.join(dataDir, 'session-alert-secret');
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  assert.equal(fs.readFileSync(file, 'utf8'), 'sealed:shared-value');
  assert.ok(!JSON.stringify(await settings.read()).includes('shared-value'));
  await settings.writeSessionAlertSecret('');
  assert.equal(await settings.readSessionAlertSecret(), '');
});
