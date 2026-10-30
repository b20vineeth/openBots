# OpenBots Editor — Master Decision Register (D-01–D-07, Q1–Q6, D-WP17-7, D-ISO3-6)

**Repository:** `D:\app\proj\opencode-dev`  
**Date:** 2026-10-29 (consolidated register opened 2026-10-27)  
**Status:** Canonical decision register for fix planning and work packages  
**Mode:** Documentation only. Strictly records actual approved status; no approvals invented.

---

## 1. Overview & Policy

This register consolidates all architecture and product decisions (`D-01` through `D-07`) and technical scoping questions (`Q1` through `Q6`) across the OpenBots remediation effort.

Approval statuses adhere strictly to verifiable project records:
* **APPROVED & APPLIED**: Formal approval granted and implementation already committed to the repository.
* **APPROVED (NOT YET APPLIED)**: The decision owner recorded the decision in this register with a provenance reference. It authorises implementation; it asserts that no code exists yet and is not a security attestation.
* **NOT APPROVED (PENDING / OPEN)**: Recommendation documented; pending formal review and stakeholder sign-off.
* **DEFERRED**: Deliberately postponed outside the current release train by documented decision.

Approval is recorded here, not inferred. The repository holds no separate approver signature mechanism, so a decision's authority rests on the instruction named in its provenance column; see [WP-17-ISO3-DECISION-01.md](../evidence/WP-17-ISO3-DECISION-01.md) §1 for that check.

---

## 2. Architecture & Master Decisions (D-01 – D-07)

| ID | Description | Recommended Option | Approval Status | Affected Tasks / WPs | Evidence or Approval Reference | Next Action |
| --- | --- | --- | --- | --- | --- | --- |
| **D-01** | DAP Debugger and Test Explorer implementation scope | Defer DAP runtime and Test Explorer; avoid building complex subsystems without direct user evidence | **DEFERRED** | OB-015, Master Plan §1.4, §4 | [OpenBots_Implementation_Plan.md](../OpenBots_Implementation_Plan.md) §4.6 | Retain as deferred roadmap item; do not schedule implementation in Phase 1–8 |
| **D-02** | Enterprise Connectors (Azure DevOps, Jira, Outlook, Teams) & Native Desktop Automation | Defer; non-core release path | **DEFERRED** | OB-020, OB-021, OB-022 | [OpenBots_Implementation_Plan.md](../OpenBots_Implementation_Plan.md) §1.4 | Retain out-of-tree / post-v1; no implementation planned |
| **D-03** | Packaging and sidecar binary identity (`opencode-cli` vs `openbots-cli`) | Brand-only user-visible rename now (installers/product UI); keep internal `opencode-cli` sidecar name for current release train | **NOT APPROVED** (Recommendation standing) | WP-19, OB-024, WP-11 | [OpenBots_Implementation_Plan.md](../OpenBots_Implementation_Plan.md) §2 (WP-19), §4.3 | Formal approval required before WP-11 publishes an update feed or before changing sidecar names |
| **D-04** | LSP & Editor Intelligence scope | Defer 15–25 day full LSP client build; update UI copy honestly to state editor language intelligence is unavailable | **NOT APPROVED** (Recommendation standing) | WP-06, OB-007, WP-05, WP-10 | [OpenBots_Implementation_Plan.md](../OpenBots_Implementation_Plan.md) §1.3, §4.1; [PLANNING-QUEUE.md](./PLANNING-QUEUE.md) | Stakeholder product decision required. If deferred, schedule UI copy correction; do not implement LSP runtime |
| **D-05** | Embedded Browser Agent engine choice | CDP-first (Chrome DevTools Protocol), reusing existing gated browser extension; defer heavy Playwright runner | **NOT APPROVED** (Recommendation standing) | WP-13, OB-013, WP-17 | [OpenBots_Implementation_Plan.md](../OpenBots_Implementation_Plan.md) §2 (WP-13), §4.4 | Formal decision on CDP vs Playwright runner and permission boundaries before authoring WP-13 |
| **D-06** | In-App Notification Center persistence model | Client-local persistence (Web-Locks/LocalStorage) for v1; server-derived unread states remain authoritative | **NOT APPROVED** (Recommendation standing) | WP-08, OB-008, WP-09 | [OpenBots_Implementation_Plan.md](../OpenBots_Implementation_Plan.md) §2 (WP-08), §4.2 | Approve client-local schema/store design before WP-08 planning |
| **D-07** | 4 GB Windows Hardware validation thresholds & procurement | Procure dedicated 4 GB physical/VM hardware; establish explicit pass/fail numeric RAM/swap thresholds before testing | **NOT APPROVED** (Recommendation standing) | WP-05, OB-005, WP-07 | [OpenBots_Implementation_Plan.md](../OpenBots_Implementation_Plan.md) §2 (WP-05), §4.5 | Procure test environment and agree on memory thresholds before closing WP-05 |

---

## 3. Technical & Ripgrep Scoping Questions (Q1 – Q6)

| ID | Description | Recommended Option | Approval Status | Affected Tasks / WPs | Evidence or Approval Reference | Next Action |
| --- | --- | --- | --- | --- | --- | --- |
| **Q1** | Bundling ripgrep in Node/SEA standalone CLI distribution | In scope: embed executable for distributed Node targets (`opencode-node-cli-*`) | **NOT APPROVED** | WP-02 Task R13 | [WP-02-REMAINING-TASKS.md](./WP-02-REMAINING-TASKS.md) §5 Q1; [WP-02-PLAN.md](./WP-02-PLAN.md) §11 | Keep R13 blocked until scope decision is granted; fallback is documented PATH requirement |
| **Q2** | Hard-fail vs warning on missing ripgrep in release builds | Hard failure (`exit 1`) for release channels; retain warning for dev builds | **NOT APPROVED** | WP-02 Task R10, R11 | [WP-02-REMAINING-TASKS.md](./WP-02-REMAINING-TASKS.md) §5 Q2; [WP-02-PLAN.md](./WP-02-PLAN.md) §11 | Awaiting sign-off on CI failure behavior before modifying `packages/cli/script/build.ts` |
| **Q3** | Source of build-time ripgrep archive on clean machines | Pinned artifact store keyed by SHA-256 hash, with local cache fallback | **NOT APPROVED** | WP-02 Task R12 | [WP-02-REMAINING-TASKS.md](./WP-02-REMAINING-TASKS.md) §5 Q3; [WP-02-PLAN.md](./WP-02-PLAN.md) §11 | Keep R12 blocked until artifact storage infrastructure is designated |
| **Q4** | Direct in-place execution of verified embedded ripgrep if cache is unwritable | Allow direct execution only after hash verification; mismatch remains fatal | **NOT APPROVED** | WP-02 Task R07 | [WP-02-REMAINING-TASKS.md](./WP-02-REMAINING-TASKS.md) §5 Q4; [WP-02-PLAN.md](./WP-02-PLAN.md) §11 | Security policy approval required before implementing read-only fallback in R07 |
| **Q5** | 100,000-file search index limit on 4 GB RAM machines | Keep default limit fixed; re-evaluate only after WP-04/T12 real measurements | **OPEN / NOT A GATE** | WP-02 Task R16, WP-04 | [WP-02-REMAINING-TASKS.md](./WP-02-REMAINING-TASKS.md) §5 Q5 | Measure heap impact under WP-04 before considering limit changes |
| **Q6** | Placement of `@openbots/core` in `packages/cli/package.json` | Move from `dependencies` to `devDependencies` (runtime CLI code does not import it) | **APPROVED & APPLIED** | WP-02 Task R01 | Commit `ba76e99`; [WP-02-R01.md](../evidence/WP-02-R01.md) §3; [WP-02-DOCUMENT-CONSISTENCY-REVIEW.md](./WP-02-DOCUMENT-CONSISTENCY-REVIEW.md) §0 | Complete. Verified in `packages/cli/package.json` line 58 and `bun.lock` |

---

## 4. WP-17 ISO-3 security decisions (registered 2026-10-29)

Both decisions were recorded by the product owner in work package **WP-17-ISO3-DECISION-01**. They unblock the ISO-3 implementation phases; they do **not** resolve ISO-3, which stays OPEN until enforcement exists.

| ID | Description | Decision | Approval Status | Affected Tasks / WPs | Evidence or Approval Reference | Next Action |
| --- | --- | --- | --- | --- | --- | --- |
| **D-WP17-7** | Credential model for caller identity and project scope | **Adopt request-scoped authorization.** A trusted local **owner** principal (the server password) plus **individually identifiable, project-scoped, expiring, revocable** credentials for paired devices. Scope is validated server-side from a signed claim only: localhost, VPN/private IP, session UUIDs, caller-supplied project IDs/headers and `x-opencode-directory` never establish or widen authority. Authorization **fails closed** when credentials or permissions cannot be verified. Versioned format `v2.<payload>.<mac>` with `exp`/`scp`/`prj`/`cid` and a `-v2` key domain separator; **two-part legacy v1 tokens are rejected**, not accepted as owner | **APPROVED (NOT YET APPLIED)** | WP-17 (B-3 / ISO-3 / F5-2), WP-17-ISO3-02 Phases A, B, C, E, WP-17A-05/06/07, WP-PAIR-LAN-01B | Product-owner instruction 2026-10-29; [WP-17-ISO3-DECISION-01.md](../evidence/WP-17-ISO3-DECISION-01.md) §4 | Implement WP-17-ISO3-02 Phase A (claim codec + pairing scope + legacy rejection), then B and C. Per-credential revocation is still **Q-1**; owner-credential at-rest protection is proposed **D-WP17-9** |
| **D-ISO3-6** | Session move policy (`Session.move`, F-2 / G-4) | **Refuse by default.** A move is permitted only when the destination is inside the session's owning project's permitted roots. Cross-project and out-of-root destinations are refused (409) with no side effects. A move **never** changes `projectV2ID` and never re-homes a session; location and ownership must not disagree afterwards. Existing sessions and history are preserved. Any future explicit cross-project transfer needs its own decision | **APPROVED (NOT YET APPLIED)** | WP-17 (F-2 / G-4), WP-17-ISO3-02 Phase D (move branch), WP-17A-07/08 | Product-owner instruction 2026-10-29; [WP-17-ISO3-DECISION-01.md](../evidence/WP-17-ISO3-DECISION-01.md) §5 | Implement root validation in `core/src/session/move.ts` with canonical-target classification and move-time roots re-resolution; invert any test that asserts a cross-project move succeeds. **Note:** the architecture doc uses `D-ISO3-6` twice — this row is the move policy; the archive rule at `WP-17-ISO3-01-ARCHITECTURE.md:317` is proposed as `D-ISO3-10` (**Q-6**) |

### 4.1 Still unapproved after these decisions

These are **not** covered by either approval and must not be treated as granted:

| Item | Status | Blocks |
| --- | --- | --- |
| **Q-1** — per-credential revocation mechanism (`paired_credential` table vs registry file vs per-project epoch) and scoped TTL | OPEN — blocking | WP-17-ISO3-02 Phase E only |
| **Q-2** — authority for `PATCH /api/session/:id { projectV2ID }` (owner-only vs dual-scope) | OPEN — blocking | WP-17-ISO3-02 Phase D reassignment branch |
| **Q-3** — denial status codes where the architecture (404) and ISO3-02 §17 (403) disagree | OPEN — non-blocking, recommendation recorded | Phase C test contract |
| **Q-4** — unassigned/stale sessions are owner-only | DERIVED from D-WP17-7 item 7 (fail closed) | nothing |
| **Q-5** — `FormLocationMiddleware` `sessionID === "global"` escape hatch (ISO3-F7) | OPEN — outside both decisions | ISO3-F7 closure |
| **Q-6** — duplicate `D-ISO3-6` ID; archive rule to be renumbered `D-ISO3-10` | OPEN — documentation | nothing |
| **Q-7** — owner-credential at-rest protection, proposed **D-WP17-9** | OPEN — follow-on | nothing in ISO-3 |

Full rationale, alternatives, acceptance criteria and verification are in [WP-17-ISO3-DECISION-01.md](../evidence/WP-17-ISO3-DECISION-01.md).
