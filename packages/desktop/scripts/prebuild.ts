#!/usr/bin/env bun
import { $ } from "bun"

import { copyBuiltCliToResources, downloadCliToResources, localCliDist, resolveChannel } from "./utils"

const channel = resolveChannel()
const local = localCliDist()

if (channel === "prod" && !Bun.env.openbots_CLI_DIST) {
  throw new Error("openbots_CLI_DIST is required for production desktop builds")
}

await $`bun ./scripts/copy-icons.ts ${channel}`

await $`bun ./scripts/copy-metainfo.ts ${channel}`

// The @openbots/cli-* packages are release artifacts built and published by CI, so a development build cannot
// fetch one. A locally built CLI (`openbots_CLI_DIST`, or `packages/cli/dist`) is bundled when present; otherwise
// the dev application launches the CLI from its source package, which is what E2E and `dev` already do.
if (channel === "dev" && local) await copyBuiltCliToResources(local)

if (channel === "dev" && !local)
  console.warn(
    "[prebuild] no locally built CLI at packages/cli/dist; the development build launches the CLI from source instead of bundling a released binary.",
  )

if ((channel === "beta" || channel === "prod") && local) await copyBuiltCliToResources(local)

if (channel === "beta" && !local) await downloadCliToResources("beta")
