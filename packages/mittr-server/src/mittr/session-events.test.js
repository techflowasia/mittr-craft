import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import test from 'node:test';
import http from 'node:http';

import * as alerts from './session-events.js';

const names = ['session.idle', 'form.created', 'permission.asked', 'goal.blocked', 'goal.completed'];
const options = (extra = {}) => ({
  readSettings: async () => ({ webhookUrl: 'https://example.com/alert', events: Object.fromEntries(names.map((name) => [name, true])) }),
  readSecret: async () => 'shared-value',
  lookup: async () => [{ address: '93.184.216.34', family: 4 }],
  sleep: async () => {},
  logger: { warn() {} },
  ...extra,
});
const payload = { event: 'session.idle', sessionId: 'ses_1', directory: '/work', title: 'Release', at: 123 };

test('posts the exact payload with an HMAC of the body and a five second timeout', async () => {
  const calls = [];
  const sender = alerts.createSessionEvents(options({ post: async (...args) => { calls.push(args); } }));
  assert.equal(await sender.send(payload), true);
  const [url, request] = calls[0];
  assert.equal(url.href, 'https://example.com/alert');
  assert.deepEqual(JSON.parse(request.body), payload);
  assert.equal(request.headers['X-MittrCraft-Signature'], `sha256=${createHmac('sha256', 'shared-value').update(request.body).digest('hex')}`);
  assert.equal(request.timeout, 5000);
  assert.deepEqual(request.address, { address: '93.184.216.34', family: 4 });
});

test('retries three times with exponential backoff and sanitized failure logs', async () => {
  let count = 0;
  const waits = [];
  const warnings = [];
  const sender = alerts.createSessionEvents(options({
    post: async () => { count++; throw new Error('shared-value https://example.com/alert'); },
    sleep: async (ms) => { waits.push(ms); }, logger: { warn: (...args) => warnings.push(args.join(' ')) },
  }));
  assert.equal(await sender.send(payload), false);
  assert.equal(count, 4);
  assert.deepEqual(waits, [250, 500, 1000]);
  assert.ok(warnings.length > 0);
  assert.ok(warnings.every((line) => !line.includes('shared-value') && !line.includes('https://')));
});

for (const name of names) test(`${name} is controlled by its own toggle`, async () => {
  let count = 0;
  let enabled = false;
  const sender = alerts.createSessionEvents(options({
    readSettings: async () => ({ webhookUrl: 'https://example.com', events: { [name]: enabled } }),
    post: async () => { count++; },
  }));
  assert.equal(await sender.send({ ...payload, event: name }), false);
  assert.equal(count, 0);
  enabled = true;
  assert.equal(await sender.send({ ...payload, event: name }), true);
  assert.equal(count, 1);
});

test('URL guard refuses non-http, credentials, private, reserved and mixed DNS answers', async () => {
  for (const url of ['file:///etc/passwd', 'ftp://example.com', 'https://user:pass@example.com', 'http://10.1.2.3', 'http://172.16.1.1', 'http://192.168.1.1', 'http://169.254.169.254', 'http://100.64.0.1', 'http://0.0.0.0', 'http://224.0.0.1', 'http://[fc00::1]', 'http://[fe80::1]', 'http://[::ffff:192.168.1.1]']) {
    await assert.rejects(alerts.resolveWebhookUrl(url), undefined, url);
  }
  await assert.rejects(alerts.resolveWebhookUrl('https://example.com', async () => [{ address: '93.184.216.34', family: 4 }, { address: '10.0.0.1', family: 4 }]));
  for (const url of ['http://localhost:1234', 'http://127.0.0.1', 'http://[::1]']) assert.ok((await alerts.resolveWebhookUrl(url)).address);
});

test('maps translated forms, permissions, status and goal metadata with session context', () => {
  const context = { directory: '/work', title: 'Release', at: 123 };
  assert.deepEqual(alerts.sessionEventPayload({ type: 'session.status', properties: { sessionID: 'ses_1', status: { type: 'idle' } } }, context), payload);
  assert.deepEqual(alerts.sessionEventPayload({ type: 'form.created', properties: { form: { id: 'form_1', sessionID: 'ses_1', title: 'Pick one', fields: [{ label: 'Branch?' }] } } }, context), {
    ...payload, event: 'form.created', pending: { kind: 'form', id: 'form_1', text: 'Pick one' },
  });
  assert.deepEqual(alerts.sessionEventPayload({ type: 'permission.asked', properties: { id: 'per_1', sessionID: 'ses_1', action: 'bash', resources: ['pwd'] } }, context), {
    ...payload, event: 'permission.asked', pending: { kind: 'permission', id: 'per_1', text: 'bash: pwd' },
  });
  for (const status of ['blocked', 'completed']) assert.equal(alerts.sessionEventPayload({ type: 'openchamber:session-metadata', properties: { sessionID: 'ses_1', metadata: { openchamber: { goal: { status } } } } }, context).event, `goal.${status}`);
  assert.equal(alerts.sessionEventPayload({ type: 'session.status', properties: { sessionID: 'ses_1', status: { type: 'busy' } } }, context), null);
});

test('subscriptions do not wait for delivery, deduplicate transitions and unsubscribe', async () => {
  const listeners = [];
  const calls = [];
  let stopped = 0;
  const events = { subscribe: (fn) => { listeners.push(fn); return () => { stopped++; }; }, subscribeUi: (fn) => { listeners.push(fn); return () => { stopped++; }; } };
  const sender = alerts.createSessionEvents(options({ events, resolveSession: async () => ({ title: 'Release', directory: '/work' }), post: async (...args) => { calls.push(args); } }));
  const event = { directory: '/work', translated: () => [{ type: 'form.created', properties: { form: { id: 'f1', sessionID: 'ses_1', title: 'Choose' } } }] };
  assert.equal(listeners[0](event), undefined);
  listeners[0](event);
  await sender.flush();
  assert.equal(calls.length, 1);
  sender.dispose();
  assert.equal(stopped, 2);
});

test('real transport posts to localhost, refuses redirects and times out', async (t) => {
  let received;
  const server = http.createServer(async (req, res) => {
    if (req.url === '/slow') return;
    if (req.url === '/redirect') { res.writeHead(302, { Location: 'http://10.0.0.1' }); res.end(); return; }
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    received = { method: req.method, body: Buffer.concat(chunks).toString(), signature: req.headers['x-mittrcraft-signature'] };
    res.end('ok');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const url = `http://localhost:${server.address().port}`;
  const sender = alerts.createSessionEvents(options({ readSettings: async () => ({ webhookUrl: url, events: { 'session.idle': true } }) }));
  assert.equal(await sender.send(payload), true);
  assert.equal(received.method, 'POST');
  assert.deepEqual(JSON.parse(received.body), payload);
  assert.ok(received.signature.startsWith('sha256='));
  const request = { body: '{}', headers: {}, address: { address: '127.0.0.1', family: 4 }, timeout: 30 };
  await assert.rejects(alerts.postSessionEvent(new URL(`${url}/redirect`), request));
  await assert.rejects(alerts.postSessionEvent(new URL(`${url}/slow`), request));
});

test('a later idle turn emits again and changes to the same settled goal do not repeat', async () => {
  const listeners = [];
  const bodies = [];
  const sender = alerts.createSessionEvents(options({ events: { subscribe: (fn) => { listeners.push(fn); }, subscribeUi: (fn) => { listeners.push(fn); } }, post: async (_url, request) => { bodies.push(JSON.parse(request.body)); } }));
  const status = (type) => listeners[0]({ translated: () => [{ type: 'session.status', properties: { sessionID: 'ses_1', status: { type } } }] });
  status('idle'); status('busy'); status('idle');
  for (const tokensUsed of [1, 2]) listeners[1]({ type: 'openchamber:session-metadata', properties: { sessionID: 'ses_1', metadata: { openchamber: { goal: { id: 'g1', status: 'completed', tokensUsed } } } } });
  await sender.flush();
  assert.equal(bodies.filter((body) => body.event === 'session.idle').length, 2);
  assert.equal(bodies.filter((body) => body.event === 'goal.completed').length, 1);
});

test('the UI status mirror does not duplicate an engine idle alert', async () => {
  const listeners = [];
  let count = 0;
  const sender = alerts.createSessionEvents(options({ events: { subscribe: (fn) => { listeners.push(fn); }, subscribeUi: (fn) => { listeners.push(fn); } }, post: async () => { count++; } }));
  listeners[0]({ translated: () => [{ type: 'session.status', properties: { sessionID: 'ses_1', status: { type: 'idle' } } }] });
  listeners[1]({ type: 'openchamber:session-status', properties: { sessionID: 'ses_1', status: 'idle' } });
  await sender.flush();
  assert.equal(count, 1);
});
