---
name: build-test-verification
description: Use when generating or modifying a software project, implementing a fix, updating dependencies or adding tests, and before reporting completion. Detects the project's build system, runs the real build and test commands through the authorized sandbox, reports actual exit codes, and treats file creation or a suggested command as no verification at all.
---

# Build, Test & Verification

Use this skill whenever you change a project's source, dependencies or tests, and
before you tell the user the work is complete. Creating files, writing code or
suggesting a command is not verification. Only a command that actually ran, with
an exit code the shell reported, is evidence.

## 1. Detect before you plan

Read the project's own configuration; never guess a command:

| Technology | Evidence | Planned command |
| --- | --- | --- |
| Java Maven | `pom.xml` | `mvnw`/`mvnw.cmd` when shipped, otherwise `mvn -B verify` |
| Java Gradle | `build.gradle(.kts)` | `gradlew`/`gradlew.bat` when shipped, otherwise `gradle build` |
| Node, Bun, pnpm, yarn | `package.json` plus a lockfile or `packageManager` | the declared `build` and `test` scripts |
| Python | `pyproject.toml`, `setup.py`, `pytest.ini`, `tox.ini`, `requirements.txt` | `python -m build` when `[build-system]` is declared, `python -m pytest` when pytest is configured |
| .NET | `*.sln`, `*.csproj` | `dotnet build <target>`, `dotnet test <target>` for a test project |
| Go | `go.mod` | `go build ./...`, `go test ./...` |
| Rust | `Cargo.toml` | `cargo build`, `cargo test`, `--workspace` for a workspace |
| Flutter | `pubspec.yaml` | `flutter test` |

Rules that come from the project, not from preference:

- A project-provided wrapper wins over a PATH toolchain. A wrapper this platform
  cannot run blocks the plan; do not substitute a global tool.
- A manifest that declares two package managers, or no build script, yields a
  note instead of an invented command.
- Several manifests in one workspace are several projects. Verify each one in
  its own directory rather than merging their commands.
- A lifecycle that already runs the tests (`mvn verify`, `gradle build`) is not
  followed by a second test command.

## 2. Run it through the authorized shell

Call `build_verify` with the project directory. The tool runs every planned
command through the same sandboxed shell the `shell` tool uses, so the project
scope, approval rules, timeouts, cancellation and output redaction all apply.

- Never ask for an unsandboxed run, a different executor, or a global install to
  make a missing toolchain appear.
- Never weaken a test, delete an assertion or exclude a module to obtain a pass.
- Approvals are decisions, not permissions: a denied command stays unrun and is
  reported as blocked.
- Do not re-run an identical failing command unchanged; diagnose it first.
- Verification is per project directory. Do not point a build at another
  project, a parent directory or a home-directory fallback.

## 3. Read the result honestly

Classify each command with the outcome the runtime observed:

- **passed** — exit code 0, and for tests at least one test was discovered.
- **failed** — a non-zero exit code, or a timeout.
- **blocked** — missing toolchain, unsupported wrapper, denied permission,
  incomplete discovery, or a test command that found no tests.
- **cancelled** — the run was interrupted; it proves nothing either way.
- **not executed** — no supported command was declared.

A test command that exits 0 after reporting that it found no tests is **not** a
pass. A build that was never started is **not** a pass. A command the user was
only told to run is **not** a pass.

When reporting, keep these distinct:

- implementation completed (files changed, nothing proven),
- build passed,
- tests passed,
- verification failed,
- verification blocked,
- verification not executed,
- partial verification (some commands passed, others blocked or not run).

Never invent test counts, durations or exit codes. If the output does not state
turn totals, say the counts were unavailable rather than estimating them.

## 4. Investigate a failure before correcting it

Capture the error, then classify it:

- compilation or type error — read the first error in the affected file;
- missing dependency — check the manifest and lockfile before installing anything;
- runtime version mismatch — check the declared version against the installed one;
- configuration error — read the build file that produced the failure;
- test assertion failure — read the failing test and the code it exercises;
- permission, sandbox or network refusal — report the boundary, do not bypass it;
- missing build tool — report `blocked` with the exact executable;
- timeout — raise the timeout only when the work genuinely needs longer.

Then: identify the affected files, propose the smallest correction, obtain
approval when the correction changes files or runs a new command, apply it, and
rerun the affected verification. One correction cycle is the default; if the
second run fails, report the real result instead of looping. Never edit unrelated
files to make a build go green.

## 5. Final report

Report exactly what ran:

```text
Project: <name>            Workspace: <path>
Technology / build system: <stack>
Build command: <command>   Test command: <command or "none declared">
Build: passed | failed | blocked | not executed   exit <code>, <duration>
Tests: passed | failed | blocked | not executed   exit <code>, <duration>
Errors: <first relevant error, redacted>
Corrections: <what was changed and why>
Remaining limitations: <tools absent, platform untested, counts unavailable>
```

Include the evidence path the tool returned so a reviewer can read the full
output. Never paste credentials, tokens or private URLs into the report.

## 6. When not to verify

Skip the tool when nothing executable changed:

- questions, explanations and reviews that change no files;
- documentation-only, comments-only, image or prose changes;
- a project that declares no build or test command.

Say that you skipped it and why. Do not start a build merely because a
conversation mentions code, and do not rerun a verification that already passed
for the same unchanged tree.
