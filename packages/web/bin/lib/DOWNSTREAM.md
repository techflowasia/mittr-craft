# CLI: what this build changes

`DOCUMENTATION.md` beside this file describes the CLI as upstream ships it. This build keeps that document as it is and lists here where its CLI behaves differently.

## Session input and waiting

Creating a session without a prompt now warms the directory's model and agent configuration and stores its default selection immediately. A later send does not need `--agent build` or `--model`. A missing session target reports both `--session` and `--dir` together.

`session status` includes the first blocking request's kind, id, and question or title. Its JSON `sessionStatus.reason` is additive; the existing status types are unchanged. Stopped sessions remain idle even when a stale request outlives their turn. Automatically answered permissions are excluded.

```bash
mittrcraft session create --dir /path/to/repo --json
mittrcraft session send --session ses_123 --dir /path/to/repo --prompt 'Continue'
mittrcraft session pending --session ses_123 --dir /path/to/repo --json
mittrcraft session answer --session ses_123 --dir /path/to/repo --form frm_123 --value 'Blue'
mittrcraft session answer --session ses_123 --dir /path/to/repo --form frm_456 --value '{"count":3,"enabled":true}'
mittrcraft session permit --session ses_123 --dir /path/to/repo --permission per_123 --decision allow
mittrcraft session permit --session ses_123 --dir /path/to/repo --permission per_123 --decision reject --message 'Not now'
mittrcraft session wait --session ses_123 --dir /path/to/repo --timeout 600 --json
```

`pending` lists forms, permissions and waiting pages; JSON includes form fields and their keys. `answer` accepts a plain-text or JSON single-field value, or a JSON object keyed by field for multi-field forms. `allow` maps to the engine's one-time permission approval, never a persistent grant. These commands use the authenticated control endpoint. Reply actions are not exposed as agent tools and refuse agent-context execution.

`wait` reuses the server's idle wait and the CLI's 240-second slices and connection retries. It prints the ending status and pending item. Exit codes: **0** idle, **10** form, **11** permission, **12** page, **13** timeout. Usage, network and server failures retain their existing codes. Pages are visible but must be answered in their page UI; secrets are never accepted through these commands.

If `session create --dir /repo/.worktrees/feature` is paused by configuration trust, its error now names that directory and explains how to review the inherited configuration in the app or at `/api/opencode/trust`, rather than showing `UnexpectedStatus: 403`. Moving a worktree changes its ancestor configuration; being a configured project alone does not bypass this safety check.

## `session messages --wait` survives a long wait and a dropped connection

Upstream sends the whole wait as one request: the server holds it until the session settles or the wait ends. Node's built-in `fetch` gives up on a response whose headers take more than 300 seconds and reports `fetch failed`, so any wait over five minutes, the default 600 seconds included, died while the session was still busy. This build sends the wait in slices of at most 240 seconds (`cli-wait.ts`): a slice that ends with the server's "Session did not become idle" answer is followed by the next one, and a request that fails to connect or loses its connection is sent again after 1, 2, then 5 seconds, until the whole `--timeout` has passed. The answer that ends the wait is printed as before; a wait that runs out names the whole timeout. Any other failure, such as a session that does not exist, ends the command at once.

`session send`, `create` and `fork` with `--wait` are not sent again: their request also sends the prompt, and the CLI cannot tell after a lost connection whether the prompt went out. For a wait longer than five minutes, send without `--wait` and follow with `session messages --wait`.
