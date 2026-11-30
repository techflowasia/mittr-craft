# Session goal: what this build changes

`DOCUMENTATION.md` beside this file describes the goal runtime as upstream ships it. This build keeps that document as it is and lists here where its runtime behaves differently, so a later upstream update can be checked against both.

## Review before completion and deferred work

The continuation reviewer is consulted before a complete audit settles, with optional `completing: true` input. Its optional `continue: true` answer overrides a complete or user-blocked audit and sends its note through the ordinary continuation path; a block answer settles as blocked. Crossed-text corrections also override completion. The runtime reuses this review once per tick and checks that the goal has not changed while it ran. With no reviewer, settlement is unchanged. The Mittr guard uses this seam for three bounded deferral continuations and two reminders for tracked uncommitted changes; its environment opt-out and limits are documented in `packages/mittr-server/src/goal-guard/DOCUMENTATION.md`.

The audit's user-only blockers now mean credentials, payments, external approvals, inaccessible devices or choices changing the requested product. Implementation options and fixable failures are not user blockers. Mission instructions ask the agent to choose against the objective and existing design docs, note the choice in the commit and continue.

`server-plugins.ts` preserves `continue: true` when joining plugin notes and forwards the completion-check input. A block from any plugin still wins over continuation.

## Background commands from earlier rounds

Upstream waits only for a background command started in the current round and audits over one started earlier, such as a dev server. This build waits for every running background command of the session, whatever round started it, until that command has run for 30 minutes. The session's own commands are the ones in OpenCode's job list for its subagent tree, or, without a job list, the folder's commands whose session is this one.

### Why every running command and not only this round's

A goal turn that ended with "I'll continue when the build returns" while its build from an earlier turn still ran was audited and nudged over that build (26 Nov 2026, lane M). The audit then judged a turn whose evidence was still being produced. Waiting until the command ends, and auditing the turn OpenCode starts with the command's result, judges the work on its outcome. The 30-minute cap is unchanged, so a dev server left running holds a goal once, for at most 30 minutes from its start.

## A goal prompt sent to an open goal is a steer

Upstream's `session send --goal` installs a fresh goal whose objective is the new prompt. This build does that only when the session has no open goal. When the session's goal is active, paused, blocked or budget-limited, the server keeps that goal's objective (its file, or the inline text when the file is gone) and appends the new prompt as a numbered steer with its time, under a fixed heading (`steer.ts`). The goal then starts again with the combined objective, a new id and fresh counters, and the prompt itself goes to the chat as before. The goal row and dialog read the objective file, so they show the original and every steer; the continuation prompt carries both. A completed goal is replaced as upstream does. `session create --goal`, `session fork --goal`, scheduled goals and the composer's goal button are unchanged.

Steers are kept to 2,000 characters together; the oldest are dropped first, and the original is never dropped. When the original and the newest steer exceed the objective limit of 5,000 characters, the end of the original is cut.

### Why a steer keeps the original

On 25 Nov a steer sent with `--goal` ("Stop step 33 now…") became the whole objective, and the original order was gone from every later continuation. A steer changes course; it does not end the goal it steers.

## The ordered plan an objective names

When the objective holds a list of steps (numbered lines, lines that start with a step label such as `M1` or `Step 3`, or task-list lines), `ordered-plan.ts` reads the first such list of two or more steps, up to 40 steps of 200 characters each, and both the first turn's goal reminder (for goals the server creates on a send, create or fork) and every continuation carry it as an ordered plan with one rule: the next step is the first in this list that is not yet done and verified, not the first unticked line of a task file. Indented and blank lines inside the list belong to it; the first unindented line that is no step ends it. Steers appended later never start the plan.

### Why the runtime restates the order

On 25 Nov a fresh goal went to step 33 of a task file (an hour of gates) while the blocker the objective put first was still open: the agent took the first unticked line of the file, not the stated order. The objective already held the order, but buried in the text; a short ordered list with the rule in every continuation keeps it in front of the agent each time.

## The block reason names what the report needs from the user

When the progress check finds that a turn waits on the user, upstream settles the goal as blocked with the reason `waiting for user input`. This build uses the report's own "Needs from the user" line instead (`report-lines.ts`), as `needs from you: <that line>`, cut to 200 characters, and keeps upstream's reason when the line is missing or says nothing. The settlement notification and the goal dialog show the reason, so the person learns what to do without opening the chat.

## A blocked verdict from text that crossed from another chat

The continuation review's answer may carry `crossed: true` (`continuation-review.ts`): the turn took in text from another chat that runs at the same time. When the progress check finds such a turn waiting on the user, the runtime does not settle the goal as blocked; it asks the review before that verdict and sends the review's note as the next continuation. Upstream has no such field and settles the goal on the verdict. The Mittr goal guard sets it from the shim's crossing records; without a reviewer it is always false.

## The working folder in every goal turn

The first turn's goal reminder and every continuation name the session's folder in one plain line (`working-folder.ts`): run every command there, point git at it, and treat a repository named elsewhere in the conversation as other work. A continuation takes the folder from the session record and falls back to the folder the event named.

### Why the folder is stated although tools already run there

On 26 Nov a goal session in `mittr-office` ran `git -C` on another repository and reported that repository's branch. Its own commands all ran in its folder; the other path came from text about another session's work that had reached its conversation. A plain statement of the folder in every goal turn gives the agent the authoritative path next to whatever else the conversation holds.
