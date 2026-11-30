import fs from 'node:fs';
import path from 'node:path';
import { jsonBody } from './json-body.js';
import { resolveWebhookUrl } from './session-events.js';
import { isLocalRequest } from './tools/control-routes.js';
import { isPlainObject } from './values.js';

const ROUTE = '/api/mittr/session-alerts';

export function registerSessionAlertRoutes(app, { express, host, requestScope, mittrSettings, alerts, dataDir, validateUrl = resolveWebhookUrl, logger = console }) {
  const local = (req) => isLocalRequest(req, { host, requestScope });
  const guard = (req, res, next) => local(req) ? next() : res.status(403).json({ error: 'Session alerts can be changed only on this computer' });
  const readJson = jsonBody(express, { limit: '16kb' });
  const view = async (canChange) => ({
    ...(await mittrSettings.read()).sessionAlerts,
    hasSecret: dataDir ? fs.existsSync(path.join(dataDir, 'session-alert-secret')) : Boolean(await mittrSettings.readSessionAlertSecret()),
    canChange,
  });
  app.get(ROUTE, async (req, res) => {
    try { return res.json(await view(local(req))); }
    catch { return res.status(500).json({ error: 'Could not read session alerts' }); }
  });
  app.put(ROUTE, guard, readJson, async (req, res) => {
    const body = req.body;
    if (!isPlainObject(body) || !Object.keys(body).length || Object.keys(body).some((key) => !['webhookUrl', 'events', 'secret'].includes(key))
      || (Object.hasOwn(body, 'secret') && (typeof body.secret !== 'string' || body.secret.length > 8192))) return res.status(400).json({ error: 'Invalid session alert settings' });
    try {
      if (body.webhookUrl) await validateUrl(body.webhookUrl);
    } catch { return res.status(400).json({ error: 'Webhook URL must use HTTP(S) and a public or localhost address' }); }
    const { secret, ...patch } = body;
    try {
      if (Object.keys(patch).length) await mittrSettings.update({ sessionAlerts: patch });
      if (Object.hasOwn(body, 'secret')) await mittrSettings.writeSessionAlertSecret(secret);
      return res.json(await view(true));
    } catch (error) {
      if (error instanceof TypeError) return res.status(400).json({ error: 'Invalid session alert settings' });
      logger.warn('[mittr] session alert settings could not be stored');
      return res.status(500).json({ error: 'Could not store session alerts' });
    }
  });
  app.post(`${ROUTE}/test`, guard, readJson, async (_req, res) => {
    const delivered = await alerts.send({ event: 'session.idle', sessionId: 'test', directory: '', title: 'MittrCraft test event', at: Date.now() }, { test: true });
    return res.status(delivered ? 200 : 502).json(delivered ? { sent: true } : { error: 'Test event could not be delivered. Check the webhook URL and try again.' });
  });
}
