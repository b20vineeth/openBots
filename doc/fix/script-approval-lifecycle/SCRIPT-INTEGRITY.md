# Script integrity and mutation protection — WP-R03

Branch `fix/OB-script-approval-lifecycle`, base `origin/main@397d35da`. Host Windows 10.0.26300 x64.

## 1. Mechanism (existing, reused)

- The tool stages the script as a project-scoped artifact (`packages/core/src/script/store.ts`) outside the project.
- Approval metadata binds the SHA-256 of the staged bytes together with `args`, `workdir`, `timeoutMs`, runtime,
  filesystem/network policy and credential **names** (`packages/core/src/tool/plugin/script.ts`,
  `permission/fingerprint.ts`).
- Execution starts Python once with an in-process runner (`packages/core/src/script/python.ts`): the runner reads the
  staged file, verifies the digest, compiles it, and only then `exec`s in the same process. A digest mismatch exits `65`;
  a syntax error exits `66`. Both are refusals and are reported as failures, not script results.
- A `before` callback re-reads and re-hashes the file after approval and before spawn as a second visible guard.
- Re-executing a retained script is a **new** execution requiring a fresh approval; a stored approval cannot be replayed.

This closes the time-of-check/time-of-use window: the bytes that were approved are the bytes that execute, and the check
happens in the process that executes them.

## 2. Mutation scenarios

| Scenario | State | Evidence |
| --- | --- | --- |
| Script edited while approval is pending | **PASS** — the fingerprint changes and the approval no longer matches | revalidation in `assert()` plus suite |
| Script edited after approval, before execution | **PASS** — runner digest mismatch exits 65; staged `mutated-ran.txt` is never written | suite `refuses execution when the staged script changes after approval` |
| Script replaced with another file | **PASS** — same digest guard | same case |
| Replacement through a symbolic link | **NOT RUN** for scripts specifically (link containment is enforced by the sandbox path) | — |
| Path changed through a junction | **NOT RUN** for scripts specifically; junction escape denied in the general security suite | WP-R02 matrix |
| Arguments modified after approval | **PASS** — `args` are part of the approved plan and fingerprint | fingerprint binding |
| Working directory changed after approval | **PASS** — `workdir` is bound; a directory in another project is refused | suite `refuses a working directory that belongs to another project` |
| Credential permissions changed after approval | **PASS** — names are bound, values resolved after approval, a revoked grant refuses | suite `refuses execution when permission is revoked before the run` |

## 3. Re-executed evidence

The mutation case `refuses execution when the staged script changes after approval` is a real sandboxed run: it locates
the managed store with a baseline execution, appends a second statement to the staged file **after** approval, then runs
the approved request. The assertion under test is that the tool reports failure with "changed after approval" and that
**neither** the approved file (`approved-ran.txt`) nor the mutated one (`mutated-ran.txt`) exists afterwards — the
executed artifact is the approved bytes, not the file on disk at spawn time.

| Run | Result |
| --- | --- |
| Branch as-is, the case's own 120 s budget | **timed out at 120 003 ms** — no assertion produced |
| Same case with the WP-R02 reconcile scoping applied temporarily to the working tree (removed afterwards) | **PASS in 34 016 ms**, all assertions including both file-absence checks |
| Full registered-tool file, 26 cases, same scoping applied temporarily | **PASS 26/26, 0 fail**; this case **23 013 ms**, both file-absence checks hold |

So the guard works; what fails on this branch is the case's ability to reach its assertions inside its budget, because
every sandboxed command pays a repository-wide `git status` (SC-10). The branch content is unchanged and no assertion
was relaxed to obtain the pass.

## 4. Remaining gaps

- Symlink and junction replacement of the **staged script** specifically is not exercised; the digest guard makes a
  successful swap require a hash collision, but that reasoning is not a test and is not reported as one.
- No adversarial test replaces the staged file between the `before` hash check and process start; the in-process digest
  verification is the guard and is covered, the narrow interleaving is not.
