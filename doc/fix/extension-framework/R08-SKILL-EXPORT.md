# WP-R08 — Skills Management read-only visibility and controlled export

Branch `feature/OB-skill-export`, base `origin/main@9c1add58`. Windows 11 x64, Bun 1.4.4.

## 1. Confirmed gap

`SkillManager` filtered its list to `skill.editable === true` with a global or project origin, so
built-in and externally installed skills were invisible even though the brief requires viewing them.
The protocol exposed create, update, delete and import, but no export route, and no UI action could
copy a skill package out of OpenBots.

## 2. Implementation

- `packages/core/src/skill/export.ts` copies a skill package into a user-chosen destination using a
  staging directory and one atomic rename. A standalone `<name>.md` skill is exported as
  `<name>/SKILL.md`, so the result is importable as a folder.
- The export refuses a destination inside the source folder, an existing target, symbolic links,
  more than 2,000 files, a single file above 20 MB, or more than 64 MB total.
- `.git` and `node_modules` are skipped; nothing is executed and the destination is never read as a
  skill.
- `skill.export` is a new HTTP endpoint. The server accepts only a path that `Skill.Service` currently
  reports as discovered, so the route cannot copy an arbitrary local file to a caller-chosen path.
- `SkillManager` now lists every discovered skill, marks non-writable origins as read-only, keeps
  edit/delete for OpenBots-owned global/project skills, and offers Export for every row. Export opens
  the existing desktop directory picker and reports the resulting path inline.
- The generated client was produced with `bun run generate` from `packages/client`; no generated file
  was edited by hand.

## 3. Verification

| Command (package directory) | Result |
| --- | --- |
| `packages/core`: `bun test ./test/skill-export.test.ts` | **5 pass, 0 fail** |
| `packages/core`: `bun test ./test/skill-export.test.ts ./test/skill/authoring.test.ts ./test/skill-import.test.ts` | **26 pass, 0 fail** |
| `packages/core`: `bun check --no-script -b -p tsconfig.tests.json` | no type errors, 2,151 files |
| `packages/app`: `bun run typecheck` | no type errors, 1,781 files |
| `packages/server`: `bun run typecheck` | no type errors, 1,611 files |
| `packages/client`: `bun run typecheck` | no type errors, 199 files |
| repo root: `bun run check` | **34/34 tasks successful**, 0 errors, 4,810 warnings |

The export tests use real temporary directories and assert copied content, standalone conversion,
overwrite refusal, an unsafe destination and a missing source. No assertion was weakened.

## 4. Not verified

- No Electron workflow opened Skills Management or drove the directory picker.
- Export writes a folder, not a ZIP archive; ZIP export remains unimplemented.
- macOS is not available: **BLOCKED / NOT TESTED**.
- WP-R08 overall remains partial: dynamic tool loading, the authentication setup UI, marketplace
  catalog work, extension approval UI and the full Electron scenarios are still open.
