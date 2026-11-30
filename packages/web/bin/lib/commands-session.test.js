import { afterEach, describe, expect, it, vi } from 'vitest';
import { sessionCommand } from './commands-session.js';
import { parseArgs } from './cli-args.js';

const previousExitCode = process.exitCode;
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); process.exitCode = previousExitCode; });

const response = (body, ok = true) => ({ ok, status: ok ? 200 : 500, json: async () => body });
const run = (action, options = {}) => sessionCommand({ session: 'ses_1', directory: '/repo', port: 45677, explicitPort: true, ...options }, action);

describe('session control commands', () => {
  it('reports both missing target flags together', async () => {
    await expect(sessionCommand({}, 'status')).rejects.toThrow('--session, --dir');
  });

  it('parses answer and permission flags', () => {
    const parsed = parseArgs(['session', 'answer', '--form', 'frm_1', '--value', 'yes']);
    expect(parsed.options).toMatchObject({ form: 'frm_1', value: 'yes' });
    expect(parseArgs(['session', 'permit', '--permission', 'per_1', '--decision', 'allow']).options)
      .toMatchObject({ permission: 'per_1', decision: 'allow' });
  });

  it.each(['pending', 'answer', 'permit'])('dispatches session %s through control', async (action) => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    const fetch = vi.fn(async () => response({ sessionId: 'ses_1', pending: [] }));
    vi.stubGlobal('fetch', fetch);
    await run(action, { form: 'frm_1', value: 'yes', permission: 'per_1', decision: 'allow', json: true });
    const body = JSON.parse(fetch.mock.calls[0][1].body);
    expect(body.action).toBe(`session.${action}`);
    expect(body.input).toMatchObject({ sessionId: 'ses_1', directory: '/repo' });
    if (action === 'answer') expect(body.input).toMatchObject({ formId: 'frm_1', value: 'yes' });
    if (action === 'permit') expect(body.input).toMatchObject({ permissionId: 'per_1', decision: 'allow' });
  });

  it('prints the waiting reason in status', async () => {
    const stdout = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    vi.stubGlobal('fetch', async () => response({ sessionStatus: { type: 'waiting', reason: { kind: 'form', id: 'frm_1', question: 'Which color?' } } }));
    await run('status');
    expect(stdout.mock.calls.flat().join('')).toContain('form frm_1: Which color?');
  });

  it.each([
    ['answer', {}, '--form'], ['answer', { form: 'frm_1' }, '--value'],
    ['permit', {}, '--permission'], ['permit', { permission: 'per_1', decision: 'always' }, '--decision'],
    ['wait', { timeout: '0' }, '--timeout'], ['wait', { timeout: '86401' }, '--timeout'],
    ['wait', { timeout: 'invalid' }, '--timeout'], ['wait', { timeout: '1.5' }, '--timeout'],
  ])('validates %s options %j before HTTP', async (action, options, error) => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    await expect(run(action, options)).rejects.toThrow(error);
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([['idle', null, 0], ['waiting', 'form', 10], ['waiting', 'permission', 11], ['waiting', 'page', 12]])('wait exits for %s %s with %s', async (type, kind, code) => {
    const stdout = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    vi.stubGlobal('fetch', async () => response({ sessionStatus: { type, ...(kind ? { reason: { kind, id: 'ask_1', title: 'Input needed' } } : {}) } }));
    await run('wait', { timeout: '1', json: true });
    expect(process.exitCode).toBe(code);
    expect(JSON.parse(stdout.mock.calls[0][0]).sessionStatus.type).toBe(type);
  });

  it('prints and distinctly exits on timeout', async () => {
    const stdout = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    vi.stubGlobal('fetch', async () => response({ error: 'Session did not become idle within 1 seconds' }, false));
    await run('wait', { timeout: '1', json: true });
    expect(process.exitCode).toBe(13);
    expect(JSON.parse(stdout.mock.calls[0][0]).outcome).toBe('timeout');
  });

  it('shows the server explanation when creating in a trust-paused folder', async () => {
    vi.stubGlobal('fetch', async () => response({ error: 'Cannot create a session in /repo/.worktrees/feature: trust the folder configuration at /api/opencode/trust' }, false));
    await expect(sessionCommand({ directory: '/repo/.worktrees/feature', port: 45677, explicitPort: true }, 'create'))
      .rejects.toThrow('trust the folder configuration');
  });
});
