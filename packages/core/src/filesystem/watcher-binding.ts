import { createRequire } from "node:module"

declare const OPENBOTS_LIBC: string | undefined

// Lazy: on workerd import.meta.url is undefined and the watcher is never
// loaded, so createRequire must not run at module scope.
export default function load() {
  const require = createRequire(import.meta.url)
  const libc = typeof OPENBOTS_LIBC === "undefined" ? undefined : OPENBOTS_LIBC
  return require(
    process.env.OPENBOTS_PARCEL_WATCHER_PATH ?? process.env.OPENCODE_PARCEL_WATCHER_PATH ??
      `@parcel/watcher-${process.platform}-${process.arch}${process.platform === "linux" ? `-${libc || "glibc"}` : ""}`,
  )
}
