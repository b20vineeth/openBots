# WP-FIX-03 — secure extension runtime, renderer isolation and permission closure

Windows 11 x64, 2026-11-24. All numbers below were produced on this host during this pass; nothing is
carried over from an earlier report unless it is labelled as such.

## 1. Baseline and branch

| Item | Value |
|---|---|
| Verified baseline | `origin/main` = `75f02cc7` ("Merge pull request #181 from b20vineeth/feature/OB-r11-integration") |
| Worktree | `.worktrees/OB-r11-fix` (reused; no new worktree, no dependency install) |
| Corrective branch | `fix/OB-fix-03-extension-runtime`, created from `75f02cc7` |
| Previous integration branch | `feature/OB-r11-integration` @ `c2a8fe97` (merged upstream, see §2) |

### 2. PR #181 was merged from a stale head

`git log --oneline HEAD..origin/main` on the integration branch listed
`75f02cc7 Merge pull request #181 …`, but `git merge-base --is-ancestor c2a8fe97 origin/main` returned
**false**. The merge therefore took an older head of the branch (`48c7bde3`, the stale
`refs/pull/181/head` recorded during WP-FIX-01), and `main` does **not** contain WP-FIX-01/02:

```
git diff --stat HEAD origin/main
 packages/core/src/session/context.ts        | 9 +-
 packages/core/src/session/inbox.ts          | 21 --
 packages/core/src/session/runner/step.ts    | 16 +-
 packages/core/test/session-runner.test.ts   | 16 +-
 doc/fix/WP-R11/WP-FIX-01-02-REPORT.md       | 205 ---------
 doc/fix/WP-R11/DEFECT-TRACKER.md            | 24 +-
```

Both commits were cherry-picked onto the corrective branch, so the delivered branch is
`main` + WP-FIX-01/02 + WP-FIX-03:

| Commit | Content |
|---|---|
| `a0309950` | `fix(core)`: tool-cancellation contract (`aborted`) and current capability context |
| `97d00a9b` | `docs(r11)`: WP-FIX-01/02 report, defect tracker, quote evidence |

## 3. Existing extension infrastructure reused

The extension framework was already implemented and green; WP-FIX-03 did not reimplement it.

| Area | Source | Notes |
|---|---|---|
| Registry / install / remove | `packages/desktop/src/main/extension/{manager,lifecycle,host}.ts` | SQLite-backed (`extension`, `extensionFile`) |
| Manifest | `manifest.ts` (129 lines) | Effect schema, id/path/permission patterns, compatibility |
| Archive validation | `archive.ts` (87 lines) | zip.js, 100 MiB and 4,096-entry caps, duplicate-path and entrypoint checks |
| Capabilities / journal | `capabilities.ts` (467), `policy.ts` (178), `projects.ts` (99) | grant/deny/revoke history, project scope |
| Trusted execution context | `execution-context.ts` (152) | `AsyncLocalStorage`, expiry, live `verify()` |
| OS isolation | `runtime/{sandbox,worker,runtime}.ts` | Windows AppContainer launcher, protocol v2, self-test |
| Filesystem SDK | `runtime/filesystem.ts` (132) | host-mediated, canonical root, link-free walk |
| Storage | `storage.ts` (162) | namespace-per-extension |
| Renderer host (app) | `packages/app/src/runtime/extension/*` | built-ins only (see §7) |

Existing suites before this pass: `packages/desktop` `bun test src/main/extension` → **110 pass, 2 skip**
(the two skips were gated on a launcher binary that was not built), `packages/core` extension suites →
**57 pass**.

## 4. AppContainer launcher: built and verified

The launcher was reported absent (`launcher_missing`, D-R11-13 / D-R11-01). It is not absent by design:
the checked-in `packages/core/native/windows-sandbox/launcher.cs` compiles with the in-box .NET Framework
compiler, which this host has.

```
cd packages/core && bun run build:sandbox-launcher
launcher: packages/core/native/windows-sandbox/bin/openbots-sandbox.exe
manifest: packages/core/native/windows-sandbox/bin/openbots-sandbox.exe.manifest.json
sha256:   94609570229a8bf3d00704c2da8ee2c60d819ef386a2cf4c304dbf06bd0a6b3b
```

`bin/` is ignored by `packages/core/native/windows-sandbox/.gitignore`, so no binary is committed.

`RuntimeSandbox.verify` then performed its live self-test: the container read its granted marker and was
**denied** a file outside the grant, `driver: "windows-appcontainer"`, `confinementVerified: true`.
With the launcher present, the previously skipped suite now executes:

```
packages/desktop && bun test src/main/extension/runtime
(pass) fails closed when no verified launcher exists
(pass) runs a bundle in AppContainer and enforces the project and host boundaries  [866 ms]
 3 pass, 0 fail
```

That single test proves, against a real AppContainer process:

- the bundle executes in the container (`echo` returns `secret: null` — no host environment);
- a project file reads through the mediated SDK (`PROJECT_A`);
- `../projectA/a.txt` from Project B's context is refused (workspace boundary);
- an invocation without a grant is refused before any path is resolved (`not approved`);
- an authorized write lands in Project A;
- the extension process itself reading a host file outside the grant fails with `EPERM`;
- a junction inside Project A pointing at Project B is refused (`invalidPath`);
- `stop()` terminates the runtime (`running() === false`).

## 5. Confirmed gaps closed in this pass

### 5.1 Mailbox frames were read without a size limit

`runtime.ts` read every `*.call.json` with `readFile` before validating it. `Protocol.frameLimit` (4 MiB)
was enforced only on responses, so a bundle could write a multi-gigabyte request frame and make the
**trusted host** allocate it.

Fixed: the frame's size is checked with `stat` first. A frame above the limit is deleted unread and
answered with a structured `tooLarge` failure named by its declared request id.

### 5.2 Privileged calls ran with unbounded concurrency

Each scan started `void answer(...)` for every pending file, so one tick could begin an unbounded number
of privileged host operations.

Fixed: at most 8 calls are in flight per runtime; surplus mailbox entries stay on disk and are taken by
the next 10 ms scan (backpressure, not rejection). The seen-name set is also bounded (10,000) so a
long-lived runtime cannot grow it without limit.

### 5.3 Windows path rules accepted device names and alternate data streams

`relativePath` rejected `..`, absolute, drive-qualified and UNC paths, but accepted `NUL`, `COM1`,
`notes.txt:stream` and names with a trailing dot or space. Win32 resolves a device name in **any**
directory, resolves `name:stream` to an alternate data stream, and strips a trailing dot or space — so
the checked name would not be the opened one.

Fixed: any segment containing `:`, matching a device name (`CON`, `PRN`, `AUX`, `NUL`, `COM1`–`COM9`,
`LPT1`–`LPT9`, with or without an extension), or ending in `.`/space is refused as `invalidPath`.

## 6. Tests added

| File | Tests | Covers |
|---|---|---|
| `packages/desktop/src/main/extension/runtime/filesystem.test.ts` | 8 | read/write/list inside the root; traversal, absolute, drive, UNC, ADS, device, NUL-byte and over-long names; file symlink and directory junction escape; missing project/declaration/grant; **mid-invocation revocation** (grant live → revoked → refused → restored); expired invocation; delete capability and boundary; missing file/root |
| `packages/desktop/src/main/extension/runtime/protocol.test.ts` | 11 | accepted activate/invoke/shutdown; refused wrong protocol version, absent protocol, empty/oversized id, unknown method, nameless invoke; call without authorization; response that is neither result nor bounded failure; non-JSON; frame/version constants |

These suites are launcher-independent, so the host-side boundary is verified on any host, including
where the AppContainer self-test cannot run.

## 7. Status of the defect identifiers

The identifiers are overloaded in this repository and that is recorded here rather than papered over:

- `doc/audit/gate-a/IMPLEMENTATION-ROADMAP.md` uses EXT-08 for *sidebar/navigation contributions*,
  EXT-14 for the *Environment Manager extension*, EXT-15 for the *Knowledge Base extension* and EXT-16
  for *data migration*.
- `doc/fix/WP-R11/DEFECT-TRACKER.md` (and the WP-FIX-03 brief) use EXT-08 for the *project-scoped
  permission workflow*, EXT-14 for *secure installed execution*, EXT-15 for *installed renderer
  support* and EXT-16 for *filesystem/symlink/junction boundaries*.

The R11 meanings are the ones this pass reports on; the gate-a roadmap meanings are untouched and no
duplicate defect records were created.

### EXT-14 — secure installed extension execution: VERIFIED (Windows only)

Real AppContainer execution with OS-enforced denial of the host profile, project boundary, junction
escape and missing grants, plus termination on stop (§4). Limits: the launcher built here is unsigned
and development-provisioned; packaged-build signing remains a release step.

### EXT-08 — production project-scoped permission verification: PARTIAL

Host-side project scoping is enforced and revocation is live (§6): Project B cannot read Project A, a
revoked capability is refused on the next access, and an expired invocation cannot renew. The
**production Electron end-to-end permission workflow has not been executed**: `packages/desktop/e2e/`
contains no extension suite (only `permission/permission-cards.spec.ts` for tool permission cards), so
scenarios A–E of the brief have no harness. Installing a fixture, granting a capability through
Settings, invoking, revoking and observing audit history in a packaged app is the remaining work, and
it is not claimed here.

### EXT-15 — installed extension renderer support: PARTIAL (not delivered)

Validated renderer entrypoints, bundle storage and the main-side `host.source(id)` reader exist, but no
app code evaluates an installed renderer bundle: `packages/app/src/runtime/extension/` loads built-ins
only, and the manager's own comment states *"the renderer loads built-ins until that format ships
renderer bundles"*. An isolated installed-renderer host (separate `BrowserWindow`/`WebContentsView`,
sandbox, context isolation, restricted preload, CSP, message validation) is therefore **not** present.
It is reported as not delivered; no claim is made that renderer support is safe because no unsafe path
is currently reachable.

### EXT-16 — filesystem, symlink, junction and workspace boundaries: VERIFIED (Windows)

Host-side canonicalisation and containment (`realpath` + link-free component walk + post-realpath
containment) and process-level AppContainer denial are both exercised by tests, including the junction
escape and the cross-project traversal. macOS is **not tested** (no host).

## 8. Verification runs (this pass)

| Command | Result |
|---|---|
| `packages/desktop`: `bun test src/main/extension` | **132 pass, 0 fail**, 13 files, 2.09 s |
| `packages/desktop`: `bun test src/main/extension/runtime` | 3 pass, 0 fail (incl. AppContainer, 866 ms) |
| `packages/core`: `bun test test/extension-install-security.test.ts test/extension-repository*.test.ts` | 57 pass, 0 fail |
| `packages/core`: `bun test test/build-run.test.ts` | **8 pass, 0 fail** (was 4 pass / 4 fail without a launcher, D-R11-01) |
| `packages/core`: `bun test test/sandbox-{gateway,lifecycle,network,ancestor-access}.test.ts` | 27 pass, 1 skip, 0 fail |
| `packages/desktop`: `bun run typecheck` | no type errors in 2,877 files across 2 projects |
| root: `bun run check` | 34/34 tasks successful |
| `packages/desktop`: `node node_modules/electron-vite/bin/electron-vite.js build` | exit 0 |

`packages/gui-extensions` (the SDK package) was also run as a whole: **265 pass, 8 fail**. All eight are the
built-in `src/debug/memory-page.test.ts` and `src/debug/memory-reader.test.ts` suites, and they are
pre-existing: this branch changes no file in that package (`git diff --stat origin/main...HEAD --
packages/gui-extensions` is empty). They are not counted as WP-FIX-03 verification and are not reported as
fixed; investigating the built-in Memory page is outside this work package.

## 8b. `bun run verify:local` — FAILED (4 of 12 stages)

The repository's CI mirror was run on this branch after the commits above.

| Step | Status | Cause |
|---|---|---|
| environment | FAILED | `bun script/environment-doctor.ts` exits 1; host preflight, not this change |
| lint-changed | FAILED | anti-slop diagnostics in two files this branch edited — see below |
| unit-tests | FAILED | `@openbots/schema` 3 failures; `git diff origin/main...HEAD -- packages/schema` is empty |
| security-suite | FAILED | 503 cases, 1 failure in the `mcp` group; the same file passes alone (71 pass / 1 skip / 0 fail), so it is order-dependent in the suite |

Passed: dependencies, lint (full repo), typecheck-tsc, integration (3/3), isolation, search, and the other security groups.

### `lint-changed` is pre-existing anti-slop debt in the files this branch touched

The gate lints a whole file as soon as a branch touches it. Running `bunx oxlint` on the **`origin/main`
copy** of the two edited runtime files already reports **55 diagnostics** (12 `no-unknown-parameters`,
34 `require-readable-spacing`, 3 `no-runtime-typeof`, 1 each of `no-unknown-returns`,
`no-conditional-empty-object-spread`, `require-safety-comment-for-type-assertion`,
`no-unsafe-dictionary-type`, 2 `no-manual-tag-comparison`). The branch reduced the total to 57 in those
two files by making both added test files clean and rewriting the one conditional spread; the remainder is
pre-existing code that would need a separate typing refactor (parsing operation parameters into named
domain types at the host boundary) to clear. That refactor is not part of this work package, so the step is
reported as failing rather than suppressed.

## 9. Remaining blockers (not defects in this change)

1. **Production Electron extension E2E** — no harness exists; scenarios A–E of WP-FIX-03 are NOT TESTED.
2. **Installed renderer isolation (EXT-15)** — not implemented; see §7.
3. **macOS isolation** — no macOS host; BLOCKED, fail-closed behaviour preserved.
4. **Signed packaged runtime** — the launcher is unsigned; signing/notarisation is out of scope for this
   work package.
5. **GitHub Actions** — still fails at job start on the account payment/spending-limit condition; local
   results above are unaffected but CI cannot corroborate them.
6. **Smart App Control** — not exercised; no Windows security control was disabled.
7. **`lint-changed`** — blocked on pre-existing anti-slop debt in the two edited runtime files (§8b); a
   separate typing refactor clears it.
8. **`@openbots/schema` unit failures** — 3 pre-existing failures in a package this branch does not touch.

## 10. Storage

| Item | Size |
|---|---|
| Launcher artifact + manifest | 41 KB |
| `packages/desktop/out` (pre-existing build output, rebuilt) | 172 MB |
| New source and tests | ~20 KB |
| New dependencies | none |

No worktree, dependency tree or cache was duplicated; no evidence or unrelated file was deleted.
