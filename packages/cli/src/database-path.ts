import path from "node:path"
import { openbots_CHANNEL } from "./version"

export function databasePath(data: string) {
  const filename =
    process.env.openbots_DB ??
    (["latest", "dev", "beta", "next", "prod"].includes(openbots_CHANNEL) ||
    process.env.openbots_DISABLE_CHANNEL_DB === "1" ||
    process.env.openbots_DISABLE_CHANNEL_DB === "true"
      ? "openbots.db"
      : `openbots-${openbots_CHANNEL.replace(/[^a-zA-Z0-9._-]/g, "-")}.db`)
  return filename === ":memory:" ? filename : path.resolve(data, filename)
}
