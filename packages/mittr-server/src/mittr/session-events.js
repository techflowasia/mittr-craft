import { createHmac } from 'node:crypto';
import { lookup as dnsLookup } from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { setTimeout as sleep } from 'node:timers/promises';

export const SESSION_EVENT_NAMES = Object.freeze(['session.idle', 'form.created', 'permission.asked', 'goal.blocked', 'goal.completed']);
export const defaultSessionAlerts = () => ({ webhookUrl: '', events: Object.fromEntries(SESSION_EVENT_NAMES.map((name) => [name, true])) });

const hostnameOf = (url) => url.hostname.replace(/^\[|\]$/g, '');
const allowedAddress = (address) => {
  if (net.isIPv4(address)) {
    const [a, b] = address.split('.').map(Number);
    if (a === 127) return true;
    return a !== 0 && a !== 10 && a !== 169 && a !== 172 && a !== 192 && a !== 198
      && a < 224 && !(a === 100 && b >= 64 && b <= 127);
  }
  if (!net.isIPv6(address)) return false;
  const normalized = hostnameOf(new URL(`http://[${address}]`));
  if (normalized === '::1') return true;
  return /^[23][0-9a-f]{3}:/.test(normalized) && !normalized.startsWith('2001:') && !normalized.startsWith('2002:');
};

export async function resolveWebhookUrl(value, lookup = dnsLookup) {
  const url = new URL(value);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.hash) throw new TypeError('Use an HTTP(S) webhook URL without credentials or a fragment');
  const hostname = hostnameOf(url);
  const family = net.isIP(hostname);
  const addresses = family ? [{ address: hostname, family }]
    : hostname === 'localhost' ? [{ address: '127.0.0.1', family: 4 }]
      : await Promise.race([
        lookup(hostname, { all: true, signal: AbortSignal.timeout(5000) }),
        sleep(5000, null, { ref: false }).then(() => { throw new Error('Webhook DNS lookup timed out'); }),
      ]);
  if (!addresses.length || addresses.some(({ address }) => !allowedAddress(address))) throw new TypeError('Webhook addresses must be public or localhost');
  return { url, address: addresses[0] };
}

export const postSessionEvent = (url, { body, headers, address, timeout, signal }) => new Promise((resolve, reject) => {
  const transport = url.protocol === 'https:' ? https : http;
  const request = transport.request(url, {
    method: 'POST', headers: { ...headers, 'Content-Length': Buffer.byteLength(body) },
    signal: AbortSignal.any([AbortSignal.timeout(timeout), ...(signal ? [signal] : [])]),
    lookup: (_hostname, options, callback) => options.all
      ? callback(null, [address]) : callback(null, address.address, address.family),
    agent: false,
  }, (response) => {
    response.resume();
    if (response.statusCode >= 200 && response.statusCode < 300) resolve();
    else reject(new Error('Webhook refused the event'));
  });
  request.on('error', reject);
  request.end(body);
});

const text = (value) => typeof value === 'string' ? value : '';

export function sessionEventPayload(input, { directory = '', title = '', at = Date.now() } = {}) {
  const properties = input?.properties ?? {};
  let event = input?.type;
  let sessionId = text(properties.sessionID ?? properties.sessionId);
  let pending;
  if (event === 'session.status' || event === 'openchamber:session-status') {
    if ((properties.status?.type ?? properties.status) !== 'idle') return null;
    event = 'session.idle';
  } else if (event === 'form.created') {
    const form = properties.form;
    sessionId = text(form?.sessionID) || sessionId;
    if (!form?.id) return null;
    pending = { kind: 'form', id: text(form.id), text: text(form.title) || text(form.fields?.[0]?.label) };
  } else if (event === 'permission.asked') {
    if (!properties.id) return null;
    pending = { kind: 'permission', id: text(properties.id), text: text(properties.message) || [text(properties.action), ...(properties.resources ?? []).filter((item) => typeof item === 'string')].filter(Boolean).join(': ') };
  } else if (event === 'openchamber:session-metadata') {
    const status = properties.metadata?.openchamber?.goal?.status;
    if (!['blocked', 'completed'].includes(status)) return null;
    event = `goal.${status}`;
  }
  if (!SESSION_EVENT_NAMES.includes(event) || !sessionId) return null;
  return { event, sessionId, directory, title, at, ...(pending ? { pending } : {}) };
}

export function createSessionEvents({ readSettings, readSecret, events, resolveSession = async () => ({}), lookup = dnsLookup, post = postSessionEvent, sleep: wait = sleep, logger = console, now = Date.now }) {
  const running = new Set();
  const seen = new Map();
  const controller = new AbortController();
  let disposed = false;
  const send = async (payload, { test = false } = {}) => {
    try {
      const settings = await readSettings();
      if (disposed || !settings.webhookUrl || (!test && settings.events?.[payload.event] !== true)) return false;
      const secret = await readSecret();
      const body = JSON.stringify(payload);
      const headers = { 'Content-Type': 'application/json' };
      if (secret) headers['X-MittrCraft-Signature'] = `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`;
      for (let attempt = 0; attempt < 4 && !disposed; attempt++) {
        try {
          const { url, address } = await resolveWebhookUrl(settings.webhookUrl, lookup);
          if (disposed) return false;
          await post(url, { body, headers, address, timeout: 5000, signal: controller.signal });
          return true;
        } catch {
          if (disposed) return false;
          if (attempt === 3) break;
          await wait(250 * 2 ** attempt, undefined, { signal: controller.signal });
        }
      }
      logger.warn('[mittr] session alert delivery failed after four attempts');
    } catch {
      if (!disposed) logger.warn('[mittr] session alert could not be prepared');
    }
    return false;
  };
  const take = (input, directory = '') => {
    const properties = input?.properties ?? {};
    const sessionId = text(properties.form?.sessionID ?? properties.sessionID ?? properties.sessionId);
    const key = `${sessionId}:${input?.type}`;
    const identity = input?.type === 'form.created' ? properties.form?.id
      : input?.type === 'permission.asked' ? properties.id
        : input?.type === 'openchamber:session-metadata' ? `${properties.metadata?.openchamber?.goal?.id}:${properties.metadata?.openchamber?.goal?.status}`
          : JSON.stringify(properties.status);
    if (seen.has(key) && seen.get(key) === identity) return;
    seen.set(key, identity);
    while (seen.size > 2000) seen.delete(seen.keys().next().value);
    if (!sessionEventPayload(input)) return;
    if (running.size >= 100 || disposed) return;
    const job = Promise.resolve().then(async () => {
      let session = {};
      try { session = await resolveSession(sessionId, directory); } catch {}
      return send(sessionEventPayload(input, { directory: session?.directory || directory, title: text(session?.title), at: now() }));
    }).catch(() => { logger.warn('[mittr] session alert event could not be read'); });
    running.add(job);
    void job.finally(() => running.delete(job));
  };
  const unsubscribe = events?.subscribe?.((event) => {
    if (event.spaceId) return;
    for (const input of event.translated?.() ?? []) take(input, event.directory);
  });
  const unsubscribeUi = events?.subscribeUi?.((event) => {
    if (event?.type === 'openchamber:session-metadata') take(event);
  });
  return {
    send,
    flush: () => Promise.all([...running]),
    dispose: () => { disposed = true; controller.abort(); unsubscribe?.(); unsubscribeUi?.(); seen.clear(); },
  };
}
