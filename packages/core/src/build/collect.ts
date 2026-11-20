export * as BuildCollect from "./collect.js"

import { FSUtil } from "@openbots/util/fs-util"
import { containsDirectory } from "@openbots/util/path"
import { Data, Effect, Option } from "effect"
import path from "node:path"
import { isWrapper, type Workspace } from "../build.js"

/**
 * Reads the workspace evidence a build plan needs, and nothing else.
 *
 * Collection is the only place this feature touches the project, so every boundary lives here: a
 * canonical authorized root, a bounded walk, a size limit per file, and a check that each file's
 * canonical path is still inside the root. Escaping files are reported, never read.
 *
 * A bounded walk can also be incomplete, so every bound reports what it withheld and `complete` says
 * whether anything was: without that, a workspace this walk never reached is indistinguishable from a
 * project that declares no build, and an empty plan would read as success.
 */

/** Manifests and lockfiles a supported stack declares itself with; `detect` reasons over these only. */
const markers = [
  "pom.xml",
  "build.gradle",
  "build.gradle.kts",
  "settings.gradle",
  "settings.gradle.kts",
  "package.json",
  "bun.lockb",
  "bun.lock",
  "package-lock.json",
  "pnpm-lock.yaml",
  "yarn.lock",
  "pyproject.toml",
  "setup.py",
  "setup.cfg",
  "pytest.ini",
  "tox.ini",
  "requirements.txt",
  "pubspec.yaml",
  "Cargo.toml",
  "go.mod",
]

/**
 * Evidence whose presence names a stack but whose contents never reach a plan: lockfiles are matched
 * by file name in `detect`, and wrappers are only checked for existence.
 */
const unread = new Set(["bun.lockb", "bun.lock", "package-lock.json", "pnpm-lock.yaml", "yarn.lock"])

/** Generated trees that hold no project manifest, on top of the dependency trees `FSUtil` ignores. */
const generated = ["target", "build", "dist", "out", "bin", "obj", ".gradle"]

const ignored = [...FSUtil.ignoreGlobs, ...generated.map((name) => `**/${name}/**`)]

/** Directory levels below the root a project may sit at. */
const maxDepth = 6
/** Files inspected per collection, so a monorepo cannot turn one plan into an unbounded read. */
const maxFiles = 400
/** Bytes read per manifest. A larger file is reported instead of loaded. */
const maxBytes = 262_144

export interface Skip {
  /** Workspace-relative POSIX path that was left out. */
  readonly path: string
  readonly reason: string
}

export interface Collection {
  /** The canonical project root every path in `workspace` is relative to. */
  readonly root: string
  readonly workspace: Workspace
  /** Evidence the walk matched but could not use, including everything a bound left out. */
  readonly skipped: ReadonlyArray<Skip>
  /** Whether the file limit stopped the walk before it finished. */
  readonly truncated: boolean
  /**
   * Whether every matched marker was inspected within the depth and file bounds. An empty plan over
   * complete evidence means the project declares no build; the same plan over incomplete evidence means
   * the walk never saw it, so no caller may report that run as verified.
   */
  readonly complete: boolean
}

/** The requested root cannot be established as a canonical directory this process may read. */
export class UnsafeRoot extends Data.TaggedError("BuildCollect.UnsafeRoot")<{ readonly root: string }> {}

/**
 * The canonical path of `input`, or nothing when the filesystem refused to resolve it.
 *
 * `FSUtil.resolve` falls back to the lexical path when a `realpath` fails, which is fine for display
 * but not for containment: a lexical path can still name a symlink, and the failure that hides it is a
 * permission denial rather than an absence. Containment is security-sensitive, so an uncanonicalizable
 * path is unverifiable instead of assumed to be what it looks like.
 */
export const canonical = Effect.fnUntraced(function* (fs: FSUtil.Interface, input: string) {
  return yield* fs
    .realPath(path.resolve(FSUtil.windowsPath(input)))
    .pipe(Effect.option, Effect.map(Option.getOrUndefined))
})

export const collect = Effect.fn("BuildCollect.collect")(function* (input: {
  readonly fs: FSUtil.Interface
  /** The authorized project directory. It is canonicalized before anything is read. */
  readonly root: string
}) {
  const root = yield* canonical(input.fs, input.root)
  if (root === undefined) return yield* new UnsafeRoot({ root: input.root })

  const directory = yield* input.fs.isDir(root)
  if (!directory) return yield* new UnsafeRoot({ root: input.root })

  const found = [
    ...(yield* input.fs.scan(`**/{${markers.join(",")}}`, {
      cwd: root,
      absolute: false,
      include: "file",
      dot: false,
      ignore: ignored,
    })),
    ...(yield* input.fs.scan("**/*.{sln,csproj}", {
      cwd: root,
      absolute: false,
      include: "file",
      dot: false,
      ignore: ignored,
    })),
    // The whole wrapper family, not one name per stack: a wrapper this platform cannot run still has to
    // be seen, or `detect` would report the wrapper absent and fall back to a PATH toolchain.
    ...(yield* input.fs.scan("**/{mvnw,gradlew}*", {
      cwd: root,
      absolute: false,
      include: "file",
      dot: false,
      ignore: ignored,
    }))
      .map(posix)
      .filter((relative) => isWrapper(basename(relative))),
  ]
  const matched = [...new Set(found.map(posix))]
  // A manifest below the bound is evidence the walk chose not to read, so it is reported like any other
  // omission rather than dropped: a deep monorepo must not look like a project with nothing to build.
  const tooDeep = matched.filter((relative) => depth(relative) > maxDepth).toSorted()
  const candidates = matched.filter((relative) => depth(relative) <= maxDepth).toSorted()
  const bounded = candidates.slice(0, maxFiles)

  const entries = yield* Effect.forEach(
    bounded,
    (relative) =>
      Effect.gen(function* () {
        const target = yield* canonical(input.fs, path.join(root, relative))
        if (target === undefined) return { relative, skip: { path: relative, reason: "could not be canonicalized" } }
        if (!containsDirectory(root, target)) return { relative, skip: { path: relative, reason: "resolves outside the project" } }
        const name = path.basename(relative)
        if (unread.has(name) || isWrapper(name)) return { relative, content: undefined }
        const info = yield* input.fs.stat(target).pipe(Effect.catch(() => Effect.succeed(undefined)))
        if (info === undefined) return { relative, skip: { path: relative, reason: "could not be inspected" } }
        if (info.size > maxBytes) return { relative, skip: { path: relative, reason: `is larger than ${maxBytes} bytes` } }
        const content = yield* input.fs.readFileStringSafe(target).pipe(Effect.catch(() => Effect.succeed(undefined)))
        if (content === undefined) return { relative, skip: { path: relative, reason: "could not be read" } }
        return { relative, content }
      }),
    { concurrency: 1 },
  )

  const skipped = [
    ...tooDeep.map((relative) => ({ path: relative, reason: `is deeper than ${maxDepth} directory levels` })),
    ...entries.flatMap((entry) => (entry.skip === undefined ? [] : [entry.skip])),
  ]

  return {
    root,
    workspace: {
      paths: entries.flatMap((entry) => (entry.skip === undefined ? [entry.relative] : [])),
      contents: Object.fromEntries(
        entries.flatMap((entry) => (entry.content === undefined ? [] : [[entry.relative, entry.content] as const])),
      ),
    },
    skipped,
    truncated: candidates.length > bounded.length,
    complete: skipped.length === 0 && candidates.length === bounded.length,
  } satisfies Collection
})

/** One POSIX form for every platform, so a plan and its evidence compare on any host. */
const posix = (relative: string) => relative.split(path.sep).join("/").replace(/^\.\//, "")

/** Directory levels between the root and the file: `package.json` is 0, `svc/package.json` is 1. */
const depth = (relative: string) => relative.split("/").length - 1

const basename = (path: string) => path.slice(path.lastIndexOf("/") + 1)
