# OpenBots Editor — Security and Release Follow-Up Requirements

**Repository:** `D:\app\proj\openbots-dev`  
**Date:** 2026-10-27  
**Status:** Open / Unresolved Follow-Up Requirements  
**Mode:** Documentation only. Strictly documents unresolved security and release risks. **None of these items are marked as resolved, and R04's scope is strictly preserved without expansion.**

---

## 1. Overview

While core P0 defects (such as WP-01 compiler gate and WP-02 Windows Unicode archive extraction) have been addressed, several architectural security and release integrity requirements remain open. 

These items are documented below as mandatory follow-up criteria for release hardening.

---

## 2. Unresolved Security & Environmental Gaps

### 2.1 Windows Executable Trust and ACL Validation
- **Requirement:** When resolving binaries (such as `rg.exe` or provider CLIs) on Windows, the system must verify NTFS Access Control Lists (ACLs) to ensure the target executable and its parent directory cannot be written by standard unprivileged users if running in an elevated context.
- **Current State:** `packages/core/src/ripgrep/binary.ts` enforces `trustedExecutable()` ensuring the binary does not reside inside the workspace root (`inside(target, workspace)` rejection). However, full Win32 discretionary access control list (DACL) validation on arbitrary `PATH` entries is not implemented.
- **Follow-up Owner:** WP-17 (Security Regression Suite) & WP-02 follow-up hardening. **(Do not expand R04 scope to address this).**

### 2.2 Drive-Root Workspace Trust
- **Requirement:** Opening a drive root directly (e.g. `C:\` or `D:\`) as a project workspace poses severe path traversal and binary substitution risks. Workspace trust mechanisms must detect drive-root attachments and enforce elevated permission prompts or disable ambient binary resolution.
- **Current State:** Workspace path sanitization prevents directory traversal escapes (`..`), but opening raw root directories lacks dedicated sandbox boundaries.
- **Follow-up Owner:** WP-15 / WP-17.

### 2.3 Symlink and Reparse-Point Safety
- **Requirement:** Reparse points, volume mount points, and directory symlinks on Windows must not allow path traversal out of bounded workspaces or cache directories during search, file indexing, or archive extraction.
- **Current State:** Archive extraction (`packages/core/src/ripgrep/archive.ts`) and verified cache lookup reject symlinks during cache inspection (`s.isSymbolicLink()`). However, deep workspace traversal in indexing tools requires continuous regression testing against circular or escaping junctions.
- **Follow-up Owner:** WP-17 (Symlink attack test fixtures).

### 2.4 Offline Packaged Execution
- **Requirement:** The packaged desktop build must run entirely air-gapped without attempting background outbound connections for missing assets, updates, model catalogs, or telemetry.
- **Current State:** WP-02 bundled verified offline search assets for Windows desktop, and `WP-URL-01` baseline established cold-boot network behavior. However, comprehensive zero-network assertions across all provider features and web extensions require full validation under `WP-URL-06`.
- **Follow-up Owner:** WP-02 (Tasks R06/R12) & `WP-URL-06`.

### 2.5 Node / SEA CLI Packaging Coverage
- **Requirement:** Standalone Node/SEA CLI distribution (`openbots-node-cli-*` published in `.github/workflows/publish.yml`) currently does not package embedded ripgrep binaries, causing silent feature degradation on systems lacking `rg` on `PATH`.
- **Current State:** Governed by Decision **Q1**. Currently **NOT APPROVED**. The desktop app embeds `rg`, while the Node CLI does not.
- **Follow-up Owner:** WP-02 Task R13 (Awaits Q1 sign-off).

### 2.6 Release-Build Network Reproducibility
- **Requirement:** Clean machine production release builds must be 100% reproducible without downloading unpinned runtime assets from external networks during build scripts.
- **Current State:** Governed by Decision **Q3** and Task R10/R12. Currently `packages/cli/script/ripgrep.ts` still fetches from GitHub on a cold build cache.
- **Follow-up Owner:** WP-02 Tasks R10, R11, R12 (Awaits Q2, Q3 sign-off).

### 2.7 Untested Operating Systems and Target Architectures
- **Requirement:** Validated binary packaging and runtime execution across macOS (x64 and ARM64 Apple Silicon) and Windows ARM64.
- **Current State:** Validated only on Windows 11 x64. macOS execution cells and Windows ARM64 are completely unexecuted on current development hardware.
- **Follow-up Owner:** WP-16 (macOS validation) and WP-02 Task T7 (Hardware-blocked).

---

## 3. Strict Boundary on R04 Scope

Task **R04** is strictly scoped to introducing an injectable binding seam in `packages/core/src/ripgrep/binary.ts` (`configured({ bin, workspace, binding? })`) to allow offline unit tests to supply mock assets.

**R04 scope must not be expanded** to include ACL validation, drive-root policies, Node SEA packaging, or network cache infrastructure. Those concerns remain tracked above and assigned to their respective work packages and decision gates.
