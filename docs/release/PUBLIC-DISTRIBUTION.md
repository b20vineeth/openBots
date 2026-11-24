# OpenBots public distribution

## What OpenBots does

OpenBots is an AI-powered development workspace. It combines a desktop application, a local backend, a terminal
interface, project-aware agents, browser automation, code intelligence, document tools and an extension host. It can
use hosted model providers or local models.

## Release status

There is **no approved public release** yet. WP-R11 is not accepted, signing credentials are unavailable, and macOS
has not been built or notarized. A CI artifact may be produced as a draft for engineering review; it is not a public
download and must not be described as production-ready.

## Supported operating systems

| Platform | Status |
| --- | --- |
| Windows 11 x64 | Packaging path exists; clean-machine verification not complete |
| Windows ARM64 | Configured, not verified; no installer produced |
| macOS Apple Silicon | Blocked: no macOS host, signature or notarization |
| macOS Intel | Blocked |
| Linux | P1 optional distribution; not part of this release |

## Install (when an approved build exists)

1. Download the installer and `SHA256SUMS.txt` from the approved release.
2. Verify the SHA-256 checksum.
3. Verify the publisher signature.
4. Run the installer and launch OpenBots.

Windows is per-user and does not require administrator privileges. macOS requires a signed, notarized app opened
normally through Gatekeeper. Do not disable Gatekeeper or remove quarantine attributes.

## System requirements

- 64-bit Windows 10/11 or a supported macOS version.
- A supported GPU is not required; Electron uses its normal software/GPU fallback.
- Disk and memory requirements depend on the project and local models. See the release notes for the measured
  installer and installed sizes; no size claim is made before the build is measured.
- An internet connection is required for hosted providers. Local models work without one when configured.

## Providers

OpenBots supports OpenAI, Anthropic, Gemini, OpenRouter, DeepSeek, Ollama, LM Studio and other OpenAI-compatible
endpoints. Hosted providers require **your own** API key, stored through OB-ENV. No shared production key or free
developer-funded AI credit is bundled. Configure a provider in Settings, test the connection, and discover models
before starting a conversation.

## Projects and permissions

Open a project folder before chatting. OpenBots asks for authorization before accessing a project and does not treat
an arbitrary path as trusted. Tool and extension permissions are scoped to the project; review prompts before
approving writes, shell commands, browser actions or extension capabilities.

## Privacy

Projects, conversations, credentials and generated artifacts are stored locally in the application profile. Content
is sent to a model provider only when you configure and use that provider. Optional crash reporting is enabled only
when the build supplies a Sentry DSN; breadcrumbs are disabled, but a full data-minimization audit is still required
before public distribution. Do not put secrets in prompts or project files.

## Security

- Electron context isolation and a restricted preload/IPC surface.
- Project-folder authorization.
- Windows AppContainer sandbox components, subject to host support.
- Extension execution boundary and project-scoped grants.
- Signed update packages required outside development builds when signing is configured.

Report a security issue privately through the repository's security process, not a public issue with exploit
details.

## Troubleshooting

- **Installer blocked by SmartScreen/Smart App Control:** the build may be unsigned or lack reputation. Do not
  disable Windows security controls; use an approved signed build.
- **App cannot find a provider:** configure an API key or a local endpoint, then run the connection test.
- **Project folder required:** choose a real project directory; the composer is intentionally blocked otherwise.
- **Packaged app stays on the splash screen:** the bundled CLI and version sidecar may be missing or mismatched.
  Reinstall from a verified artifact and attach logs to an issue.
- **macOS will not open the app:** only a signed, notarized build is supported.

## Known limitations

- WP-R11 quote draft isolation is unresolved.
- Extension permission execution and the installed extension renderer are unverified.
- Sandbox enforcement is unverified on a clean packaged host.
- No signed Windows artifact; no macOS artifact or notarization.
- Automatic update installation and recovery are not end-to-end verified.
- The target `ai.openbots.desktop` identity and `bots://` protocol are not applied; the shipped identity is
  `ai.openbot.desktop.*` / `com.openbots.editor` and `openbots://`.
- Linux and enterprise distribution are out of scope for this release.

## Support

Use the repository issue tracker for reproducible bugs and include the version, channel, platform, logs and whether
the build was installed or run from source. Do not include credentials, private source code or personal data.
