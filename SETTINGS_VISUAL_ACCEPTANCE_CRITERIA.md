# OpenBots Editor Settings: Revised Visual Acceptance Criteria & Testing Plan

This document establishes the measurable visual, structural, field-by-field, and behavioral criteria required to sign off on the OpenBots Editor Settings overhaul.

---

## 1. Acceptance Gates

| Gate ID | Description | Verification Method | Pass Condition |
|---|---|---|---|
| **GATE-01** | **Field-Level Parity with `code.html`** | Visual screenshot & DOM inspection | All Bento cards, timeline hero card, telemetry strip, and sticky footer present and arranged exactly per `code.html`. |
| **GATE-02** | **Color & Contrast Token Parity** | Playwright computed style inspection | Dark: background `#10131c`, card `#181b24`, text `#e0e2ef`, accent `#adc6ff`. Light: background `#faf8ff`, card `#ffffff`, text `#131b2e`. |
| **GATE-03** | **Bento Grid Geometry** | Visual screenshot & bounding box | 2 distinct equal columns at 1440px. 12px gap. Spanning cards span exactly 2 columns. |
| **GATE-04** | **Timeline 5-to-3 Adaptation** | Interactive Playwright test | 3 segmented modes (Minimal, Balanced, Detailed) highlight correctly with gradient track; accordion reveals advanced parameters; all 5 engine presets accessible without data loss. |
| **GATE-05** | **Sidebar Engine Status & 250px Width** | DOM assertion | Sidebar measures exactly 250px. Engine card present with dynamic version (`v${version}-desktop`) and pulsing status dot. |
| **GATE-06** | **Typography & Icons** | Font & SVG inspection | Badges use `JetBrains Mono` 10px uppercase. Titles use `Inter` 24px/15px/13px. Clean SVG icons rendered without missing assets. |
| **GATE-07** | **Responsive Adaptability (6 Viewports)** | Multi-viewport screenshot matrix | Verified at 640×800, 768×900, 1024×768, 1280×800, 1440×900, 1920×1080. Zero horizontal scrollbar overflow. |
| **GATE-08** | **Theme Switching** | Live theme toggle assertion | Instant theme switch between Dark and Light without application reload or unstyled flash. |
| **GATE-09** | **Functional & Security Integrity** | Existing test suite | All existing unit and E2E tests pass (`bun test`, `bun run check`). Zero security policy bypasses. Auto-save preserved. Safe reset scope verified. |

---

## 2. Computed Style Target Values

| Target Element | Property | Expected Dark (`doc/dark`) | Expected Light (`doc/light`) | Tolerance |
|---|---|---|---|---|
| `.settings-content` | `background-color` | `rgb(16, 19, 28)` (`#10131c`) | `rgb(250, 248, 255)` (`#faf8ff`) | Exact |
| `.settings-sidebar` | `width` | `250px` | `250px` | ±1px |
| `.settings-sidebar` | `background-color` | `rgb(24, 27, 36)` (`#181b24`) | `rgb(242, 243, 255)` (`#f2f3ff`) | Exact |
| `.settings-card` | `background-color` | `rgb(24, 27, 36)` (`#181b24`) | `rgb(255, 255, 255)` (`#ffffff`) | Exact |
| `.settings-card` | `border-radius` | `12px` | `12px` | Exact |
| `.settings-card` | `padding` | `16px` | `16px` | ±1px |
| `.settings-tab-title` | `font-size` | `24px` | `24px` | ±0.5px |
| `.settings-tab-title` | `font-weight` | `600` | `600` | Exact |
| `.settings-tab-title` | `color` | `rgb(224, 226, 239)` (`#e0e2ef`) | `rgb(19, 27, 46)` (`#131b2e`) | Exact |
| `.settings-tab-header-badge` | `font-family` | Contains `"JetBrains Mono"` | Contains `"JetBrains Mono"` | Exact |
| `.settings-tab-header-badge` | `font-size` | `10px` | `10px` | Exact |
| `.settings-tab-header-badge` | `text-transform`| `uppercase` | `uppercase` | Exact |

---

## 3. Performance Benchmarks

All performance benchmarks will be recorded on standard dev hardware (Windows/macOS, minimum 4GB RAM, integrated GPU):

1. **First Paint**: Settings view mounts and paints within **< 80ms** from click.
2. **Tab Transition**: Switching between any of the 12 settings tabs completes within **< 50ms** without frame drops (<60 FPS).
3. **Theme Switch**: Toggling between Light and Dark completes within **< 30ms** (single repaint).
4. **Memory Impact**: Settings subsystem adds **< 5MB** total heap memory to the Electron renderer process.
