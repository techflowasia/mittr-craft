import assert from 'node:assert/strict';
import test from 'node:test';
import { mittrClientHeader, withMittrClientHeader } from './client-header.js';

test('production identifies the installed app version', () => {
  assert.equal(mittrClientHeader({ OPENCHAMBER_HOST_APP_VERSION: '2.7.3+mittr.1.0.6' }), 'mittrcraft/2.7.3+mittr.1.0.6');
});

test('Dev and Gate identify as development clients', () => {
  for (const scheme of ['mittrcraft-dev', 'mittrcraft-gate']) {
    assert.equal(mittrClientHeader({ MITTRCRAFT_DEEP_LINK_SCHEME: scheme, OPENCHAMBER_HOST_APP_VERSION: '1.2.3' }), 'mittrcraft-dev/1.2.3');
  }
});

test('unknown or unusable versions send only the name', () => {
  for (const version of [undefined, '', ' \r\n/']) {
    assert.equal(mittrClientHeader({ OPENCHAMBER_HOST_APP_VERSION: version }), 'mittrcraft');
  }
});

test('versions contain only allowed characters and stop at 32 characters', () => {
  assert.equal(mittrClientHeader({ OPENCHAMBER_HOST_APP_VERSION: 'a'.repeat(40) }), `mittrcraft/${'a'.repeat(32)}`);
  assert.equal(mittrClientHeader({ OPENCHAMBER_HOST_APP_VERSION: 'v1.2_3+dev-4 /\r\n' }), 'mittrcraft/v1.2_3+dev-4');
});

test('only the broker and configured upstream receive the header', async () => {
  const calls = [];
  const fetchImpl = withMittrClientHeader((url, init) => { calls.push({ url, init }); }, {
    baseUrl: 'https://api.mittr.asia', upstreamV1: 'https://gateway.example/custom/v1',
  }, 'mittrcraft/1.2.3');
  for (const url of ['https://api.mittr.asia/desktop/catalog', 'https://gateway.example/custom/v1/chat/completions', 'https://other.example/desktop/catalog', 'https://api.mittr.asia.evil.example/x', 'https://gateway.example/custom/v10/x']) {
    await fetchImpl(url, { headers: { authorization: 'Bearer test-token' } });
  }
  assert.deepEqual(calls.map(({ init }) => new Headers(init.headers).get('X-Mittr-Client')), ['mittrcraft/1.2.3', 'mittrcraft/1.2.3', null, null, null]);
  assert.ok(calls.every(({ init }) => new Headers(init.headers).get('authorization') === 'Bearer test-token'));
});
