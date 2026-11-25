import { expect, test } from "bun:test"
import { TextReader, Uint8ArrayWriter, ZipWriter } from "@zip.js/zip.js"
import { openDatabase } from "../storage/database"
import { readArchive } from "./archive"
import { ExtensionError } from "./error"
import { createManager } from "./manager"

const host = { platform: "windows", version: "2.0.20" } as const

/** A package as it arrives at the installer: real zip bytes, so archive checking really runs. */
async function packageOf(files: Readonly<Record<string, string>>) {
  const writer = new ZipWriter(new Uint8ArrayWriter(), { useWebWorkers: false })

  for (const [path, content] of Object.entries(files)) await writer.add(path, new TextReader(content))

  return writer.close()
}

type ManifestOverrides = {
  readonly version?: string
  readonly ui?: string
  readonly permissions?: readonly string[]
}

const manifest = (overrides: ManifestOverrides = {}) => ({
  schema: "openbots.gui-extension/1",
  id: "example.install-test",
  name: "Install Test",
  renderer: "renderer.js",
  imports: { renderer: [] },
  version: "1.0.0",
  ...overrides,
})

const contribution = (sections?: readonly object[]) => ({
  schema: "openbots.extension-ui/1",
  sections: sections ?? [
    {
      id: "connection",
      title: "Connection",
      fields: [{ key: "baseUrl", kind: "url", label: "Base URL", required: true }],
    },
  ],
})

const archive = (value: ManifestOverrides = {}, files: Readonly<Record<string, string>> = {}) =>
  packageOf({
    "manifest.json": JSON.stringify(manifest(value)),
    "renderer.js": "module.exports = {}",
    ...files,
  })

/** The refusal an archive or install raises, so its code and message can be asserted. */
async function refusalOf(pending: Promise<unknown>) {
  const failure = await pending.then(
    () => undefined,
    (error: ExtensionError) => error,
  )

  expect(failure).toBeInstanceOf(ExtensionError)

  // SAFETY: asserted immediately above; the assertion only narrows for the code and message reads.
  return failure as ExtensionError
}

test("an archive carrying a validated contribution is accepted", async () => {
  const read = await readArchive(
    await archive(
      { ui: "ui.json", permissions: ["http.request"] },
      { "ui.json": JSON.stringify(contribution()) },
    ),
  )

  expect(read.manifest.ui).toBe("ui.json")
  expect(read.files.some((file) => file.path === "ui.json")).toBe(true)
})

test("an archive whose contribution does not decode is refused", async () => {
  const error = await refusalOf(
    readArchive(
      await archive(
        { ui: "ui.json" },
        { "ui.json": JSON.stringify({ schema: "other/1", sections: [] }) },
      ),
    ),
  )

  expect(error.code).toBe("invalidManifest")
  expect(error.message).toBe("ui.json")
})

test("an archive whose contribution asks for an undeclared permission is refused", async () => {
  const error = await refusalOf(
    readArchive(
      await archive(
        { ui: "ui.json" },
        {
          "ui.json": JSON.stringify(
            contribution([
              {
                id: "connection",
                title: "Connection",
                fields: [],
                actions: [{ id: "probe", label: "Probe", permission: "http.request", operation: "probe" }],
              },
            ]),
          ),
        },
      ),
    ),
  )

  expect(error.code).toBe("invalidManifest")
  expect(error.message).toContain("manifest does not declare")
})

test("an archive that names a contribution it does not ship is refused", async () => {
  const error = await refusalOf(readArchive(await archive({ ui: "ui.json" })))

  expect(error.code).toBe("invalidManifest")
  expect(error.message).toBe("ui.json")
})

test("a fresh install enables the extension", async () => {
  const database = openDatabase(":memory:")
  const manager = createManager(database.db, () => false, [], host)

  await manager.install(await archive())

  expect(manager.enabled("example.install-test")).toBe(true)
  database.close()
})

test("an update keeps a disabled extension disabled", async () => {
  const database = openDatabase(":memory:")
  const manager = createManager(database.db, () => false, [], host)

  await manager.install(await archive({ version: "1.0.0" }))
  manager.setEnabled("example.install-test", false)
  await manager.install(await archive({ version: "1.1.0" }))

  expect(manager.installed()[0]?.manifest?.version).toBe("1.1.0")
  expect(manager.enabled("example.install-test")).toBe(false)
  database.close()
})

test("an update refuses to replace a newer installation and leaves it intact", async () => {
  const database = openDatabase(":memory:")
  const manager = createManager(database.db, () => false, [], host)

  await manager.install(await archive({ version: "2.0.0" }))

  const error = await refusalOf(manager.install(await archive({ version: "1.9.0" })))

  expect(error.code).toBe("incompatibleVersion")
  expect(manager.installed()[0]?.manifest?.version).toBe("2.0.0")
  database.close()
})
