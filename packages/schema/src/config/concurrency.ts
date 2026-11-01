export * as ConfigConcurrency from "./concurrency.js"

import { Schema } from "effect"
import { optional, PositiveInt } from "../schema.js"

export class Info extends Schema.Class<Info>("ConfigConcurrency.Info")({
  max_agents: Schema.Union([PositiveInt, Schema.Literal("auto")])
    .pipe(optional)
    .annotate({
      description:
        'Maximum subagents that may run at once in this project. "auto" derives the limit from available memory, CPUs, and running shell commands. Defaults to auto.',
    }),
  low_memory: Schema.Boolean.pipe(optional).annotate({
    description:
      "Keep at most two subagents running at once. Enabled automatically when the machine has 8 GiB of memory or less.",
  }),
  providers: Schema.Record(Schema.String, PositiveInt).pipe(optional).annotate({
    description:
      "Maximum subagents running at once per provider ID. Providers that are not listed are not capped, so one provider's limit never throttles another.",
  }),
}) {}
