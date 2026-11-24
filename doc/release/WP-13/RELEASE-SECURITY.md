# Release security

## Pipeline controls

`release-desktop.yml` is dispatch-only. It has repository-level `contents: read`; the only write-capable job is the
draft release, which runs in the protected `release` environment. Pull requests cannot invoke it. It has no
`pull_request_target`, no signing secrets at workflow scope, and does not publish a release automatically.

The upstream `publish.yml` remains unchanged and repository-gated. It still holds broad permissions and branch-push
triggers for `anomalyco/openbots`; it is inert here and must not be armed without review.

## Artifact controls

- Version, channel and artifact name are checked by `bun run verify:release`.
- The pipeline verifies the bundled CLI, version sidecar and sandbox launcher exist.
- `SHA256SUMS.txt` is generated and checked after upload/download.
- Production packaging rejects an installer without a valid Authenticode signature.
- The draft release refuses to overwrite an existing tag.
- Installer binaries are never committed; they stay in CI artifacts or GitHub Releases.

## Application controls (existing)

- Electron context isolation and no unrestricted Node integration in the renderer.
- Renderer served from a custom privileged scheme with path traversal rejection and a document policy.
- Preload exposes a restricted IPC surface; IPC handlers are validated in the main process.
- Project-folder authorization blocks chat creation without a trusted root.
- Extension execution boundary and project-scoped permissions are present; full real permission execution remains a
  WP-R11 blocker.
- Windows sandbox launcher is built and shipped with a SHA-256 manifest; AppContainer confinement currently fails
  closed on hosts without the launcher/runtime.
- Credentials are intended for OB-ENV secure storage; no shared production AI keys are bundled.
- Optional Sentry reporting is enabled only when a DSN is supplied at build time; breadcrumbs are disabled.

## Open security gaps

- WP-R11 quote draft isolation is a confirmed P0.
- Extension grant/deny/revoke execution and installed renderer are unverified.
- Sandbox enforcement on a clean packaged host is unverified.
- No signed artifact exists, so update signature rejection and installer publisher identity are untested.
- No clean-machine Smart App Control result for `openbots-sandbox.exe`.
- No macOS Gatekeeper/notarization result.
- No full filesystem-boundary campaign in this pass.

## Credentials

Signing and notarization credentials are not in the repository. Use protected environment secrets only. Do not print
them, upload them as artifacts, or expose them to pull-request workflows.
