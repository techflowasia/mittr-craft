# Session goal: what this build changes

`DOCUMENTATION.md` beside this file describes the goal runtime as upstream ships it. This build keeps that document as it is and lists here where its runtime behaves differently, so a later upstream update can be checked against both.

## Background commands from earlier rounds

Upstream waits only for a background command started in the current round and audits over one started earlier, such as a dev server. This build waits for every running background command of the session, whatever round started it, until that command has run for 30 minutes. The session's own commands are the ones in OpenCode's job list for its subagent tree, or, without a job list, the folder's commands whose session is this one.

### Why every running command and not only this round's

A goal turn that ended with "I'll continue when the build returns" while its build from an earlier turn still ran was audited and nudged over that build (26 Nov 2026, lane M). The audit then judged a turn whose evidence was still being produced. Waiting until the command ends, and auditing the turn OpenCode starts with the command's result, judges the work on its outcome. The 30-minute cap is unchanged, so a dev server left running holds a goal once, for at most 30 minutes from its start.

## A goal prompt sent to an open goal is a steer

Upstream's `session send --goal` installs a fresh goal whose objective is the new prompt. This build does that only when the session has no open goal. When the session's goal is active, paused, blocked or budget-limited, the server keeps that goal's objective (its file, or the inline text when the file is gone) and appends the new prompt as a numbered steer with its time, under a fixed heading (`steer.ts`). The goal then starts again with the combined objective, a new id and fresh counters, and the prompt itself goes to the chat as before. The goal row and dialog read the objective file, so they show the original and every steer; the continuation prompt carries both. A completed goal is replaced as upstream does. `session create --goal`, `session fork --goal`, scheduled goals and the composer's goal button are unchanged.

Steers are kept to 2,000 characters together; the oldest are dropped first, and the original is never dropped. When the original and the newest steer exceed the objective limit of 5,000 characters, the end of the original is cut.

### Why a steer keeps the original

On 25 Nov a steer sent with `--goal` ("Stop step 33 now…") became the whole objective, and the original order was gone from every later continuation. A steer changes course; it does not end the goal it steers.
