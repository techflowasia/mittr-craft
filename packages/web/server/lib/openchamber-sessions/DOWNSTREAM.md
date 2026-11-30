# Session defaults at creation

Creation resolves the configured default model and agent even without an initial prompt, warming directory configuration with the existing bounded selection-input helper. A promptless session receives that selection through the engine's switch-model and switch-agent operations. Creation returns the selected model and agent, so a subsequent send can reuse them without flags. Prompt dispatch continues through the existing selection and dispatch path.

## Nested worktree admission

A nested worktree can inherit executable configuration from its parent checkout. Folder trust fingerprints include those source paths, so trusting the primary checkout does not automatically approve a different effective configuration in `.worktrees/<name>`. The same worktree outside that ancestor can therefore open while the nested one needs review. This is deliberate configuration trust, not a gitignored-path or project-directory ban.

The real SDK discards undeclared HTTP 403 response bodies as `UnexpectedStatus: 403`. The session client now captures that refusal before SDK decoding, including the directory and trust instructions. The control error conversion unwraps the SDK transport cause, and selection discovery propagates a 403 instead of treating it as cold agent configuration. Review the folder configuration in the app, or inspect `GET /api/opencode/trust?directory=<path>` and explicitly approve the shown fingerprint with `POST /api/opencode/trust`. Nothing automatically trusts executable configuration. A regression creates a nested linked-worktree fixture, reproduces the refusal through the real SDK and admits the same folder after explicit trust.
