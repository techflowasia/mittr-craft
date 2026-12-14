import fs from 'node:fs/promises';
import path from 'node:path';
import { readCompanionImage } from './companion-image.js';
import { jsonBody } from './json-body.js';
import { isLocalRequest } from './tools/control-routes.js';

const MOODS = ['idle', 'working', 'asking', 'alert', 'celebrate', 'sleepy'];
const FILES = MOODS.flatMap((mood) => [`${mood}.png`, `${mood}-2.png`]);
const TYPES = { 'image/png': 'png', 'image/jpeg': 'jpeg', 'image/webp': 'webp', 'image/gif': 'gif' };
const DEFAULTS = { enabled: true, character: 'builtin', name: '', scale: 1, position: null };
const validPosition = (value) => value === null || (value && Number.isFinite(value.x) && Number.isFinite(value.y) && (value.displayId === undefined || Number.isFinite(value.displayId)));
const ROUTE = '/api/mittr/companion';

export function registerCompanionRoutes(app, { express, dataDir, host, requestScope }) {
  const dir = path.join(dataDir, 'companion');
  const custom = path.join(dir, 'custom');
  const settingsFile = path.join(dir, 'settings.json');
  let queue = Promise.resolve();
  const local = (req) => isLocalRequest(req, { host, requestScope });
  const guard = (req, res, next) => local(req) ? next() : res.status(403).json({ error: 'Change companion settings on this computer' });
  const read = async () => {
    try {
      const value = JSON.parse(await fs.readFile(settingsFile, 'utf8'));
      return { enabled: value.enabled !== false, character: value.character === 'custom' ? 'custom' : 'builtin', name: typeof value.name === 'string' ? value.name.slice(0, 60) : '', scale: Number.isFinite(value.scale) ? Math.max(0.5, Math.min(2, value.scale)) : 1, position: validPosition(value.position) ? value.position : null };
    } catch { return { ...DEFAULTS }; }
  };
  const pictures = async () => {
    try { return [...new Set((await fs.readdir(custom)).filter((name) => /\.(png|jpg|jpeg|webp|gif)$/.test(name)).map((name) => name.replace(/\.[^.]+$/, '.png')).filter((name) => FILES.includes(name)))]; }
    catch { return []; }
  };
  const view = async (canChange) => ({ ...await read(), pictures: await pictures(), canChange });
  const write = async (settings) => {
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(`${settingsFile}.tmp`, JSON.stringify(settings), { mode: 0o600 });
    await fs.rename(`${settingsFile}.tmp`, settingsFile);
  };
  const mutate = (handler) => async (req, res) => {
    const operation = queue.then(() => handler(req, res));
    queue = operation.catch(() => {});
    try { await operation; }
    catch { if (!res.headersSent) res.status(500).json({ error: 'Could not save companion settings' }); }
  };
  app.get(ROUTE, guard, async (req, res) => res.json(await view(local(req))));
  app.get(`${ROUTE}/pictures/:slot`, guard, async (req, res) => {
    if (!FILES.includes(req.params.slot)) return res.status(404).end();
    const slot = req.params.slot.slice(0, -4);
    for (const extension of ['png', 'jpg', 'jpeg', 'webp', 'gif']) {
      try {
        const bytes = await fs.readFile(path.join(custom, `${slot}.${extension}`));
        return res.set('Cache-Control', 'no-store').type(extension).send(bytes);
      } catch {}
    }
    return res.status(404).end();
  });
  app.put(ROUTE, guard, jsonBody(express, { limit: '8kb' }), mutate(async (req, res) => {
    const body = req.body;
    if (!body || Object.keys(body).some((key) => !['enabled', 'character', 'name', 'scale', 'position'].includes(key))
      || (body.scale !== undefined && (!Number.isFinite(body.scale) || body.scale < 0.5 || body.scale > 2))
      || (body.position !== undefined && !validPosition(body.position))
      || typeof body.enabled !== 'boolean' || !['builtin', 'custom'].includes(body.character)
      || typeof body.name !== 'string' || body.name.length > 60) return res.status(400).json({ error: 'Invalid companion settings' });
    const frames = await pictures();
    if (body.character === 'custom' && !MOODS.every((mood) => frames.includes(`${mood}.png`))) {
      return res.status(400).json({ error: 'Add the first picture for all six moods before choosing your character' });
    }
    await write({ ...await read(), enabled: body.enabled, character: body.character, name: body.name.trim(), ...(body.scale !== undefined ? { scale: body.scale } : {}), ...(body.position !== undefined ? { position: body.position } : {}) });
    return res.json(await view(true));
  }));
  app.post(`${ROUTE}/pictures`, guard, jsonBody(express, { limit: '3mb' }), mutate(async (req, res) => {
    const { filename, type, data } = req.body ?? {};
    if (!FILES.includes(filename)) return res.status(400).json({ error: 'Invalid picture slot' });
    if (!Object.hasOwn(TYPES, type ?? '') || typeof data !== 'string') return res.status(400).json({ error: 'Choose a PNG, JPEG, WebP or GIF picture' });
    const bytes = Buffer.from(data, 'base64');
    if (bytes.length > 2 * 1024 * 1024) return res.status(400).json({ error: 'Choose a picture no larger than 2 MB' });
    let image;
    try {
      image = readCompanionImage(bytes);
      if (image.type !== type) {
        return res.status(400).json({ error: 'Choose a valid picture no larger than 1024 × 1024 pixels' });
      }
    } catch { return res.status(400).json({ error: 'This picture is broken or larger than 1024 × 1024 pixels' }); }
    await fs.mkdir(custom, { recursive: true });
    const slot = filename.slice(0, -4);
    const target = path.join(custom, `${slot}.${image.extension}`);
    await fs.writeFile(`${target}.tmp`, bytes, { mode: 0o600 });
    await fs.rename(`${target}.tmp`, target);
    for (const extension of ['png', 'jpg', 'jpeg', 'webp', 'gif']) {
      if (extension !== image.extension) await fs.rm(path.join(custom, `${slot}.${extension}`), { force: true });
    }
    await write(await read());
    return res.json(await view(true));
  }));
  app.delete(ROUTE, guard, mutate(async (_req, res) => {
    await write({ ...await read(), character: 'builtin', name: '' });
    await fs.rm(custom, { recursive: true, force: true });
    return res.json(await view(true));
  }));
}
