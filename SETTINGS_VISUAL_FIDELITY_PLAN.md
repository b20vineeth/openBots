# OpenBots Editor Settings: Visual Fidelity and Responsive Design Plan

**Status:** Revised for Exact `code.html` Fidelity (Ready for Review)  
**Author:** Antigravity Pairing Assistant  
**Target Repository:** `D:\app\proj\opencode-dev`  
**Primary References:**  
- `doc/dark/code.html` (Primary Visual Specification)  
- `doc/light/code.html` (Primary Visual Specification)  
**Secondary References:**  
- `doc/dark/DESIGN.md` (Supporting Design Tokens)  
- `doc/light/DESIGN.md` (Supporting Design Tokens)  

---

## 1. Executive Summary

This plan provides a comprehensive revision to the settings overhaul strategy, elevating `doc/dark/code.html` and `doc/light/code.html` to the **primary visual and structural specifications**.

The implementation is no longer treated as a simple token or typography adjustment. It is a full **field-by-field structural alignment** that reproduces:
1. The **exact 2-column Bento Grid** with designated full-width spanning cards (`Auto-accept Permissions` caution card, `Follow-up Proactivity` card).
2. The **field-level controls** specified in the HTML (segmented buttons, full-width select triggers, custom pill switches).
3. The **3-mode timeline hero card** (**Minimal**, **Balanced**, **Detailed**) with continuous gradient progress track, node dots, and dynamic text description, combined with a collapsible `"Advanced Checkpoint & Diff Engine Parameters"` accordion that safely preserves all five underlying engine presets.
4. The **250px fixed sidebar** featuring uppercase category headers (`ENGINE`, `WORKSPACE`, `AI`, `EXTENSIONS`) and the bottom **Local Engine status card** displaying dynamic runtime telemetry and version.
5. The **telemetry summary bento strip** and **sticky actions footer** displaying the active configuration storage path (`~/.openbots/config.json`).
6. Complete responsive reflow across six targeted viewports (640px to 1920px) without horizontal overflow or clipping.

---

## 2. Planning Deliverables Index

| Document | Purpose | Key Content |
|---|---|---|
| [`SETTINGS_FIELD_LEVEL_FIDELITY_MATRIX.md`](file:///D:/app/proj/opencode-dev/SETTINGS_FIELD_LEVEL_FIDELITY_MATRIX.md) | **Field-Level Matrix** | Exhaustive field-by-field, control-by-control mapping of every card, button, dropdown, and switch in `code.html` to production handlers. |
| [`SETTINGS_COMPONENT_MAPPING.md`](file:///D:/app/proj/opencode-dev/SETTINGS_COMPONENT_MAPPING.md) | Structural Specs | Exact DOM hierarchy, Bento Grid classes, 5-to-3 timeline adaptation strategy, sidebar engine card, and cross-screen mappings. |
| [`SETTINGS_REFERENCE_GAP_ANALYSIS.md`](file:///D:/app/proj/opencode-dev/SETTINGS_REFERENCE_GAP_ANALYSIS.md) | Audit & Gaps | Detailed audit of reference `code.html` vs production files, distinguishing visual vs functional gaps. |
| [`SETTINGS_THEME_TOKEN_MAPPING.md`](file:///D:/app/proj/opencode-dev/SETTINGS_THEME_TOKEN_MAPPING.md) | Theme & Tokens | Scoped CSS variables for Dark and Light palettes, typography scales, elevation shadows, and ambient glow gradients. |
| [`SETTINGS_RESPONSIVE_DESIGN_PLAN.md`](file:///D:/app/proj/opencode-dev/SETTINGS_RESPONSIVE_DESIGN_PLAN.md) | Responsive Design | Multi-breakpoint behavior (≥1440px, 1024-1439px, 768-1023px, <768px), container queries, and overflow prevention. |
| [`SETTINGS_WORK_PACKAGE_BREAKDOWN.md`](file:///D:/app/proj/opencode-dev/SETTINGS_WORK_PACKAGE_BREAKDOWN.md) | Phased Execution | 6 discrete work packages (WP-SET-01 to WP-SET-06) with files, steps, risks, acceptance criteria, and rollback strategy. |
| [`SETTINGS_VISUAL_ACCEPTANCE_CRITERIA.md`](file:///D:/app/proj/opencode-dev/SETTINGS_VISUAL_ACCEPTANCE_CRITERIA.md) | Verification Gates | Measurable computed style values, 6-viewport matrix, automated tests, and performance benchmarks. |

---

## 3. Revised Implementation Order

```
Phase 1: WP-SET-01 (Scoped Theme & Token Foundation)
         └─> Scoped CSS custom properties in settings.css for dark/light themes without touching global palettes.

Phase 2: WP-SET-02 (Application Shell, 250px Sidebar & Bento Grid Layout)
         └─> Implements true 2-column Bento Grid, 250px sidebar with uppercase categories, and live engine status card.

Phase 3: WP-SET-03 (Preferences Field-Level Fidelity & Timeline 5-to-3 Adaptation)
         └─> Exact field-for-field card layout, 3-mode segmented timeline control with accordion, and config status footer.

Phase 4: WP-SET-04 (Propagate Shared Visual System to 11 Remaining Screens)
         └─> Propagates shared card surfaces, typography, and icon treatment across all workspace, AI, and extension tabs.

Phase 5: WP-SET-05 (6-Viewport Matrix & Responsive Container Queries)
         └─> Validates breakpoints (640px to 1920px), container queries, keyboard navigation, and WCAG AA contrast.

Phase 6: WP-SET-06 (Electron Visual Regression & Side-by-Side Verification Gate)
         └─> Captures live Electron screenshots, executes computed-style diffs, and runs full test suites.
```

---

## 4. Key Architectural Safeguards & Risk Controls

1. **Timeline Granularity (5-to-3 Adaptation)**:
   - The 3 visual modes (**Minimal**, **Balanced**, **Detailed**) cleanly map to engine presets (`quiet`, `compact`, `detailed`). The collapsible advanced accordion exposes the granular category sliders and custom combinations, protecting persistent settings and avoiding database or store schema alterations.
2. **Theme Scope Isolation**:
   - All Precision Engineering tokens are strictly scoped to `.settings`, ensuring zero bleed into editor windows or other themes (`oc-2`, `mercury`).
3. **No External CDNs**:
   - All fonts (`Inter`, `JetBrains Mono`) and icon assets are driven by local bundled files, preserving complete offline functionality and security.
4. **Desktop Native Window Integrity**:
   - Electron's native window controls, frame overlays, and process guards remain uncompromised. No duplicate fake window chrome is introduced.

---

## 5. Next Steps

In strict compliance with instructions, **no production code has been modified**.

The revised planning documents are complete. We are ready to begin implementation upon your explicit approval.
