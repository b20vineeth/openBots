# WP-R00C — Residual Application Failure Register

Status: **OPEN — investigation package not started.** This register preserves the failures WP-R00A could not
close. It is evidence and scope, not a resolution.

- Baseline: `fix/OB-wp-r00a-app-e2e-closure` @ `b87cabb6`, application built from `origin/main` `8e73db49`
- Host: Windows 11 x64, Bun 1.4.4, Node v24.14.1, Playwright 1.60.0
- Raw logs: `.audit/wp-r00a/e2e-full-3.log`, `.audit/wp-r00a/comp-app-2.log`, `.audit/wp-r00a/comp-sui-2.log` (gitignored)

## 1. Measured totals

| Suite | Result | Duration | Unmocked requests |
| --- | --- | --- | --- |
| Application E2E (`test:e2e:built`) | **314 passed / 235 failed** of 549 | 29.2 min | **0** |
| Application components (`test:components`) | **148 passed / 24 failed** of 172 | 7.6 min | — |
| Session UI components (`test:components`) | **153 passed / 1 failed** of 154 | 4.0 min | — |
| **Total outstanding** | **260** | — | — |

WP-R00A removed the infrastructure causes: the missing `GET /api/experimental/migration/namespace` mock
(D-WP-R00-18), the Storybook cold-start navigation timeout (D-WP-R00-19) and the preview-worker contention that
produced blank `#storybook-root` failures (D-WP-R00-21). The 260 below are what remained once the suites could
actually run to completion.

## 2. Application E2E — 235 failures in 51 spec files

Grouped by affected feature, with the exact per-spec failure counts.

### 2.1 Timeline and transcript rendering — 39

| Spec | Failures |
| --- | --- |
| `e2e/regression/timeline-stream.spec.ts` | 20 |
| `e2e/regression/timeline-geometry.spec.ts` | 7 |
| `e2e/regression/session-timeline-locale-projection.spec.ts` | 2 |
| `e2e/regression/session-timeline-reducer-projection.spec.ts` | 1 |
| `e2e/regression/session-timeline-tool-projection.spec.ts` | 1 |
| `e2e/regression/session-timeline-accessibility.spec.ts` | 1 |
| `e2e/regression/timeline-history.spec.ts` | 2 |
| `e2e/regression/timeline-cache.spec.ts` | 1 |
| `e2e/regression/chat-card-spacing.spec.ts` | 2 |
| `e2e/regression/session-notice-truncation.spec.ts` | 2 |

### 2.2 Session lifecycle, home and queue — 47

| Spec | Failures |
| --- | --- |
| `e2e/regression/new-session.spec.ts` | 13 |
| `e2e/regression/session-header.spec.ts` | 11 |
| `e2e/regression/home.spec.ts` | 10 |
| `e2e/regression/session-queue.spec.ts` | 10 |
| `e2e/regression/session-summary.spec.ts` | 1 |
| `e2e/regression/session-location-sync.spec.ts` | 1 |
| `e2e/regression/inspect-active-state.spec.ts` | 1 |

### 2.3 Settings and configuration — 36

| Spec | Failures |
| --- | --- |
| `e2e/regression/settings.spec.ts` | 12 |
| `e2e/regression/settings-search.spec.ts` | 9 |
| `e2e/regression/settings-wsl.spec.ts` | 9 |
| `e2e/regression/settings-screenshot.spec.ts` | 1 |
| `e2e/regression/skill-create-dialog.spec.ts` | 2 |
| `e2e/regression/display-preferences.spec.ts` | 1 |
| `e2e/regression/cli-provider-dialog.spec.ts` | 1 |
| `e2e/regression/mcp-server-dialog.spec.ts` | 1 |

### 2.4 Navigation, sidebar and panels — 32

| Spec | Failures |
| --- | --- |
| `e2e/regression/project-sidebar.spec.ts` | 7 |
| `e2e/regression/sidebar-navigation.spec.ts` | 7 |
| `e2e/regression/tabs.spec.ts` | 5 |
| `e2e/regression/side-panels.spec.ts` | 4 |
| `e2e/regression/command-palette.spec.ts` | 3 |
| `e2e/regression/verify-no-redundant-nav.spec.ts` | 1 |
| `e2e/regression/verify-remove-search.spec.ts` | 1 |
| `e2e/regression/verify-sidebar-active-nav.spec.ts` | 1 |
| `e2e/regression/verify-sidebar-and-icons.spec.ts` | 1 |
| `e2e/regression/verify-timeline-presets.spec.ts` | 1 |
| `e2e/regression/btw-sidebar.spec.ts` | 1 |

### 2.5 Mobile and responsive layout — 32

| Spec | Failures |
| --- | --- |
| `e2e/regression/mobile-timeline-scroll.spec.ts` | 11 |
| `e2e/regression/shell-panel-spacing.spec.ts` | 8 |
| `e2e/regression/mobile-model-pickers.spec.ts` | 6 |
| `e2e/regression/mobile-session.spec.ts` | 4 |
| `e2e/regression/mobile-session-options.spec.ts` | 2 |
| `e2e/regression/mobile-extensions.spec.ts` | 1 |

### 2.6 Agents, review, multi-server and notices — 26

| Spec | Failures |
| --- | --- |
| `e2e/regression/whats-new.spec.ts` | 9 |
| `e2e/regression/subagent-child-navigation.spec.ts` | 6 |
| `e2e/regression/review.spec.ts` | 6 |
| `e2e/regression/multi-server.spec.ts` | 5 |

### 2.7 Visual snapshots — 18

| Spec | Failures |
| --- | --- |
| `e2e/visual/settings-visual.spec.ts` | 18 |

These fail inside `expect(page).toHaveScreenshot(expected)` and write `test-failed-1.png` diff artifacts. They are
a distinct class: the assertion compares pixels, so a redesign, a font fallback or a device-scale change all
produce the same failure. Nothing in this package establishes which of those applies.

### 2.8 Remaining single specs — 5

| Spec | Failures |
| --- | --- |
| `e2e/regression/terminal-input.spec.ts` | 2 |
| `e2e/regression/composer.spec.ts` | 1 |
| `e2e/regression/capture-icons.spec.ts` | 1 |
| `e2e/user-story/model-selection-flow.spec.ts` | 1 |

## 3. Application components — 24 failures in 9 spec files

| Spec | Failures | Affected surface |
| --- | --- | --- |
| `component-tests/timeline-detail.spec.ts` | 10 | Timeline detail switches, presets, narrow/wide and LTR/RTL layout |
| `component-tests/inline-permission-card.spec.ts` | 4 | Permission decision card |
| `component-tests/composer.spec.ts` | 3 | Composer input |
| `component-tests/chat-surface.spec.ts` | 2 | Chat surface layout |
| `component-tests/button-foundation.spec.ts` | 1 | Button foundation |
| `component-tests/chat-layout.spec.ts` | 1 | Chat layout |
| `component-tests/chatgpt-connected-dialog.spec.ts` | 1 | Provider connection dialog |
| `component-tests/dialog-foundation.spec.ts` | 1 | Dialog foundation |
| `component-tests/websearch.spec.ts` | 1 | Web search option sizing |

## 4. Session UI components — 1 failure

| Spec | Failure |
| --- | --- |
| `component-tests/markdown.spec.ts:282` | "keeps inline code backgrounds 18px tall" |

## 5. Classification status — deliberately unclassified

**No failure in this register is classified as stale, environmental or expected.** WP-R00A recorded a hypothesis
(spec drift against the redesigned interface), but the current product behaviour has not been verified against
approved requirements, so the hypothesis stays a hypothesis.

What is established:

- every failure is reproducible on the WP-R00A baseline with 0 unmocked API requests;
- the component failures are not preview-server contention: WP-R00A capped preview pages per server and the
  blank-root class disappeared (`Received: hidden` 46 → 0 and 42 → 0);
- the 29 production Electron suites pass on the same application build, so the failures are confined to the
  browser-hosted application suites and the Storybook component suites;
- none of the failing specs loads `packages/desktop/e2e/support/backend.ts` or the CLI smoke.

What is **not** established: whether each expectation describes a required behaviour that regressed, a behaviour
that was intentionally redesigned, or an assertion that was always wrong.

## 6. WP-R00C scope and entry conditions

Entry conditions:

1. Read this register and pick one feature group at a time; do not batch-fix across groups.
2. For each failing spec, record the current product behaviour first (screenshot, DOM state or API response),
   then compare it with the approved requirement.
3. Classify only after that comparison, as one of: **product regression** (fix the product), **intentional
   redesign** (update the expectation, citing the requirement), or **test defect** (fix the test).
4. Do not rewrite a test to match current behaviour without a requirement that authorises that behaviour.
5. Re-run only the affected spec while iterating, then the full group, then the whole suite once.

Suggested order, by evidence density and blast radius: timeline rendering (2.1) → session lifecycle (2.2) →
navigation (2.4) → settings (2.3) → mobile (2.5) → agents/review (2.6) → visual snapshots (2.7) → components
(§3, §4).

WP-R00C readiness: **READY TO START.** The suites are runnable, the baseline is deterministic, the host
contention causes are fixed, and the failure set is enumerated per spec. It is not ready to be declared
resolved, and nothing here should be merged as "known failures" without the classification above.
