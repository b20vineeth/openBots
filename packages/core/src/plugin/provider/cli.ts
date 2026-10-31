import { Effect, Schedule, Stream } from "effect"
import { define } from "@openbots/plugin/effect/plugin"
import { CliAgent } from "../../cli-agent.js"
import { Cli } from "../../cli.js"
import { Model } from "../../model.js"
import { Provider } from "../../provider.js"
import type { PluginInternal } from "../internal.js"

/**
 * Offers installed CLIs as chat agents.
 *
 * Only a CLI that is installed and whose adapter documents a non-interactive chat interface is
 * registered, so the model picker never offers a provider that would fail on the first message. A
 * signed-out CLI is withheld rather than shown broken; signing in re-registers it on the next
 * refresh.
 *
 * The catalog record carries the CLI id and nothing else: the executable, arguments, environment,
 * and approval policy are re-derived from machine-local settings every time a request runs.
 */
export const CliProviderPlugin = define({
  id: "opencode.provider.cli",
  effect: Effect.fn(function* (ctx) {
    const cli = yield* Cli.Service
    let entries: Array<{ readonly info: Cli.Info; readonly models: Model.Info[] }> = []
    let registered = new Set<Provider.ID>()
    let signature = ""

    yield* ctx.provider.transform((providers) => {
      const next = new Set(entries.map((entry) => Provider.ID.make(CliAgent.providerID(entry.info.id))))
      for (const id of registered) {
        if (!next.has(id)) providers.remove(id)
      }
      for (const entry of entries) {
        providers.add({
          info: {
            id: Provider.ID.make(CliAgent.providerID(entry.info.id)),
            name: entry.info.name,
            activation: "enabled",
            package: CliAgent.PACKAGE,
            settings: { cli: entry.info.id },
          },
          models: entry.models,
        })
      }
      registered = next
    })

    const refresh = Effect.fn("CliProvider.refresh")(function* (force: boolean) {
      const providers = yield* cli.list(force ? { refresh: true } : undefined)
      const usable = providers.filter(
        (provider) =>
          provider.installed &&
          provider.transport !== "none" &&
          provider.status !== "not_authenticated" &&
          provider.status !== "expired" &&
          provider.status !== "unsupported_version" &&
          provider.status !== "error",
      )
      const next = yield* Effect.forEach(
        usable,
        (info) =>
          cli.models(info.id).pipe(
            Effect.map((models) => ({
              info,
              models: models.models.map((model) => record(info, model)),
            })),
            Effect.orElseSucceed(() => ({ info, models: [] })),
          ),
        { concurrency: "unbounded" },
      )
      // A CLI without a documented model list has nothing the picker could select.
      const offered = next.filter((entry) => entry.models.length > 0)
      const key = offered
        .map((entry) => `${entry.info.id}:${entry.info.executablePath ?? ""}:${entry.info.version ?? ""}`)
        .sort()
        .join("|")
      if (key === signature && !force) return
      signature = key
      entries = offered
      yield* ctx.provider.reload()
    })

    yield* refresh(false).pipe(Effect.ignore)
    // Signing a CLI in or out happens outside the provider catalog, so the list is re-read on a
    // timer as well as on config changes.
    yield* refresh(true).pipe(Effect.repeat(Schedule.spaced("60 seconds")), Effect.ignore, Effect.forkScoped)
    yield* ctx.event
      .subscribe()
      .pipe(
        Stream.filter((event) => event.type === "config.updated"),
        Stream.runForEach(() => refresh(true)),
        Effect.ignore,
        Effect.forkScoped,
      )
  }),
}) satisfies PluginInternal.InternalPlugin

function record(info: Cli.Info, model: Cli.Models["models"][number]) {
  const id = Model.ID.make(model.id)
  return {
    ...Model.Info.default(Provider.ID.make(CliAgent.providerID(info.id)), id),
    name: model.name,
    modelID: id,
    // The CLI runs its own tools with its own approvals, so OpenBots advertises none and cannot
    // grant one on the CLI's behalf.
    capabilities: { tools: false, input: ["text"], output: ["text"] },
    limit: { context: model.contextWindow ?? 200_000, output: 32_000 },
  } satisfies Model.Info
}
