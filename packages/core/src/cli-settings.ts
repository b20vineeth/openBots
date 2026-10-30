export * as CliSettings from "./cli-settings.js"

import { Cli } from "@openbots/schema/cli"
import { Effect, FileSystem, Path, Schema } from "effect"

/**
 * Machine-local CLI provider settings, kept out of project config because an executable path
 * describes one computer. Writes go through a temporary file and a rename so a crash mid-write
 * cannot truncate the previous settings.
 */
const decode = Schema.decodeUnknownSync(Cli.Settings)

export const filename = "cli-providers.json"

const empty = { providers: {} } satisfies Cli.Settings

export const read = (fs: FileSystem.FileSystem, file: string) =>
  Effect.gen(function* () {
    const text = yield* fs.readFileString(file).pipe(Effect.orElseSucceed(() => ""))
    if (!text.trim()) return empty

    // A hand-edited or partially written file must not take the provider list down with it.
    return yield* Effect.try(() => decode(JSON.parse(text))).pipe(Effect.orElseSucceed(() => empty))
  })

/** Callers treat a failed settings write as a server fault; it must never discard the old file. */
export const write = (fs: FileSystem.FileSystem, path: Path.Path, file: string, settings: Cli.Settings) =>
  Effect.gen(function* () {
    const temporary = `${file}.${crypto.randomUUID()}.tmp`
    yield* fs.makeDirectory(path.dirname(file), { recursive: true })
    yield* fs.writeFileString(temporary, `${JSON.stringify(settings, null, 2)}\n`)
    yield* fs.rename(temporary, file)
  }).pipe(Effect.orDie)
