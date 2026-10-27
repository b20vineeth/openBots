# PF-07 — Test and Rollback Verification Plan

**Repository:** `D:\app\proj\opencode-dev`  
**Date:** 2026-10-26  
**Status:** Approved Quality Assurance & Verification Specification  

---

## 1. Automated Acceptance Tests

### A. Playwright Regression Specs (`packages/app/e2e/regression/`)

1. **`project-first-no-tab-strip.spec.ts`**:
   - Verify complete absence of `.titlebar-tab-strip`, `[data-slot="tab-strip"]`, and `recently-closed-tabs-menu` in titlebar.
   - Assert computed top offset of main workspace content is exactly `0px` relative to the minimal titlebar container.
   - Assert absence of duplicate project titlebar headers, breadcrumb bars, or project dropdown selectors.

2. **`project-first-sidebar-navigation.spec.ts`**:
   - Verify sidebar rendered at 260px width.
   - Verify projects listed under Pinned and Recent sections.
   - Verify clicking Project row opens `/project/:projectID` Project Overview.
   - Verify expanding Project reveals nested chat list indented by 16px.
   - Verify clicking a chat row opens `/project/:projectID/chat/:chatID`.
   - Verify active chat receives `#EFEDFF` background tint and 3px `#6558DC` indicator.
   - Verify `+ New Chat` creates a new draft without adding any top tab.

3. **`project-first-persistence.spec.ts`**:
   - Expand project, select chat, type a prompt draft in the composer.
   - Reload page / restart application.
   - Verify selected project, expanded state, active chat, and draft prompt reload identically from storage.

---

## 2. Real Electron Verification Matrix

Visual inspection and screenshot validation in real Electron renderer at 4 distinct responsive resolutions:

| Viewport Resolution | Layout State | Verification Criteria |
| :--- | :--- | :--- |
| **1920×1080** | Expanded 260px Sidebar | No tab strip, full vertical chat timeline, composer docked cleanly, 3-column overview grid |
| **1440×900** | Expanded 260px Sidebar | Consistent padding, zero dead horizontal space, clean typography |
| **1280×800** | Expanded 260px Sidebar | No overflow in sidebar, chat timeline fluid, composer controls fully accessible |
| **1024×768** | Collapsed 56px Rail | Sidebar collapses to icon rail, click-to-expand functional, chat timeline unobstructed |

Screenshots will be archived in `doc/design-system/project-first-verification/`.

---

## 3. Rollback & Safety Safeguards

1. **Feature Flag `projectFirst.enabled`:**
   - Default: `true` in development, gated in production releases until acceptance pass completes.
   - When set to `false`, the shell renders legacy titlebar and layout without database loss.
2. **Reversible Storage Schemas:**
   - Legacy session and tab storage keys are not deleted immediately; they remain backward-compatible during the rollout window.
