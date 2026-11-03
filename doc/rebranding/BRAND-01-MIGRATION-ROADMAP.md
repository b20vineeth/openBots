# BRAND-01: Phased Migration Roadmap

**Repository:** `D:\app\proj\openbots-dev`  
**Date:** 2026-10-26  

---

## Roadmap Overview

```mermaid
flowchart TD
    B1[BRAND-01: Full Repository Audit - COMPLETE] --> B2[BRAND-02: Package Namespace Migration]
    B2 --> B3[BRAND-03: Source Imports & Build Config]
    B3 --> B4[BRAND-04: Electron & Visible Branding]
    B4 --> B5[BRAND-05: CLI, SDK & Integration Identities]
    B5 --> B6[BRAND-06: Config & User-Data Compatibility]
    B6 --> B7[BRAND-07: Documentation, Tests & Tooling]
    B7 --> B8[BRAND-08: Final Regression & Verification Audit]
```

---

## 1. Work Package Breakdown

### BRAND-01: Full Repository Audit & Inventory (Current Step)
- **Status:** **COMPLETE** (Read-Only Mode, Production Changes: Not Authorized).
- **Scope:** Complete reference scan, dependency mapping, risk categorization, and audit reporting.

### BRAND-02: Package Namespace Migration
- **Prerequisite:** Approval of BRAND-01.
- **Scope:** Rename remaining 39 `@openbots/*` manifests in `package.json` to `@openbots/*` in topological dependency order (Phases 1 through 6).
- **Risk:** High (Package resolution failures if not executed in topological order).
- **Rollback:** `git checkout -- "**/package.json" bun.lock`

### BRAND-03: Source Imports and Build Configuration
- **Prerequisite:** BRAND-02 completion.
- **Scope:** Update all TypeScript/JavaScript import specifiers from `@openbots/*` to `@openbots/*`. Update `tsconfig.json` path mappings, Vite `@source` configurations, and build scripts.
- **Verification:** Run `bun typecheck` across all workspace packages; re-run `bun run generate` in `packages/client`.
- **Risk:** High (Broken type imports or missing symbols).
- **Rollback:** `git checkout -- "packages/*/src"`

### BRAND-04: Electron and Visible Application Branding
- **Prerequisite:** BRAND-03 completion.
- **Scope:** Update app identity in `packages/desktop/src/main/constants.ts` and `electron-builder.config.ts`. Replace remaining UI logos, about screens, splash screens, and window metadata.
- **Verification:** Native Electron window launch, test titlebars, verify AppUserModelID.
- **Risk:** Medium.

### BRAND-05: CLI, SDK and Integration Identities
- **Prerequisite:** BRAND-03 completion.
- **Scope:** Update CLI binary exports (`packages/cli/package.json`), command line naming, SDK public entrypoints, and protocol naming. Preserve backward-compatible alias flags and commands.
- **Verification:** CLI unit tests and command execution.
- **Risk:** High.

### BRAND-06: Configuration & User-Data Compatibility Layer
- **Prerequisite:** BRAND-04 and BRAND-05.
- **Scope:** Implement dual environment variable resolution (`OPENBOTS_* ?? openbots_*`), automated directory migration in `packages/util/src/global.ts`, and project `.openbots/` / `.openbots/` fallback resolution.
- **Verification:** Verify old data persistence, session recovery, and rollback safety.
- **Risk:** Critical (Risk of user data loss if tested carelessly).

### BRAND-07: Documentation, Tests & Tooling
- **Prerequisite:** BRAND-06.
- **Scope:** Update documentation (`packages/web`, `services/www`), test fixtures, benchmark scripts, and CI workflow configurations (`.github/workflows`).
- **Risk:** Low.

### BRAND-08: Final Regression & Reference Audit
- **Prerequisite:** All prior work packages.
- **Scope:** Perform exhaustive automated regression test run, verify zero remaining active `@openbots/*` imports, verify license notices intact.
- **Deliverable:** Final Migration Certificate.
