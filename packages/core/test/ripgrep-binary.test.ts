import { afterAll, describe, expect, test } from "bun:test"
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import os from "node:os"
import path from "node:path"
import { Effect } from "effect"
import { Global } from "@openbots/util/global"
import { AppNodeBuilder } from "@openbots/core/effect/app-node-builder"
import { Location } from "@openbots/core/location"
import { Ripgrep } from "@openbots/core/ripgrep"
import { extractArchive, extractedExecutable, sha256 } from "@openbots/core/ripgrep/archive"
import binding from "@openbots/core/ripgrep/binding"
import { RipgrepBinary } from "@openbots/core/ripgrep/binary"
import { cacheKey, executableName, targetFor, VERSION, type Release } from "@openbots/core/ripgrep/release"
import { RelativePath } from "@openbots/core/schema"
import { tempGlobalLayer } from "./fixture/global"
import { tempLocationLayer } from "./fixture/location"
import { tmpdirScoped } from "./fixture/tmpdir"
import { testEffect } from "./lib/effect"

const root = mkdtempSync(path.join(os.tmpdir(), "openbots-ripgrep-binary-"))
const cache = path.join(root, "cache")
const workspace = path.join(root, "workspace")
const it = testEffect(RipgrepBinary.configured({ bin: cache, workspace }))

afterAll(() => rmSync(root, { recursive: true, force: true }))

const ENVIRONMENT = ["openbots_RIPGREP_PATH", "openbots_RIPGREP_DOWNLOAD", "openbots_CLIENT", "PATH"] as const

/** Resolution reads the environment, so every test states the environment it depends on and restores it. */
function environment(input: Partial<Record<(typeof ENVIRONMENT)[number], string | undefined>>) {
  const previous = Object.fromEntries(ENVIRONMENT.map((key) => [key, process.env[key]]))
  for (const key of ENVIRONMENT) {
    if (key in input) {
      const value = input[key]
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  }
  return () =>
    Effect.sync(() => {
      for (const key of ENVIRONMENT) {
        const value = previous[key]
        if (value === undefined) delete process.env[key]
        else process.env[key] = value
      }
    })
}

function executable(directory: string, contents: string) {
  const file = path.join(directory, executableName(process.platform))
  mkdirSync(directory, { recursive: true })
  writeFileSync(file, contents)
  if (process.platform !== "win32") chmodSync(file, 0o755)
  return file
}

/** The release this platform resolves. */
const pinnedTarget = targetFor(process.platform, process.arch)!

/**
 * The audited executable a packaged build embeds, if this checkout has already resolved it. A
 * successful install can only be exercised with these bytes, because `install()` refuses anything that
 * is not the pinned release, so tests that need it are conditional on its presence.
 */
const auditedExecutable = extractedExecutable(
  path.join(import.meta.dirname, "..", "..", "cli", ".cache", "ripgrep", VERSION, pinnedTarget.triple, "extracted"),
  pinnedTarget,
)
const auditedBinding = { path: auditedExecutable, version: VERSION, sha256: pinnedTarget.executable }

/** Only a binding can supply ripgrep, so a result that is neither `not_found` nor a cache hit came from it. */
const WITHOUT_RIPGREP = { PATH: "", openbots_RIPGREP_PATH: undefined, openbots_RIPGREP_DOWNLOAD: undefined }

/** Resolves through one isolated service instance, so a test can hold several configurations at once. */
function resolveFailure(input: RipgrepBinary.Options) {
  return Effect.gen(function* () {
    const binary = yield* RipgrepBinary.Service
    return yield* Effect.flip(binary.filepath)
  }).pipe(Effect.provide(RipgrepBinary.configured(input)), Effect.runPromise)
}

function resolveFilepath(input: RipgrepBinary.Options) {
  return Effect.gen(function* () {
    const binary = yield* RipgrepBinary.Service
    return yield* binary.filepath
  }).pipe(Effect.provide(RipgrepBinary.configured(input)), Effect.runPromise)
}

/** Runs a resolution check with a fixed environment, restoring it even when the check throws. */
async function isolated(
  input: Partial<Record<(typeof ENVIRONMENT)[number], string | undefined>>,
  body: () => Promise<void>,
) {
  const restore = environment(input)
  try {
    await body()
  } finally {
    Effect.runSync(restore())
  }
}

/**
 * Runs several resolutions through one service instance, so whatever it memoizes is that instance's
 * own — the situation a long-lived server is in, and the one a cached failure would never leave.
 */
function inOneInstance<A, E>(
  input: RipgrepBinary.Options,
  steps: (filepath: Effect.Effect<string, RipgrepBinary.UnavailableError>) => Effect.Effect<A, E>,
) {
  return Effect.gen(function* () {
    const binary = yield* RipgrepBinary.Service
    return yield* steps(binary.filepath)
  }).pipe(Effect.provide(RipgrepBinary.configured(input)), Effect.runPromise)
}

/**
 * Instruments the runtime download boundary: `download()` calls the global `fetch`, so every outbound
 * attempt is recorded and refused instead of reaching GitHub. `refuseNetwork` in ./lib/effect refuses
 * `FetchHttpClient` instead, which this module never uses, so it cannot observe this boundary.
 */
function offlineNetwork() {
  const original = globalThis.fetch
  const attempts: string[] = []
  globalThis.fetch = Object.assign(
    (input: string | URL | Request) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url
      attempts.push(url)
      return Promise.reject(new Error(`network disabled for WP-02 R06: ${url}`))
    },
    { preconnect: original.preconnect },
  )
  return { attempts, restore: () => void (globalThis.fetch = original) }
}

describe("RipgrepBinary", () => {
  it.effect("uses an explicit packaged path", () => {
    const file = executable(path.join(root, "packaged"), "explicit")
    const restore = environment({ openbots_RIPGREP_PATH: file, PATH: "" })
    return Effect.gen(function* () {
      const binary = yield* RipgrepBinary.Service
      expect(yield* binary.filepath).toBe(realpathSync(file))
    }).pipe(Effect.ensuring(restore()))
  })

  it.effect("refuses an executable inside the workspace it would search", () => {
    const file = executable(path.join(workspace, "tools"), "planted")
    const restore = environment({ openbots_RIPGREP_PATH: file, PATH: "" })
    return Effect.gen(function* () {
      const binary = yield* RipgrepBinary.Service
      const error = yield* Effect.flip(binary.filepath)
      expect(error.reason).toBe("not_found")
      expect(error.searched).toContain(`openbots_RIPGREP_PATH: ${file}`)
    }).pipe(Effect.ensuring(restore()))
  })

  it.effect("rejects a cache entry whose bytes are not the pinned release", () => {
    const target = targetFor(process.platform, process.arch)!
    executable(path.join(cache, "ripgrep", cacheKey(target)), "corrupt")
    const restore = environment({ PATH: "", openbots_RIPGREP_PATH: undefined, openbots_RIPGREP_DOWNLOAD: undefined })
    return Effect.gen(function* () {
      const binary = yield* RipgrepBinary.Service
      const error = yield* Effect.flip(binary.filepath)
      expect(error.reason).toBe("not_found")
      expect(error.message).toContain("verified cache")
      expect(error.hint).toContain("openbots_RIPGREP_PATH")
    }).pipe(Effect.ensuring(restore()))
  })

  it.effect("never downloads without an explicit opt-in", () => {
    const restore = environment({
      PATH: "",
      openbots_RIPGREP_PATH: undefined,
      openbots_RIPGREP_DOWNLOAD: undefined,
      openbots_CLIENT: undefined,
    })
    return Effect.gen(function* () {
      const binary = yield* RipgrepBinary.Service
      const error = yield* Effect.flip(binary.filepath)
      expect(error.reason).toBe("not_found")
      expect(error.searched).not.toContain("download: openbots_RIPGREP_DOWNLOAD=1")
    }).pipe(Effect.ensuring(restore()))
  })

  it.effect("refuses the development download inside the desktop application", () => {
    const restore = environment({
      PATH: "",
      openbots_RIPGREP_PATH: undefined,
      openbots_RIPGREP_DOWNLOAD: "1",
      openbots_CLIENT: "desktop",
    })
    return Effect.gen(function* () {
      const binary = yield* RipgrepBinary.Service
      const error = yield* Effect.flip(binary.filepath)
      expect(error.reason).toBe("download_disabled")
      expect(error.hint).toContain("never download")
    }).pipe(Effect.ensuring(restore()))
  })
})

describe("injectable binding", () => {
  test("resolves through an injected binding", () =>
    isolated(WITHOUT_RIPGREP, async () => {
      const injected = {
        path: executable(path.join(root, "binding", "stale"), "not the audited release"),
        version: "0.0.1",
        sha256: "0".repeat(64),
      }
      const error = await resolveFailure({ bin: path.join(root, "binding-cache", "stale"), workspace, binding: injected })
      expect(error.reason).toBe("checksum_mismatch")
      expect(error.message).toContain("0.0.1")
    }))

  test("verifies an injected executable's bytes before installing it", () =>
    isolated(WITHOUT_RIPGREP, async () => {
      const target = targetFor(process.platform, process.arch)!
      const bin = path.join(root, "binding-cache", "bytes")
      const source = executable(path.join(root, "binding", "bytes"), "not the audited release")
      const error = await resolveFailure({
        bin,
        workspace,
        binding: { path: source, version: VERSION, sha256: target.executable },
      })
      // The injection reached the install step, which refused the bytes and left the cache untouched.
      expect(error.message).toContain(source)
      expect(existsSync(path.join(bin, "ripgrep", cacheKey(target), executableName(process.platform)))).toBe(false)
    }))

  test("falls through when no binding is supplied", () =>
    isolated(WITHOUT_RIPGREP, async () => {
      const error = await resolveFailure({ bin: path.join(root, "binding-cache", "absent"), workspace })
      expect(error.reason).toBe("not_found")
    }))

  test("defaults to the compile-time binding", () =>
    isolated(WITHOUT_RIPGREP, async () => {
      // A source checkout has no compile-time binding, so an explicit `undefined` must behave exactly
      // like omitting the field; a packaged build resolves its embedded copy either way.
      const [explicit, omitted] = await Promise.all([
        resolveFailure({ bin: path.join(root, "binding-cache", "default-a"), workspace, binding }),
        resolveFailure({ bin: path.join(root, "binding-cache", "default-b"), workspace }),
      ])
      expect(omitted.reason).toBe(explicit.reason)
      expect(omitted.searched).toEqual(explicit.searched)
    }))

  test("keeps injected configurations independent in one process", () =>
    isolated(WITHOUT_RIPGREP, async () => {
      const first = {
        path: executable(path.join(root, "binding", "first"), "first"),
        version: "0.0.1",
        sha256: "1".repeat(64),
      }
      const second = {
        path: executable(path.join(root, "binding", "second"), "second"),
        version: "0.0.2",
        sha256: "2".repeat(64),
      }
      const injectedFirst = await resolveFailure({ bin: path.join(root, "binding-cache", "first"), workspace, binding: first })
      const omitted = await resolveFailure({ bin: path.join(root, "binding-cache", "omitted"), workspace })
      const injectedSecond = await resolveFailure({ bin: path.join(root, "binding-cache", "second"), workspace, binding: second })

      expect(injectedFirst.reason).toBe("checksum_mismatch")
      expect(injectedFirst.message).toContain("0.0.1")
      // The omitted configuration never saw either injection, so the default is still in force.
      expect(omitted.reason).toBe("not_found")
      expect(injectedSecond.reason).toBe("checksum_mismatch")
      expect(injectedSecond.message).toContain("0.0.2")
    }))

  /** R05: the metadata gate, reached through the seam so no build or packaged artifact is involved. */
  describe("rejects a binding that is not the audited release", () => {
    const audited = pinnedTarget.executable
    // Not a plausible pin, so it cannot collide with a real release hash.
    const stale = "f".repeat(64)
    const cacheFor = (label: string) => path.join(root, "binding-cache", "mismatch", label)

    /** Everything a mismatch must report, for whichever of version or hash is wrong. */
    function expectMismatch(error: RipgrepBinary.UnavailableError, binding: { path: string; version: string }) {
      expect(error).toBeInstanceOf(RipgrepBinary.UnavailableError)
      expect(error.reason).toBe("checksum_mismatch")
      expect(error.platform).toBe(process.platform)
      expect(error.arch).toBe(process.arch)
      expect(error.message).toContain(`audited ${VERSION} release for ${pinnedTarget.triple}`)
      expect(error.searched).toContain(`bundled: ${binding.path} (${binding.version})`)
      expect(error.searched.length).toBeGreaterThan(0)
      expect(error.hint).toContain("audited release")
    }

    test.skipIf(!existsSync(auditedExecutable))(
      "accepts a binding that matches the audited release",
      () =>
        isolated(WITHOUT_RIPGREP, async () => {
          const bin = cacheFor("audited")
          const filepath = await resolveFilepath({
            bin,
            workspace,
            binding: { path: auditedExecutable, version: VERSION, sha256: audited },
          })
          expect(filepath).toBe(path.join(bin, "ripgrep", cacheKey(pinnedTarget), executableName(process.platform)))
          // The installed copy is the audited bytes; verified by hash, never executed here.
          expect(sha256(new Uint8Array(readFileSync(filepath)))).toBe(audited)
        }),
    )

    test("rejects a binding whose version is wrong", () =>
      isolated(WITHOUT_RIPGREP, async () => {
        const bin = cacheFor("version")
        const injected = {
          path: executable(path.join(root, "binding", "wrong-version"), "not the audited release"),
          version: "0.0.0",
          sha256: audited,
        }
        const error = await resolveFailure({ bin, workspace, binding: injected })
        expectMismatch(error, injected)
        expect(error.message).toContain("0.0.0")
        // Validation refuses before installing or executing anything.
        expect(existsSync(path.join(bin, "ripgrep"))).toBe(false)
      }))

    test("rejects a binding whose sha256 is wrong", () =>
      isolated(WITHOUT_RIPGREP, async () => {
        const bin = cacheFor("hash")
        const injected = {
          path: executable(path.join(root, "binding", "wrong-hash"), "not the audited release"),
          version: VERSION,
          sha256: stale,
        }
        const error = await resolveFailure({ bin, workspace, binding: injected })
        expectMismatch(error, injected)
        expect(error.message).toContain(stale.slice(0, 16))
        expect(existsSync(path.join(bin, "ripgrep"))).toBe(false)
      }))

    test("rejects a binding whose version and sha256 are both wrong", () =>
      isolated(WITHOUT_RIPGREP, async () => {
        const bin = cacheFor("both")
        const injected = {
          path: executable(path.join(root, "binding", "wrong-both"), "not the audited release"),
          version: "0.0.0",
          sha256: stale,
        }
        const error = await resolveFailure({ bin, workspace, binding: injected })
        expectMismatch(error, injected)
        expect(error.message).toContain("0.0.0")
        expect(error.message).toContain(stale.slice(0, 16))
        expect(existsSync(path.join(bin, "ripgrep"))).toBe(false)
      }))

    test("validates metadata before reading or running the binary", () =>
      isolated(WITHOUT_RIPGREP, async () => {
        // The file does not exist, so a metadata mismatch proves it was never opened: a read would
        // fail first and be reported as `invalid_binary` instead.
        const missing = { path: path.join(root, "binding", "absent", executableName(process.platform)), version: "0.0.0", sha256: stale }
        const unread = await resolveFailure({ bin: cacheFor("unread"), workspace, binding: missing })
        expectMismatch(unread, missing)

        // A binding that passes the metadata gate is hashed, not executed: the tripwire stays unfired
        // and its bytes never reach the cache.
        const marker = path.join(root, "binding", "tripwire-marker")
        const tripwire = executable(path.join(root, "binding", "tripwire"), `#!/bin/sh\ntouch "${marker}"\n`)
        const bin = cacheFor("tripwire")
        const error = await resolveFailure({
          bin,
          workspace,
          binding: { path: tripwire, version: VERSION, sha256: audited },
        })
        expect(error.message).toContain(tripwire)
        expect(existsSync(marker)).toBe(false)
        expect(existsSync(path.join(bin, "ripgrep"))).toBe(false)
      }))

    test("does not leak a rejected binding into a later resolution", () =>
      isolated(WITHOUT_RIPGREP, async () => {
        const rejected = {
          path: executable(path.join(root, "binding", "isolated-rejected"), "rejected"),
          version: "0.0.9",
          sha256: stale,
        }
        expect((await resolveFailure({ bin: cacheFor("isolated-a"), workspace, binding: rejected })).reason).toBe(
          "checksum_mismatch",
        )

        const later = {
          path: executable(path.join(root, "binding", "isolated-later"), "later"),
          version: VERSION,
          sha256: audited,
        }
        const laterError = await resolveFailure({ bin: cacheFor("isolated-b"), workspace, binding: later })
        expect(laterError.message).toContain(later.path)
        expect(laterError.message).not.toContain("0.0.9")

        expect((await resolveFailure({ bin: cacheFor("isolated-c"), workspace })).reason).toBe("not_found")
      }))
  })
})

describe("offline resolution", () => {
  /** The development download is allowed, so only the embedded copy can answer without a network call. */
  const DOWNLOAD_ENABLED = {
    PATH: "",
    openbots_RIPGREP_PATH: undefined,
    openbots_RIPGREP_DOWNLOAD: "1",
    openbots_CLIENT: undefined,
  }

  /** Runs one real search through the production service over an injected binary layer. */
  async function search(input: RipgrepBinary.Options) {
    // The temp global and location layers keep the booted graph off this machine's real user state.
    const layer = AppNodeBuilder.build(Ripgrep.node, [
      Global.node.replace(tempGlobalLayer),
      Location.node.replace(tempLocationLayer),
      RipgrepBinary.node.replace(RipgrepBinary.configured(input)),
    ])
    return Effect.gen(function* () {
      const tmp = yield* tmpdirScoped()
      yield* Effect.promise(() => Bun.write(path.join(tmp.path, "needle.ts"), "needle\n"))
      const ripgrep = yield* Ripgrep.Service
      return yield* ripgrep.glob({ cwd: tmp.path, pattern: "**/*.ts", limit: 10 })
    }).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
  }

  test.skipIf(!existsSync(auditedExecutable))(
    "resolves and searches from the embedded copy without downloading",
    () =>
      isolated(DOWNLOAD_ENABLED, async () => {
        const network = offlineNetwork()
        try {
          const bin = path.join(root, "offline-cache", "resolve")
          const filepath = await resolveFilepath({ bin, workspace, binding: auditedBinding })
          expect(filepath).toBe(path.join(bin, "ripgrep", cacheKey(pinnedTarget), executableName(process.platform)))
          expect(network.attempts).toEqual([])

          const entries = await search({ bin, workspace, binding: auditedBinding })
          expect(entries.map((entry) => entry.path)).toEqual([RelativePath.make("needle.ts")])
          expect(network.attempts).toEqual([])
        } finally {
          network.restore()
        }
      }),
  )

  test.skipIf(!existsSync(auditedExecutable))(
    "reuses one verified copy across repeated resolutions without downloading",
    () =>
      isolated(DOWNLOAD_ENABLED, async () => {
        const network = offlineNetwork()
        try {
          const bin = path.join(root, "offline-cache", "repeat")
          const expected = path.join(bin, "ripgrep", cacheKey(pinnedTarget), executableName(process.platform))
          const first = await resolveFilepath({ bin, workspace, binding: auditedBinding })
          const second = await resolveFilepath({ bin, workspace, binding: auditedBinding })
          const third = await resolveFilepath({ bin, workspace, binding: auditedBinding })

          expect(new Set([first, second, third])).toEqual(new Set([expected]))
          expect(sha256(new Uint8Array(readFileSync(first)))).toBe(pinnedTarget.executable)
          expect(network.attempts).toEqual([])
        } finally {
          network.restore()
        }
      }),
  )

  test.skipIf(!existsSync(auditedExecutable))(
    "keeps the embedded copy resolvable with the network unavailable",
    () =>
      isolated(DOWNLOAD_ENABLED, async () => {
        const network = offlineNetwork()
        try {
          // Control: the instrumentation is live, so a request to the release host is recorded and
          // refused. Without this the "no download" result below could just mean nothing was intercepted.
          await expect(fetch(`https://github.com/BurntSushi/ripgrep/releases/download/${VERSION}/probe`)).rejects.toThrow(
            "network disabled",
          )
          expect(network.attempts).toHaveLength(1)
          network.attempts.length = 0

          const bin = path.join(root, "offline-cache", "offline")
          const filepath = await resolveFilepath({ bin, workspace, binding: auditedBinding })
          expect(filepath).toBe(path.join(bin, "ripgrep", cacheKey(pinnedTarget), executableName(process.platform)))
          expect(network.attempts).toEqual([])
        } finally {
          network.restore()
        }
      }),
  )

  test("rejects an invalid binding without using the download fallback", () =>
    isolated(DOWNLOAD_ENABLED, async () => {
      const network = offlineNetwork()
      try {
        const bin = path.join(root, "offline-cache", "stale")
        const injected = {
          path: executable(path.join(root, "binding", "offline-stale"), "not the audited release"),
          version: "0.0.1",
          sha256: "f".repeat(64),
        }
        const error = await resolveFailure({ bin, workspace, binding: injected })
        expect(error.reason).toBe("checksum_mismatch")
        expect(error.searched.some((entry) => entry.startsWith("download:"))).toBe(false)
        expect(network.attempts).toEqual([])
        expect(existsSync(path.join(bin, "ripgrep"))).toBe(false)
      } finally {
        network.restore()
      }
    }))

  test("does not let one instance's binding suppress another instance's download", () =>
    isolated(DOWNLOAD_ENABLED, async () => {
      const network = offlineNetwork()
      try {
        // This test reaches the download branch on purpose, so prove the interceptor is live first.
        await expect(fetch("https://github.com/")).rejects.toThrow("network disabled")
        expect(network.attempts).toHaveLength(1)
        network.attempts.length = 0

        const injected = await resolveFailure({
          bin: path.join(root, "offline-cache", "isolated-injected"),
          workspace,
          binding: {
            path: executable(path.join(root, "binding", "offline-isolated"), "not the audited release"),
            version: "0.0.1",
            sha256: "f".repeat(64),
          },
        })
        expect(injected.reason).toBe("checksum_mismatch")
        expect(network.attempts).toEqual([])

        // The next instance has no binding, so it must reach the download branch. That it does proves the
        // injection did not leak; the interceptor refuses the request, so nothing leaves the process.
        await resolveFailure({ bin: path.join(root, "offline-cache", "isolated-unbound"), workspace })
        expect(network.attempts).toHaveLength(1)
        expect(network.attempts[0]).toContain(`ripgrep-${VERSION}-`)
      } finally {
        network.restore()
      }
    }))
})

/**
 * R08: a failed resolution must not become a permanent outage. The chain is retried after a failure
 * and memoized after a success, so a repaired environment recovers without restarting the process.
 * Every fixture here is a temporary directory and an explicit override, so nothing depends on the
 * machine's real ripgrep installation or on a network call.
 */
describe("recovery after a failed resolution", () => {
  const recovery = path.join(root, "recovery")
  const cacheFor = (label: string) => path.join(recovery, "cache", label)

  test("A. resolves successfully and keeps the answer", () => {
    const file = executable(path.join(recovery, "success"), "ripgrep")
    return isolated({ ...WITHOUT_RIPGREP, openbots_RIPGREP_PATH: file }, async () => {
      const result = await inOneInstance({ bin: cacheFor("success"), workspace }, (filepath) =>
        Effect.gen(function* () {
          const first = yield* filepath
          const repeated = yield* filepath
          return { first, repeated }
        }),
      )
      expect(result.first).toBe(realpathSync(file))
      expect(result.repeated).toBe(result.first)
    })
  })

  test("B. reports the initial failure as a retryable one", () =>
    isolated(WITHOUT_RIPGREP, async () => {
      const result = await inOneInstance({ bin: cacheFor("initial-failure"), workspace }, (filepath) =>
        Effect.gen(function* () {
          const first = yield* Effect.flip(filepath)
          const second = yield* Effect.flip(filepath)
          return { first, second }
        }),
      )
      expect(result.first.reason).toBe("not_found")
      expect(result.second.reason).toBe("not_found")
      // The second attempt ran the chain again rather than replaying a stored exit.
      expect(result.second.searched).toEqual(result.first.searched)
      expect(result.second.message).toContain("verified cache")
    }))

  test("C. recovers when an explicit binary appears", () =>
    isolated(WITHOUT_RIPGREP, async () => {
      const file = executable(path.join(recovery, "repaired"), "ripgrep")
      const result = await inOneInstance({ bin: cacheFor("explicit"), workspace }, (filepath) =>
        Effect.gen(function* () {
          const failed = yield* Effect.flip(filepath)
          // Repair inside the program, so the same service instance observes the new environment.
          yield* Effect.sync(() => void (process.env.openbots_RIPGREP_PATH = file))
          const recovered = yield* filepath
          return { failed, recovered }
        }),
      )
      expect(result.failed.reason).toBe("not_found")
      expect(result.recovered).toBe(realpathSync(file))
    }))

  test("D. recovers when ripgrep is installed on PATH", () =>
    isolated(WITHOUT_RIPGREP, async () => {
      // A different branch of the chain from C, so recovery is not an artifact of one lookup.
      const directory = path.join(recovery, "bin")
      const file = executable(directory, "ripgrep")
      const result = await inOneInstance({ bin: cacheFor("path"), workspace }, (filepath) =>
        Effect.gen(function* () {
          const failed = yield* Effect.flip(filepath)
          yield* Effect.sync(() => void (process.env.PATH = directory))
          const recovered = yield* filepath
          return { failed, recovered }
        }),
      )
      expect(result.failed.reason).toBe("not_found")
      expect(result.recovered).toBe(realpathSync(file))
    }))

  test("E. serves a cached success without resolving again", () => {
    const file = executable(path.join(recovery, "cached"), "ripgrep")
    return isolated({ ...WITHOUT_RIPGREP, openbots_RIPGREP_PATH: file }, async () => {
      const result = await inOneInstance({ bin: cacheFor("cached"), workspace }, (filepath) =>
        Effect.gen(function* () {
          const first = yield* filepath
          // Both the binary and the override disappear, so only the instance's own cache can answer.
          yield* Effect.sync(() => {
            rmSync(file, { force: true })
            delete process.env.openbots_RIPGREP_PATH
          })
          const cached = yield* filepath
          return { first, cached }
        }),
      )
      expect(result.cached).toBe(result.first)
      expect(existsSync(file)).toBe(false)
    })
  })

  test("F. resolves concurrent requests with a single attempt", () =>
    isolated(
      {
        PATH: "",
        openbots_RIPGREP_PATH: undefined,
        openbots_RIPGREP_DOWNLOAD: "1",
        openbots_CLIENT: undefined,
      },
      async () => {
        const network = offlineNetwork()
        try {
          // The download branch is the only observable per-attempt side effect, so a shared in-flight
          // run shows up as one intercepted request rather than one per caller.
          const errors = await Effect.all(
            Array.from({ length: 4 }, () =>
              Effect.gen(function* () {
                const binary = yield* RipgrepBinary.Service
                return yield* Effect.flip(binary.filepath)
              }),
            ),
            { concurrency: "unbounded" },
          ).pipe(Effect.provide(RipgrepBinary.configured({ bin: cacheFor("concurrent"), workspace })), Effect.runPromise)

          expect(network.attempts).toHaveLength(1)
          expect(errors.map((error) => error.reason)).toEqual([
            "invalid_binary",
            "invalid_binary",
            "invalid_binary",
            "invalid_binary",
          ])
        } finally {
          network.restore()
        }
      },
    ))

  test("G. keeps the cache per service instance", () => {
    const file = executable(path.join(recovery, "instance"), "ripgrep")
    return isolated({ ...WITHOUT_RIPGREP, openbots_RIPGREP_PATH: file }, async () => {
      const cached = await inOneInstance({ bin: cacheFor("instance-a"), workspace }, (filepath) =>
        Effect.gen(function* () {
          const first = yield* filepath
          yield* Effect.sync(() => rmSync(file, { force: true }))
          const second = yield* filepath
          return { first, second }
        }),
      )
      expect(cached.second).toBe(cached.first)

      // A second instance had no success of its own, so it fails now. A global cache would return the
      // first instance's answer here.
      const independent = await resolveFailure({ bin: cacheFor("instance-b"), workspace })
      expect(independent.reason).toBe("not_found")
    })
  })

  test("H. keeps rejecting a binary that fails validation", () =>
    isolated(WITHOUT_RIPGREP, async () => {
      const bin = cacheFor("rejected")
      const injected = {
        path: executable(path.join(recovery, "rejected"), "not the audited release"),
        version: "0.0.9",
        sha256: "f".repeat(64),
      }
      const result = await inOneInstance({ bin, workspace, binding: injected }, (filepath) =>
        Effect.gen(function* () {
          const first = yield* Effect.flip(filepath)
          const second = yield* Effect.flip(filepath)
          return { first, second }
        }),
      )
      // Retrying a failure must not weaken the gate: the same mismatch is refused every time.
      expect(result.first.reason).toBe("checksum_mismatch")
      expect(result.second.reason).toBe("checksum_mismatch")
      expect(result.second.searched).toContain(`bundled: ${injected.path} (0.0.9)`)
      expect(existsSync(path.join(bin, "ripgrep"))).toBe(false)
    }))

  test("I. never downloads while failing or recovering", () =>
    isolated(WITHOUT_RIPGREP, async () => {
      const network = offlineNetwork()
      try {
        // Control: the interceptor is live, so "no attempt" below is a real observation.
        await expect(fetch("https://github.com/BurntSushi/ripgrep/releases/download/probe")).rejects.toThrow(
          "network disabled",
        )
        expect(network.attempts).toHaveLength(1)
        network.attempts.length = 0

        const file = executable(path.join(recovery, "offline"), "ripgrep")
        const result = await inOneInstance({ bin: cacheFor("offline"), workspace }, (filepath) =>
          Effect.gen(function* () {
            const failed = yield* Effect.flip(filepath)
            const retried = yield* Effect.flip(filepath)
            yield* Effect.sync(() => void (process.env.openbots_RIPGREP_PATH = file))
            const recovered = yield* filepath
            return { failed, retried, recovered }
          }),
        )
        expect(result.failed.reason).toBe("not_found")
        expect(result.retried.reason).toBe("not_found")
        expect(result.recovered).toBe(realpathSync(file))
        // The development download needs an explicit opt-in, which none of these resolutions had.
        expect(network.attempts).toEqual([])
      } finally {
        network.restore()
      }
    }))
})

const RELEASE_TARGETS = [
  ["win32", "x64"],
  ["win32", "arm64"],
  ["darwin", "x64"],
  ["darwin", "arm64"],
  ["linux", "x64"],
  ["linux", "arm64"],
] as const

describe("pinned ripgrep release", () => {
  test("covers every platform this repository builds", () => {
    for (const [platform, arch] of RELEASE_TARGETS) expect(targetFor(platform, arch)).toBeDefined()
  })

  test("pins a full-length sha256 for every archive and executable", () => {
    for (const [platform, arch] of RELEASE_TARGETS) {
      const target = targetFor(platform, arch)!
      expect(target.archived).toMatch(/^[0-9a-f]{64}$/)
      expect(target.executable).toMatch(/^[0-9a-f]{64}$/)
      expect(target.triple).toContain(platform === "win32" ? "windows" : platform)
      expect(target.extension).toMatch(/^(tar\.gz|zip)$/)
    }
  })

  test("does not claim a release for unknown architectures", () => {
    expect(targetFor("win32", "riscv64")).toBeUndefined()
    expect(targetFor("freebsd", "x64")).toBeUndefined()
    expect(VERSION).toMatch(/^\d+\.\d+\.\d+$/)
    expect(sha256(new TextEncoder().encode(""))).toHaveLength(64)
  })
})

// A release archive is the fixture shape: one nested directory holding the executable, so extraction
// also exercises `extractedExecutable`.
const PAYLOAD = "ripgrep executable fixture\n"
const target: Release = targetFor(process.platform, process.arch) ?? targetFor("win32", "x64")!
const entry = `ripgrep-${VERSION}-${target.triple}/${executableName(process.platform)}`

/** The release zips are stored (uncompressed) here so the fixture needs no zip library or extra tool. */
function storedZip(entries: Record<string, string>) {
  const local: Buffer[] = []
  const central: Buffer[] = []
  let offset = 0
  for (const [name, contents] of Object.entries(entries)) {
    const data = Buffer.from(contents)
    const nameBytes = Buffer.from(name)
    const crc = crc32(data)
    const header = Buffer.alloc(30)
    header.writeUInt32LE(0x04034b50, 0)
    header.writeUInt16LE(20, 4)
    header.writeUInt16LE(0, 8)
    header.writeUInt16LE(0x21, 12)
    header.writeUInt32LE(crc, 14)
    header.writeUInt32LE(data.length, 18)
    header.writeUInt32LE(data.length, 22)
    header.writeUInt16LE(nameBytes.length, 26)
    const body = Buffer.concat([header, nameBytes, data])
    local.push(body)

    const directory = Buffer.alloc(46)
    directory.writeUInt32LE(0x02014b50, 0)
    directory.writeUInt16LE(20, 4)
    directory.writeUInt16LE(20, 6)
    directory.writeUInt16LE(0x21, 14)
    directory.writeUInt32LE(crc, 16)
    directory.writeUInt32LE(data.length, 20)
    directory.writeUInt32LE(data.length, 24)
    directory.writeUInt16LE(nameBytes.length, 28)
    directory.writeUInt32LE(offset, 42)
    central.push(Buffer.concat([directory, nameBytes]))
    offset += body.length
  }
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(Object.keys(entries).length, 8)
  end.writeUInt16LE(Object.keys(entries).length, 10)
  end.writeUInt32LE(Buffer.concat(central).length, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...local, ...central, end])
}

function crc32(bytes: Buffer) {
  let crc = 0xffffffff
  for (const byte of bytes) {
    crc ^= byte
    for (let bit = 0; bit < 8; bit++) crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1
  }
  return (crc ^ 0xffffffff) >>> 0
}

/** Writes a real archive for the target format into `directory` and returns its path. */
async function makeArchive(directory: string) {
  mkdirSync(directory, { recursive: true })
  if (target.extension === "zip") {
    const archive = path.join(directory, "payload.zip")
    writeFileSync(archive, storedZip({ [entry]: PAYLOAD }))
    return archive
  }
  const staging = path.join(directory, "staging")
  mkdirSync(path.dirname(path.join(staging, entry)), { recursive: true })
  writeFileSync(path.join(staging, entry), PAYLOAD)
  const archive = path.join(directory, "payload.tar.gz")
  const child = Bun.spawn(["tar", "-czf", archive, "-C", staging, entry], { stdout: "ignore", stderr: "pipe" })
  if ((await child.exited) !== 0) throw new Error(await new Response(child.stderr).text())
  return archive
}

async function extractInto(label: string, directoryName: string) {
  const base = path.join(root, "extract", label)
  const archive = await makeArchive(path.join(base, "source"))
  const directory = path.join(base, directoryName)
  mkdirSync(directory, { recursive: true })
  await extractArchive({ archive, target, directory })
  return { directory, archive, file: extractedExecutable(directory, target) }
}

/** Any archive left in the extraction directory means a staged copy survived. */
function leftoverArchives(directory: string) {
  return readdirSync(directory).filter((name) => name.endsWith(".zip") || name.endsWith(".tar.gz"))
}

describe("extractArchive", () => {
  test("extracts into an ASCII directory", async () => {
    const { file } = await extractInto("ascii", "out")
    expect(readFileSync(file, "utf8")).toBe(PAYLOAD)
  })

  test("extracts into a directory containing spaces", async () => {
    const { file } = await extractInto("spaces", "out with spaces and more")
    expect(readFileSync(file, "utf8")).toBe(PAYLOAD)
  })

  test("extracts into a directory containing Chinese characters", async () => {
    const { file } = await extractInto("chinese", "提取目录-用户")
    expect(readFileSync(file, "utf8")).toBe(PAYLOAD)
  })

  test("extracts into a mixed Unicode directory", async () => {
    const { file } = await extractInto("mixed", "Ünïcode-用户-Ω dir")
    expect(readFileSync(file, "utf8")).toBe(PAYLOAD)
  })

  test("stages an archive that lives outside the extraction directory", async () => {
    const { directory, file, archive } = await extractInto("outside", "out")
    expect(path.dirname(archive)).not.toBe(directory)
    expect(readFileSync(file, "utf8")).toBe(PAYLOAD)
    expect(leftoverArchives(directory)).toEqual([])
  })

  test("leaves an archive that already sits in the extraction directory", async () => {
    const base = path.join(root, "extract", "same")
    const archive = await makeArchive(base)
    await extractArchive({ archive, target, directory: base })
    expect(readFileSync(extractedExecutable(base, target), "utf8")).toBe(PAYLOAD)
    expect(existsSync(archive)).toBe(true)
  })

  test("rejects a corrupt archive and cleans up the staged copy", async () => {
    const base = path.join(root, "extract", "corrupt")
    const source = path.join(base, "source")
    mkdirSync(source, { recursive: true })
    const archive = path.join(source, `payload.${target.extension}`)
    writeFileSync(archive, "not a release archive")
    const directory = path.join(base, "out")
    mkdirSync(directory, { recursive: true })

    await expect(extractArchive({ archive, target, directory })).rejects.toThrow()
    expect(leftoverArchives(directory)).toEqual([])
  })
})
