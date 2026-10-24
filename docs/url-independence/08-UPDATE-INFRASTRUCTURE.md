# 08 — OpenBots Update Infrastructure Architecture

**Repository:** `D:\app\proj\opencode-dev`  
**Application:** OpenBots Editor  
**Status:** Architecture Specification  

---

## 1. Objectives

1. **Decouple from OpenCode Servers:** Completely remove automatic background queries to `opencode.ai/update/api/`.
2. **OpenBots-Controlled Distribution:** Host signed update manifests and installer assets under an OpenBots-controlled repository or static storage bucket.
3. **Safety & Verification:** Require cryptographic signature checking before installing any update.
4. **User Control:** Updates must be **optional**; auto-update can be disabled via Settings with no nagging prompts.

---

## 2. Release & Channel Structure

```mermaid
flowchart TD
    Build[CI / Build Pipeline] --> Sign[Sign Windows Executables & Installers]
    Sign --> GitHubRel[GitHub Releases / AWS S3 OpenBots Bucket]
    
    subgraph Update Manifests
        GitHubRel --> ManifestLatest[latest.yml (Windows x64 / ARM64)]
        GitHubRel --> ManifestBeta[beta.yml]
    end

    ManifestLatest --> DesktopClient[OpenBots Desktop Application]
    ManifestLatest --> CLIClient[OpenBots CLI]
```

### Supported Channels
- **`stable` / `latest`:** Production-ready releases.
- **`beta`:** Early testing channel.
- **`dev`:** Development branch builds.

---

## 3. Configuration in `electron-builder.config.ts`

When OpenBots update infrastructure is live, `electron-builder.config.ts` will be updated to point to OpenBots releases:

```ts
publish: {
  provider: "github",
  owner: "openbots",
  repo: "openbots-editor",
  releaseType: "release"
}
```

Or a dedicated generic HTTPS static server:

```ts
publish: {
  provider: "generic",
  url: "https://releases.openbots.org/desktop/",
  channel: "latest"
}
```

> **IMPORTANT:** Per project constraints, the existing update URL must **not be replaced with a fabricated or broken URL** until the actual OpenBots repository/bucket is live and responding.

---

## 4. Rollback & Offline Support

- If an update fails to download or verify its SHA-512 checksum, the existing binary is preserved without modification.
- Manual offline installers (`OpenBots-Editor-Setup-x64.exe`) will be distributed as standalone installers requiring zero internet connectivity during setup.
