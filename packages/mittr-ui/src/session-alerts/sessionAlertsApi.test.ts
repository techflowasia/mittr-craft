import { expect, test } from 'bun:test';
import * as api from './sessionAlertsApi';

test('loads, saves and sends a test event through runtime fetch with no secret readback', async () => {
  const calls: Array<{ path: string; init?: RequestInit }> = [];
  const settings = { webhookUrl: '', events: { 'session.idle': true, 'form.created': true, 'permission.asked': true, 'goal.blocked': true, 'goal.completed': true }, hasSecret: true, canChange: true };
  const client = api.createSessionAlertsApi(async (path, init) => {
    calls.push({ path: String(path), init });
    return new Response(JSON.stringify(path.endsWith('/test') ? { sent: true } : settings));
  });
  expect(await client.load()).toEqual(settings);
  await client.save({ webhookUrl: 'https://example.com', secret: 'new-value' });
  await client.test();
  expect(calls.map(({ init }) => init?.method)).toEqual(['GET', 'PUT', 'POST']);
  expect(calls[2]?.path).toBe('/api/mittr/session-alerts/test');
  expect(JSON.parse(String(calls[1]?.init?.body))).toEqual({ webhookUrl: 'https://example.com', secret: 'new-value' });
});

test('failed requests report a safe error', async () => {
  const client = api.createSessionAlertsApi(async () => new Response(JSON.stringify({ error: 'Delivery failed' }), { status: 502 }));
  await expect(client.test()).rejects.toThrow('Delivery failed');
});
