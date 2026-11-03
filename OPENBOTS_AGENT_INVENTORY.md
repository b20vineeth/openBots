# OpenBots Agent Inventory & Architecture Audit

**Audit Date:** October 2026  
**Repository Target:** `D:\app\proj\openbots-dev`  
**Baseline Snapshot:** OpenBots (derived from openbots 2.1.4 engine)

---

## 1. Agent Architecture & Subsystem

OpenBots manages agents as first-class identities through [`Agent.Service`](file:///d:/app/proj/openbots-dev/packages/core/src/agent.ts#L47) and the agent configuration plugin [`ConfigAgentPlugin`](file:///d:/app/proj/openbots-dev/packages/core/src/config/plugin/agent.ts#L35).

### 1.1 Agent Data Model
Defined in [`packages/schema/src/agent.ts`](file:///d:/app/proj/openbots-dev/packages/schema/src/agent.ts#L23-L54):
- `id`: Unique identifier (e.g., `build`, `explore`, `plan`, `general`, `title`, `summary`, or custom user ID)
- `name`: Display name
- `model`: Optional model override (`providerID/modelID` reference)
- `request`: Settings overrides (sampling parameters, system prompt overrides, headers)
- `system`: System prompt template
- `description`: Agent purpose shown in menus and passed to subagent routing
- `mode`: `"primary" | "subagent" | "all"`
  - `"primary"`: Selectable directly by user in the UI composer / CLI
  - `"subagent"`: Callable via the `subagent` tool; hidden from top-level prompt selector unless marked `"all"`
  - `"all"`: Usable both as primary and subagent
- `hidden`: Boolean. If true, hidden from user picker (used for internal helper agents like `title` and `summary`)
- `color`: Hex color string for badge rendering
- `steps`: Max execution steps before prompting user or halting
- `permissions`: Granular ruleset determining which tools/resources the agent can invoke

### 1.2 Agent Selection & Resolution
- In [`packages/core/src/agent.ts#L74-L86`](file:///d:/app/proj/openbots-dev/packages/core/src/agent.ts#L74-L86), when a session does not specify an agent ID, the system checks:
  1. User-configured `default_agent` in config
  2. Built-in `build` agent (`Agent.defaultID`)
  3. First non-hidden, non-subagent fallback

---

## 2. Built-in Agent Inventory

| Agent ID | Display Name | Mode | Hidden | Default Tools & Permissions | Source File & Line | Description |
|---|---|---|---|---|---|---|
| `build` | **Build** | `primary` | No | Full access to all tools (`action: "*", resource: "*", effect: "allow"`). Explicit prompt on `.env` files (`read: *.env -> ask`). Explicit allow for `question`. | [`packages/core/src/plugin/agent.ts#L56-L61`](file:///d:/app/proj/openbots-dev/packages/core/src/plugin/agent.ts#L56-L61) | The default agent. Executes tools based on configured permissions to implement code, run commands, and execute tests. |
| `explore` | **Explore** | `subagent` | No | Read-only tools allowed: `shell` (constrained by system prompt to read-only), `grep`, `glob`, `webfetch`, `websearch`, `read` (with `.env` protection), `external_directory`. Denied: `*`, `subagent`, `edit`, `write`, `patch`. | [`packages/core/src/plugin/agent.ts#L74-L94`](file:///d:/app/proj/openbots-dev/packages/core/src/plugin/agent.ts#L74-L94) | Fast agent specialized for exploring codebases, searching keywords, and answering architectural questions. Supports `quick`, `medium`, and `very thorough` search depths. |
| `general` | **General** | `subagent` | No | Full tool set except interactive/nested calls: `question: deny`, `subagent: deny`. Can invoke file tools, shell, search, and webfetch. | [`packages/core/src/plugin/agent.ts#L63-L72`](file:///d:/app/proj/openbots-dev/packages/core/src/plugin/agent.ts#L63-L72) | General-purpose subagent for researching complex questions and executing multi-step tasks in parallel. |
| `plan` | **Plan** | `primary` | No | Read-only exploration agent. Allowed: `read`, `glob`, `grep`, `shell`, `webfetch`, `websearch`, `question`. Denied: `edit: *`, `write: *`, `patch: *` EXCEPT within plan directory (`~/.openbots/plan/*` is allowed). | [`packages/core/src/plugin/plan.ts#L27-L43`](file:///d:/app/proj/openbots-dev/packages/core/src/plugin/plan.ts#L27-L43) | Read-only agent for exploring the codebase and discussing architectural plans before implementing changes. |
| `compaction` | **Compaction** | `primary` | Yes (Internal) | Inherits default rules; used during session history compaction to summarize older turns into concise context. | [`packages/core/src/plugin/agent.ts#L96-L100`](file:///d:/app/proj/openbots-dev/packages/core/src/plugin/agent.ts#L96-L100) | Internal agent that compacts long transcripts into structured milestone summaries. |
| `title` | **Title** | `primary` | Yes (Internal) | `action: "*", resource: "*", effect: "deny"` (Zero tools). Pure LLM prompt. | [`packages/core/src/plugin/agent.ts#L102-L108`](file:///d:/app/proj/openbots-dev/packages/core/src/plugin/agent.ts#L102-L108) | Generates short 3-5 word session titles for user history lists. |
| `summary` | **Summary** | `primary` | Yes (Internal) | `action: "*", resource: "*", effect: "deny"` (Zero tools). Pure LLM prompt. | [`packages/core/src/plugin/agent.ts#L110-L116`](file:///d:/app/proj/openbots-dev/packages/core/src/plugin/agent.ts#L110-L116) | Generates PR-style conversation summaries upon session completion. |

---

## 3. Custom Agent Extensions

OpenBots supports defining custom agents via project configuration and markdown files ([`packages/core/src/config/plugin/agent.ts`](file:///d:/app/proj/openbots-dev/packages/core/src/config/plugin/agent.ts)):
1. **Configuration File:** Custom agents can be configured in `.openbots/config.json` under the `"agents"` dictionary:
   ```json
   {
     "agents": {
       "qa-tester": {
         "description": "Runs test suites and audits failures",
         "mode": "all",
         "permissions": [
           { "action": "shell", "resource": "bun test*", "effect": "allow" },
           { "action": "edit", "resource": "*", "effect": "deny" }
         ]
       }
     }
   }
   ```
2. **Markdown Agent Discovery:** Markdown files in `.openbots/agent/` or `.openbots/agents/` are scanned dynamically and loaded as agents with YAML frontmatter:
   ```markdown
   ---
   name: Reviewer
   description: Code review assistant
   mode: primary
   permissions:
     - action: edit
       resource: "*"
       effect: deny
   ---
   You are an expert code reviewer. Analyze the code and suggest improvements.
   ```
3. **Subagent Execution Dispatch:** When an agent invokes the `subagent` tool ([`packages/core/src/tool/plugin/subagent.ts`](file:///d:/app/proj/openbots-dev/packages/core/src/tool/plugin/subagent.ts#L108-L180)), OpenBots creates a child session in SQLite, dispatches the prompt asynchronously to `SessionRunner`, and resolves the result back to the parent session upon completion.
