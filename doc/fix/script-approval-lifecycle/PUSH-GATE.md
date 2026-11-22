# Pre-push verification gate — WP-R03

Branch `fix/OB-script-approval-lifecycle`, host Windows 10.0.26300 x64, Bun 1.4.4. Captured 2026-11-22.

The repository runs its mandatory checks from the Husky `pre-push` hook. They were **not** bypassed: no `--no-verify`,
no hook edit, no environment override. The hook executes:

```
bun run check   # bunx oxlint && bunx ast-grep scan -c script/ast-grep/gui-extensions/sgconfig.yml && bun script/sdk-docs.ts
                # && bun script/check-namespace.ts && bun run typecheck
```

## Result

| Check | Result |
| --- | --- |
| `oxlint` | **Passed** — `Found 4583 warnings and 0 errors.` |
| `ast-grep` (`gui-extensions` config) | **Passed** |
| `script/sdk-docs.ts` | **Passed** |
| `script/check-namespace.ts` | **Passed** |
| `bun run typecheck` (turbo) | **Passed** — 34 of 34 tasks, 25 cached, 42.958 s |
| Push receipt | `da9eba99..10edbb36  fix/OB-script-approval-lifecycle -> fix/OB-script-approval-lifecycle` |
| Remote verification | `git ls-remote origin fix/OB-script-approval-lifecycle` = `10edbb36a7ef6dd5eeb9064e06b077f79333c1e8`, identical to local `HEAD` |

Per-package typecheck lines from the hook output: core 2,133 files, desktop 2,864, cli 2,150, tui 1,972, server 1,602,
sdk 1,601 — no type errors in any project.

## Correction to defect A8

A8 records that `bun run check` cannot run on this host because `bunx oxlint` panicked in its allocator
(`Insufficient memory to create fixed-size allocator pool`, exit 9) before scanning the repository; that is what blocked
the WP-R01 and WP-R02 pushes on the same machine.

On this run the same command completed normally. A8 is therefore **intermittent and memory-dependent**, not a permanent
host blocker: it reproduces under memory pressure (the earlier attempts were made while test suites were running) and
does not reproduce on an idle machine. It remains an environment hazard worth fixing, and it is no longer a reason this
branch cannot be pushed.
