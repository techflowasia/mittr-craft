import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import express from 'express';
import { serve } from './test-helpers.js';
import { registerCompanionRoutes } from './companion-routes.js';

test('local companion uploads validate type, size, filename and image headers before storing original bytes', async (t) => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'companion-'));
  t.after(() => fs.rm(dataDir, { recursive: true, force: true }));
  const app = express();
  registerCompanionRoutes(app, { express, dataDir, host: {}, requestScope: () => 'local' });
  const call = await serve(t, app);
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aC2kAAAAASUVORK5CYII=', 'base64');
  const upload = { filename: 'idle.png', type: 'image/png', data: png.toString('base64') };
  assert.deepEqual((await call('GET', '/api/mittr/companion')).body, { enabled: true, character: 'builtin', name: '', scale: 1, position: null, pictures: [], canChange: true });
  for (const patch of [
    { type: 'text/plain' }, { filename: '../idle.png' }, { type: 'image/jpeg' },
    { data: png.subarray(0, 20).toString('base64') },
    { data: Buffer.alloc(2 * 1024 * 1024 + 1).toString('base64') },
    { data: Buffer.from('broken').toString('base64') },
  ]) assert.equal((await call('POST', '/api/mittr/companion/pictures', { ...upload, ...patch })).status, 400);
  await assert.rejects(fs.stat(path.join(dataDir, 'companion/custom/idle.png')));
  const oversized = Buffer.from(png);
  oversized.writeUInt32BE(1025, 16);
  assert.equal((await call('POST', '/api/mittr/companion/pictures', { ...upload, data: oversized.toString('base64') })).status, 400);
  assert.equal((await call('PUT', '/api/mittr/companion', { enabled: true, character: 'custom', name: 'Robin' })).status, 400);
  for (const mood of ['idle', 'working', 'asking', 'alert', 'celebrate', 'sleepy']) {
    assert.equal((await call('POST', '/api/mittr/companion/pictures', { ...upload, filename: `${mood}.png` })).status, 200);
  }
  assert.equal((await call('PUT', '/api/mittr/companion', { enabled: true, character: 'custom', name: 'Robin' })).status, 200);
  const gif = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
  for (const [type, format, data] of [['image/png', 'png', png], ['image/gif', 'gif', gif]]) {
    assert.equal((await call('POST', '/api/mittr/companion/pictures', { filename: 'idle-2.png', type, data: data.toString('base64') })).status, 200);
    assert.deepEqual(await fs.readFile(path.join(dataDir, `companion/custom/idle-2.${format}`)), data);
  }
  await assert.rejects(fs.stat(path.join(dataDir, 'companion/custom/idle-2.png')));
  const preview = await fetch(`${call.base}/api/mittr/companion/pictures/idle-2.png`);
  assert.equal(preview.status, 200);
  assert.match(preview.headers.get('content-type'), /image\/gif/);
  assert.deepEqual(Buffer.from(await preview.arrayBuffer()), gif);
  assert.equal((await fetch(`${call.base}/api/mittr/companion/pictures/unknown.png`)).status, 404);
  assert.ok((await call('GET', '/api/mittr/companion')).body.pictures.includes('idle-2.png'));
  assert.equal((await call('PUT', '/api/mittr/companion', { enabled: false, character: 'custom', name: 'Robin' })).body.enabled, false);
  assert.equal((await call('GET', '/api/mittr/companion')).body.enabled, false);
  assert.equal((await call('DELETE', '/api/mittr/companion')).body.character, 'builtin');
  await assert.rejects(fs.stat(path.join(dataDir, 'companion/custom')));
});

test('geometry survives server restart and unrelated saves, and reset returns to defaults', async (t) => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'companion-position-'));
  t.after(() => fs.rm(dataDir, { recursive: true, force: true }));
  const start = async () => {
    const app = express();
    registerCompanionRoutes(app, { express, dataDir, host: {}, requestScope: () => 'local' });
    return serve(t, app);
  };
  let call = await start();
  const settings = { enabled: true, character: 'builtin', name: '' };
  const position = { x: -700, y: 125, displayId: 2 };
  assert.equal((await call('PUT', '/api/mittr/companion', { ...settings, scale: 1.5, position })).status, 200);
  call = await start();
  assert.equal((await call('GET', '/api/mittr/companion')).body.scale, 1.5);
  assert.deepEqual((await call('GET', '/api/mittr/companion')).body.position, position);
  assert.deepEqual((await call('PUT', '/api/mittr/companion', settings)).body.position, position);
  for (const scale of [0.4, 2.1, '1']) assert.equal((await call('PUT', '/api/mittr/companion', { ...settings, scale })).status, 400);
  const reset = await call('PUT', '/api/mittr/companion', { ...settings, scale: 1, position: null });
  assert.equal(reset.body.scale, 1);
  assert.equal(reset.body.position, null);
});

test('companion routes reject proxied and nonlocal clients without parsing uploads', async (t) => {
  const app = express();
  registerCompanionRoutes(app, { express, dataDir: '/unused', host: {}, requestScope: () => 'remote' });
  const call = await serve(t, app);
  for (const [method, route] of [['GET', '/api/mittr/companion'], ['PUT', '/api/mittr/companion'], ['DELETE', '/api/mittr/companion'], ['POST', '/api/mittr/companion/pictures']]) {
    assert.equal((await call(method, route)).status, 403);
  }
});
