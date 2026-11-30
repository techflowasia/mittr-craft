# Goal outcome changes

## Outcome

Deferral reports in English or Thai force up to three continuations per goal, then notify and block. A complete audit now consults the guard; tracked changes get two commit-or-revert reminders before blocking as `uncommitted changes`. The check defaults on; set `MITTRCRAFT_GOAL_REQUIRE_CLEAN_WORKTREE=0` on the server to disable it. Implementation choices follow the objective and design docs instead of blocking for user input. Existing shell waits and original-objective steer behavior remain unchanged.

## Commits

- `559ce6978`: guard and tracked-work check.
- `2e8b1170f`: completion review and audit instructions.
- `9e1e91521`: upstream patches.
- `eab802b67`: plugin aggregation preserves forced continuation.
- `16fe908e4`: named aggregate result contract.
- `7de72f0ec`: aggregation patches.
- `2208e6ecc`: disabled-check coverage.

## Evidence

- Complete Mittr server suite, concurrency 2 and 120-second per-test bound: **1,971 passed**, no failures or skips.
- Focused goal, send-route and plugin suites: **293 passed** across 11 files; guard suite: **71 passed**.
- Final fresh rerun: complete Mittr server **1,971 passed**, guard **71 passed**, goal/plugin subset **184 passed** across 10 files, root type-check, web lint and repository Oxlint for Mittr server passed. The Mittr server package has no separate lint script.
- Brand generator tests: **4 passed**; hook/neutral/brand scanner/web-brand checker tests: **39 passed**.
- Root type-check: **4,927 files across 7 projects**, plus web-server and Electron checks, passed. Final web server type-check and both touched-package lints passed.
- Web and server builds passed. Built plugin-to-review integration preserved the forced-continuation flag and note.
- Real temporary git repository through the guard, built plugin aggregator and built review: two dirty-work continuations, then `uncommitted changes`, then completion allowed after committing.
- Isolated VS Code suite: **77/77 files passed**; Electron suite: **79/79 files passed**. SDK stage: **37/37 files passed**.
- UI suite: **1,447/1,447 files passed**. Browser failures under contention both passed standalone: quote-popover **1 test**, JSON tree **8 tests**.
- Git network suite standalone: **204 passed, 1 existing skip**, clearing both failures from the contended full-web attempt.
- Root scripts stage rerun: **66/66 files passed**, including both browser regressions.
- Five `goal-outcome` entries in `brand/upstream-hooks.json`; nine exact regenerated upstream source/test/documentation patches verified against `brand/UPSTREAM`. Downstream behavior documented beside the goal runtime.
- Existing send-route integration proves a send with `--goal` keeps the original objective and appends the steer. No route edits needed.

## Repository-wide limitations

The starting commit already fails upstream-touch at **170 files against a 75-file cap**, with **95 unlisted paths**. This change registers its one additional counted source file, leaving **171 files** and the same 95 inherited unlisted paths. Every upstream-touching commit has the required hook subject. No cap was raised or check weakened.

Neutral-hook-tests retains one inherited product-name finding at `packages/electron/pairing-deep-link.test.mjs:53`. Brand assets are up to date. A packaged-app leak scan was not run; no packaged app was requested.

The first root test run stopped at VS Code because inherited configuration changed its expected global config directory. The isolated root runner subsequently reproduced unrelated quote-popover readiness and JSON-tree browser timeouts, later cleared by the successful scripts stage. Resource-contended full package runs were stopped, then rerun at lower concurrency.

The direct single-worker full-web run finished with **12,739 passed, 23 failed, 142 skipped tests** across **687 passed, 8 failed, 10 skipped files**. Rerunning all eight failing files with the repository's isolated environment cleared 22 failures (**71 passed, 1 failed**). The final isolated full-web run completed in 442 seconds with **12,761 passed, 1 failed, 142 skipped tests**, across **694 passed, 1 failed, 10 skipped files**. Its only failure is the project-context panel assertion at `packages/web/server/lib/project-context/panel.test.jsx:267`, also reproduced standalone in isolation. Its test, store and component are unchanged from the starting commit; the fixture drops the optional todo-change argument and the store's no-change failure path schedules a reload that can clear the expected error. No unrelated test or implementation was altered. An earlier isolated attempt was terminated by the execution tool's 120-second limit; the completed run used a 600-second execution window.

All changes stayed in this worktree. No other lane-owned source files changed. No push, stash or hook bypass.
