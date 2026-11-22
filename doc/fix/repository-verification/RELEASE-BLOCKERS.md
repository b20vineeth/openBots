# Release blockers — WP-R01

WP-R01 stabilizes the verification environment. It does **not** make OpenBots release-ready. The blockers
below are ordered by whether they prevent verification or describe a product risk.

## 1. Blockers that prevent verification on this host

| ID | Blocker | Impact | Evidence | Remediation |
| --- | --- | --- | --- | --- |
| B-ENV-1 | PowerShell Core (`pwsh`) is absent | The PowerShell shell-scan oracle skips; the desktop installer suite fails (`spawn pwsh ENOENT`) | `evidence/pwsh-installer.log`, doctor | `winget install Microsoft.PowerShell`, reopen the shell |
| B-ENV-2 | Ripgrep (`rg`) is absent | Search suites cannot execute their search cases | doctor, `evidence/ripgrep-binary.log` | `winget install BurntSushi.ripgrep.MSVC` or `choco install ripgrep` |
| B-ENV-3 | Host free memory ≈ 1.5 GiB | oxlint panics (ENV-05); the TypeScript native compiler dies with `errno=1455` (ENV-06) | `evidence/oxlint.log`, `evidence/typecheck.log` | Free memory or use a larger host; `--concurrency=1`, `OPENBOTS_OXLINT_THREADS=1`, `OPENBOTS_BUILD_MEMORY_MB` are wired |
| B-ENV-4 | No GitHub CLI and no Actions visibility | Open PRs and checks cannot be inspected; CI restrictions (ENV-13) cannot be verified | `command -v gh` | Install `gh` and authenticate, or inspect the PR page |
| B-ENV-5 | macOS and Linux were not executed | Their results are unknown; Windows results do not establish them | this document | Run the core and extended stages on those hosts |

## 2. Product and test-infrastructure blockers

| ID | Blocker | Severity | Impact | Evidence | Owner |
| --- | --- | --- | --- | --- | --- |
| B-P0-1 | `tool-shell` hangs when the sandbox launcher is present | **P0** | A single simple command (`keeps non-zero exits useful`) times out after 90 s; the whole suite produces no verdict at 300 s, so agent shell execution is unverified and the security gate is BLOCKED | `evidence/tool-shell-focused.log`, `evidence/security-sandbox-rerun-report.md` | Separate sandbox WP (not WP-R01) |
| B-P1-1 | `session-create.test.ts` sends POSIX `/unused` as `location.directory` | P1 | The suite fails deterministically on Windows; the server correctly rejects a non-absolute path | `evidence/session-create-alone.log` | Test-infrastructure WP |
| B-P1-2 | Storybook workflow only targets `dev` | P1 | `.github/workflows/storybook.yml` triggers on `dev` for push and pull request, but the development workflow no longer uses `dev`; Storybook/component builds therefore do not run for PRs targeting `main` (ENV-08) | `.github/workflows/storybook.yml` | `ci/` work package |
| B-P2-1 | Bun copyfile link failure for `@sentry/server-utils@10.73.0` | P2 | `bun install --frozen-lockfile` exits 1; no source imports `@sentry/node`, so no runtime impact was observed | `evidence/install.log` | Upstream Bun / dependency maintenance |

## 3. Verification stages still outstanding

| Stage | State | Why it matters |
| --- | --- | --- |
| Lint | BLOCKED | A lint regression could merge unnoticed |
| Typecheck | BLOCKED | Only 26/28 packages were proven; `@openbots/core` is unproven |
| Full unit sweep | NOT RUN | The largest regression surface (≈15k cases historically) was not exercised |
| CLI build | NOT RUN | Compiled service lifecycle unproven |
| Desktop build | NOT RUN | Electron packaging path unproven |
| Electron e2e | NOT RUN | UI-level regressions unproven |
| Packaged application | BLOCKED | Startup from a packaged artifact unproven |
| macOS / Linux | NOT RUN | Cross-platform claims are unsupported |

## 4. What is safe to claim

- The environment doctor is accurate: it identified both missing executables, the memory pressure, the
  installed Electron runtime and the dependency state on this host.
- 26 of 28 typecheck tasks and 137 of 137 script-package tests pass.
- Credentials, isolation, MCP, permissions and secrets/IPC security suites pass (367 cases across the full
  gate; 43 more in the sandbox rerun).
- Cleanup verification passes: no OpenBots-owned resource outlived the run.

## 5. What is not safe to claim

- That the repository lints, typechecks or builds on this host.
- That the sandbox executes commands correctly on Windows.
- That the packaged desktop or CLI starts.
- That macOS or Linux behave as Windows does.
- That OpenBots is release-ready.
