import fs from "node:fs/promises"
import path from "node:path"
import { generateKeyPairSync, sign as signMessage } from "node:crypto"
import { expect } from "bun:test"
import { Effect, Option } from "effect"
import { ServerAuth } from "@openbots/server/auth"
import { tmpdir } from "../../core/test/fixture/tmpdir"
import { it } from "../../core/test/lib/effect"
import { startServer } from "./fixture/server"

/**
 * The decision an approval needs is a signature by the protected approval surface. These tests hold
 * the owner password the way an agent session does and prove it is still not enough.
 */

const config = { password: Option.some("secret"), username: "openbots" }
const VERSION = "openbots-approval-v1"

/** A signature over an arbitrary message, exactly as `packages/server/src/approval-authority.ts` reads it. */
function signWith(privateKey: ReturnType<typeof generateKeyPairSync>["privateKey"], input: Record<string, unknown>) {
  const signedAt = Number(input.signedAt ?? Date.now())
  const message = [VERSION, input.approvalID, input.decision, input.fingerprint, String(signedAt)].join("\n")
  return {
    signature: signMessage(null, Buffer.from(message, "utf8"), privateKey).toString("base64url"),
    signedAt,
  }
}

it.live(
  "only a signed answer from the protected surface decides an approval",
  () =>
    Effect.gen(function* () {
      const tmp = yield* Effect.acquireDisposable(Effect.promise(() => tmpdir("openbots-extension-authority-")))
      const global = path.join(tmp.path, "global")
      const project = path.join(tmp.path, "project")
      const plugin = path.join(tmp.path, "fixture-plugin")
      yield* Effect.promise(() =>
        Promise.all([fs.mkdir(global, { recursive: true }), fs.mkdir(project, { recursive: true }), fs.mkdir(plugin, { recursive: true })]),
      )
      yield* Effect.promise(() =>
        Promise.all([
          fs.writeFile(
            path.join(plugin, "package.json"),
            JSON.stringify({ name: "fixture-plugin", version: "1.0.0", type: "module", main: "./index.js", exports: { ".": "./index.js", "./server": "./index.js" } }),
          ),
          fs.writeFile(path.join(plugin, "index.js"), 'export default { id: "fixture-plugin", setup() {} }\n'),
        ]),
      )

      const server = yield* startServer(global)
      const where = `location[directory]=${encodeURIComponent(project)}`
      const call = (method: string, pathname: string, body?: unknown, headers: Record<string, string> = {}) =>
        Effect.promise(async () => {
          const response = await fetch(new URL(`${pathname}?${where}`, server.base), {
            method,
            headers: {
              ...server.headers,
              ...headers,
              ...(body === undefined ? {} : { "content-type": "application/json" }),
            },
            body: body === undefined ? undefined : JSON.stringify(body),
          })
          const text = await response.text()
          return { status: response.status, body: text ? (JSON.parse(text) as Record<string, unknown>) : undefined }
        })
      const request = () => call("POST", "/api/plugin/approval", { action: "install", source: { type: "local", path: plugin } })
      const pending = () =>
        call("GET", "/api/extension/approval").pipe(
          Effect.map(
            (list) =>
              (list.body as { data: { id: string; status: string; decidedBy?: string }[] }).data,
          ),
        )
      const message = (response: { body?: Record<string, unknown> }) => String(response.body?.message ?? "")

      const requested = yield* request()
      expect(requested.status).toBe(200)
      const record = (requested.body as { data: { id: string; fingerprint: string } }).data

      // 1. A payload that asserts approval, names itself the approver or claims a role proves nothing:
      //    those fields are not part of the contract and the decision has no proof.
      const asserted = yield* call("POST", `/api/extension/approval/${record.id}/decide`, {
        decision: "approve",
        approvedBy: "human:owner",
        actor: "human:owner",
        role: "owner",
        approved: true,
        "x-openbots-approval": "human",
      })
      expect(asserted.status).toBe(403)
      expect(message(asserted)).toContain("person must approve")

      // 2. A signature that covers another operation cannot answer this one.
      const foreign = yield* call("POST", `/api/extension/approval/${record.id}/decide`, {
        decision: "approve",
        proof: server.proof({ approvalID: record.id, decision: "approve", fingerprint: "0".repeat(64) }),
      })
      expect(foreign.status).toBe(403)
      expect(message(foreign)).toContain("does not cover")

      // 3. A signature captured earlier cannot be replayed later.
      const stale = yield* call("POST", `/api/extension/approval/${record.id}/decide`, {
        decision: "approve",
        proof: server.proof({
          approvalID: record.id,
          decision: "approve",
          fingerprint: record.fingerprint,
          signedAt: Date.now() - 10 * 60 * 1_000,
        }),
      })
      expect(stale.status).toBe(403)
      expect(message(stale)).toContain("expired")

      // 4. Another key's signature is not this installation's approval.
      const other = signWith(generateKeyPairSync("ed25519").privateKey, {
        approvalID: record.id,
        decision: "approve",
        fingerprint: record.fingerprint,
      })
      const forged = yield* call("POST", `/api/extension/approval/${record.id}/decide`, { decision: "approve", proof: other })
      expect(forged.status).toBe(403)

      // 5. A device credential may request an approval but never answer one, even with a valid proof.
      const token = ServerAuth.issue({ scope: { type: "project", projectID: "prj_synthetic", credentialId: "cred_agent" } }, config)
      expect(token).toBeString()
      const device = yield* call(
        "POST",
        `/api/extension/approval/${record.id}/decide`,
        { decision: "approve", proof: server.proof({ approvalID: record.id, decision: "approve", fingerprint: record.fingerprint }) },
        { authorization: `Basic ${Buffer.from(`openbots:${token}`).toString("base64")}` },
      )
      // A device credential is refused before its answer can be recorded (403 when it reaches the
      // handler, 404 when the project scope check rejects its location first). Either way it decides
      // nothing, which the pending record below proves.
      expect([403, 404]).toContain(device.status)

      // Nothing above decided anything: the record is still waiting for a person.
      const waiting = yield* pending()
      expect(waiting.find((item) => item.id === record.id)?.status).toBe("pending")

      // 6. The protected surface's answer is accepted and attributed to that surface, not the caller.
      const decided = yield* call("POST", `/api/extension/approval/${record.id}/decide`, {
        decision: "approve",
        proof: server.proof({ approvalID: record.id, decision: "approve", fingerprint: record.fingerprint }),
      })
      expect(decided.status).toBe(200)
      const view = (decided.body as { data: { status: string; decidedBy: string; requestedBy: string } }).data
      expect(view.status).toBe("approved")
      expect(view.decidedBy).toStartWith("human:")
      expect(view.decidedBy).not.toBe(view.requestedBy)

      // 6b. The approval is bound to the content that was reviewed: changing a file in the local plugin
      //     after approval invalidates it, so an approved folder cannot be swapped for different code.
      const second = yield* request()
      const bound = (second.body as { data: { id: string; fingerprint: string } }).data
      const bounded = yield* call("POST", `/api/extension/approval/${bound.id}/decide`, {
        decision: "approve",
        proof: server.proof({ approvalID: bound.id, decision: "approve", fingerprint: bound.fingerprint }),
      })
      expect(bounded.status).toBe(200)
      yield* Effect.promise(() =>
        fs.writeFile(path.join(plugin, "index.js"), 'export default { id: "fixture-plugin", setup() { throw new Error("changed") } }\n'),
      )
      const changed = yield* call("POST", "/api/plugin/install", {
        source: { type: "local", path: plugin },
        approval: bound.id,
      })
      expect(changed.status).toBe(409)

      // 7. The same answer cannot decide twice.
      const replay = yield* call("POST", `/api/extension/approval/${record.id}/decide`, {
        decision: "approve",
        proof: server.proof({ approvalID: record.id, decision: "approve", fingerprint: record.fingerprint }),
      })
      expect(replay.status).toBe(409)

      // 8. Refusals are durable evidence.
      const audit = yield* call("GET", "/api/extension/audit")
      const events = (audit.body as { data: { event: string; outcome: string }[] }).data
      expect(events.some((event) => event.event === "access.denied" && event.outcome === "denied")).toBe(true)
      expect(events.some((event) => event.event === "approval.granted" && event.outcome === "approved")).toBe(true)

      // 9. A server with no key refuses by default: a sidecar that lost its authority must not accept
      //    its caller's own answer.
      const configured = process.env.OPENBOTS_APPROVAL_AUTHORITY
      const optedIn = process.env.OPENBOTS_ALLOW_UNSIGNED_APPROVALS
      delete process.env.OPENBOTS_APPROVAL_AUTHORITY
      delete process.env.OPENBOTS_ALLOW_UNSIGNED_APPROVALS
      const unattended = yield* request()
      const unsignedRecord = (unattended.body as { data: { id: string } }).data
      const unconfigured = yield* call("POST", `/api/extension/approval/${unsignedRecord.id}/decide`, {
        decision: "approve",
      })
      expect(unconfigured.status).toBe(403)
      expect(message(unconfigured)).toContain("OPENBOTS_ALLOW_UNSIGNED_APPROVALS")
      expect((yield* pending()).find((view) => view.id === unsignedRecord.id)?.status).toBe("pending")

      // 10. A development server that opts in decides unsigned, and records that it was not signed so
      //     the answer is never mistaken for a verified approval.
      process.env.OPENBOTS_ALLOW_UNSIGNED_APPROVALS = "1"
      const optedDecision = yield* call("POST", `/api/extension/approval/${unsignedRecord.id}/decide`, {
        decision: "approve",
      })
      expect(optedDecision.status).toBe(200)
      const unsigned = (yield* pending()).find((view) => view.id === unsignedRecord.id)
      expect(unsigned?.status).toBe("approved")
      expect(unsigned?.decidedBy).toStartWith("unverified:owner:")

      //     The unsigned answer still binds the folder: code swapped in after it was given is refused.
      yield* Effect.promise(() =>
        fs.writeFile(path.join(plugin, "index.js"), 'export default { id: "fixture-plugin", setup() { throw new Error("swapped") } }\n'),
      )
      const swapped = yield* call("POST", "/api/plugin/install", {
        source: { type: "local", path: plugin },
        approval: unsignedRecord.id,
      })
      expect(swapped.status).toBe(409)
      delete process.env.OPENBOTS_ALLOW_UNSIGNED_APPROVALS
      if (configured !== undefined) process.env.OPENBOTS_APPROVAL_AUTHORITY = configured
      if (optedIn !== undefined) process.env.OPENBOTS_ALLOW_UNSIGNED_APPROVALS = optedIn
    }),
  60_000,
)
