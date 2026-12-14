import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import express from 'express';
import sharp from 'sharp';
import { serve } from './test-helpers.js';
import { registerCompanionRoutes } from './companion-routes.js';

test('local companion uploads validate type, size, filename and decoded image before storing', async (t) => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'companion-'));
  t.after(() => fs.rm(dataDir, { recursive: true, force: true }));
  const app = express();
  registerCompanionRoutes(app, { express, dataDir, host: {}, requestScope: () => 'local' });
  const call = await serve(t, app);
  const png = await sharp({ create: { width: 8, height: 8, channels: 4, background: '#ffffff' } }).png().toBuffer();
  const upload = { filename: 'idle.png', type: 'image/png', data: png.toString('base64') };
  assert.deepEqual((await call('GET', '/api/mittr/companion')).body, { enabled: true, character: 'builtin', name: '', pictures: [], canChange: true });
  for (const patch of [
    { type: 'text/plain' }, { filename: '../idle.png' },
    { data: Buffer.alloc(2 * 1024 * 1024 + 1).toString('base64') },
    { data: Buffer.from('broken').toString('base64') },
  ]) assert.equal((await call('POST', '/api/mittr/companion/pictures', { ...upload, ...patch })).status, 400);
  await assert.rejects(fs.stat(path.join(dataDir, 'companion/custom/idle.png')));
  const oversized = await sharp({ create: { width: 1025, height: 1, channels: 4, background: '#fff' } }).png().toBuffer();
  assert.equal((await call('POST', '/api/mittr/companion/pictures', { ...upload, data: oversized.toString('base64') })).status, 400);
  assert.equal((await call('PUT', '/api/mittr/companion', { enabled: true, character: 'custom', name: 'Robin' })).status, 400);
  for (const mood of ['idle', 'working', 'asking', 'alert', 'celebrate', 'sleepy']) {
    assert.equal((await call('POST', '/api/mittr/companion/pictures', { ...upload, filename: `${mood}.png` })).status, 200);
  }
  assert.equal((await call('PUT', '/api/mittr/companion', { enabled: true, character: 'custom', name: 'Robin' })).status, 200);
  for (const [type, format] of [['image/jpeg', 'jpeg'], ['image/webp', 'webp'], ['image/gif', 'gif']]) {
    const data = await sharp(png).toFormat(format).toBuffer();
    assert.equal((await call('POST', '/api/mittr/companion/pictures', { filename: 'idle-2.png', type, data: data.toString('base64') })).status, 200);
    assert.equal((await sharp(await fs.readFile(path.join(dataDir, 'companion/custom/idle-2.png'))).metadata()).format, 'png');
  }
  assert.equal((await call('PUT', '/api/mittr/companion', { enabled: false, character: 'custom', name: 'Robin' })).body.enabled, false);
  assert.equal((await call('GET', '/api/mittr/companion')).body.enabled, false);
  assert.equal((await call('DELETE', '/api/mittr/companion')).body.character, 'builtin');
  await assert.rejects(fs.stat(path.join(dataDir, 'companion/custom')));
});

test('companion routes reject proxied and nonlocal clients without parsing uploads', async (t) => {
  const app = express();
  registerCompanionRoutes(app, { express, dataDir: '/unused', host: {}, requestScope: () => 'remote' });
  const call = await serve(t, app);
  for (const [method, route] of [['GET', '/api/mittr/companion'], ['PUT', '/api/mittr/companion'], ['DELETE', '/api/mittr/companion'], ['POST', '/api/mittr/companion/pictures']]) {
    assert.equal((await call(method, route)).status, 403);
  }
});
