import fs from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';

import { writePrivateAtomic } from './private-file.js';
import { isPlainObject } from './values.js';
import { defaultSessionAlerts, SESSION_EVENT_NAMES } from './session-events.js';

const alertsOf = (stored) => {
  const defaults = defaultSessionAlerts();
  const alerts = isPlainObject(stored) ? stored : {};
  return { webhookUrl: typeof alerts.webhookUrl === 'string' ? alerts.webhookUrl : '', events: Object.fromEntries(SESSION_EVENT_NAMES.map((name) => [name, typeof alerts.events?.[name] === 'boolean' ? alerts.events[name] : defaults.events[name]])) };
};

const checkAlertsPatch = (patch) => {
  if (!isPlainObject(patch) || Object.keys(patch).some((key) => !['webhookUrl', 'events'].includes(key))) throw new TypeError('Invalid session alert settings');
  if (Object.hasOwn(patch, 'webhookUrl')) {
    if (typeof patch.webhookUrl !== 'string') throw new TypeError('Invalid webhook URL');
    if (patch.webhookUrl) {
      let url;
      try { url = new URL(patch.webhookUrl); } catch { throw new TypeError('Invalid webhook URL'); }
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.hash) throw new TypeError('Invalid webhook URL');
    }
  }
  if (Object.hasOwn(patch, 'events') && (!isPlainObject(patch.events) || Object.entries(patch.events).some(([key, value]) => !SESSION_EVENT_NAMES.includes(key) || typeof value !== 'boolean'))) throw new TypeError('Invalid session alert events');
};

const SETTINGS_FILE = 'mittr-settings.json';
const UPSTREAM_SETTINGS_FILE = 'settings.json';
const PARKED = 'mittr';
const HOST = /^[a-z0-9.-]+$/;
const BRACKETED = /^\[([0-9a-f:.]+)\]$/;
const INVALID_SWITCH = 'showOtherProviders must be true or false';
const INVALID_SUGGESTION_STYLE = 'suggestionStyle must be next-step or unfinished-only';

export const SUGGESTION_STYLES = Object.freeze(['next-step', 'unfinished-only']);
export const DEFAULT_SUGGESTION_STYLE = 'next-step';

const INVALID_SIDEBAR_SIDE = 'sidebarSide must be left or right';

export const SIDEBAR_SIDES = Object.freeze(['left', 'right']);
export const DEFAULT_SIDEBAR_SIDE = 'left';

const isSidebarSide = (value) => SIDEBAR_SIDES.includes(value);
const sidebarSideOf = (value) => (isSidebarSide(value) ? value : DEFAULT_SIDEBAR_SIDE);

const isSuggestionStyle = (value) => SUGGESTION_STYLES.includes(value);
const suggestionStyleOf = (value) => (isSuggestionStyle(value) ? value : DEFAULT_SUGGESTION_STYLE);

const PARKED_TOOL_KEYS = Object.freeze({
  agentComputerToolEnabled: 'computer',
  agentChromeToolEnabled: 'chrome',
  agentChromeProfile: 'chromeProfile',
  agentChromeHeaded: 'chromeHeaded',
  agentChromeApprovedHosts: 'chromeApprovedHosts',
});

export const VOICE_STEP_CAP = Object.freeze({ fallback: 8, min: 1, max: 20 });
export const VOICE_REPLY_MAX_CHARS = Object.freeze({ fallback: 8000, min: 1000, max: 30000 });

export const GOAL_STALL_MINUTES = Object.freeze({ fallback: 30, min: 0, max: 1440 });

const goalOf = (stored) => {
  const goal = isPlainObject(stored) ? stored : {};
  return { stallMinutes: Number.isInteger(goal.stallMinutes) && goal.stallMinutes >= GOAL_STALL_MINUTES.min && goal.stallMinutes <= GOAL_STALL_MINUTES.max ? goal.stallMinutes : GOAL_STALL_MINUTES.fallback };
};

const GOAL_FIELDS = Object.freeze({
  stallMinutes: (value) => Number.isInteger(value) && value >= GOAL_STALL_MINUTES.min && value <= GOAL_STALL_MINUTES.max,
});

const PARKED_VOICE_KEYS = Object.freeze({ voiceStepCap: 'stepCap', voiceReplyMaxChars: 'replyMaxChars' });

const inRange = (value, { min, max }) => Number.isInteger(value) && value >= min && value <= max;

const stepCapOf = (value) => (inRange(value, VOICE_STEP_CAP) ? value : VOICE_STEP_CAP.fallback);

const replyMaxCharsOf = (value) => {
  const number = Number(value);
  if (value === null || value === '' || !Number.isFinite(number)) return VOICE_REPLY_MAX_CHARS.fallback;
  return Math.min(VOICE_REPLY_MAX_CHARS.max, Math.max(VOICE_REPLY_MAX_CHARS.min, Math.round(number)));
};

const voiceOf = (stored) => {
  const voice = isPlainObject(stored) ? stored : {};
  return { stepCap: stepCapOf(voice.stepCap), replyMaxChars: replyMaxCharsOf(voice.replyMaxChars) };
};

const VOICE_FIELDS = Object.freeze({
  stepCap: (value) => inRange(value, VOICE_STEP_CAP),
  replyMaxChars: (value) => inRange(value, VOICE_REPLY_MAX_CHARS),
});

const NOT_IN_PROFILE_NAME = /[/\\~\0]/;
const DOT_NAMES = new Set(['.', '..']);

const isBoolean = (value) => value === true || value === false;
const isText = (value) => value === String(value);
const hostOf = (value) => (isText(value) ? value.trim().toLowerCase() : '');
const isPageIPv6 = (host) => {
  const inner = BRACKETED.exec(host)?.[1];
  if (!inner || !net.isIPv6(inner)) return false;
  try {
    return new URL(`http://${host}/`).hostname === host;
  } catch {
    return false;
  }
};
export const isHost = (value) => {
  const host = hostOf(value);
  return HOST.test(host) || isPageIPv6(host);
};
export const profileOf = (value) => {
  const name = isText(value) ? value.trim() : '';
  return name && !name.startsWith('-') && !NOT_IN_PROFILE_NAME.test(name) && !DOT_NAMES.has(name) ? name : null;
};

const TOOL_FIELDS = Object.freeze({
  computer: isBoolean,
  chrome: isBoolean,
  chromeHeaded: isBoolean,
  chromeProfile: (value) => value === null || profileOf(value) !== null,
  chromeApprovedHosts: (value) => Array.isArray(value) && value.every(isHost),
  widgets: isBoolean,
});

const hostsOf = (value) => (Array.isArray(value) ? [...new Set(value.filter(isHost).map(hostOf))] : []);

const toolsOf = (stored) => {
  const tools = isPlainObject(stored) ? stored : {};
  return {
    computer: tools.computer !== false,
    chrome: tools.chrome !== false,
    chromeProfile: profileOf(tools.chromeProfile),
    chromeHeaded: tools.chromeHeaded !== false,
    chromeApprovedHosts: hostsOf(tools.chromeApprovedHosts),
    widgets: tools.widgets !== false,
  };
};

const settingsOf = (stored) => ({
  showOtherProviders: stored.showOtherProviders === true,
  tools: toolsOf(stored.tools),
  voice: voiceOf(stored.voice),
  suggestionStyle: suggestionStyleOf(stored.suggestionStyle),
  sidebarSide: sidebarSideOf(stored.sidebarSide),
  goal: goalOf(stored.goal),
  sessionAlerts: alertsOf(stored.sessionAlerts),
});

const checkToolPatch = (patch) => {
  if (!isPlainObject(patch)) throw new TypeError('tools must be an object of tool settings');
  for (const [key, value] of Object.entries(patch)) {
    if (!Object.hasOwn(TOOL_FIELDS, key) || !TOOL_FIELDS[key](value)) throw new TypeError(`Unknown or invalid tool setting: ${key}`);
  }
};

const checkVoicePatch = (patch) => {
  if (!isPlainObject(patch)) throw new TypeError('voice must be an object of voice settings');
  for (const [key, value] of Object.entries(patch)) {
    if (!Object.hasOwn(VOICE_FIELDS, key) || !VOICE_FIELDS[key](value)) throw new TypeError(`Unknown or invalid voice setting: ${key}`);
  }
};

const checkGoalPatch = (patch) => {
  if (!isPlainObject(patch)) throw new TypeError('goal must be an object of goal settings');
  for (const [key, value] of Object.entries(patch)) {
    if (!Object.hasOwn(GOAL_FIELDS, key) || !GOAL_FIELDS[key](value)) throw new TypeError(`Unknown or invalid goal setting: ${key}`);
  }
};

const checkPatch = (patch) => {
  if (!isPlainObject(patch) || !['showOtherProviders', 'tools', 'voice', 'suggestionStyle', 'sidebarSide', 'goal', 'sessionAlerts'].some((key) => Object.hasOwn(patch, key))) {
    throw new TypeError(`${INVALID_SWITCH}, or tools must be given`);
  }
  if (Object.hasOwn(patch, 'showOtherProviders') && !isBoolean(patch.showOtherProviders)) throw new TypeError(INVALID_SWITCH);
  if (Object.hasOwn(patch, 'tools')) checkToolPatch(patch.tools);
  if (Object.hasOwn(patch, 'voice')) checkVoicePatch(patch.voice);
  if (Object.hasOwn(patch, 'goal')) checkGoalPatch(patch.goal);
  if (Object.hasOwn(patch, 'sessionAlerts')) checkAlertsPatch(patch.sessionAlerts);
  if (Object.hasOwn(patch, 'suggestionStyle') && !isSuggestionStyle(patch.suggestionStyle)) throw new TypeError(INVALID_SUGGESTION_STYLE);
  if (Object.hasOwn(patch, 'sidebarSide') && !isSidebarSide(patch.sidebarSide)) throw new TypeError(INVALID_SIDEBAR_SIDE);
};

const storedFieldsOf = (stored) => {
  const fields = {};
  if (Object.hasOwn(stored, 'showOtherProviders')) fields.showOtherProviders = stored.showOtherProviders === true;
  if (Object.hasOwn(stored, 'tools')) fields.tools = toolsOf(stored.tools);
  if (Object.hasOwn(stored, 'voice')) fields.voice = voiceOf(stored.voice);
  if (Object.hasOwn(stored, 'suggestionStyle')) fields.suggestionStyle = suggestionStyleOf(stored.suggestionStyle);
  if (Object.hasOwn(stored, 'sidebarSide')) fields.sidebarSide = sidebarSideOf(stored.sidebarSide);
  if (Object.hasOwn(stored, 'goal')) fields.goal = goalOf(stored.goal);
  if (Object.hasOwn(stored, 'sessionAlerts')) fields.sessionAlerts = alertsOf(stored.sessionAlerts);
  if (stored.dictationCarried === true) fields.dictationCarried = true;
  return fields;
};

/**
 * MittrCraft's own settings, `<dataDir>/mittr-settings.json`, kept apart from
 * upstream's settings.json, whose allowlist drops keys it does not know (R44).
 *
 * Reading fails closed: a missing file, one that cannot be read or parsed, or
 * a value that is not exactly `true` all read as the defaults, which keep the
 * engine locked to Mittr. A damaged file is reported once.
 *
 * `update(patch)` takes an explicit true or false, a tools patch, a voice
 * patch, a suggestion style, a sidebar side, a goal patch, or several, and returns what it stored. Updates run one at a time, each on what the one
 * before it stored, and each writes a private (0600) temp file and renames it
 * over the old one, so a reader never sees half a file. A damaged file is
 * replaced.
 */
export function createMittrSettings({ dataDir, logger = console, encrypt, decrypt }) {
  const filePath = path.join(dataDir, SETTINGS_FILE);
  let warned = false;

  const readStored = async () => {
    let stored;
    try {
      stored = JSON.parse(await fs.readFile(filePath, 'utf8'));
    } catch (error) {
      if (error?.code !== 'ENOENT' && !warned) {
        warned = true;
        logger.warn(`[mittr] ${filePath} cannot be read; other providers stay hidden:`, error?.message ?? error);
      }
      return {};
    }
    return isPlainObject(stored) ? stored : {};
  };

  const read = async () => settingsOf(await readStored());

  const write = async (settings) => {
    await fs.mkdir(dataDir, { recursive: true });
    writePrivateAtomic(filePath, `${JSON.stringify(settings, null, 2)}\n`);
  };

  let updating = Promise.resolve();
  const queued = (work) => {
    const done = updating.then(work);
    updating = done.catch(() => {});
    return done;
  };

  const update = (patch) => queued(async () => {
    checkPatch(patch);
    const next = storedFieldsOf(await readStored());
    if (Object.hasOwn(patch, 'showOtherProviders')) next.showOtherProviders = patch.showOtherProviders;
    if (Object.hasOwn(patch, 'tools')) next.tools = toolsOf({ ...toolsOf(next.tools), ...patch.tools });
    if (Object.hasOwn(patch, 'voice')) next.voice = voiceOf({ ...voiceOf(next.voice), ...patch.voice });
    if (Object.hasOwn(patch, 'suggestionStyle')) next.suggestionStyle = patch.suggestionStyle;
    if (Object.hasOwn(patch, 'sidebarSide')) next.sidebarSide = patch.sidebarSide;
    if (Object.hasOwn(patch, 'goal')) next.goal = goalOf({ ...goalOf(next.goal), ...patch.goal });
    if (Object.hasOwn(patch, 'sessionAlerts')) {
      const previous = alertsOf(next.sessionAlerts);
      next.sessionAlerts = alertsOf({ ...previous, ...patch.sessionAlerts, events: { ...previous.events, ...patch.sessionAlerts.events } });
    }
    await write(next);
    return settingsOf(next);
  });

  const readParked = async () => {
    let settings;
    try {
      settings = JSON.parse(await fs.readFile(path.join(dataDir, UPSTREAM_SETTINGS_FILE), 'utf8'));
    } catch (error) {
      if (error?.code === 'ENOENT') return {};
      throw error;
    }
    return isPlainObject(settings?.[PARKED]) ? settings[PARKED] : {};
  };

  const carryParkedToolSettings = () => queued(async () => {
    const stored = await readStored();
    if (Object.hasOwn(stored, 'tools')) return null;
    const parked = await readParked();
    const carried = Object.entries(PARKED_TOOL_KEYS).filter(([key]) => Object.hasOwn(parked, key));
    if (carried.length === 0) return null;
    const tools = toolsOf(Object.fromEntries(carried.map(([key, field]) => [field, parked[key]])));
    await write({ ...storedFieldsOf(stored), tools });
    return tools;
  });

  const carryParkedVoiceSettings = () => queued(async () => {
    const stored = await readStored();
    if (Object.hasOwn(stored, 'voice')) return null;
    const parked = await readParked();
    const carried = Object.entries(PARKED_VOICE_KEYS).filter(([key]) => Object.hasOwn(parked, key));
    if (carried.length === 0) return null;
    const voice = voiceOf(Object.fromEntries(carried.map(([key, field]) => [field, parked[key]])));
    await write({ ...storedFieldsOf(stored), voice });
    return voice;
  });

  const dictationCarryPending = async () => {
    if ((await readStored()).dictationCarried === true) return false;
    const parked = await readParked().catch(() => ({}));
    return parked.sttProvider === 'mittr';
  };

  const markDictationCarried = () => queued(async () => {
    await write({ ...storedFieldsOf(await readStored()), dictationCarried: true });
  });

  const secretPath = path.join(dataDir, 'session-alert-secret');
  const readSessionAlertSecret = async () => {
    let sealed;
    try { sealed = await fs.readFile(secretPath); } catch (error) { if (error.code === 'ENOENT') return ''; throw error; }
    if (!decrypt) throw new Error('Secret store unavailable');
    return decrypt(sealed);
  };
  const writeSessionAlertSecret = (secret) => queued(async () => {
    if (typeof secret !== 'string' || secret.length > 8192) throw new TypeError('Invalid session alert secret');
    if (!secret) { await fs.unlink(secretPath).catch((error) => { if (error.code !== 'ENOENT') throw error; }); return; }
    if (!encrypt) throw new Error('Secret store unavailable');
    const sealed = encrypt(secret);
    await fs.mkdir(dataDir, { recursive: true });
    writePrivateAtomic(secretPath, sealed);
  });
  return { read, update, readSessionAlertSecret, writeSessionAlertSecret, carryParkedToolSettings, carryParkedVoiceSettings, dictationCarryPending, markDictationCarried };
}
