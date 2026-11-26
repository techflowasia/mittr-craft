# Session goal: what this build changes

`DOCUMENTATION.md` beside this file describes the goal runtime as upstream ships it. This build keeps that document as it is and lists here where its runtime behaves differently, so a later upstream update can be checked against both.

## Background commands from earlier rounds

Upstream waits only for a background command started in the current round and audits over one started earlier, such as a dev server. This build waits for every running background command of the session, whatever round started it, until that command has run for 30 minutes. The session's own commands are the ones in OpenCode's job list for its subagent tree, or, without a job list, the folder's commands whose session is this one.

### Why every running command and not only this round's

A goal turn that ended with "I'll continue when the build returns" while its build from an earlier turn still ran was audited and nudged over that build (26 Nov 2026, lane M). The audit then judged a turn whose evidence was still being produced. Waiting until the command ends, and auditing the turn OpenCode starts with the command's result, judges the work on its outcome. The 30-minute cap is unchanged, so a dev server left running holds a goal once, for at most 30 minutes from its start.
