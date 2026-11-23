# Marketplace integration plan

## 1. Current marketplace state

| Piece | Path | What it lists |
| --- | --- | --- |
| MCP catalogue | `core/src/marketplace/{official,smithery,glama,custom,aggregate,preview,types}.ts` | MCP servers with `InstallMethod` (npm/pypi/oci/remote/git/binary) and `Compatibility` |
| Plugin catalogue | `core/src/plugin-marketplace/{npm,git,aggregate,types}.ts` | plugins by npm package or git repository |
| Schemas | `schema/src/marketplace.ts` (`SourceKind` = official/smithery/glama/custom), `schema/src/plugin-marketplace.ts`, `schema/src/extension-repository.ts`, `schema/src/installation-event.ts` | catalogue entries, sources, installation events |
| UI | app settings surfaces for MCP/plugins (`app/src/settings/...`), marketplace dialogs | install/uninstall |
| Tests | `core/test/marketplace.test.ts`, `core/test/plugin-marketplace.test.ts` | source aggregation, compatibility, installs |

Separate repository `b20vineeth/openbots-marketplace` exists (`main` @ `2f433e11`, checked with
`git ls-remote`). **Its contents are NOT VERIFIED** — it was not cloned during Gate A.

## 2. What "extension" needs that the catalogue does not have

| Requirement | Today | Change |
| --- | --- | --- |
| Category for GUI/application extensions | absent | new `kind: "extension"` in the entry schema, aggregated alongside MCP and plugins |
| Extension manifest metadata (contributes, permissions, engines) | absent | index manifest fields so the marketplace can show them before install |
| Publisher details and keys | absent | `publisher { id, name, key }` in the index; key used to verify the archive |
| Version history | absent | per-entry `versions[]` with `engines` and checksums |
| Checksums and signatures | absent | `checksums.json` in the package + Ed25519 signature over it |
| Compatibility requirements | partial (`Compatibility` for MCP) | extension-level `engines.openbots` / `engines.extensionApi` |
| Install / update / enable / disable / uninstall | install+enable exist for GUI extensions | wire update/uninstall/rollback into the manager |
| Trusted sources | `SourceKind` for MCP | an explicit source list for extensions, defaulting to the official repository |

## 3. Package format assessment (`.obx`)

Proposed in `EXTENSION-SDK-PROPOSAL.md` §1. Compatibility and security evidence available today:

- The existing manager already installs from an archive, validates a manifest and rejects traversal
  (`archivePath`), so a zip-based format is the path of least change.
- The manager has no signature verification, so signing is new work, not a format change.
- Nothing in the tree ties extensions to a marketplace download yet; the install path must accept a local
  file too (developer mode).

Conclusion: `.obx` is **plausible but not final**. Gate A does not lock the format; the decision needs
(a) publisher key distribution, (b) rollback storage, (c) evidence that signed zips verify on Windows and
macOS with the chosen library, none of which exist yet.

## 4. Integration design

```mermaid
flowchart LR
  subgraph Repo[openbots-marketplace]
    IDX[index.json: mcp, plugin, extension entries]
    PKG[packages/*.obx + checksums + signature]
  end
  subgraph App[OpenBots]
    AGG[aggregate sources]
    UI[Marketplace UI: new Extension category]
    MGR[Extension manager: verify, install, enable, update, rollback, uninstall]
  end
  IDX --> AGG --> UI
  UI -- install --> MGR
  PKG -- download --> MGR
  MGR -- verify signature + checksums --> MGR
```

- Aggregation reuses `marketplace/aggregate.ts`'s error-tolerant source model: one failing source must not
  blank the catalogue (already implemented and tested).
- Installation events (`schema/src/installation-event.ts`) already exist; extensions should emit the same
  events so the UI and audit trail stay unified.
- Updates: the manager must keep the previous version directory until the new one activates successfully
  (rollback requirement).

## 5. Security requirements for marketplace-installed extensions

1. Signature verified against a publisher key published in the repository index; a key rotation is a new
   index entry, not an in-place edit.
2. Every file's sha256 must match `checksums.json`; extra files are rejected.
3. The manifest's `contributes` and `permissions` are shown to the user before install, and the granted set
   is stored so a later version cannot silently widen it.
4. Downloads happen through the existing network policy; no extension download may come from an
   unverified host.
5. Dependency installation for extensions must not run package-manager scripts; extensions bundle their code
   (this is a deliberate restriction, unlike plugins which may run npm install).

## 6. Core and marketplace repository changes

| Repo | Change |
| --- | --- |
| OpenBots | `kind: "extension"` in the catalogue schema; marketplace UI category; manager update/uninstall/rollback; signature verification; permission prompt |
| openbots-marketplace | extension entries with manifest metadata, version history, publisher keys; a release workflow that signs `.obx` packages and regenerates `index.json` |

## 7. Unknowns

- Contents and conventions of `openbots-marketplace` (not cloned).
- Whether releases are published by CI or by hand today (`NOT VERIFIED`).
- Signing library choice and its cross-platform behaviour.
- Whether the marketplace should host `.obx` binaries or only link to GitHub releases.

## 8. Acceptance criteria for EXT-13

- A signed package installs from the marketplace, appears in the sidebar, and refuses when the signature,
  checksum, engines range or permissions are wrong.
- Update keeps the previous version until activation succeeds; rollback restores it.
- Uninstall removes contributions and leaves user data, with an explicit delete option.
- One unreachable catalogue source does not prevent installing from another.
