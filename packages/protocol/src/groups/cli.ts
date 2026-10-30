import { Cli } from "@openbots/schema/cli"
import { Schema } from "effect"
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema, OpenApi } from "effect/http-api"
import { InvalidRequestError } from "../errors.js"

// CLI inspection is host-scoped: it reports executables and sessions on the machine running the
// server, so it takes no Location and never stores credentials.
export const CliGroup = HttpApiGroup.make("server.cli")
  .add(
    HttpApiEndpoint.get("cli.list", "/api/cli", {
      query: Schema.Struct({ refresh: Schema.optional(Schema.Literal("1")) }),
      success: Schema.Struct({ data: Schema.Array(Cli.Info) }),
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "cli.list",
        summary: "List CLI providers",
        description:
          "Detect supported provider CLIs, their versions, and whether their documented authentication status command reports an active session.",
      }),
    ),
  )
  .add(
    HttpApiEndpoint.put("cli.configure", "/api/cli/:cliID/config", {
      params: { cliID: Cli.ProviderID },
      payload: Cli.ConfigureInput,
      success: Schema.Struct({ data: Cli.Info }),
      error: InvalidRequestError,
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "cli.configure",
        summary: "Configure a CLI provider",
        description:
          "Save an executable path, command arguments, or a custom provider definition. An empty executable clears the manual path so detection returns to PATH.",
      }),
    ),
  )
  .add(
    HttpApiEndpoint.delete("cli.remove", "/api/cli/:cliID", {
      params: { cliID: Cli.ProviderID },
      success: HttpApiSchema.NoContent,
      error: InvalidRequestError,
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "cli.remove",
        summary: "Remove a custom CLI provider",
        description: "Delete a user-defined provider. Built-in adapters cannot be removed.",
      }),
    ),
  )
  .add(
    HttpApiEndpoint.post("cli.login.start", "/api/cli/:cliID/login", {
      params: { cliID: Cli.ProviderID },
      success: Schema.Struct({ data: Cli.Attempt }),
      error: InvalidRequestError,
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "cli.login.start",
        summary: "Start CLI login",
        description: "Start the provider's documented login command as a controlled child process.",
      }),
    ),
  )
  .add(
    HttpApiEndpoint.get("cli.login.status", "/api/cli/:cliID/login/:attemptID", {
      params: { cliID: Cli.ProviderID, attemptID: Cli.AttemptID },
      success: Schema.Struct({ data: Cli.AttemptStatus }),
      error: InvalidRequestError,
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "cli.login.status",
        summary: "Get CLI login status",
        description: "Poll a CLI login attempt and verify the resulting session with the CLI's own status command.",
      }),
    ),
  )
  .add(
    HttpApiEndpoint.delete("cli.login.cancel", "/api/cli/:cliID/login/:attemptID", {
      params: { cliID: Cli.ProviderID, attemptID: Cli.AttemptID },
      success: HttpApiSchema.NoContent,
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "cli.login.cancel",
        summary: "Cancel CLI login",
        description: "Terminate a CLI login process and release its attempt.",
      }),
    ),
  )
  .add(
    HttpApiEndpoint.get("cli.models", "/api/cli/:cliID/models", {
      params: { cliID: Cli.ProviderID },
      success: Schema.Struct({ data: Cli.Models }),
      error: InvalidRequestError,
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "cli.models",
        summary: "List CLI models",
        description:
          "Return the CLI's documented model discovery result. Catalog entries are marked unverified because no supported CLI documents a machine-readable model list.",
      }),
    ),
  )
  .annotateMerge(
    OpenApi.annotations({
      title: "cli",
      description: "Local provider CLI detection, login, and model discovery.",
    }),
  )
