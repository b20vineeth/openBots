# OpenBots Editor Settings: Theme Token Mapping

This document specifies the exact CSS token mapping required to implement the Precision Engineering design system (`doc/dark/DESIGN.md`, `doc/light/DESIGN.md`, and corresponding `code.html` files) within the OpenBots Settings subsystem.

---

## 1. Architectural Strategy: Scoped Settings Tokens

To ensure global themes (`mercury`, `oc-2`, custom themes) and other app views (Editor, Chat, Terminal) remain completely unaffected, all reference tokens are defined as **scoped custom properties** under `.settings` and its nested panels.

The tokens inherit dynamically based on `[data-color-scheme="dark"]` and `[data-color-scheme="light"]` on the root document.

```css
/* Scoped settings tokens in packages/app/src/settings/settings.css */
.settings {
  /* Default dark values */
  --settings-canvas-base: #10131c;
  --settings-canvas-sidebar: #181b24;
  --settings-surface-card: #181b24;
  --settings-surface-card-hover: #1c1f29;
  --settings-surface-elevated: #272a33;
  --settings-surface-control: #1f2430;
  --settings-border-subtle: #2b3245;
  --settings-border-muted: #1e2333;
  --settings-border-focus: #3b82f6;
  --settings-text-primary: #e0e2ef;
  --settings-text-secondary: #c2c6d6;
  --settings-text-muted: #8c909f;
  --settings-accent-primary: #adc6ff;
  --settings-accent-blue: #3b82f6;
  --settings-accent-purple: #8b5cf6;
  --settings-accent-emerald: #4edea3;
  --settings-state-error: #ffb4ab;
  --settings-state-error-bg: rgba(147, 0, 10, 0.4);
}

:root[data-color-scheme="light"] .settings {
  /* Scoped light values */
  --settings-canvas-base: #faf8ff;
  --settings-canvas-sidebar: #f2f3ff;
  --settings-surface-card: #ffffff;
  --settings-surface-card-hover: #eaedff;
  --settings-surface-elevated: #e2e7ff;
  --settings-surface-control: #f8fafc;
  --settings-border-subtle: #cbd5e1;
  --settings-border-muted: #e2e8f0;
  --settings-border-focus: #2563eb;
  --settings-text-primary: #131b2e;
  --settings-text-secondary: #434655;
  --settings-text-muted: #737686;
  --settings-accent-primary: #004ac6;
  --settings-accent-blue: #2563eb;
  --settings-accent-purple: #712ae2;
  --settings-accent-emerald: #006329;
  --settings-state-error: #ba1a1a;
  --settings-state-error-bg: #ffdad6;
}
```

---

## 2. Token Cross-Reference Mapping

| Token Name | Reference Dark (`doc/dark`) | Reference Light (`doc/light`) | Component Usage | Fallback / Global Token |
|---|---|---|---|---|
| `--settings-canvas-base` | `#10131c` | `#faf8ff` | Settings page background (`.settings-content`) | `var(--v2-background-bg-base)` |
| `--settings-canvas-sidebar` | `#181b24` | `#f2f3ff` | Navigation sidebar background (`.settings-sidebar`) | `var(--v2-background-bg-layer-01)` |
| `--settings-surface-card` | `#181b24` / `#1f2430` | `#ffffff` / `#f2f3ff` | Settings card background (`.settings-card`, rows) | `var(--v2-background-bg-layer-01)` |
| `--settings-surface-card-hover` | `#1c1f29` / `#262c3b` | `#eaedff` / `#f1f5f9` | Card interactive hover state | `var(--v2-background-bg-layer-02)` |
| `--settings-surface-elevated` | `#272a33` | `#e2e7ff` | Modal dialog, dropdown popover, segmented container | `var(--v2-background-bg-layer-03)` |
| `--settings-surface-control` | `#1f2430` | `#f8fafc` | Input box, select trigger, slider track | `var(--v2-background-bg-layer-02)` |
| `--settings-border-subtle` | `#2b3245` | `#cbd5e1` / `#e2e7ff` | Card perimeter border, divider rules | `var(--v2-border-border-muted)` |
| `--settings-border-muted` | `#1e2333` | `#e2e8f0` | Internal list item separators, sub-dividers | `var(--v2-border-border-base)` |
| `--settings-border-focus` | `#3b82f6` (`#adc6ff`) | `#2563eb` (`#004ac6`) | Active input ring, keyboard focus outline | `var(--v2-border-border-focus)` |
| `--settings-text-primary` | `#e0e2ef` | `#131b2e` | Section titles, card titles, primary values | `var(--v2-text-text-base)` |
| `--settings-text-secondary` | `#c2c6d6` | `#434655` | Card descriptions, labels, input text | `var(--v2-text-text-muted)` |
| `--settings-text-muted` | `#8c909f` | `#737686` | Footers, disabled items, shortcut keys | `var(--v2-text-text-faint)` |
| `--settings-accent-primary` | `#adc6ff` | `#004ac6` | Primary action buttons, active tab indicator | `var(--v2-text-text-accent)` |
| `--settings-accent-purple` | `#8b5cf6` | `#712ae2` | AI agent cards, proactivity controls, telemetry | `var(--v2-agent-writer-solid)` |
| `--settings-accent-emerald` | `#4edea3` | `#006329` | Live sync status dot, healthy MCP connection | `var(--v2-state-fg-success)` |
| `--settings-state-error` | `#ffb4ab` | `#ba1a1a` | Warning / caution pill, reset defaults button | `var(--v2-state-fg-danger)` |
| `--settings-state-error-bg` | `rgba(147, 0, 10, 0.4)` | `#ffdad6` | Caution pill background | `var(--v2-state-bg-danger)` |

---

## 3. Typography Scale & Font Mappings

Typography strictly enforces the scale defined in both `DESIGN.md` files:

```css
.settings {
  --settings-font-sans: 'Inter', ui-sans-serif, system-ui, -apple-system, sans-serif;
  --settings-font-mono: 'JetBrains Mono', ui-monospace, SFMono-Regular, monospace;
}

/* Heading scales */
.settings-tab-title {
  font-family: var(--settings-font-sans);
  font-size: 24px;
  line-height: 32px;
  font-weight: 600;
  letter-spacing: -0.02em;
  color: var(--settings-text-primary);
}

.settings-section-title {
  font-family: var(--settings-font-sans);
  font-size: 15px;
  line-height: 20px;
  font-weight: 600;
  letter-spacing: -0.01em;
  color: var(--settings-text-primary);
}

.settings-card-title {
  font-family: var(--settings-font-sans);
  font-size: 13px;
  line-height: 18px;
  font-weight: 600;
  letter-spacing: -0.005em;
  color: var(--settings-text-primary);
}

.settings-card-description {
  font-family: var(--settings-font-sans);
  font-size: 12px;
  line-height: 16px;
  font-weight: 400;
  color: var(--settings-text-secondary);
}

/* Technical metadata & badges */
.settings-badge-mono {
  font-family: var(--settings-font-mono);
  font-size: 10px;
  line-height: 12px;
  font-weight: 500;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}

.settings-kbd {
  font-family: var(--settings-font-mono);
  font-size: 10px;
  line-height: 14px;
  font-weight: 500;
}
```

---

## 4. Radius & Elevation Shadow Hierarchy

```css
.settings {
  --settings-radius-sm: 4px;
  --settings-radius-md: 8px;
  --settings-radius-lg: 12px;
  --settings-radius-xl: 16px;
  --settings-radius-pill: 9999px;

  /* Dark mode elevations */
  --settings-shadow-card: 0 1px 2px rgba(0, 0, 0, 0.25), 0 0 0 1px var(--settings-border-subtle);
  --settings-shadow-card-hover: 0 4px 12px -2px rgba(0, 0, 0, 0.4), 0 0 0 1px var(--settings-border-subtle);
  --settings-shadow-popover: 0 12px 28px -4px rgba(0, 0, 0, 0.6), 0 0 0 1px var(--settings-border-subtle);
  --settings-shadow-modal: 0 24px 48px -8px rgba(0, 0, 0, 0.8), 0 0 0 1px rgba(255, 255, 255, 0.08);
}

:root[data-color-scheme="light"] .settings {
  /* Light mode elevations */
  --settings-shadow-card: 0 1px 3px rgba(15, 23, 42, 0.05), 0 0 0 1px var(--settings-border-subtle);
  --settings-shadow-card-hover: 0 4px 12px -2px rgba(15, 23, 42, 0.08), 0 0 0 1px var(--settings-border-subtle);
  --settings-shadow-popover: 0 10px 15px -3px rgba(15, 23, 42, 0.08), 0 0 0 1px var(--settings-border-subtle);
  --settings-shadow-modal: 0 20px 25px -5px rgba(15, 23, 42, 0.1), 0 0 0 1px var(--settings-border-subtle);
}
```

---

## 5. Ambient Glow Gradients

```css
.settings-tab-header-glow {
  position: absolute;
  top: -40px;
  right: 40px;
  width: 420px;
  height: 220px;
  border-radius: 9999px;
  background: radial-gradient(
    circle at 70% 30%,
    rgba(77, 142, 255, 0.12) 0%,
    rgba(138, 76, 252, 0.08) 50%,
    transparent 75%
  );
  filter: blur(48px);
  pointer-events: none;
  z-index: 0;
}

:root[data-color-scheme="light"] .settings-tab-header-glow {
  background: radial-gradient(
    circle at 70% 30%,
    rgba(37, 99, 235, 0.08) 0%,
    rgba(138, 76, 252, 0.05) 50%,
    transparent 75%
  );
}
```
