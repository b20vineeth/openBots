# Phase B scope change — Code Mode exposure and OB-ENV credential grants

Status: **approved for Phase B**, both items implementation-deferred to Phase C.
Recorded: 2026-11-21, on `feature/OB-script-execute` before Phase C starts.

## Authority

The Phase B review directive required either (a) wiring `script_execute` into Code Mode and
implementing the OB-ENV credential policy, or (b) an explicit approved scope change for both before
Phase C. This document is that scope change. The reviewer accepted deferral by offering it as the
alternative; Phase B acceptance does not depend on either item, and Phase C must not begin language
expansion until both are resolved below.

## Scope change 1 — `script_execute` in Code Mode

**Original Phase B requirement:** the tool is available to agents and through Code Mode.

**What Phase B ships:** `script_execute` is a direct tool (`options.codemode: false`). The registry
partitions every registered tool into exactly one surface: `Tool.snapshot` builds `direct` from
`options.codemode === false` and `codeModeTools` from `options.codemode !== false`, then advertises
direct definitions plus the single `execute` tool. `Tool.Options` in `packages/schema/src/tool.ts`
only models that exclusive choice. A tool therefore cannot be both, and no per-tool flag exists to
request it.

**Why this is deferred rather than forced in Phase B:** dual exposure is a registry change, not a
script-tool change. It needs a new option on the schema type, both maps in `Tool.snapshot` to admit
the same entry, catalog deduplication so the direct name and the Code Mode path do not advertise
twice, and coverage for every tool registration. That is shared behaviour outside `script_execute`,
and changing it inside Phase B would invalidate the Code Mode catalog tests and the existing
direct/codemode partition that all built-in tools rely on.

**Risk accepted:** Code Mode sessions cannot call `script_execute`; they reach the sandbox through
`shell` today. `packages/core/src/codemode/instructions.ts` contains guidance for a catalog that
never includes the tool, so the guidance is inert and makes no false capability claim to the model.
No security boundary is crossed: the direct path is the approved, confined path, and Code Mode does
not gain an unapproved execution route by its absence.

**Closure criteria (Phase C):**

1. One registration can be advertised as both a direct tool and a Code Mode entry without changing
   its approved name.
2. Code Mode execution of `script_execute` goes through the same execute body, so approval,
   digest re-read, staging, cleanup and evidence stay single-sourced.
3. Experimental coverage proves the tool appears once in each surface, an execution from Code Mode
   requests exactly one approval bound to the source hash, and a Code Mode cancellation stops the
   process through the job, not only the tool fiber.
4. No existing direct-only or Code-Mode-only tool changes surface because of the registry option.

## Scope change 2 — OB-ENV credential grants

**Original Phase B requirement:** credentials through OB-ENV grants only.

**What Phase B ships:** the script process starts from an empty environment plus OS essentials plus
`PYTHONIOENCODING`/`PYTHONUTF8`. No OB-ENV variable is resolved, granted or injected, and no
credential reference is accepted by the input contract. The approval metadata field
`credentials: "OB-ENV grants only"` states the policy that applies: a script may use only what an
approval grants, and in Phase B nothing is granted. It is not a claim that grants exist.

**Why this is deferred:** an OB-ENV grant needs a contract that does not exist for scripts yet:
which variables a project/session may grant, how the approval lists them without printing values,
how values are injected immediately before spawn without entering the source, the argv, the
approval card, the captured output, the evidence records or logs, and how a revoked grant fails the
run closed. `SandboxRequest.environment` deliberately refuses secret-shaped names, and the shell
path drops them; a script grant has to be an explicit, approved channel rather than a relaxation of
that filter. Implementing it inside Phase B would add a credential surface that the phase did not
design or test.

**Risk accepted:** a script that needs an API key cannot run in Phase B. It receives nothing and
fails visibly; it never falls back to a host credential. There is no credential exposure regression,
and the existing environment-isolation test proves a host secret does not reach the script.

**Closure criteria (Phase C):**

1. The approval names the exact OB-ENV variables granted; values never appear in the source, the
   approval card, the result, the evidence, the job metadata or logs.
2. Resolution happens after approval and immediately before spawn, and a missing or revoked grant
   refuses the run rather than starting it without the credential.
3. Only the granted names reach the child; the rest of the environment stays empty and the
   secret-shaped-name filter remains in force for everything not explicitly granted.
4. Automated coverage uses a synthetic credential and asserts absence from every recorded surface.

## Effect on Phase B acceptance

Neither item is a Phase B defect, and neither is silently claimed. The Phase B report lists both as
approved deferrals and points here. Phase C owns them; if Phase C cannot meet the closure criteria,
it must return for a new explicit scope decision instead of narrowing them by default.
