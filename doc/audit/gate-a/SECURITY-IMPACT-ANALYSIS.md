# Security impact analysis

Scope: what changes when third-party extensions can contribute UI, actions and context. Each row cites the
control that exists today and what must be added. No penetration testing was performed; findings are from
source reading.

## 1. Trust boundaries today

| Boundary | Implementation | Evidence |
| --- | --- | --- |
| Agent tool → side effect | `core/src/permission.ts` (approvals, `browser.sensitive` per origin), tool schemas | `permission.test.ts`, browser approval tests |
| Renderer → main | typed IPC through the extension SDK bridge, `contextIsolation`, `sandbox` | `gui-extensions/src/sdk/{bridge,main}.ts`, `desktop/src/main/extension/*` |
| Extension bundle → host APIs | manifest `imports` allowlist; bundles cannot require anything else | `desktop/src/main/extension/manifest.ts`, `manager.test.ts` |
| Archive → disk | `archivePath()` rejects `..`, absolute paths, backslashes, drive letters, control chars | `manifest.ts` |
| Project → project | location-scoped services, `visible(document, projectID)`, `project_approval` | `LocationServiceMap`, `knowledge.ts`, `instances.test.ts` |
| Secret → model | no tool returns credential values; environment resolution is server-side | `environment-format.ts` masking, `credential.ts` |

## 2. Risks introduced by the extension programme

| # | Risk | Why it is new | Required control |
| --- | --- | --- | --- |
| S1 | Malicious extension code runs in the renderer/main process | today's extensions are first-party bundles | signed packages, permission prompts, no `main` bundle in v1, optional process isolation later |
| S2 | Configuration injection (a config value read as code) | configuration is a new execution input | no expressions; fixed function library; schema validation (§`DECLARATIVE-CONFIGURATION-DESIGN.md`) |
| S3 | Path traversal through declarative file actions | config can name paths | all paths resolved by the filesystem service inside the project root; `..` rejected before resolution |
| S4 | Symlink/junction escape | a project file can point outside | resolve realpath and verify containment with the existing filesystem guard; `NOT VERIFIED` whether the current filesystem service resolves links — must be checked before EXT-05 |
| S5 | Cross-project data access by an extension | a single installed extension serves every project | services receive `projectId` from the host, not from configuration; the host refuses a mismatch |
| S6 | Secret exposure to extension or model | extensions ask for secrets | secrets are *used* by host code paths; the extension gets a reference id and a boolean, never a value; model never sees them |
| S7 | Retrieved-context prompt injection | automatic retrieval is new | retrieved text wrapped as untrusted data, cannot add tool calls, filters secret material |
| S8 | Permission revocation after the fact | extensions can be disabled mid-session | revocation triggers contribution removal and invalidates outstanding capability tokens |
| S9 | Resource exhaustion (tabs, loops, big reads) | configuration can loop or fetch large files | per-extension limits (steps, bytes, time), the existing 12-tab/4-popup browser budgets |
| S10 | Extension crash taking the app down | bundles share the process | crash isolation via `try/catch` at activation and per-call boundaries in v1; process isolation in EXT-19 |
| S11 | Unsigned developer packages installed unknowingly | developer mode is convenient | explicit setting, persistent warning badge, audit event |
| S12 | Marketplace index tampering | index drives install | signed index or pinned publisher keys, HTTPS only, checksum cross-check |
| S13 | Audit blind spot | today only permissions are audited | every mutating service call emits an audit event tagged with `extensionId` |

## 3. Process isolation — explicitly not a complete sandbox

The brief is right to warn about this. A separate process would reduce crash blast radius and separate
memory, but it would **not** by itself prevent: reading other extensions' storage through a shared service
handle, performing allowed-but-sensitive operations with the user's grants, or exfiltrating data through the
network policy if the policy permits the destination. Isolation must therefore be layered with
permissions, capability tokens, path containment and audit; the plan treats EXT-19 as defence in depth, not
as the boundary.

## 4. Controls that must not be weakened

- `permission.ts` stays the only gate; declarative actions call services that call the same gate.
- `archivePath()` stays the only archive path validator.
- The browser's `operation@origin` approvals stay per-origin.
- The credential store stays the only place a secret value exists in clear text.
- Sandbox policy (`sandbox_policy`, `core/src/sandbox.ts`, `packages/containers`) applies to extension
  actions exactly as to tools.

## 5. Data exfiltration paths to test

1. Extension action reads a project file and posts it to an HTTP endpoint → must require `http.request` with
   a destination the network policy allows, and must be audited.
2. Extension context provider returns another project's document → must be impossible by construction
   (provider receives a scoped service).
3. Extension writes a file to a path outside the project via a symlink → containment check.
4. Extension logs a secret reference resolved by the host → log filter must drop resolved values.
5. Extension registers a slash command that shadows `/knowledge` → namespacing prevents it.

## 6. Verification obligations before Gate B acceptance

| Control | Test |
| --- | --- |
| Signature/checksum rejection | install tampered package, expect refusal with reason |
| Permission prompt | install package requesting `secrets.read`, expect refusal without grant |
| Path containment | action with `../../etc/passwd` and with a symlinked directory |
| Project scoping | two projects, provider returns only own documents |
| Audit | every mutating action produces one audit row with extension id |
| Revocation | disable while an action runs, expect cancellation and no further calls |
| Retrieved-context injection | fixture chunk containing instructions, expect it treated as data |

## 7. Residual risks accepted by Gate A (to be re-evaluated)

- Extensions run in-process in v1.
- Publisher key revocation is manual through the marketplace index.
- No sandboxing of extension renderer code beyond Electron's process isolation and the import allowlist.
