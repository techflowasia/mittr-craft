# Session control

The CLI can list pending forms, permissions and pages through `session.pending`, answer a form through `session.answer`, approve or reject a permission through `session.permit`, and wait through `session.wait`. These control actions are excluded from agent tools; reply actions additionally reject agent-context execution. `allow` is a one-time engine approval. Existing form completion and answer-error handling are reused.

Waiting status adds a `reason` containing the first pending request's kind, id, title and, for forms, question text and fields. Automatically answered permissions do not block. The existing idle check remains authoritative for stopped turns. The idle wait also returns the reason without changing its timeout contract.
