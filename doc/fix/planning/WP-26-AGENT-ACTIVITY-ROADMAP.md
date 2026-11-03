# WP-26: Codex-Style Inline Agent Activity Timeline Roadmap

**Status:** ARCHITECTURE & ROADMAP (READ-ONLY AUDIT STAGE WP-26.01)  
**Package:** `WP-26` (Inline Agent Activity Timeline)  
**Target Environment:** Windows 11 x64, Electron 44.9.1, SolidJS Renderer, Low-Resource (4 GB RAM Target)  
**Document Location:** `d:\app\proj\openbots-dev\doc\fix\planning\WP-26-AGENT-ACTIVITY-ROADMAP.md`

---

## 1. Executive Summary & Vision

The objective of WP-26 is to deliver a compact, elegant, Codex-style inline agent activity timeline directly within the conversation stream. 

### Core User Experience Goals
- **Grouped Activity Cards:** Consolidate related agent work (reading codebase files, running terminal commands, inspecting git diffs, applying patches) into coherent, collapsible timeline blocks.
- **Progressive Disclosure:** Provide high-level progress summaries at a glance ("Edited 3 files", "Ran `bun test` (passed in 1.4s)") while allowing users to click and drill into exact file diffs, command stdout/stderr, or structured tool arguments.
- **Live State Indication:** Clear status indicators for active running (shimmer/pulse), completed (green check), failed (amber/red error pill), and cancelled/interrupted operations.
- **No Private Chain-of-Thought Leakage:** Hidden model reasoning and provider scratchpads are strictly isolated from the public activity timeline.
- **Zero Window Clutter:** Renders inline within existing chat messages (`packages/session-ui`). No new secondary sidebars or floating panels.
- **Low Memory Overhead (4 GB RAM Budget):** Reuses existing projection state stores; truncates terminal output tail to 64 KB; lazy-renders expandable diffs.

---

## 2. Source Code Architecture & Exact File Paths

| Functional Role | Exact Repository Path | Key Responsibilities |
| :--- | :--- | :--- |
| **Agent Execution Orchestration** | [`packages/core/src/session/runner/step.ts`](file:///d:/app/proj/openbots-dev/packages/core/src/session/runner/step.ts) | Coordinates LLM streaming, snapshot creation, and tool dispatch per turn. |
| **Tool-Call Lifecycle Events** | [`packages/schema/src/session-event.ts`](file:///d:/app/proj/openbots-dev/packages/schema/src/session-event.ts) (L485–585) | Emits `session.tool.called`, `session.tool.progress`, `session.tool.success`, `session.tool.failed`. |
| **Provider Streaming Publisher** | [`packages/core/src/session/runner/publish-llm-event.ts`](file:///d:/app/proj/openbots-dev/packages/core/src/session/runner/publish-llm-event.ts) | Bridges raw provider chunks into typed `Tool.Input.Delta` and `Text.Delta`. |
| **File Edit Tools** | [`packages/core/src/tool/plugin/edit.ts`](file:///d:/app/proj/openbots-dev/packages/core/src/tool/plugin/edit.ts)<br>[`packages/core/src/tool/plugin/write.ts`](file:///d:/app/proj/openbots-dev/packages/core/src/tool/plugin/write.ts)<br>[`packages/core/src/tool/plugin/patch.ts`](file:///d:/app/proj/openbots-dev/packages/core/src/tool/plugin/patch.ts) | Implements atomic file modifications and generates patch metadata. |
| **Shell Command Execution** | [`packages/core/src/tool/plugin/shell.ts`](file:///d:/app/proj/openbots-dev/packages/core/src/tool/plugin/shell.ts)<br>[`packages/session-ui/src/tools/shell-output.ts`](file:///d:/app/proj/openbots-dev/packages/session-ui/src/tools/shell-output.ts) | Spawns persistent PTY or transient processes; streams 64 KB output ring buffer. |
| **Conversation Message Persistence** | [`packages/schema/src/session-message.ts`](file:///d:/app/proj/openbots-dev/packages/schema/src/session-message.ts)<br>[`packages/core/src/session/store.ts`](file:///d:/app/proj/openbots-dev/packages/core/src/session/store.ts) | Persists immutable `session_message` rows and tool execution state in SQLite. |
| **SolidJS Chat Rendering & Projection**| [`packages/session-ui/src/timeline/session-timeline.tsx`](file:///d:/app/proj/openbots-dev/packages/session-ui/src/timeline/session-timeline.tsx)<br>[`packages/session-ui/src/timeline/projection.ts`](file:///d:/app/proj/openbots-dev/packages/session-ui/src/timeline/projection.ts) | Transforms raw message stream into reactive timeline rows (`TimelineRow`). |
| **Existing Activity & Tool Renderers** | [`packages/session-ui/src/tools/tool-renderer.tsx`](file:///d:/app/proj/openbots-dev/packages/session-ui/src/tools/tool-renderer.tsx)<br>[`packages/session-ui/src/components/basic-tool.tsx`](file:///d:/app/proj/openbots-dev/packages/session-ui/src/components/basic-tool.tsx) | Renders collapsible generic and domain-specific tool cards. |
| **Theme Semantic Tokens** | [`packages/ui/src/theme/tokens.ts`](file:///d:/app/proj/openbots-dev/packages/ui/src/theme/tokens.ts) | Provides semantic variables for light/dark themes (`feedback`, `formfield`, `action`). |
| **Virtualized & Lazy Rendering** | [`packages/session-ui/src/pierre/virtualizer.ts`](file:///d:/app/proj/openbots-dev/packages/session-ui/src/pierre/virtualizer.ts) | High-performance virtualized diff rendering engine powered by `@pierre/diffs`. |

---

## 3. Capability Audit & Reusability Matrix

| Capability | Status | Source Evidence | Reusability Assessment |
| :--- | :--- | :--- | :--- |
| **Tool Call IDs** | **IMPLEMENTED** | [`packages/schema/src/session-message.ts#L166`](file:///d:/app/proj/openbots-dev/packages/schema/src/session-message.ts#L166) | Every `AssistantTool` has an explicit `id: Schema.String`. Unique across sessions. |
| **Parent-Child Relationships** | **IMPLEMENTED** | [`packages/schema/src/session-event.ts#L488`](file:///d:/app/proj/openbots-dev/packages/schema/src/session-event.ts#L488) | Tools carry `assistantMessageID`; subagents link via `parentID` in session create. |
| **Tool Status Transitions** | **IMPLEMENTED** | [`packages/schema/src/session-message.ts#L128-L161`](file:///d:/app/proj/openbots-dev/packages/schema/src/session-message.ts#L128-L161) | Clean union: `streaming` -> `running` -> `completed` / `error`. |
| **Command Output Streaming** | **IMPLEMENTED** | [`packages/session-ui/src/tools/shell-output.ts#L4-L60`](file:///d:/app/proj/openbots-dev/packages/session-ui/src/tools/shell-output.ts#L4-L60) | Ring-buffered 64 KB tail chunking with `followShellOutput` cursor reads. |
| **File Diffs (Pierre Engine)** | **IMPLEMENTED** | [`packages/session-ui/src/components/apply-patch-file.ts`](file:///d:/app/proj/openbots-dev/packages/session-ui/src/components/apply-patch-file.ts)<br>[`packages/session-ui/src/pierre/virtualizer.ts`](file:///d:/app/proj/openbots-dev/packages/session-ui/src/pierre/virtualizer.ts) | Production-grade unified and split diffs using `@pierre/diffs` with virtualizer. |
| **Progress Summaries** | **PARTIAL** | [`packages/schema/src/session-event.ts#L537`](file:///d:/app/proj/openbots-dev/packages/schema/src/session-event.ts#L537) | `session.tool.progress` carries ephemeral metadata; lacks standard human-readable rollup string. |
| **Cancellation Events** | **IMPLEMENTED** | [`packages/schema/src/session-event.ts#L270`](file:///d:/app/proj/openbots-dev/packages/schema/src/session-event.ts#L270) | `session.execution.interrupted` tracks `user`, `shutdown`, `superseded`. |
| **Conversation Replay** | **IMPLEMENTED** | [`packages/core/src/session/history.ts`](file:///d:/app/proj/openbots-dev/packages/core/src/session/history.ts)<br>[`packages/session-ui/src/timeline/projection.ts`](file:///d:/app/proj/openbots-dev/packages/session-ui/src/timeline/projection.ts) | Durable SQLite projection reconstructs full timeline deterministically from events. |

---

## 4. Phase-by-Phase Implementation Plan

```mermaid
flowchart TD
    P1[Phase 1: Activity Projection & Data Model] --> P2[Phase 2: Codex-Style Timeline Components]
    P2 --> P3[Phase 3: Interactive Drilldown & Virtualized Diffs]
    P3 --> P4[Phase 4: Low-Memory Optimization & 4 GB Hardening]

    subgraph Phase 1
        P1A[Define ActivityItem Schema]
        P1B[Rollup Projector in timeline/projection.ts]
        P1C[State Transition Reducer]
    end

    subgraph Phase 2
        P2A[AgentActivityTimeline Container]
        P2B[ActivityGroup & ActivityRow UI]
        P2C[Status Indicators & Shimmer Effects]
    end

    subgraph Phase 3
        P3A[Lazy-loaded FileEditDetails]
        P3B[Streamed CommandExecutionDetails]
        P3C[Disclosure State Management]
    end

    subgraph Phase 4
        P4A[64 KB Log Truncation Verification]
        P4B[Virtual DOM Unmounting]
        P4C[Memory Profiling on Windows 11]
    end
```

### Phase 1: Activity Projection & Data Model (Core & UI)
- Formulate the typed `ActivityItem` hierarchy without changing database schemas.
- Enrich `packages/session-ui/src/timeline/projection.ts` to fold sequential tool calls into visual `ActivityGroup` clusters (e.g. consecutive read/file operations, shell executions, and patch applications).
- Add synthetic summary rollups ("Edited 3 files", "Indexed 14 symbols").

### Phase 2: Codex-Style Timeline Components (SolidJS)
- Implement `AgentActivityTimeline` in `packages/session-ui/src/timeline/`:
  - Minimalistic vertical rail matching Codex aesthetic.
  - Collapsible summary header with live status badge (`running`, `completed`, `failed`).
  - Chevron toggles for expanding details.
- Integrate theme semantic tokens from `packages/ui/src/theme/tokens.ts` (using `border.subtle`, `text.strong`, `text.muted`, and `feedback` tokens).

### Phase 3: Interactive Drilldown & Virtualized Diffs
- Wire lazy-loaded detail panels:
  - `FileEditDetails`: Render Pierre diff view only when row is expanded.
  - `CommandExecutionDetails`: Render monospaced terminal view with 64 KB tail clamp.
  - `ToolCallDetails`: Format structured parameters into compact key-value pills.

### Phase 4: Low-Memory Optimization & 4 GB RAM Hardening
- Enforce strict unmounting of collapsed diff nodes to release DOM memory.
- Cap rendered timeline history per session turn.
- Validate with Playwright component tests under memory-constrained profiles.

---

## 5. Security & Privacy Safeguards

1. **Strict Chain-of-Thought Isolation:** The activity projector filters out any parts tagged `type: "reasoning"`. Reasoning remains under user-controlled toggles (`reasoningMode: "hidden" | "compact" | "full"`) and is never mingled with public activity rollups.
2. **Credential Redaction:** Shell commands and tool parameters scrub known secret patterns (e.g., Bearer tokens, GitHub personal access tokens, AWS keys) before rendering in activity rows.
3. **Path Canonicalization:** Workspace root prefixes are stripped to render clean relative paths (`src/index.ts` instead of `D:\app\proj\openbots-dev\src\index.ts`), preventing host directory leakage in shared screenshots.

---

## 6. Performance Impact (4 GB RAM Budget)

- **Heap Footprint:** `< 12 MB` incremental memory usage for an extended session with 50+ tool invocations.
- **Render Latency:** Fast 60fps scrolling retained via SolidJS fine-grained reactivity (no full-timeline re-renders on token deltas).
- **Log Bounding:** Shell output streaming is capped at 64 KB per execution, reusing `packages/session-ui/src/tools/shell-output.ts`.
