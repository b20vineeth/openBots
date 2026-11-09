# @solidjs/start (vendored preview)

This directory contains the exact `@solidjs/start@2.0.0-devinxi.0` archive that
`bun.lock` resolved from `https://pkg.pr.new/@solidjs/start@dfb2020`.

| Field | Value |
| --- | --- |
| Upstream project | https://github.com/solidjs/solid-start |
| Preview build | `dfb2020` |
| Version | `2.0.0-devinxi.0` |
| Archive | `solidjs-start-2.0.0-devinxi.0.tgz` (94,088 bytes) |
| Archive URL | `https://pkg.pr.new/@solidjs/start@dfb2020` |
| SHA-512 | `sha512-7JjjA49VGNOsMRI8QRUhVudZmv0CnJ18SliSgK1ojszs/c3ijftgVkzvXdkSLN4miDTzbkXewf65D6ZBo6W+GQ==` |
| License | MIT (see `LICENSE`) |

The archive's SHA-512 matches the integrity recorded in `bun.lock`; it is the
same artifact the repository installed before this change.

## Why this build is pinned

OpenBots uses the Solid Start 2 Vite-plugin API (`solidStart` from
`@solidjs/start/config` with `nitro/vite`) on Vite 7 and Node 22. Every
published `@solidjs/start` 2.x release requires Vite `^8 || ^9` and Node
`>=24`, so none is compatible without a major Vite/Node upgrade. The preview
build targets Vite `7.1.10` and declares Node `>=22`, which matches this
repository's existing stack.

Do not replace this archive with a registry release unless the Vite and Node
baselines are upgraded and console/stats builds are re-verified.

## Provenance

The archive is the pkg.pr.new tarball, preserved byte-for-byte. It contains
JavaScript, TypeScript declarations and CSS only, with no native binaries or
platform-specific install scripts, so installation and resolution are identical
on Windows, Apple Silicon macOS and Intel macOS.

## Platform notes

Production builds of the console and stats apps currently fail on Windows
because Start interpolates Windows paths into Vite defines and server-runtime
imports without escaping (`Invalid define value ... app.tsx`, then an
unresolved `server-runtime` import). This reproduces on `origin/main` with the
original pkg.pr.new dependency and is unrelated to vendoring, so CI builds
those apps on macOS only.
