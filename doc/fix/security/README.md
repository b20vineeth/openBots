# Security regression evidence

This directory holds the reports written by `bun run test:security`
(`packages/script/src/security-suite.ts`). Each report is evidence for one run on one machine; none of them
is a substitute for a run on a platform it did not use.

## Layout

```
doc/fix/security/<commit>/security-report.json   the run, machine-readable (schemaVersion 2)
doc/fix/security/<commit>/security-report.md     the same run for review
doc/fix/security/<commit>/raw/<suite>--<package>--<file>.xml   per-target JUnit output
```

`<commit>` is the first 12 characters of `HEAD` at the time of the run, which is why a re-run of the same
commit lands in the same directory and replaces the previous report pair. `--out <dir>` writes elsewhere and
is what CI uses, so a CI run never adds a directory here.

Reports written before this README are `schemaVersion: 1`: they carry the commit, branch, dirty-path count,
environment, scope and verdict, but not `dirtyHash`, `suiteVersion`, `selection` or `skipBudget`. They are
kept exactly as generated and must not be regenerated or edited.

## Verdicts

| Status | Meaning |
| --- | --- |
| `PASS` | every approved suite ran, nothing failed, no suite skipped past its documented budget, and the run was not a subset. |
| `PARTIAL` | green, but a subset run, an overridden credential guard, or a suite that skipped more cases than its budget. A subset run can never be a full pass. |
| `FAIL` | a suite failed or produced a failing case. |
| `BLOCKED` | no verdict: a named suite file is missing, a suite timed out or produced no JUnit, or the credential guard refused to run. |

`unsupported` and each suite's `limitations` list what the run does **not** prove. They are part of the
evidence, not a disclaimer added afterwards.

## Provenance

`schemaVersion: 2` reports record, so a reader can tell what produced the verdict:

- `git.head`, `git.branch` — the commit the run was made from, and the branch it was on.
- `git.dirty` — paths `git status --porcelain` reported as changed.
- `git.dirtyHash` — SHA-256 of `git diff HEAD` for tracked files, or `""` when the tree matched the commit. A
  commit sha alone cannot identify a run made on a dirty tree; the digest identifies the diff without
  storing it, because a diff can carry a credential and this directory is committed.
- `suiteVersion` — version of the approved suite list, bumped when that list changes.
- `selection` and `scope` — which suites were selected and how many of the approved ones that was.
- `skipBudget` — how many skipped cases the selected suites allow before the run stops being a full pass.
- `environment` — platform, OS release, architecture, Bun, Node and whether it was CI.
- `startedAt`, `finishedAt`, `durationMs`, and the final `status`/`exitCode`.

## Historical runs

All of the runs below were made on Windows (`win32`, x64, Bun 1.4.4). No macOS or Linux run exists in this
directory, so Keychain and file-driver evidence for those platforms has not been produced.

| Run | Started (UTC) | Scope | Status | Dirty paths |
| --- | --- | --- | --- | --- |
| `2e70336124b1` | 2026-10-29 03:52 | 5/5 | PASS | 115 |
| `permission-acceptance` | 2026-11-01 17:44 | 5/5 | PASS | 6 |
| `a4c101bf9c45` | 2026-11-01 22:17 | 5/5 | PASS | 0 |
| `871e812a6757` | 2026-11-13 06:54 | 5/5 | PASS | 78 |
| `562721c2fd01` | 2026-11-13 07:37 | 5/5 | PASS | 0 |
| `f8b64db84465` | 2026-11-15 17:20 | 5/5 | FAIL | 5 |
| `6d123b2687ca` | 2026-11-16 15:22 | 5/5 | FAIL | 2 |
| `19892422314d` | 2026-11-17 14:36 | 5/5 | FAIL | 3 |
| `e8cb7927e71f` | 2026-11-17 14:46 | 5/5 | FAIL | 5 |
| `5bc283455c44` | 2026-11-17 15:09 | 5/5 | PASS | 5 |
| `46b1f620c424` | 2026-11-19 01:27 | 2/5 | PARTIAL | 2 |

The latest full-scope `PASS` is **`5bc283455c44`** (2026-11-17 15:09 UTC, five of five suites). Its working
tree was dirty with five paths, so it identifies its source by commit plus those changes only; the latest
full-scope `PASS` from a clean tree is **`562721c2fd01`** (2026-11-13 07:37 UTC).

Later runs in this table are not regressions of that PASS: `46b1f620c424` is a deliberate two-suite subset,
and the four `FAIL` runs each report their own failing suites in their `security-report.md`.

## Running it

```
bun run test:security                       # every approved suite, report under doc/fix/security/<commit>
bun run test:security -- --list             # print the suites without running anything
bun run test:security -- --only isolation   # subset; a green subset is PARTIAL, never PASS
bun run test:security -- --out tmp/run      # keep the report out of the committed directory
```

A run refuses to start while a guarded credential variable (`OPENAI_API_KEY`, `GITHUB_TOKEN`, …) is present
in the environment, because a report must not be able to capture one. `--ignore-environment` records the
deviation and caps the run at `PARTIAL`.
