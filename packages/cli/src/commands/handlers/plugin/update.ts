import { EOL } from "node:os"
import { Cause, Effect, Exit, Option } from "effect"
import { Npm } from "@openbots/util/npm"
import { Commands } from "../../commands"
import { Runtime } from "../../../framework/runtime"
import { inspect } from "./inventory"

export default Runtime.handler(
  Commands.commands.plugin.commands.update,
  Effect.fn("cli.plugin.update")(function* (input) {
    const result = yield* inspect(Option.getOrUndefined(input.target))
    for (const item of result.items) {
      if (!item.error) continue
      process.stderr.write(`Failed to check ${item.runtime} plugin "${item.name}": ${item.error}${EOL}`)
    }
    const selected = result.items.filter((item) => item.outdated)
    if (!selected.length) {
      process.stdout.write("No plugin updates available" + EOL)
      if (result.items.some((item) => item.error)) process.exitCode = 1
      return
    }

    const npm = yield* Npm.Service
    const updated = yield* Effect.forEach(
      selected,
      (item) =>
        (item.runtime === "Server"
          ? Effect.promise(async () => {
              // A shell command cannot prove a person answered, and this process is exactly what an
              // agent can drive. It asks for the record and waits for the desktop, which holds the
              // key: nothing here can answer its own request, and the update still runs once the
              // person has answered.
              const requested = await result.client.plugin.approval({
                location: result.location,
                action: "update",
                target: item.target,
              })
              const answered = await waitForAnswer(result, requested.data.id, item.name)

              if (!answered) {
                throw new Error(
                  `Updating a plugin needs a person's approval, and only the OpenBots desktop app can give it. ` +
                    `Request ${requested.data.id} is still pending there; approve it and run this command again.`,
                )
              }

              await result.client.plugin.update({
                location: result.location,
                targets: [item.target],
                approvals: { [item.target]: requested.data.id },
              })
            })
          : npm.update(item.target).pipe(Effect.asVoid)
        ).pipe(
          Effect.exit,
          Effect.map((result) => ({ item, result })),
        ),
      { concurrency: "unbounded" },
    )
    for (const item of updated) {
      if (Exit.isSuccess(item.result)) {
        process.stdout.write(`Updated ${item.item.runtime} plugin "${item.item.name}"${EOL}`)
        continue
      }
      process.stderr.write(
        `Failed to update ${item.item.runtime} plugin "${item.item.name}": ${Cause.pretty(item.result.cause)}${EOL}`,
      )
      process.exitCode = 1
    }
  }),
)

/**
 * How long the terminal waits for the desktop's answer before it reports the record as pending.
 *
 * The desktop surface gives a person 90 seconds to answer, so waiting less than that would report
 * "still pending" on a dialog someone is reading. The extra margin covers the poll interval and the
 * round trip that follows the answer; the record's own 15-minute lifetime is the real ceiling.
 */
const attempts = 60

const interval = 2_500

/**
 * Watches the approval this command created until the person answers it in the desktop app.
 *
 * The wait is bounded: the approval itself stays valid for its own lifetime, but a terminal that sat
 * on it forever would hide a person who is not there, so the command reports the pending record and
 * exits instead. Denial, cancellation and expiry are reported as a refusal, never retried silently.
 */
async function waitForAnswer(
  result: Effect.Success<ReturnType<typeof inspect>>,
  approvalID: string,
  name: string,
) {
  for (let attempt = 0; attempt < attempts; attempt++) {
    const listed = await result.client["server.extension"].approval.list({ location: result.location })
    const record = listed.data.find((view: { readonly id: string; readonly status: string }) => view.id === approvalID)

    if (!record) throw new Error(`Approval ${approvalID} no longer exists, so "${name}" was not updated.`)
    if (record.status === "approved") return true

    if (record.status !== "pending") {
      throw new Error(`Approval ${approvalID} for "${name}" was ${record.status}, so nothing was updated.`)
    }

    if (attempt === 0)
      process.stdout.write(`Waiting for approval ${approvalID} for "${name}" in the OpenBots desktop app…${EOL}`)
    await Bun.sleep(interval)
  }

  return false
}
