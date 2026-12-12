import { deepLinkScheme } from './sign-in.js';

export function mittrClientHeader(env = process.env) {
  const scheme = deepLinkScheme(env);
  const name = ['mittrcraft-dev', 'mittrcraft-gate'].includes(scheme) ? 'mittrcraft-dev' : 'mittrcraft';
  const version = typeof env.OPENCHAMBER_HOST_APP_VERSION === 'string'
    ? env.OPENCHAMBER_HOST_APP_VERSION.replace(/[^a-zA-Z0-9._+-]/g, '').slice(0, 32)
    : '';
  return version ? `${name}/${version}` : name;
}

export function withMittrClientHeader(fetchImpl, broker, value) {
  const upstream = new URL(broker.upstreamV1);
  const upstreamPath = upstream.pathname.replace(/\/+$/, '');
  return (url, init = {}) => {
    const target = new URL(url);
    const isMittr = target.origin === broker.baseUrl || (target.origin === upstream.origin
      && (target.pathname === upstreamPath || target.pathname.startsWith(`${upstreamPath}/`)));
    if (!isMittr) return fetchImpl(url, init);
    const headers = init.headers instanceof Headers || Array.isArray(init.headers)
      ? Object.fromEntries(new Headers(init.headers))
      : { ...init.headers };
    headers['X-Mittr-Client'] = value;
    return fetchImpl(url, { ...init, headers });
  };
}
