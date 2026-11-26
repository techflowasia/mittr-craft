# CLI: what this build changes

`DOCUMENTATION.md` beside this file describes the CLI as upstream ships it. This build keeps that document as it is and lists here where its CLI behaves differently.

## `session messages --wait` survives a long wait and a dropped connection

Upstream sends the whole wait as one request: the server holds it until the session settles or the wait ends. Node's built-in `fetch` gives up on a response whose headers take more than 300 seconds and reports `fetch failed`, so any wait over five minutes, the default 600 seconds included, died while the session was still busy. This build sends the wait in slices of at most 240 seconds (`cli-wait.ts`): a slice that ends with the server's "Session did not become idle" answer is followed by the next one, and a request that fails to connect or loses its connection is sent again after 1, 2, then 5 seconds, until the whole `--timeout` has passed. The answer that ends the wait is printed as before; a wait that runs out names the whole timeout. Any other failure, such as a session that does not exist, ends the command at once.

`session send`, `create` and `fork` with `--wait` are not sent again: their request also sends the prompt, and the CLI cannot tell after a lost connection whether the prompt went out. For a wait longer than five minutes, send without `--wait` and follow with `session messages --wait`.
