# Packaged browser report — WP-R05

Branch `fix/OB-browser-auth`, base `origin/main@e8211fdf`. Host Windows 10.0.26300 x64. Captured 2026-11-22.

## 1. Result: BLOCKED — no packaged build exists in this worktree

Command (from `packages/desktop`):

```
bun ../../node_modules/@playwright/test/cli.js test --config e2e/browser/playwright.config.ts --grep "packaged|installer"
```

Exit **1**, **0 passed, 6 failed**. Every failure is the same missing artefact:

```
Error: ENOENT: no such file or directory, uv_spawn
  '…\.worktrees\OB-browser-auth\packages\desktop\dist\win-unpacked\resources\openbots-cli.exe'
```

`packages/desktop/dist/` does not exist. The packaged CLI (`openbots-cli.exe`) is produced by the release pipeline, not
by an npm script in the package, so a source worktree cannot supply it.

## 2. Why this is not a browser defect

The six scenarios need a release build; they never reach browser code. The same suite without them is **54 passed,
0 failed** (`PRODUCTION-BROWSER-VERIFICATION.md`). So BR-07 ("missing packaged CLI executable") is confirmed as an
**absent build artefact**, not as a packaging regression proven by this run.

## 3. Toolchain findings that affect a packaged run

| Finding | Detail |
| --- | --- |
| `bun run build` fails | `Error: Cannot find module '…\packages\desktop\node_modules\electron-vite\bin\electron-vite.js'` — `electron-vite` is only in the root `node_modules` under the isolated linker |
| Working build invocation | `node ../../node_modules/electron-vite/bin/electron-vite.js build` from `packages/desktop` → exit 0, `out/main`, `out/preload`, `out/renderer` produced in ~15 s |
| `prebuild` | runs and reports no locally built CLI at `packages/cli/dist`, so a development build launches the CLI from source |
| `package` script | `electron-builder --config electron-builder.config.ts` — requires a signed CLI binary and Windows signing, not attempted here |

## 4. What a packaged verification needs

1. A built `packages/cli/dist` binary, copied into `resources/openbots-cli.exe` by `prebuild`/packaging.
2. A successful `bun run package:win` producing `dist/win-unpacked`.
3. Code-signing configuration (the previous pass recorded `NotSigned` launcher failures).
4. Then re-run the six packaged scenarios and the T26 row of the matrix.

This belongs with WP-R06 (installer, upgrade, packaged application).
