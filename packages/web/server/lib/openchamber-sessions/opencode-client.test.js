import { afterEach, describe, expect, it, vi } from 'vitest';
import { createOpenCodeClient } from './opencode-client.js';
import { createOpenCodeTrust } from '../opencode-trust/index.js';
import { guardOpenCodeFetch } from '../opencode-trust/fetch-guard.js';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { asControlError } from '../openchamber-control/error.js';

const originalFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = originalFetch; });

const client = () => createOpenCodeClient({ baseUrl: 'http://opencode.test', headers: { Authorization: 'Bearer test' }, directory: '/repo/app' });

describe('server-owned OpenCode dispatch responses', () => {
  it('explains a nested worktree trust refusal instead of a bare SDK 403 and admits it after explicit trust', async () => {
    const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'nested-session-trust-')));
    try {
      const repo = path.join(root, 'repo');
      const nested = path.join(repo, '.worktrees', 'feature');
      const gitDir = path.join(repo, '.git', 'worktrees', 'feature');
      await fs.mkdir(gitDir, { recursive: true });
      await fs.mkdir(nested, { recursive: true });
      await fs.writeFile(path.join(gitDir, 'commondir'), '../..');
      await fs.writeFile(path.join(nested, '.git'), `gitdir: ${gitDir}\n`);
      await fs.writeFile(path.join(repo, 'opencode.json'), JSON.stringify({ plugin: ['example-plugin'] }));
      const trust = createOpenCodeTrust({ storePath: path.join(root, 'trust.json'), homeDirectory: root });
      const shown = await trust.handleRoute({ method: 'GET', query: { directory: repo } });
      await trust.trust(repo, shown.body.fingerprint);
      expect(await trust.isTrusted(repo)).toBe(true);
      expect(await trust.isTrusted(nested)).toBe(false);
      const upstream = vi.fn(async () => Response.json({ data: { id: 'ses_nested' } }));
      const fetchImpl = guardOpenCodeFetch({ fetchImpl: upstream, openCodeTrust: trust, buildOpenCodeUrl: () => 'http://opencode.test', getOpenCodeAuthHeaders: () => ({}) });
      const sdk = createOpenCodeClient({ baseUrl: 'http://opencode.test', directory: nested, fetchImpl });
      const failure = await sdk.session.create({ location: { directory: nested } }).catch((error) => error);
      const message = failure.cause?.message ?? failure.message;
      expect(message).toContain('trust');
      expect(message).toContain(nested);
      expect(message).toContain('/api/opencode/trust');
      expect(asControlError(failure, 'Failed to create session')).toMatchObject({ statusCode: 403, code: 'opencode_trust_required', directory: nested });
      expect(upstream).not.toHaveBeenCalled();
      const nestedAssessment = await trust.handleRoute({ method: 'GET', query: { directory: nested } });
      await trust.trust(nested, nestedAssessment.body.fingerprint);
      await expect(sdk.session.create({ location: { directory: nested } })).resolves.toEqual({ id: 'ses_nested' });
    } finally { await fs.rm(root, { recursive: true, force: true }); }
  });

  it('preserves an engine refusal message and status before the SDK discards its body', async () => {
    globalThis.fetch = async () => Response.json({ error: 'Directory access is denied by policy' }, { status: 403 });
    const failure = await client().session.create({ location: { directory: '/repo/app' } }).catch((error) => error);
    expect(failure.cause?.message ?? failure.message).toContain('Directory access is denied by policy');
  });
  it.each(['prompt', 'command'])('rejects an HTML %s acknowledgement through the real v2 client', async (operation) => {
    globalThis.fetch = vi.fn(async () => new Response('<!doctype html><title>OpenChamber</title>', {
      status: 200, headers: { 'content-type': 'text/html' },
    }));
    const sdk = client();
    const request = operation === 'prompt'
      ? sdk.session.prompt({ sessionID: 'ses_1', text: 'hello' })
      : sdk.session.command({ sessionID: 'ses_1', name: 'review', text: '' });
    const error = await request.catch((failure) => failure);
    expect(error).toBeInstanceOf(Error);
    expect(error.cause?.message ?? error.message).toContain('runtime returned HTML instead of an API response');
    expect(globalThis.fetch).toHaveBeenCalledOnce();
  });

  it('keeps a healthy v2 acknowledgement and request authentication intact', async () => {
    globalThis.fetch = vi.fn(async () => Response.json({ data: { id: 'msg_accepted' } }));
    await expect(client().session.prompt({ sessionID: 'ses_1', text: 'hello' })).resolves.toEqual({ id: 'msg_accepted' });
    const [url, init] = globalThis.fetch.mock.calls[0];
    expect(String(url)).toBe('http://opencode.test/api/session/ses_1/prompt');
    expect(new Headers(init.headers).get('Authorization')).toBe('Bearer test');
    expect(new Headers(init.headers).get('x-opencode-directory')).toBe(encodeURIComponent('/repo/app'));
  });

  it('accepts an explicit undefined abort signal through the real client', async () => {
    globalThis.fetch = vi.fn(async () => Response.json({ data: { id: 'ses_1' } }));
    await expect(client().session.get({ sessionID: 'ses_1' }, { signal: undefined })).resolves.toEqual({ id: 'ses_1' });
    expect(globalThis.fetch.mock.calls[0][1].signal).toBeUndefined();
  });

  it('serializes unchecked metadata values through the real client', async () => {
    globalThis.fetch = vi.fn(async () => new Response(null, { status: 204 }));
    await client().session.update({ sessionID: 'ses_1', metadata: { retained: new Map([['key', 'value']]) } });
    const [url, init] = globalThis.fetch.mock.calls[0];
    expect(String(url)).toBe('http://opencode.test/api/session/ses_1');
    expect(JSON.parse(init.body)).toEqual({ metadata: { retained: {} } });
  });
});
