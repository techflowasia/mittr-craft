# Agent behaviour changes — 30 November 2026

## Commits

- `152e7ea37` — restrict Chrome to logged-in browser work or an explicit browser request; preserve loaded skill names, read-file purposes and the current step through compaction; continue implementation choices without unnecessary questions.
- `7eba8f943` — detect interior answer overlap and duplicate incoming session messages; stop late crossed streams without replaying delivered output.
- `1a71f3759` — cover distinct objectives, tool history and multipart duplicate messages.
- `da16b338c` — assert exactly one identity line alongside compaction continuity.
- `7ea01bb21`, `a1756c87c` — use cached 16-character anchors to filter exact overlap comparisons and completed-answer diagnostics without changing the 80-character threshold.
- `59f3eb3f0` — verify complete interior overlap retries and logs both sessions.

## Thresholds and scope

- Answer overlap: 80 consecutive exact characters at any offset, including across streamed chunks. The existing 40-character whole-answer opening rule remains. Short shared phrases, same-session repetition and expired source answers remain clean.
- Retention: the latest 8,000 characters per answer, up to 100 finished answers for ten minutes; crossing events retain the existing two-hour / 50-event bound. Incoming chunks are checked before retention trimming.
- Duplicate incoming messages: SHA-256 of the final user message content, across different sessions within 30 seconds; at most 1,000 session hashes. Assistant/tool-history requests are not new user messages. No prompt text or hashes are logged.
- Duplicate messages are diagnostic, not blocked: intentionally submitting the same objective to parallel sessions is valid. Both source and destination session IDs are logged for duplicate messages and answer overlap.
- Only Mittr-owned packages changed. The engine package already re-exports the server identity plugin. No upstream hook bookkeeping was required. No push was made.
- Stream safety: if earlier clean chunks have already reached the engine, a later overlap emits an error and stops rather than retrying into the same response. Previously delivered bytes cannot be retracted. Exact matching is intentionally conservative; shared boilerplate of 80 characters can also be flagged.

## Verification

- Prompt and Chrome focused suite: 73 passed; the added behavior tests failed before implementation.
- Final lane-focused suite: 154 passed (including 81 crossing/shim tests); the overlap, hash-window and long-answer regressions failed before implementation.
- Final complete server suite: 1,989 passed, zero failed with `node --test --test-concurrency=4 'packages/mittr-server/src/**/*.test.js'`. The package's default unbounded run had an intermittent goal-checkpoint failure; that file passed 37/37 separately. A prior default run passed 1,988/1,988 before the final integration test was added. No assertions or timeouts were relaxed.
- Engine package suite: 19 passed.
- Root type-check: passed, 4,927 files across seven projects, plus server and desktop checks.
- Lint of both touched packages: passed using the repository's installed oxlint.
- Brand and upstream-check test suites: 39 passed.
- Web build: passed, including the server build and service worker; existing CSS and bundle-size warnings remain.
- Root test command: 64/66 script test files passed. `scripts/perf/chat-quote-popover.browser.test.mjs` timed out loading its fixture; `scripts/perf/json-tree-view.browser.test.mjs` also failed fixture loading. A focused rerun reproduced both failures. The root command stops before workspace package tests on those failures.
- Upstream-touch command: fails on inherited state (170 touched upstream files against cap 75, including unlisted tooling paths). This lane adds no upstream paths.
- Neutral-hook command: fails on the inherited product name at `packages/electron/pairing-deep-link.test.mjs:53`; confirmed present in base commit `5ec8feae0`.

## Wider workspace checks

The requested package checks pass, but the wider repository is not fully green. Unrelated code and check policy were left unchanged.

- SDK: 37/37 test files passed.
- UI: 1,412/1,447 test files passed; 35 failed. The failing files are listed below relative to `packages/ui/src/`.
- VS Code: 75/77 test files passed; failures in `src/opencodeConfig.entity-v2.test.ts` and `src/opencodeConfigPaths.test.ts`.
- Electron: 77/79 test files passed; failures in `electron-host-probe-server.test.mjs` and `linux-app-discovery.test.mjs`.
- Web: incomplete. `vitest run` made little progress for several minutes and was stopped with SIGTERM; its output showed a failure in `server/lib/notifications/apns-runtime.test.js` (`registers tokens (signed) and posts signed generic text, dropping dead tokens`). No passing full-web-suite claim is made.

### UI failing files

```text
apps/ElectronMiniChatApp.abort.test.tsx
apps/mobileReconnectForm.test.tsx
apps/runtimeEndpointReset.directory.test.ts
components/chat/__tests__/ChatInput.keystroke.test.tsx
components/chat/__tests__/ChatInput.references.test.tsx
components/chat/__tests__/issue-3036-stale-model.test.ts
components/chat/__tests__/markdownRendererStaysLazy.test.ts
components/chat/__tests__/ChatInput.mentions.test.tsx
components/chat/btw/BtwPanel.tool-completion.test.tsx
components/chat/composer/comment/__tests__/MobileCommentComposer.keyboard.test.tsx
components/chat/__tests__/ChatInput.magicPrompts.test.tsx
components/chat/composer/state/__tests__/useDraftTarget.worktreeBootstrap.test.tsx
components/chat/composer/state/__tests__/useDraftTarget.pinnedDirectory.test.tsx
components/chat/composer/state/__tests__/useDraftTarget.refresh.test.tsx
components/chat/composer/ui/DraftTargetSelectors.test.tsx
components/chat/composer/ui/ComposerFooter.product.test.tsx
components/chat/message/imageExport.test.ts
components/layout/ContextRailSurfacesDialog.test.tsx
components/layout/SidebarFilesTree.test.tsx
components/layout/__tests__/contextPanelEscapeClosesTerminal.test.ts
components/layout/__tests__/contextPanelTerminalTarget.test.ts
components/overview/OverviewView.test.tsx
components/references/ReferenceBrowser.labelRequests.test.tsx
components/references/ReferenceBrowser.labels.test.tsx
components/references/ReferenceBrowser.listing.test.tsx
components/references/ReferencePreview.edit.test.tsx
components/sections/integrations/NotificationChannelCard.test.tsx
components/sections/integrations/TrackerSettings.test.tsx
components/sections/integrations/SourceControlProviderCard.test.tsx
components/sections/projects/ProjectsPage.test.tsx
components/session/sidebar/projects/sortableItems.test.tsx
components/views/NestedRepositoryDepth.test.tsx
components/views/files/previews/documentHost.test.ts
components/views/git/GitHeader.openRepository.test.tsx
lib/spaces/space-repair.test.ts
```
