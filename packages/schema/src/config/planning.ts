export * as ConfigPlanning from "./planning.js"

import { Schema } from "effect"
import { optional, PositiveInt } from "../schema.js"

export class Info extends Schema.Class<Info>("ConfigPlanning.Info")({
  enabled: Schema.Boolean.pipe(optional).annotate({
    description: "Analyze multi-part requests into a proposed task plan before the agent starts. Defaults to true.",
  }),
  max_tasks: PositiveInt.pipe(optional).annotate({
    description:
      "Maximum number of tasks one request may be planned into. Requests that need more fall back to the single-agent path. Defaults to 12.",
  }),
}) {}
