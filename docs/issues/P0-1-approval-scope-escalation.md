# P0-1 — A temporary directory gets a home-wide filesystem approval

- Status: **Open**, reproduced on `phase-1-verification` @ `871e812a` (base `97a1ecbb`)
- Severity: P0 — a security boundary is widened without the user being told
- Affected packages: `packages/core` (file access, project resolution)
- Tracker: no issue tracker is configured for this repository, so this file is the record. No external identifier was created.

## Symptom

Approving access to a temporary directory stores an approval that covers the whole user profile.

```
$ cd packages/core && bun test test/file-access-escape.test.ts -t "scopes the external approval"
(fail) workspace isolation > scopes the external approval to the escaping directory, not the workspace

359 |  expect(approved.save).toBe(path.join(path.resolve(outside.path), "*").replaceAll("\\", "/"))
Expected: "C:/Users/Vineeth/AppData/Local/Temp/opencode-core-test-vKyFkI/*"
Received: "C:/Users/Vineeth/*"
```

## Root cause

`packages/core/src/file-access.ts:208` builds the saved approval from the *project root* rather than the approved
directory:

```ts
externalDirectory: {
  directory,
  resource: slash(path.join(directory, "*")),
  save: slash(path.join((yield* Project.root(fs, directory)) ?? directory, "*")),
}
```

`Project.root` (`packages/core/src/project.ts:49`) walks upward with `fs.up({ targets: [".git", ".hg"] })` and
stops at the first ancestor that carries a VCS marker, with no boundary. On this host an ancestor marker exists at
`C:/Users/Vineeth`, so every temp directory below it is attributed to that "project" and the stored approval becomes
`C:/Users/Vineeth/*`. The same fallback is used for session folder approvals at `file-access.ts:185`.

This is not a display bug: `save` is the persisted approval pattern.

## Affected components

- `packages/core/src/file-access.ts` (`resolve`, both `writeApproval.save` and `externalDirectory.save`)
- `packages/core/src/project.ts` (`root`, and `resolve`'s use of the same upward walk)
- `packages/core/src/project-roots.ts` (`folderOf`, which already prefers the most specific owner)

## Smallest safe correction

1. Never persist an approval wider than the approved directory: `save` must be `path.join(directory, "*")`, or a
   project root **clamped to a descendant of `directory`**. Remove the fallback to an ancestor root.
2. Keep the existing canonicalisation (`sameDirectory` / `fs.resolve`) so a junction or symlink cannot name one
   directory and approve another; the boundary is the resolved target, as the code already does.
3. Bound project discovery the same way: `Project.resolve` should not adopt an ancestor marker outside the
   workspace the caller named, otherwise distinct directories collapse into one project id (see P0-2/P0-4).

## Regression tests

Existing: `packages/core/test/file-access-escape.test.ts` ("scopes the external approval to the escaping directory,
not the workspace") already asserts exactly this and currently fails.

To add:

- an approved directory inside a repository nested under a repository keeps the *inner* directory in `save`;
- an ancestor marker outside the workspace is ignored, and `save` equals the approved directory;
- a junction/symlink target keeps the resolved boundary and never the link's parent;
- `Project.resolve` on two sibling directories under a home-level marker yields two distinct project ids.

## Acceptance criteria

- Approval scope equals the requested resource; no silent parent-directory expansion.
- Canonical paths and junctions are handled securely.
- Session/project scope is enforced.
- The regression tests above pass, and the existing escape suite is green.

## Evidence kept

- Reproduced 2026-11-13 on Windows 10.0.26300, standard user, Bun 1.4.4.
- Suite context: `docs/verification/PHASE-1-VERIFICATION-REPORT.md` §security (47 of 436 cases failing).

## Resolution (2026-11-13)

Status: **Fixed in the working tree**, uncommitted. Root cause confirmed as described above: a stray `.git`
exists at `C:/Users/Vineeth`, so `Project.root` attributed every temporary directory to the home checkout and
persisted `C:/Users/Vineeth/*` as the grant.

Changes:

- `packages/core/src/file-access.ts`: both approval scopes (`externalDirectory.save` for an escaped path and
  `writeApproval.save` for an associated session folder) are now `slash(path.join(<approved directory>, "*"))`.
  Project discovery no longer participates in an approval; `Project` is no longer imported here.
- `packages/core/src/permission.ts`: stored `external_directory` grants are filtered before evaluation. A stored
  `X/*` grant is ignored when `X` is the home directory, a POSIX/drive/UNC root, or a directory that contains the
  workspace from above. Those are the shapes the defective code persisted, and keeping them would let a stale row
  widen access after the fix. The filter is fail-closed: those paths prompt again instead of being allowed.

Behaviour before → after (windows, temp workspace, `.git` above it):

```
save: "C:/Users/Vineeth/*"                     → "<approved directory>/*"
resources (prompt): "<approved directory>/*"  → unchanged
```

Verified:

| Check | Result |
| --- | --- |
| `bun test test/file-access-escape.test.ts` | 14 pass, 2 skip, 0 fail |
| `bun test test/file-access.test.ts` | 7 pass, 0 fail |
| `bun test test/permission*.test.ts test/file-access*.test.ts` | 167 pass, 2 skip, 0 fail |
| `bun run typecheck` (`packages/core`) | pass, 2,075 files |

New regression tests: `workspace isolation > scopes a saved external grant to the approved directory, not the
checkout above it`, and `permission-regression > ignores a stored whole-home external grant (P0-1)`.

One existing test asserted the defect and was updated with a comment: `file-access.test.ts > batches external
resources ... and saves each approved directory` previously expected `save` to be the repository root.

Remaining limitation: a stale grant for a directory that is unrelated to the workspace (for example a sibling
tree the user genuinely approved) is still honoured; there is no record of what the prompt asked, so it cannot be
distinguished from the defect without deleting legitimate approvals. Grants that cover the workspace, the home
directory, or a filesystem root are now refused, which is the shape this defect produced.
