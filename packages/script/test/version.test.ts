import { describe, expect, test } from "bun:test"
import { resolveChannel, resolveRelease, resolveVersion } from "../src/version"

describe("release channel", () => {
  test("normalizes the desktop production channel to latest", () => {
    expect(resolveChannel({ channel: "prod" })).toBe("latest")
  })

  test("keeps beta and dev preview channels separate", () => {
    expect(resolveChannel({ channel: "beta" })).toBe("beta")
    expect(resolveChannel({ channel: "dev" })).toBe("dev")
  })

  test("derives a sanitized branch channel when no release input is set", () => {
    expect(resolveChannel({ branch: "feature/OB-13-release-engineering" })).toBe(
      "feature-OB-13-release-engineering",
    )
    expect(resolveChannel({ branch: "" })).toBe("detached")
  })
})

describe("release version", () => {
  const root = { branch: "main", rootVersion: "2.1.4" }

  test("uses the repository version for stable releases", () => {
    expect(resolveVersion({ ...root, channel: "latest" })).toBe("2.1.4")
  })

  test("uses an explicit version", () => {
    expect(resolveVersion({ ...root, channel: "latest", version: "3.0.0" })).toBe("3.0.0")
    expect(resolveVersion({ ...root, channel: "beta", version: "3.0.0-beta.1" })).toBe("3.0.0-beta.1")
  })

  test("bumps the repository version", () => {
    expect(resolveVersion({ ...root, channel: "latest", bump: "major" })).toBe("3.0.0")
    expect(resolveVersion({ ...root, channel: "latest", bump: "minor" })).toBe("2.2.0")
    expect(resolveVersion({ ...root, channel: "latest", bump: "patch" })).toBe("2.1.5")
  })

  test("derives a deterministic preview version from the run", () => {
    expect(
      resolveVersion({
        ...root,
        channel: "beta",
        runAttempt: "2",
        runNumber: "42",
      }),
    ).toBe("0.0.0-beta-42.2")
  })

  test("rejects an invalid repository version and an unknown bump", () => {
    expect(() => resolveVersion({ ...root, channel: "latest", rootVersion: "latest" })).toThrow(
      "Invalid repository version",
    )
    expect(() => resolveVersion({ ...root, channel: "latest", bump: "huge" })).toThrow("Unknown version bump")
  })
})

test("release requires an explicit true input", () => {
  expect(resolveRelease({ release: "true" })).toBe(true)
  expect(resolveRelease({ release: "1" })).toBe(true)
  expect(resolveRelease({ release: "false" })).toBe(false)
  expect(resolveRelease({})).toBe(false)
})
