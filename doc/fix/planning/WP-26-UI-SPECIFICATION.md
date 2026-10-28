# WP-26: Inline Agent Activity Timeline UI Specification

**Status:** UI COMPONENT SPECIFICATION (READ-ONLY AUDIT STAGE WP-26.01)  
**Package:** `WP-26` (Inline Agent Activity Timeline)  
**Document Location:** `d:\app\proj\opencode-dev\doc\fix\planning\WP-26-UI-SPECIFICATION.md`

---

## 1. Visual Design & Layout (Codex Reference Match)

The Agent Activity Timeline sits directly inside the assistant message flow. It replaces sprawling raw tool-call JSON blocks with a compact, polished vertical rail.

### 1.1 ASCII Layout Representation

```
+--------------------------------------------------------------------------+
|  [v] Working on user prompt...                               [RUNNING]   |
+--------------------------------------------------------------------------+
|   |                                                                      |
|   +-- [Check] Read src/config.ts                                  (24ms) |
|   |                                                                      |
|   +-- [Check] Edited src/app.tsx                                  (98ms) |
|   |   |   +18  -4 lines                                                  |
|   |   \-- [Show Diff] -------------------------------------------------+ |
|   |       @@ -12,4 +12,18 @@ export function App() {                    |
|   |       +   const [activity, setActivity] = createSignal()           |
|   |       -------------------------------------------------------------+ |
|   |                                                                      |
|   +-- [*] Running bun test...                                    (shimmer)|
|   |   \-- Terminal: 4 pass, 0 fail (running 1.2s)                        |
|                                                                          |
+--------------------------------------------------------------------------+
|  Summary: 2 files modified, 1 test run passed                 (Total 2.4s)|
+--------------------------------------------------------------------------+
```

---

## 2. SolidJS Component Tree Hierarchy

```mermaid
graph TD
    Timeline[AgentActivityTimeline] --> Header[ActivityGroupHeader]
    Timeline --> Rail[ActivityRail]
    Rail --> Row1[ActivityRow: File Read]
    Rail --> Row2[ActivityRow: File Edit]
    Row2 --> Diff[FileEditDetails: Pierre Diff]
    Rail --> Row3[ActivityRow: Shell Execution]
    Row3 --> Term[CommandExecutionDetails: Terminal Output]
    Timeline --> Summary[ActivitySummaryFooter]
```

### 2.1 Component Responsibilities

1. **`AgentActivityTimeline` (`packages/session-ui/src/timeline/agent-activity-timeline.tsx`):**
   - Main container component.
   - Manages top-level collapse/expand state for the turn's activities.
   - Auto-collapses older completed turns to keep chat focused; keeps active running turn expanded.
2. **`ActivityGroupHeader`:**
   - Displays turn goal or active tool description with animated `TextShimmer` during execution.
   - Houses `ActivityStatusIndicator` and expand/collapse chevron button.
3. **`ActivityRow`:**
   - Individual task representation with semantic icon (`FileIcon`, terminal prompt `>_`, or tool wrench).
   - Displays primary title (`Edited packages/core/index.ts`), subtitle (`+12 -4 lines`), and duration badge.
4. **`ActivityStatusIndicator`:**
   - `running`: Subtle pulsing blue/accent spinner or ring.
   - `completed`: Muted green checkmark icon.
   - `failed`: Amber/red exclamation badge with error tooltip.
   - `cancelled`: Grayscale dash/stop circle.
5. **`FileEditDetails`:**
   - Collapsible sub-panel hosting `@pierre/diffs` virtualized diff renderer.
   - Unmounts from DOM when collapsed to free RAM.
6. **`CommandExecutionDetails`:**
   - Terminal styling with dark background, monospaced font, and capped 64 KB scrollable tail.
   - Copy-to-clipboard button for command and output.
7. **`ActivitySummaryFooter`:**
   - Clean summary rollup: `3 files modified, 1 command executed in 3.2s`.

---

## 3. Theme Token Mapping

In strict compliance with OpenBots theme guidelines, no raw hex colors are used. All styling references standard semantic tokens from `packages/ui/src/theme/tokens.ts`:

| UI Element | Semantic Theme Token | Purpose |
| :--- | :--- | :--- |
| **Card Container Background** | `theme.background.surface` | Clean container contrasting with message flow |
| **Card Border & Rails** | `theme.border.subtle` | Elegant, minimal vertical connector lines |
| **Primary Text (Title, Commands)**| `theme.text.strong` | High contrast for file paths and shell commands |
| **Secondary Text (Metadata)** | `theme.text.muted` | Low contrast for durations, timestamps, and line counts |
| **Active Running Indicator** | `theme.action.primary` | Accent color for active spinner / pulse |
| **Success Status Indicator** | `theme.text.feedback.success` | Semantic green for completed tasks |
| **Error / Failed Indicator** | `theme.text.feedback.error` | Semantic red/amber for tool or command failures |
| **Diff Additions** | `theme.background.feedback.success` | Background tint for added lines in diff |
| **Diff Deletions** | `theme.background.feedback.error` | Background tint for removed lines in diff |

---

## 4. Interaction & Progressive Disclosure Rules

1. **Default Disclosure by Turn State:**
   - **While Turn is Running:** The active activity group is expanded by default so the user can track what the agent is currently doing.
   - **When Turn Finishes Successfully:** The group automatically collapses into a compact 1-line summary row (`Completed in 3.4s — 2 files edited, 1 test run`).
   - **When Turn Fails:** The group remains expanded with the failed tool highlighted in red, revealing the exact error message.
2. **User Overrides:**
   - Clicking anywhere on the group header toggles expand/collapse. User toggle state is preserved across re-renders.
3. **Deep Drilldowns:**
   - Diffs and terminal outputs within an activity row start collapsed behind an inline `[Show Diff]` or `[View Terminal Output]` pill, ensuring massive logs never flood the chat timeline.
