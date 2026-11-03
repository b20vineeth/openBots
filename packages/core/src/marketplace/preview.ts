export * as MarketplacePreview from "./preview.js"

import type { Marketplace } from "@openbots/schema/marketplace"

/**
 * Marketplace discovery is safe to ship on its own; installation is not. The extension installer's
 * permission checks exist, but the approval dialog, HTTP route, and durable audit that WP-MSP-04H
 * needs before downloaded code may run are still missing, so no marketplace entry is installable.
 */
export function installationStatus() {
  return {
    available: false as const,
    reason:
      "Marketplace installation stays disabled until the extension installation approval flow and durable audit are exposed; discovery and preview only.",
  }
}

/**
 * A preview states what an installation would request without pretending it can start: the registry
 * does not supply a command this application will run, and the permission gate is not reachable yet.
 */
export function previewEntry(entry: Marketplace.Entry, scope: Marketplace.Preview["scope"] = "project"): Marketplace.Preview {
  return {
    entry,
    installable: false,
    reason: installationStatus().reason,
    scope,
    permissions: ["extension.install", "extension.execute"],
    requiredEnvironment: entry.environment.filter((variable) => variable.required),
    authentication: entry.authentication,
    warnings: [
      ...entry.warnings,
      ...(entry.repository ? ["Installing would download and run code from this repository."] : []),
      ...(entry.transports.includes("stdio") ? ["A local server runs as a process on this machine."] : []),
    ],
  }
}
