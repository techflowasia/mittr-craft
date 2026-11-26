import { jsonBody } from './json-body.js';
import { GOAL_STALL_MINUTES } from './mittr-settings.js';
import { isLocalRequest } from './tools/control-routes.js';
import { isPlainObject } from './values.js';

const ROUTE = '/api/mittr/goal/settings';
const BODY_LIMIT = '8kb';

const INVALID = `stallMinutes must be a whole number from ${GOAL_STALL_MINUTES.min} to ${GOAL_STALL_MINUTES.max}`;
const CANNOT_READ = 'Could not read the goal settings';
const CANNOT_STORE = 'Cannot store the goal settings on this machine';
const ONLY_ON_THIS_MAC = 'These settings can be changed only on this Mac';

const isValidBody = (body) => isPlainObject(body)
  && Object.keys(body).length === 1
  && Number.isInteger(body.stallMinutes)
  && body.stallMinutes >= GOAL_STALL_MINUTES.min
  && body.stallMinutes <= GOAL_STALL_MINUTES.max;

const viewOf = (settings, canChange) => ({ stallMinutes: settings.goal.stallMinutes, canChange });

export function registerGoalSettingsRoutes(app, { express, host, requestScope, mittrSettings, logger = console }) {
  const readJson = jsonBody(express, { limit: BODY_LIMIT });
  const local = (req) => isLocalRequest(req, { host, requestScope });
  const fromThisMac = (req, res, next) => (local(req) ? next() : res.status(403).json({ error: ONLY_ON_THIS_MAC }));

  app.get(ROUTE, async (req, res) => {
    try {
      return res.json(viewOf(await mittrSettings.read(), local(req)));
    } catch (error) {
      logger.warn('[mittr] could not read the goal settings:', error?.message ?? error);
      return res.status(500).json({ error: CANNOT_READ });
    }
  });

  app.put(ROUTE, fromThisMac, readJson, async (req, res) => {
    if (!isValidBody(req.body)) return res.status(400).json({ error: INVALID });
    try {
      return res.json(viewOf(await mittrSettings.update({ goal: { stallMinutes: req.body.stallMinutes } }), true));
    } catch (error) {
      logger.warn('[mittr] the goal settings could not be stored:', error?.message ?? error);
      return res.status(500).json({ error: CANNOT_STORE });
    }
  });
}
