---
name: openspec
description: Use for spec-driven changes when the user requests OpenSpec or a proposal, design, requirements, and tasks before implementation.
---

# OpenSpec workflow

Use this workflow when the user asks for OpenSpec or a spec-driven change. Follow the project's existing OpenSpec conventions and the user's approval and scope requirements. The OpenSpec CLI is optional; do not install it or require network access. Inspect the repository and existing `openspec/` files before writing. If the CLI is available, its commands may help, but the following workflow also works with ordinary files.

## Propose

Choose a short, unique kebab-case change ID and create `openspec/changes/<id>/`. Do not overwrite an existing change. Write:

- `proposal.md`: why, what changes, affected capabilities, and impact.
- `design.md`: current context, decisions and alternatives, risks, and rollout or migration as relevant.
- `specs/<capability>/spec.md`: requirement deltas using `## ADDED Requirements`, `## MODIFIED Requirements`, `## REMOVED Requirements`, or `## RENAMED Requirements`. Use `### Requirement: <name>` and at least one `#### Scenario: <name>` with `WHEN` and `THEN` for each added or modified requirement. For modifications include the complete updated requirement and its scenarios, not just a partial edit; identify both old and new names for renames.
- `tasks.md`: ordered, actionable `- [ ]` checkboxes with verification tasks.

Use existing `openspec/specs/<capability>/spec.md` as the baseline; do not silently invent existing requirements or remove unrelated ones. Ask when the requested behavior or a destructive change is ambiguous. Present the proposal for approval when the user or project requires it.

## Validate

Before implementation, check that the change ID is unique, artifacts exist, deltas target the correct capabilities and existing requirements, each added or modified requirement has a testable scenario, and tasks cover implementation and verification. Resolve inconsistencies rather than claiming validation succeeded. If installed, `openspec validate <id> --strict` can provide additional checks; inspect its output and fix errors. Otherwise perform these checks manually and state that CLI validation was not run.

## Apply

Read the proposal, design, deltas, tasks, and relevant code. Follow the project's test-first and review rules. Work through unchecked tasks one at a time; verify each result and mark its checkbox only when completed. If implementation exposes a material design change, update the artifacts and obtain any required approval. Run the relevant checks and report failures honestly.

## Archive

Only after tasks and checks are complete and any required approval is granted, merge each delta into `openspec/specs/<capability>/spec.md`: add new requirements, replace modified requirements in full, remove deleted requirements, and apply explicit renames without losing unrelated content. Review the resulting specs and verify them. Move the entire change directory to `openspec/changes/archive/YYYY-MM-DD-<id>/` using the current date; never overwrite an existing archive. If the CLI is available, its archive command can perform this process; review its output and resulting files. Leave incomplete or unapproved work active and explain what remains.

## Attribution

The OpenSpec workflow and format are based on [OpenSpec](https://github.com/Fission-AI/OpenSpec), distributed under the MIT License:

Copyright (c) 2025 FISSION AI INC

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
