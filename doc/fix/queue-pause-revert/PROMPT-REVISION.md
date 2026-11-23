# Prompt revision and Edit Prompt — WP-R07

Branch `fix/OB-queue-pause-resume`, base `origin/main@14392ffa`. Captured 2026-11-23.

## 1. What exists

| Piece | State |
| --- | --- |
| Composer state and submission | `app/src/composer/{state,submission-state,request}.ts` — editable, supports attachments and references |
| Draft persistence | `app/src/runtime/persistence/drafts.ts` |
| Editing a **queued** prompt | `queue.ts` `EditStash` + `inbox.update` (replaces the pending row) |
| Editing a **delivered/interrupted** prompt | **does not exist** — a delivered prompt has no revision chain |

## 2. What the requirement needs

Edit Prompt on an interrupted task must:

1. fetch the complete original prompt (text, attachments, references, project context) and load it into the existing composer —
   no separate editor;
2. on submit, create a **revision of the same task**, not a new queued message: `prompt_revision` association
   `(task_id, attempt_id, revision, prompt)` with the original preserved in execution history;
3. invalidate checkpoints whose baseline no longer applies;
4. start the revised execution only when the queue policy allows it.

Cancel must restore the paused state and leave the interrupted task intact.

## 3. Why this cannot be faked in the renderer

`inbox.update` only rewrites a row that has not been delivered. Once delivered, the prompt lives in the message record; a
revision chain therefore has to be modelled where messages are stored, otherwise the "edited" prompt becomes an unrelated
queued message — exactly what §9 forbids.

## 4. Status

Not implemented. No source change in this pass; the design above is the smallest extension of the existing
`session_inbox`/message model that satisfies the requirement.
