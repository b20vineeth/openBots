# Bundled ripgrep notices

`@openbots/core/ripgrep` searches repositories with [ripgrep](https://github.com/BurntSushi/ripgrep)
by Andrew Gallant. The executables embedded in packaged builds are unmodified release binaries.

| Item           | Value                                                                    |
| -------------- | ------------------------------------------------------------------------ |
| Version        | 15.1.0                                                                   |
| Source         | https://github.com/BurntSushi/ripgrep/releases/tag/15.1.0                |
| Archive hashes | See [`../release.ts`](../release.ts) — one pinned SHA-256 per target      |
| Licence        | MIT (also offered under the Unlicense); `COPYING` names the bundled crates |

`LICENSE-MIT`, `UNLICENSE`, and `COPYING` are copied verbatim from the release archive. Keep them
with any redistribution of the bundled executable; `packages/desktop/electron-builder.config.ts`
ships this directory as `third-party/ripgrep` in packaged applications.
