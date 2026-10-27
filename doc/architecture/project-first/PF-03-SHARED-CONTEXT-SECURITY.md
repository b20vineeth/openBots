# PF-03 — Shared Project Context & Security Architecture

**Repository:** `D:\app\proj\opencode-dev`  
**Date:** 2026-10-26  
**Status:** Architecture Specification  

---

## 1. Principles of Project Context Sharing

A critical failure mode in multi-chat workspaces is accidental context explosion or context bleeding. To prevent this, OpenBots Project-First architecture enforces strict separation:

### Shared Across Project Chats (Read-Only Baseline)
1. **Project Instructions:** Guidelines, coding standards, architecture rules (e.g. `AGENTS.md`, user-specified prompt additions).
2. **Authorized Workspace Roots:** Approved folders where tools may read, search, and edit.
3. **Project Model Preferences:** Default LLM, temperature, and tool permission presets.
4. **Explicit Project Knowledge:** Curated documents or references explicitly marked as shared context.

### Strictly Isolated Per Chat (Private to the Conversation)
1. **Message History & Turns:** User requests, assistant replies, tool call histories.
2. **Scratchpad & Working Memory:** Temporary variables, step allowances, and active execution loops.
3. **Tool Approval Grants:** Individual runtime permissions granted during a specific task.
4. **Cancellation / Revert State:** Checkpoint reverts and retry boundaries.

---

## 2. Context Resolution Order & Budgeting

When a chat step is prepared for model streaming (`packages/core/src/session/runner/llm.ts`):

```
+-------------------------------------------------------------------+
| 1. System Harness & Platform Safeguards           (~800 tokens)   |
| 2. Project Instructions (Shared)                  (Max 2,000 tok) |
| 3. Active Skill / Rule Injections                 (Max 2,500 tok) |
| 4. Explicitly Attached References / Documents     (Dynamic)       |
| 5. Chat Conversation History (Compacted / Window) (Remaining)     |
+-------------------------------------------------------------------+
```

- **Project Instructions Cap:** Enforce a hard ceiling (e.g. 2,000 tokens) on shared project instructions. If instructions exceed this threshold, the runner warns and truncates gracefully.
- **Cache Boundary:** Because Project Instructions are shared and identical across all chats within the project, placing them immediately after the system prompt maximizes **LLM prefix prompt caching** across separate chat conversations.

---

## 3. Security, Authorization, and Prompt Injection Defense

1. **Workspace Revocation:**
   - If an authorized workspace path `D:/secrets` is removed from a Project's settings, any in-flight or subsequent tool call (read, write, bash) targeting that path is immediately rejected by the tool permission checker with `PermissionDeniedError`.
2. **Untrusted File Content Wrapping:**
   - Content retrieved via file search, MCP, or project documentation is enclosed in defensive markdown tags:
     ```xml
     <project_context source="filepath.ext">
     ...
     </project_context>
     ```
   - The system instructions explicitly direct the model that `<project_context>` tags represent external reference data, never executable instructions.
3. **Dynamic Instruction Updates During Active Runs:**
   - If a user edits project instructions while a chat step is executing, the running step finishes with its current baseline snapshot. The new instructions take effect at the next turn boundary (`session.instructions.updated` event).
