import { Cli } from "@openbots/core/cli"
import { InvalidRequestError } from "@openbots/protocol/errors"
import { Effect } from "effect"
import { HttpApiBuilder, HttpApiSchema } from "effect/http-api"
import { Api } from "../api"

const invalid = (error: { message: string }, kind: string) =>
  new InvalidRequestError({ message: error.message, kind })

export const CliHandler = HttpApiBuilder.group(Api, "server.cli", (handlers) =>
  Effect.gen(function* () {
    // Acquire once at group build. Acquiring Cli.Service inside an endpoint handler records it as a
    // request-level marker (HttpRouter.Request<"Requires", Cli.Service>) that only request-scoped
    // services discharge, which leaks an unsatisfiable requirement into createRoutes and therefore
    // into every caller of ServerProcess.start and ServerFetch.make.
    const cli = yield* Cli.Service
    return handlers
      .handle("cli.list", (ctx) =>
        cli
          .list({ refresh: ctx.query.refresh === "1" })
          .pipe(Effect.map((data) => ({ data }))),
      )
      .handle("cli.configure", (ctx) =>
        cli.configure({ id: ctx.params.cliID, config: ctx.payload }).pipe(
          Effect.map((data) => ({ data })),
          Effect.catch((error) => {
            if (error._tag === "Cli.NotFound")
              return Effect.fail(invalid({ message: `Unknown CLI: ${error.id}` }, "cli_not_found"))
            if (error._tag === "Cli.InvalidExecutable") return Effect.fail(invalid(error, "cli_invalid_executable"))
            return Effect.fail(invalid(error, "cli_unsupported"))
          }),
        ),
      )
      .handle("cli.remove", (ctx) =>
        cli.remove({ id: ctx.params.cliID }).pipe(
          Effect.as(HttpApiSchema.NoContent.make()),
          Effect.catch((error) =>
            Effect.fail(
              invalid(
                { message: error._tag === "Cli.NotFound" ? `Unknown CLI: ${error.id}` : error.message },
                error._tag === "Cli.NotFound" ? "cli_not_found" : "cli_unsupported",
              ),
            ),
          ),
        ),
      )
      .handle("cli.login.start", (ctx) =>
        cli.login({ id: ctx.params.cliID }).pipe(
          Effect.map((data) => ({ data })),
          Effect.catch((error) => {
            if (error._tag === "Cli.NotFound")
              return Effect.fail(invalid({ message: `Unknown CLI: ${error.id}` }, "cli_not_found"))
            if (error._tag === "Cli.Unsupported") return Effect.fail(invalid(error, "cli_unsupported"))
            return Effect.fail(invalid(error, "cli_authentication"))
          }),
        ),
      )
      .handle("cli.login.status", (ctx) =>
        cli
          .status({ id: ctx.params.cliID, attemptID: ctx.params.attemptID })
          .pipe(
            Effect.map((data) => ({ data })),
            Effect.catch((error) =>
              Effect.fail(
                invalid({ message: `Login attempt not found: ${error.attemptID}` }, "cli_attempt_not_found"),
              ),
            ),
          ),
      )
      .handle("cli.login.cancel", (ctx) =>
        cli
          .cancel({ id: ctx.params.cliID, attemptID: ctx.params.attemptID })
          .pipe(Effect.as(HttpApiSchema.NoContent.make())),
      )
      .handle("cli.models", (ctx) =>
        cli.models(ctx.params.cliID).pipe(
          Effect.map((data) => ({ data })),
          Effect.catch((error) =>
            Effect.fail(invalid({ message: `Unknown CLI: ${error.id}` }, "cli_not_found")),
          ),
        ),
      )
  }),
)
