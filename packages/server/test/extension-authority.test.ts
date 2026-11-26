import fs from "node:fs/promises"
import path from "node:path"
import { generateKeyPairSync, sign as signMessage } from "node:crypto"
import { expect } from "bun:test"
import { Effect, Option } from "effect"
import { ServerAuth } from "@openbots/server/auth"
import { tmpdir } from "../../core/test/fixture/tmpdir"
import { it } from "../../core/test/lib/effect"
import { startServer, startSurface } from "./fixture/server"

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
      // With no surface reachable there is nobody to ask, so the claim is refused rather than recorded.
      expect(message(asserted)).toContain("OPENBOTS_APPROVAL_SURFACE")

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

      // 9. A client that cannot show the confirmation has no proof of its own: the server asks the
      //    local approval surface, which holds the key and answers for exactly this record.
      const asked = yield* request()
      const askedRecord = (asked.body as { data: { id: string } }).data
      const signed = startSurface(server.proof)
      try {
        const surfaceAnswer = yield* call("POST", `/api/extension/approval/${askedRecord.id}/decide`, {
          decision: "approve",
        })
        expect(surfaceAnswer.status).toBe(200)
        const recorded = (yield* pending()).find((view) => view.id === askedRecord.id)
        expect(recorded?.status).toBe("approved")
        expect(recorded?.decidedBy).toStartWith("human:")
      } finally {
        signed.stop(true)
        delete process.env.OPENBOTS_APPROVAL_SURFACE
        delete process.env.OPENBOTS_APPROVAL_SURFACE_TOKEN
      }

      // 10. With no surface there is nobody to ask: the answer is refused and the record stays open,
      //     which is what a sidecar that lost its surface does instead of trusting the caller.
      const orphaned = yield* request()
      const orphanedRecord = (orphaned.body as { data: { id: string } }).data
      const noSurface = yield* call("POST", `/api/extension/approval/${orphanedRecord.id}/decide`, {
        decision: "approve",
      })
      expect(noSurface.status).toBe(403)
      expect(message(noSurface)).toContain("OPENBOTS_APPROVAL_SURFACE")
      expect((yield* pending()).find((view) => view.id === orphanedRecord.id)?.status).toBe("pending")

      // 11. A person dismissing the confirmation withdraws the record instead of approving it.
      const dismissing = startSurface(server.proof, "cancel")
      const cancelledRequest = yield* request()
      const cancelledRecord = (cancelledRequest.body as { data: { id: string } }).data
      const dismissed = yield* call("POST", `/api/extension/approval/${cancelledRecord.id}/decide`, {
        decision: "approve",
      })
      expect(dismissed.status).toBe(403)
      expect(message(dismissed)).toContain("not approved")
      expect((yield* pending()).find((view) => view.id === cancelledRecord.id)?.status).toBe("cancelled")
      dismissing.stop(true)

      // 12. An answer the surface returns still has to verify: a signature that covers nothing is refused.
      const lying = startSurface(server.proof, "bogus")
      const lied = yield* request()
      const liedRecord = (lied.body as { data: { id: string } }).data
      const rejected = yield* call("POST", `/api/extension/approval/${liedRecord.id}/decide`, {
        decision: "approve",
      })
      expect(rejected.status).toBe(403)
      expect(message(rejected)).toContain("does not cover")
      lying.stop(true)
      delete process.env.OPENBOTS_APPROVAL_SURFACE
      delete process.env.OPENBOTS_APPROVAL_SURFACE_TOKEN

      // 13. The authority this process started with cannot be removed at runtime, so nothing running
      //     inside the server can downgrade the check.
      const configured = process.env.OPENBOTS_APPROVAL_AUTHORITY
      delete process.env.OPENBOTS_APPROVAL_AUTHORITY
      const unsealed = yield* request()
      const unsealedRecord = (unsealed.body as { data: { id: string } }).data
      const stillRefused = yield* call("POST", `/api/extension/approval/${unsealedRecord.id}/decide`, {
        decision: "approve",
      })
      expect(stillRefused.status).toBe(403)
      expect(message(stillRefused)).toContain("OPENBOTS_APPROVAL_SURFACE")
      if (configured !== undefined) process.env.OPENBOTS_APPROVAL_AUTHORITY = configured
    }),
  60_000,
)

/**
 * A server whose approval authority is missing or unusable refuses every decision. There is no
 * compatibility mode left to turn on: an unkeyed sidecar decides nothing, whatever the caller claims
 * and even when the caller carries a signature the server has no key to check.
 */
it.live(
  "a server with no usable approval authority refuses instead of deciding unsigned",
  () =>
    Effect.gen(function* () {
      const tmp = yield* Effect.acquireDisposable(Effect.promise(() => tmpdir("openbots-extension-authority-none-")))
      const plugin = path.join(tmp.path, "fixture-plugin")
      yield* Effect.promise(() => fs.mkdir(plugin, { recursive: true }))
      yield* Effect.promise(() =>
        Promise.all([
          fs.writeFile(
            path.join(plugin, "package.json"),
            JSON.stringify({
              name: "fixture-plugin",
              version: "1.0.0",
              type: "module",
              main: "./index.js",
              exports: { ".": "./index.js", "./server": "./index.js" },
            }),
          ),
          fs.writeFile(path.join(plugin, "index.js"), 'export default { id: "fixture-plugin", setup() {} }\n'),
        ]),
      )

      const check = (mode: "missing" | "invalid", why: string) =>
        Effect.gen(function* () {
          const global = path.join(tmp.path, mode)
          yield* Effect.promise(() => fs.mkdir(global, { recursive: true }))
          const server = yield* startServer(global, mode)
          const call = (method: string, pathname: string, body?: unknown) =>
            Effect.promise(async () => {
              const response = await fetch(new URL(pathname, server.base), {
                method,
                headers: { ...server.headers, ...(body === undefined ? {} : { "content-type": "application/json" }) },
                body: body === undefined ? undefined : JSON.stringify(body),
              })
              const text = await response.text()
              return { status: response.status, body: text ? (JSON.parse(text) as Record<string, unknown>) : undefined }
            })
          const message = (response: { body?: Record<string, unknown> }) => String(response.body?.message ?? "")

          const requested = yield* call("POST", "/api/plugin/approval", {
            action: "install",
            source: { type: "local", path: plugin },
          })
          expect(requested.status).toBe(200)
          const record = (requested.body as { data: { id: string; fingerprint: string } }).data

          // The owner credentials that asked are not an answer.
          const asserted = yield* call("POST", `/api/extension/approval/${record.id}/decide`, { decision: "approve" })
          expect(asserted.status).toBe(403)
          expect(message(asserted)).toContain(why)

          // Nor is a signature: with no key there is nothing to check it against, so it is refused too.
          const signed = yield* call("POST", `/api/extension/approval/${record.id}/decide`, {
            decision: "approve",
            proof: server.proof({ approvalID: record.id, decision: "approve", fingerprint: record.fingerprint }),
          })
          expect(signed.status).toBe(403)
          expect(message(signed)).toContain(why)

          const list = yield* call("GET", "/api/extension/approval")
          const view = (list.body as { data: { id: string; status: string }[] }).data.find((item) => item.id === record.id)
          expect(view?.status).toBe("pending")
        })

      yield* check("missing", "OPENBOTS_APPROVAL_AUTHORITY")
      yield* check("invalid", "not a valid Ed25519 public key")
    }),
  60_000,
)
