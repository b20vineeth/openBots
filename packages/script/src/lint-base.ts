/**
 * Baseline selection for `lint:changed`.
 *
 * The integration branch is not the same in every repository: the v2 workstreams compare against
 * `dev`, while this repository's default branch is `main`. A remote `dev` is tried first so an
 * existing dev workflow keeps its baseline, then the remote's advertised default branch, then
 * `main`. A local `dev` comes after the remote default so a stale local branch cannot become the
 * baseline of a repository that integrates on `main`. When nothing resolves, the caller gets the
 * list it tried instead of a silent pass.
 */

export const devRefs = ["upstream/dev", "origin/dev"] as const
export const mainRefs = ["upstream/main", "origin/main", "main"] as const

export type Probe = {
  readonly resolves: (ref: string) => Promise<boolean>
  readonly defaultBranch: () => Promise<string | undefined>
  readonly mergeBase: (ref: string) => Promise<string>
}

/** Ordered base candidates: remote dev compatibility, remote default, local dev, then main refs. */
export function candidates(remoteDefault?: string): readonly string[] {
  return [
    ...new Set([
      ...devRefs,
      ...(remoteDefault === undefined || remoteDefault.length === 0 ? [] : [remoteDefault]),
      "dev",
      ...mainRefs,
    ]),
  ]
}

/**
 * The commit to diff the working tree against. An explicit base is used as given; otherwise the
 * first candidate that exists in this repository wins and is merged with `HEAD`.
 */
export async function resolveBase(input: { readonly explicit?: string; readonly probe: Probe }) {
  if (input.explicit !== undefined && input.explicit.length > 0) {
    if (!(await input.probe.resolves(input.explicit)))
      throw new Error(`lint:changed: "${input.explicit}" is not a ref in this repository`)
    return input.probe.mergeBase(input.explicit)
  }

  const tried = candidates(await input.probe.defaultBranch())
  for (const ref of tried) {
    if (await input.probe.resolves(ref)) return input.probe.mergeBase(ref)
  }
  throw new Error(
    `lint:changed: no base ref found. Tried ${tried.join(", ")}. Pass one explicitly: bun script/lint-changed.ts <base-ref>`,
  )
}

/**
 * Changed files this run does not lint. They are reported rather than dropped, so a green result
 * never implies more coverage than the anti-slop scope actually provides.
 */
export function outsideScope(files: readonly string[], prefixes: readonly string[]) {
  return files.filter((file) => !prefixes.some((prefix) => file.startsWith(prefix)))
}
