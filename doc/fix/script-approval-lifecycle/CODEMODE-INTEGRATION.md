# Code Mode integration — WP-R03

Branch `fix/OB-script-approval-lifecycle`, base `origin/main@397d35da`. Host Windows 10.0.26300 x64.

## 1. Existing architecture

`packages/core/src/codemode/{catalog,tool,instructions}.ts` builds a catalog from the same tool registry that serves the
direct surface. Phase B removed the old exclusivity rule that hid a tool with `codemode !== false` from the direct
surface, so `script_execute` is discoverable from both paths without a second registration.

`packages/core/src/codemode/instructions.ts` only advertises `script_execute` when the catalog actually contains it, and
tells the model it is the sandboxed, approved path for work that needs real runtime access. There is no separate
execution service for Code Mode: a Code Mode call goes through the same registry, the same `Permission.assert`, the same
approval and the same sandbox.

## 2. Verification

| Requirement | State | Evidence |
| --- | --- | --- |
| Discover the registered tool | **PASS** — registration test resolves `script_execute` from the production registry and the catalog lists it | `.r03-registration.log` |
| Validate execution requests | **PASS** — same input schema; unsupported language rejected before approval | suite case |
| Enforce project permissions | **PASS** — same permission assertion path | suite |
| Enforce approval requirements | **PASS** — Code Mode call requests approval exactly as a direct call | suite `executes through Code Mode with the same approval and evidence` |
| Enforce sandbox restrictions | **PASS** — same launcher and policy | same case |
| Propagate cancellation | **PASS** (shared job cancellation; not re-executed through Code Mode in WP-R03) | suite cancellation case |
| Capture output | **PASS** — same output capture and bounds | suite |
| Persist verification evidence | **PASS** — same evidence record; metadata `kind: "script_execute"` | suite asserts assertions[0].metadata.kind |
| Accurate task status | **PASS** — same tool part status | suite |
| No duplicate registration or execution path | **PASS** — a single `name = "script_execute"` registration in `tool/plugin/script.ts`; Code Mode consumes the catalog | source inspection + registration test |

Executed: `packages/core`: `bun test test/codemode.test.ts` → 2/2 pass (1.1 s, `.r03-codemode.log`), plus the live case
`executes through Code Mode with the same approval and evidence` → **PASS in 148 344 ms** standalone (`.r03-critical.log`) and **PASS in 21 928 ms** in the full-file run (`.r03-full-r02.log`, 26/26). That
case is the important one: it asserts the Code Mode path produces the same approval record and the same evidence
metadata (`kind: "script_execute"`) as a direct call, so Code Mode is not a weaker path.

## 3. Gaps

- The Code Mode case is a live sandboxed execution and therefore costs ~148 s on this branch; it is covered in the
  targeted run, and it fits its own budget only because that budget is larger than the mutation case's.
- No Code Mode UI evidence was captured in WP-R03; see `PRODUCTION-UI-EVIDENCE.md` for what the UI gate still needs.
