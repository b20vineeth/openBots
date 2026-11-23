# Cross-platform verification — WP-R04

Branch `fix/OB-task-sdk-lifecycle`, base `origin/main@35f28a08`. Captured 2026-11-22.

Only Windows was executed. macOS and Linux have no host here and are recorded as **BLOCKED**; compilation is not
execution evidence and is not counted.

| Capability | Windows | macOS | Linux |
| --- | --- | --- | --- |
| Task store and verification units | **PASS** (29/29) | BLOCKED — no host | BLOCKED — no host |
| Subagent lifecycle | **PASS** (3/3) | BLOCKED | BLOCKED |
| Requirement / planning plugins | **PASS** (part of 143/143) | BLOCKED | BLOCKED |
| SDK instance lifecycle | **FAIL** (5 cases, platform-independent logic) | BLOCKED | BLOCKED |
| Desktop application integration | BLOCKED — no packaged build (`prebuild` ENOENT `copyCliToResources`, unsigned launcher `NotSigned`) | BLOCKED | BLOCKED |
| Real provider execution | NOT RUN — no credentials used | NOT RUN | NOT RUN |

The SDK failures are in `packages/sdk/src/internal/instances.ts` and the server middleware — platform-neutral code, so
they are expected to fail identically on macOS and Linux, but that is an inference and is not claimed as verification.

## What must run before platform support is claimed

1. The 10-file core regression and the SDK suite on a macOS host and a Linux host, unmodified.
2. The desktop suite for the task panel and subagent results on each platform.
3. A packaged build on Windows first, since it is currently blocked even on the host that has the toolchain.
