# Non-Git workspace recovery — WP-R07

Branch `fix/OB-queue-pause-resume`, base `origin/main@14392ffa`. Captured 2026-11-23.

## 1. Current behaviour

`packages/core/src/snapshot.ts:92-93`:

```ts
const source = yield* git.repo.discover(location.project.directory)
if (!source) return yield* new Error({ operation: "capture", message: "Project is not a Git repository" })
```

So every snapshot — and therefore every revert — fails for a project that is not a Git repository. The product requires the
user to initialise Git to get rollback, which §11 forbids.

## 2. What the fix needs

1. A capture path that does not depend on a user repository: keep the existing shadow repository, but initialise it in
   `<global data>/snapshot/<projectID>/<hash(root)>` and write file contents into it directly when `discover` returns nothing.
   That reuses the object store, the retention policy and the restore code; only the *source* of the baseline changes.
2. The same per-attempt baseline record as the Git path (see `CHECKPOINT-ARCHITECTURE.md`), so rollback stays path-scoped.
3. The same conflict checks (see `ROLLBACK-SECURITY.md`), which matter more without Git: there is no user-visible history to
   fall back on if a restore is wrong.
4. Storage limits: only touched paths, and the project's own retention policy, so a large non-Git workspace does not fill the
   snapshot directory.

## 3. Status

Not implemented. The shadow-repository approach is clearly the right reuse point, but it needs the baseline/attribution work
first: capturing non-Git content without a per-attempt record would create snapshots nobody can safely restore from.
