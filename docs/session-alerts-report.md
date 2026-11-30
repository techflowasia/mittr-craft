# Session alerts — 30 November 2026

## Commits

- `5af49c823` — expose local UI event subscriptions, with hook registry entries, mirrored patches and downstream contract notes.
- `034dbcc9f` — signed webhook delivery, encrypted secret storage, settings and test routes.
- `f98dc6c87` — Session alerts settings UI and test action.
- `d8f2d67f7` — suppress duplicate idle delivery from the UI status mirror.

## Settings and delivery

Settings → Integrations → **Session alerts** adds an optional webhook URL, optional shared secret, independent toggles for `session.idle`, `form.created`, `permission.asked`, `goal.blocked`, and `goal.completed`, and **Send test event**. An empty URL disables delivery. All event toggles default on. The test uses saved settings and bypasses the idle toggle.

`GET/PUT /api/mittr/session-alerts` reads or updates configuration; `POST /api/mittr/session-alerts/test` sends the test. Mutations follow the existing local-desktop request guard. The secret is never returned; `hasSecret` reports its presence. It is stored separately in an owner-only file using the existing platform secret-store encrypt/decrypt functions, with the existing CLI plaintext-store fallback policy.

Example request body:

```json
{
  "event": "form.created",
  "sessionId": "ses_example",
  "directory": "/work/project",
  "title": "Release preparation",
  "at": 1796035200000,
  "pending": { "kind": "form", "id": "form_example", "text": "Choose a release target" }
}
```

With a secret, `X-MittrCraft-Signature: sha256=<hex>` is HMAC-SHA256 over the exact UTF-8 JSON body. Without a secret, the signature header is omitted. Delivery is asynchronous, bounded to 100 concurrent event jobs, with an initial attempt plus three retries at 250/500/1000 ms, a five-second request timeout, and sanitized failure logs. Shutdown aborts delivery. DNS answers are checked on each attempt and the selected address is pinned to the request to prevent DNS rebinding. Non-HTTP(S), credential-bearing, private/reserved destinations and redirects are refused; localhost is allowed. Address filtering is intentionally conservative.

Engine events supply idle, form and permission alerts. The added generic UI subscription supplies goal metadata changes even without connected browser clients. Existing form/permission desktop notifications already include focus checks, preferences, debounce and duplicate suppression in the notifications runtime; this change preserves them rather than sending duplicates. No other lane's owned files were edited.

## Verified evidence

- Alert/settings server tests: **50 passed, 0 failed** (includes existing settings tests).
- Alert UI tests: **4 passed, 0 failed**, 17 assertions.
- Event broadcaster tests: **13 passed, 0 failed**.
- Full Mittr UI package: **109/109 test files passed**.
- Brand, upstream-checker, web-brand generator and UI-class checker tests: **34 passed, 0 failed**.
- `bun run type-check`: passed, 4,927 files across seven projects, plus server and Electron checks.
- Mittr UI lint, web lint including server lint, and explicit lint of changed server modules: passed.
- `node scripts/mittr/check-mittr-ui-classes.mjs`: all shipped utilities available.
- Chrome-approval timeout from the full suite passed when rerun in isolation; its owned file is unchanged.

## Broader checks and limitations

- Initial full Mittr server suite: 1,976 passed, four failed, one skipped. Three failures require generated web build artifacts; the fourth is the untouched Chrome-approval timing test. The server build was generated afterward. The bounded-concurrency rerun was terminated before completion; its partial output reported 1,730 passes and a failure, with remaining files interrupted. It is not a passing full-suite result.
- Root `bun run test`: **62/66 script test files passed**, then stopped. Failures: `scripts/check-changed.test.mjs`, `scripts/openchamber-lint-rules.test.mjs`, `scripts/perf/json-tree-view.browser.test.mjs`, and timeout in `scripts/perf/chat-quote-popover.browser.test.mjs`. Later package commands in that chained root script were therefore not reached.
- The full web suite reported failures in unrelated network-operation scale tests, packed-settings imports, client push access and bundled-upgrade expectations. It was terminated after more than 21 minutes rather than retrying an already-red, expensive suite. See local `.superpowers/web-tests.log` for output. These files were not changed.
- `bun run build:web` generated the server build but did not finish the UI build; it was terminated after more than 18 minutes. The existing build-artifact-dependent tests therefore cannot be claimed green. No live app or OS notification smoke test was completed.
- `node scripts/mittr/check-upstream-touch.mjs --no-write` fails on inherited branch state: **171 counted files against cap 75** after this lane's hook, versus 170 before it, plus existing unlisted/deleted instruction files and historical bookkeeping violations. This lane's source hooks are registered and patches regenerated; the check was not weakened or its baseline rewritten.
- Desktop notification behavior was verified by reading the existing runtime and preserving its path, not by a live OS notification test. No external webhook was contacted; real transport tests used a localhost receiver.
- No push was performed.

The four patch mirrors for this lane were compared byte-for-byte against the committed diff from `brand/UPSTREAM` and match. Patch files contain unified-diff context blank lines, which `git diff --check` flags as trailing whitespace inside the patch text; no product-source whitespace errors were found.
