# Third-party notices

This is an engineering inventory of direct runtime components, not a legal opinion. A complete SBOM and the full
license texts of transitive dependencies must be generated from the locked build before public distribution.

| Component | Version | License | Role |
| --- | --- | --- | --- |
| Electron | 44.9.1 | MIT | Desktop runtime |
| electron-updater | 6.8.9 | MIT | Update client |
| electron-log | 5.x | MIT | Logging |
| electron-context-menu | 5.0.0 | MIT | Context menu |
| @zip.js/zip.js | 2.7.62 | BSD-3-Clause | Log export |
| lighthouse | 13.4.1 | Apache-2.0 | Diagnostics |
| solid-js | 1.9.15 | MIT | Renderer UI |
| @lydell/node-pty | 1.2.0-beta.12 | MIT | Terminal |
| Bun | 1.4.4 | MIT | CLI/runtime compiler |
| ripgrep | 15.1.0 | MIT OR Unlicense | Search, bundled in the CLI |
| tree-sitter-bash / tree-sitter-powershell | 0.25.x | MIT | Shell parsing |
| @parcel/watcher | 2.5.1 | MIT | Filesystem watching |

The packaged app includes ripgrep's license files under `resources/third-party/ripgrep`. Electron, Chromium and
native prebuilds carry their own notices inside the packaged runtime.

## Required before distribution

- Generate a CycloneDX or SPDX SBOM from `bun.lock`.
- Include all transitive MIT/BSD/Apache notices and required copyright lines.
- Review the inherited MIT license and upstream attribution; do not remove required notices to rebrand.
- Scan the locked dependency set for known vulnerabilities and record the result.
- Have legal review the aggregate notice file.

None of these steps is complete. This file must not be presented as a finished legal notice bundle.
