# UI verification — WP-R07

Branch `fix/OB-queue-pause-resume`, base `origin/main@14392ffa`. Captured 2026-11-23.

## 1. Result: NOT VERIFIED — no UI was added

The interrupted-task controls do not exist, so there is nothing to screenshot. No screenshot is claimed.

## 2. Current queue panel

`packages/app/src/session/composer/queue-panel.tsx` (493 lines) renders pending inbox rows and their edit/remove actions, and
its own comment at line 224 names the missing half: the actions a user would "perform on delivered work". An interrupted
(delivered) prompt therefore has no Resume / Edit Prompt / Revert Changes / Discard Task controls, and no paused status line.

## 3. What the UI must show once the backend exists

| Element | Requirement |
| --- | --- |
| Stop | existing control, unchanged |
| Interrupted task actions | compact Play / Pencil / Rotate-ccw / Trash icons with tooltips, disabled while a transition is in flight |
| Paused status | "Queue paused. Resume, edit, revert or discard the interrupted task." above the queued rows |
| Queue contents | remaining queued tasks still listed, reorderable where safe |
| Undo rollback | shown only when a safe undo exists |
| File Activity | original execution / rollback / undo distinguished, never erased |
| Branding | existing red OpenBots styling, no new panels, no confirmation dialogs |

## 4. Why UI was not built first

The controls call endpoints that do not exist. Building them against renderer-only state would produce exactly the
frontend-only pause that §6 rules out — visible in one window, ignored by the backend in another.
