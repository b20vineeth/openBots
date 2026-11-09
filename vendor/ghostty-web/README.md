# ghostty-web (vendored)

This directory contains the exact `ghostty-web@0.3.0` archive that `bun.lock`
resolved for `github:anomalyco/ghostty-web#83c0a07b8628b748aed073b232cb4b52a6ca11c1`.

| Field | Value |
| --- | --- |
| Upstream repository | https://github.com/anomalyco/ghostty-web |
| Commit | `83c0a07b8628b748aed073b232cb4b52a6ca11c1` |
| Version | `0.3.0` |
| Archive | `ghostty-web-0.3.0-83c0a07.tgz` (1,645,566 bytes) |
| Archive URL | `https://api.github.com/repos/anomalyco/ghostty-web/tarball/83c0a07b8628b748aed073b232cb4b52a6ca11c1` |
| SHA-512 | `sha512-Lf2v1agHkVUpMpHBWWuCZrhOEmcwwin5/Hboc9rZwQ7/CKkIh5rU1r1CvfLlhkMoFv+ed8z52RZ8hkzGZZj3MQ==` |
| License | MIT, see `LICENSE` |

The archive is byte-identical to the artifact Bun fetched for the GitHub
dependency; its SHA-512 matches the integrity recorded in `bun.lock`.

It is **not** the npm registry release: the fork commit contains changes that
the published `ghostty-web@0.3.0` tarball does not. Do not replace this file
with `npm pack ghostty-web@0.3.0`.

The archive is vendored so OpenBots can install and build on networks that
block GitHub archive downloads (`api.github.com`, `codeload.github.com`). It
contains portable JavaScript and WebAssembly assets only, with no native
binaries or platform-specific install scripts.
