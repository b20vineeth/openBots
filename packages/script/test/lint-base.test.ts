import { describe, expect, test } from "bun:test"
import { candidates, outsideScope, resolveBase } from "../src/lint-base"
import type { Probe } from "../src/lint-base"

function probe(input: {
  readonly refs?: readonly string[]
  readonly defaultBranch?: string
  readonly merged?: Readonly<Record<string, string>>
} = {}) {
  const calls: string[] = []
  const merged = input.merged ?? {}
  return {
    calls,
    probe: {
      resolves: async (ref: string) => {
        calls.push(`resolves:${ref}`)
        return (input.refs ?? []).includes(ref)
      },
      defaultBranch: async () => {
        calls.push("defaultBranch")
        return input.defaultBranch
      },
      mergeBase: async (ref: string) => {
        calls.push(`mergeBase:${ref}`)
        return merged[ref] ?? `base-${ref}`
      },
    } satisfies Probe,
  }
}

describe("lint:changed baseline candidates", () => {
  test("tries a remote dev branch before the remote default", () => {
    expect(candidates("origin/main")).toEqual([
      "upstream/dev",
      "origin/dev",
      "origin/main",
      "dev",
      "upstream/main",
      "main",
    ])
  })

  test("does not repeat a remote default that is already a candidate", () => {
    expect(candidates("origin/dev")).toEqual([
      "upstream/dev",
      "origin/dev",
      "dev",
      "upstream/main",
      "origin/main",
      "main",
    ])
  })

  test("skips an unknown remote default", () => {
    expect(candidates()).toEqual(["upstream/dev", "origin/dev", "dev", "upstream/main", "origin/main", "main"])
  })
})

describe("lint:changed base resolution", () => {
  test("keeps the dev baseline for a repository that uses dev", async () => {
    const { calls, probe: fake } = probe({
      refs: ["origin/dev", "origin/main"],
      defaultBranch: "origin/main",
      merged: { "origin/dev": "merge-dev" },
    })
    expect(await resolveBase({ probe: fake })).toBe("merge-dev")
    expect(calls).toContain("mergeBase:origin/dev")
    expect(calls).not.toContain("mergeBase:origin/main")
  })

  test("falls back to main when the remote has no dev branch", async () => {
    const { probe: fake } = probe({
      refs: ["origin/main"],
      defaultBranch: "origin/main",
      merged: { "origin/main": "merge-main" },
    })
    expect(await resolveBase({ probe: fake })).toBe("merge-main")
  })

  test("prefers the remote default over a stale local dev branch", async () => {
    const { probe: fake } = probe({
      refs: ["origin/main", "dev"],
      defaultBranch: "origin/main",
      merged: { "origin/main": "merge-main", dev: "merge-stale-dev" },
    })
    expect(await resolveBase({ probe: fake })).toBe("merge-main")
  })

  test("uses the advertised default branch when it is neither dev nor main", async () => {
    const { probe: fake } = probe({
      refs: ["origin/trunk"],
      defaultBranch: "origin/trunk",
      merged: { "origin/trunk": "merge-trunk" },
    })
    expect(await resolveBase({ probe: fake })).toBe("merge-trunk")
  })

  test("still supports a local-only repository", async () => {
    const { probe: fake } = probe({ refs: ["main"], merged: { main: "merge-local-main" } })
    expect(await resolveBase({ probe: fake })).toBe("merge-local-main")
  })

  test("accepts an explicit base without probing candidates", async () => {
    const { calls, probe: fake } = probe({
      refs: ["origin/main"],
      defaultBranch: "origin/dev",
      merged: { "origin/main": "merge-explicit" },
    })
    expect(await resolveBase({ explicit: "origin/main", probe: fake })).toBe("merge-explicit")
    expect(calls).toEqual(["resolves:origin/main", "mergeBase:origin/main"])
  })

  test("rejects an explicit base that is not a ref", async () => {
    const { probe: fake } = probe({ refs: ["origin/main"] })
    expect(resolveBase({ explicit: "nonexistent", probe: fake })).rejects.toThrow(
      'lint:changed: "nonexistent" is not a ref in this repository',
    )
  })

  test("fails with the refs it tried instead of passing silently", async () => {
    const { probe: fake } = probe({ defaultBranch: "origin/trunk" })
    expect(resolveBase({ probe: fake })).rejects.toThrow(/no base ref found.*upstream\/dev.*main/s)
  })
})

describe("lint:changed scope reporting", () => {
  const prefixes = ["packages/app/", "packages/session-ui/"]

  test("names the changed files the run does not lint", () => {
    expect(
      outsideScope(
        ["packages/app/src/a.ts", "packages/core/src/b.ts", "packages/session-ui/src/c.ts", "script/d.ts"],
        prefixes,
      ),
    ).toEqual(["packages/core/src/b.ts", "script/d.ts"])
  })

  test("reports nothing when every changed file is in scope", () => {
    expect(outsideScope(["packages/app/src/a.ts", "packages/app/src/b.tsx"], prefixes)).toEqual([])
  })
})
