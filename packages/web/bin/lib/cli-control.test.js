import { afterEach, describe, expect, it, vi } from 'vitest';

import { requestControlAction, resolveControlTimeoutMs } from './cli-control.js';
import { requestJson } from './cli-http.js';

vi.mock('./cli-http.js', () => ({ requestJson: vi.fn() }));
afterEach(() => vi.unstubAllGlobals());

describe('requestControlAction', () => {
  it('shows the retained worktree and a retry command without claiming a session exists', async () => {
    const directory = "/fixture/someone's worktree";
    vi.mocked(requestJson).mockResolvedValueOnce({
      response: { ok: false, status: 503 },
      body: { error: 'Session selection is not ready', partial: true, partialAction: 'worktree-created', directory },
    });
    const error = await requestControlAction(3000, 'session.create', {
      worktree: { name: 'task' }, prompt: 'Review this', agent: 'plan', model: 'example/model', variant: 'high',
    }).catch((error) => error);
    expect(error.message).toContain(`A worktree remains at ${directory}.`);
    expect(error.message).toContain(`openchamber session create --directory '/fixture/someone'"'"'s worktree'`);
    expect(error.message).toContain(`--port 3000 --prompt 'Review this' --model example/model --agent plan --variant high`);
    expect(error.message).toContain('without --worktree');
    expect(error.message).not.toMatch(/(?:Created|Forked) session/);
  });

  it('quotes apostrophes in the recovery command for Windows PowerShell', async () => {
    vi.stubGlobal('process', { ...process, platform: 'win32' });
    vi.mocked(requestJson).mockResolvedValueOnce({
      response: { ok: false, status: 503 },
      body: { error: 'Not ready', partial: true, partialAction: 'worktree-created', directory: "C:/someone's checkout" },
    });
    const error = await requestControlAction(3000, 'session.create', { prompt: "Review someone's code" }).catch((error) => error);
    expect(error.message).toContain("--directory 'C:/someone''s checkout'");
    expect(error.message).toContain("--prompt 'Review someone''s code'");
    expect(error.message).not.toContain(`'"'"'`);
  });

  it('keeps an existing-checkout retry alive through bootstrap and discovery', async () => {
    vi.mocked(requestJson).mockResolvedValueOnce({ response: { ok: true }, body: { sessionId: 'ses_retry' } });
    await requestControlAction(3000, 'session.create', { directory: '/fixture/checkout/ai', prompt: 'Review this' });
    expect(requestJson).toHaveBeenLastCalledWith(3000, '/api/openchamber/control', expect.objectContaining({ timeoutMs: 360_000 }));
  });
});

describe('a session messages wait', () => {
  it.each(['session.messages', 'session.wait'])('%s asks again after the connection failed while busy, within the server hold limit', async (action) => {
    vi.useFakeTimers();
    try {
      vi.mocked(requestJson).mockReset();
      vi.mocked(requestJson)
        .mockRejectedValueOnce(new TypeError('fetch failed', { cause: Object.assign(new Error('headers'), { code: 'UND_ERR_HEADERS_TIMEOUT' }) }))
        .mockResolvedValueOnce({ response: { ok: true }, body: { sessionStatus: { type: 'idle' }, messages: [] } });
      const pending = requestControlAction(3000, action, { sessionId: 'ses_a', directory: '/repo', wait: true, timeout: 600 });
      await vi.advanceTimersByTimeAsync(5_000);
      await expect(pending).resolves.toEqual({ sessionStatus: { type: 'idle' }, messages: [] });
      const asked = vi.mocked(requestJson).mock.calls.map(([, , options]) => JSON.parse(options.body).input.timeout);
      expect(asked).toHaveLength(2);
      expect(asked.every((seconds) => seconds <= 240)).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('resolveControlTimeoutMs', () => {
  it('keeps the short default HTTP timeout for instant control calls', () => {
    expect(resolveControlTimeoutMs({}, {})).toBeUndefined();
    expect(resolveControlTimeoutMs({ wait: false, timeout: 30 }, {})).toBeUndefined();
  });

  it('outlives the default server wait window when wait is set', () => {
    expect(resolveControlTimeoutMs({ wait: true }, {})).toBe(630_000);
  });

  it('derives the HTTP timeout from an explicit wait timeout in seconds', () => {
    expect(resolveControlTimeoutMs({ wait: true, timeout: 30 }, {})).toBe(60_000);
  });

  it('never shrinks an explicitly requested HTTP timeout', () => {
    expect(resolveControlTimeoutMs({ wait: true, timeout: 30 }, { timeoutMs: 5000 })).toBe(5000);
  });

  it('allows a worktree to be provisioned without waiting for the session', () => {
    expect(resolveControlTimeoutMs({ worktree: 'feature' }, {})).toBe(360_000);
  });

  it('ignores a blank worktree name', () => {
    expect(resolveControlTimeoutMs({ worktree: '   ' }, {})).toBeUndefined();
  });

  it('covers bootstrap before a session wait in an existing checkout', () => {
    expect(resolveControlTimeoutMs({ directory: '/fixture/checkout', wait: true, timeout: 30 }, {}, 'session.create')).toBe(420_000);
    expect(resolveControlTimeoutMs({ projectId: 'project' }, {}, 'session.create')).toBe(360_000);
    expect(resolveControlTimeoutMs({ directory: '/fixture/checkout' }, {}, 'session.status')).toBeUndefined();
  });

  it('covers provisioning and waiting in sequence when both are requested', () => {
    // The server creates the worktree before it begins waiting for the session,
    // so the client window must span both rather than the longer of the two.
    expect(resolveControlTimeoutMs({ wait: true, timeout: 30, worktree: 'feature' }, {})).toBe(420_000);
    expect(resolveControlTimeoutMs({ wait: true, worktree: 'feature' }, {})).toBe(990_000);
  });
});
