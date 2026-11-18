import { describe, expect, test } from "bun:test"
import { join } from "node:path"

/**
 * Every place in `packages/core/src` that can start a process, with a classification. The guard does
 * two things: a new spawn site fails the test until it is classified here, and an entry that no
 * longer matches fails as stale, so the list cannot drift.
 *
 * Classifications follow docs/security/ob40u/README.md §2. "Agent-controlled" means an agent can
 * influence the executable, arguments, cwd or environment; those are the sites the ExecutionGateway
 * must own. "Trusted internal" means the application chooses both executable and arguments from
 * constants; that is a review claim, not an exemption from review.
 */

const sites = new Map<string, { classification: string; note: string }>([
  ["cli-agent.ts", { classification: "agent-controlled", note: "provider CLI; approved executable, agent-influenced prompt" }],
  ["cli.ts", { classification: "trusted internal", note: "validated CLI execution used by cli-agent" }],
  ["credential/keystore.ts", { classification: "trusted internal", note: "OS keychain helper" }],
  ["environment/exec-defaults.ts", { classification: "unknown", note: "not yet classified" }],
  ["extension-repository/git.ts", { classification: "trusted internal", note: "git clone of a reviewed repository URL" }],
  ["filesystem/macos-vm.ts", { classification: "trusted internal", note: "starts the verified macOS guest helper with no arguments; the workload travels over its protocol" }],
  ["filesystem/windows-driver.ts", { classification: "trusted internal", note: "launcher verification self-test" }],
  ["integration.ts", { classification: "unknown", note: "not yet classified" }],
  ["job.ts", { classification: "agent-controlled", note: "background job runner" }],
  ["mcp/index.ts", { classification: "agent-controlled", note: "MCP client entry; starts stdio servers" }],
  ["mcp/stdio.ts", { classification: "agent-controlled", note: "MCP stdio server transport" }],
  ["memory/capture-cli.ts", { classification: "trusted internal", note: "memory capture helper" }],
  ["persistent-pty/daemon.ts", { classification: "agent-controlled", note: "persistent terminal daemon" }],
  ["plugin.ts", { classification: "agent-controlled", note: "plugin process host" }],
  ["pty/pty.node.ts", { classification: "agent-controlled", note: "node-pty backend" }],
  ["ripgrep.ts", { classification: "trusted internal", note: "search backend" }],
  ["ripgrep/archive.ts", { classification: "trusted internal", note: "archive listing helper" }],
  ["sandbox/process-identity.ts", { classification: "trusted internal", note: "reads a process start time from the OS; starts no workload" }],
  ["session/replay-workspace.ts", { classification: "trusted internal", note: "read-only workspace fingerprint: fixed git executable, rev-parse and status only" }],
  ["session/run-coordinator.ts", { classification: "trusted internal", note: "resumes a stored execution, not a command" }],
  ["session/task-scheduler.ts", { classification: "agent-controlled", note: "scheduled agent task" }],
  ["shell.ts", { classification: "agent-controlled", note: "ShellTool; admitted by SandboxGateway" }],
  ["shell/sandbox.ts", { classification: "trusted internal", note: "launcher transport; runs no command itself" }],
  ["state.ts", { classification: "trusted internal", note: "state store helper" }],
  ["workspace.ts", { classification: "unknown", note: "not yet classified" }],
])

const pattern = /Bun\.spawn|spawnSync|node:child_process|\.spawn\(|execFile\(|\bfork\(/
const root = join(import.meta.dir, "..", "src")

describe("process spawn inventory", () => {
  test("every spawn site in core is classified", async () => {
    const found: string[] = []
    for await (const entry of new Bun.Glob("**/*.ts").scan({ cwd: root })) {
      const text = await Bun.file(join(root, entry)).text()
      if (pattern.test(text)) found.push(entry.split("\\").join("/"))
    }
    expect(found.sort()).toEqual([...sites.keys()].sort())
  })

  test("no classification is left unknown without being listed", () => {
    expect([...sites.values()].filter((site) => site.classification === "unknown").length).toBeLessThanOrEqual(3)
  })
})
