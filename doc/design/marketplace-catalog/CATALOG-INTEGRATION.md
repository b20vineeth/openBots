# Marketplace catalog integration (MP-WP03)

Status: read-only integration. No installation, update, rollback or execution endpoint exists.

Official source: <https://github.com/b20vineeth/openbots-marketplace> (`main`, catalog `2026.11.25`),
default URL `https://raw.githubusercontent.com/b20vineeth/openbots-marketplace/main/catalog.json`.

## Contract

`packages/schema/src/catalog.ts` restates `schemas/catalog.schema.json` from the marketplace
repository; the marketplace validator and this schema must change together. The one field that may
signal a break is `schemaVersion`, a `const: 1`, so any other value fails decoding rather than being
interpreted.

| Catalog field | OpenBots schema | Enforced |
|---|---|---|
| `schemaVersion` | `Catalog.SchemaVersion` (`Literal(1)`) | Decode fails on any other value |
| `catalogVersion` | `YYYY.MM.DD[.N]` pattern | Pattern |
| `generatedAt` | UTC timestamp pattern | Pattern |
| `id` | reverse-DNS pattern | Pattern |
| `name` / `description` | 1–80 / 1–500 characters | Length |
| `type` | `plugin`, `skill`, `mcp`, `utcp` | Literal union |
| `publisher` | `{ id, name, verified }` | Pattern + boolean |
| `version` / `repository.tag` | semver, `v`-prefixed tag allowed | Pattern |
| `repository.url` / `documentation` | HTTPS without credentials | Pattern |
| `repository.commit` | full 40-character SHA-1 | Pattern (branches and short SHAs rejected) |
| `repository.manifestPath` | repository-relative, no `..`, not absolute | Lookahead pattern |
| `repository.digest` | `sha256:<64 hex>` | Pattern |
| `compatibility.openbots` | semver range | Pattern + evaluation |
| `compatibility.platforms` | subset of `win32`, `darwin`, `linux` | Literal union |
| `icon`, `tags` | `icons/*.png|svg|webp`, ≤ 12 kebab tags | Pattern + length |
| `status` | `{ enabled, revoked, revokedReason? }` | Struct |

Undecoded keys are rejected (`onExcessProperty: "error"`), matching the marketplace validator's
`additionalProperties: false`. Duplicate `id` values fail the whole document.

## Adapter

`packages/core/src/catalog/` builds on the existing bounded HTTP helpers (`httpFetcher`'s limits,
`requireOk` classification, `sourceUrl` HTTPS/credential rules) and adds what a catalog needs:

- `service.ts` — `createCatalog({ directory, source?, fetch?, now?, timeoutMs, maxBytes, staleAfterMs })`.
  `read` is snapshot-only and never touches the network; `refresh` performs one conditional request.
- `compatibility.ts` — evaluates version range, platform and status. The range grammar is the subset
  the catalog publishes (`*`, partial versions, `^`, `~`, comparators, `||`, hyphen ranges); an
  unreadable range reports `unknown`, never `compatible`.
- `node` — a global Effect node built from `Global.Service`, mounted in
  `packages/server/src/routes.ts`. The source URL can be overridden with
  `OPENBOTS_MARKETPLACE_CATALOG_URL`; overrides are still HTTPS-only.

Transport rules: HTTPS only, no credentials in the URL, a redirect may not leave the validated
origin, `AbortSignal.timeout` (20 s) and a byte-capped streaming read (4 MB). Concurrent refreshes
share one in-flight request. Nothing is cloned, installed, activated or executed: the adapter never
imports an extension repository.

## Snapshot

`<global.data>/marketplace/catalog.json`, written by staging + atomic rename. It stores the source
(so a snapshot can never be served as another source's catalog), the validated document, its
canonical-content `sha256` digest, the ETag, `fetchedAt` and `lastAttempt`.

- A document replaces the snapshot only after strict validation; a malformed response never
  overwrites a valid snapshot.
- A failed refresh keeps the previous snapshot, records the attempt time and reports the failure in
  `state.error`; the view is then marked `offline`.
- A corrupt or foreign snapshot is ignored (`validation: "invalid"`, `present: false`) and the next
  successful refresh recovers.
- Restart and offline browsing read the snapshot; `read` reports `stale` after 24 hours.

`trust` is fixed to `schema-only`. `publisher.verified` is catalog metadata and is **not**
OpenBots' trust: signature verification and publisher review are later work.

## API

| Method | Path | Result |
|---|---|---|
| `GET` | `/api/catalog` | `Catalog.View` from the stored snapshot; never fetches |
| `POST` | `/api/catalog/refresh` | Conditional fetch + validate; returns the resulting view |

`Catalog.View` carries `source`, `schemaVersion`/`catalogVersion`/`generatedAt` when a snapshot
exists, `entries[]` with `compatibility` (`compatible`, `incompatible-version`,
`unsupported-platform`, `revoked`, `disabled`, `unknown`) and `reasons`, plus `state`
(`present`, `stale`, `offline`, `validation`, `lastSuccessfulRefresh`, `lastAttempt`, `etag`,
`contentDigest`, optional structured `error`). Both routes require the standard credential; the
generated client contracts are produced by `bun run generate` in `packages/client`.

A failed refresh is reported inside `state.error` instead of replacing the snapshot or failing the
request, because the previous catalog is still the best answer available.

## Security posture

- The catalog is untrusted data. Its descriptions, documentation and tags are rendered as text;
  nothing in the document is executed or treated as an instruction.
- No installation control exists: `installable` is not part of the contract, and the deferred
  installation work package owns approval, digest verification and revocation enforcement.
- No automatic Git clone, no extension activation, no dependency resolution from catalog metadata.
- A digest is *recorded* but not yet verified against a release archive; see the readiness report's
  remaining P0 items.

## Evidence

- `packages/core/test/marketplace-catalog.test.ts` — 32 deterministic tests (empty and populated
  catalogs, unsupported schema version, invalid JSON/fields, duplicate identities, invalid URL,
  manifest path and commit, revocation, version/platform compatibility, network failure, timeout,
  oversized response, HTTP failure, ETag/304, concurrent refresh, persistence, offline restart,
  corrupt snapshot, foreign snapshot, failed refresh preserving the snapshot, staleness).
- `packages/server/test/authorization.test.ts` — the catalog route requires a credential and serves
  the snapshot shape.
- Live check against the official source: `catalogVersion 2026.11.25`, 0 entries, `validation: valid`,
  ETag present, second conditional refresh without error.

## Overridden catalog sources

`OPENBOTS_MARKETPLACE_CATALOG_URL` exists for testing and for a fork of the marketplace repository.
The override is not a trust upgrade: it is still HTTPS-only, still strictly schema-validated, and the
snapshot records which source produced it, so a snapshot can never be served as another source's
catalog. An overridden source is trusted exactly as much as the official one — `trust: "schema-only"`
— and its entries authorize nothing by themselves: installation always requires a separate
server-issued approval (MP-WP04) that names the repository, commit and package digest.
