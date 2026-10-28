# WP-25: Security & Isolation Architecture Decisions

**Status:** ARCHITECTURE SPECIFICATION (READ-ONLY AUDIT STAGE B01)  
**Package:** `WP-25` (Inline Embedded Browser Agent)  
**Document Location:** `d:\app\proj\opencode-dev\doc\fix\planning\WP-25-SECURITY-DECISIONS.md`

---

## 1. Security Context & Threat Model

The Inline Embedded Browser Agent executes arbitrary, third-party remote web content directly within an Electron application window. Without rigorous boundaries, a malicious web page navigated by an autonomous agent could:
1. Exploit Chromium renderer vulnerabilities to execute remote code on the host machine.
2. Probe local networks, loopback ports, and local file systems (SSRF / local enumeration).
3. Access Electron Node.js APIs or IPC messaging channels used by OpenBots core.
4. Steal user credentials or cross-contaminate OpenBots IDE session storage.
5. Initiate unauthorized file downloads or exfiltrate local repository code.

This document establishes the binding security controls, isolation policies, and permission gates required for WP-25.

---

## 2. Hardened Electron WebPreferences Matrix

The embedded `WebContentsView` **must not** share webPreferences or preload scripts with the OpenBots main window or secondary tool frames.

| WebPreference | Required Value | Rationale |
| :--- | :--- | :--- |
| `contextIsolation` | `true` (MANDATORY) | Ensures remote scripts run in an isolated JavaScript context. |
| `nodeIntegration` | `false` (MANDATORY)| Prevents any access to Node.js `process`, `require`, or `Buffer`. |
| `nodeIntegrationInWorker` | `false` (MANDATORY)| Blocks Node.js inside Web Workers. |
| `nodeIntegrationInSubFrames` | `false` (MANDATORY)| Blocks Node.js inside third-party iframes. |
| `sandbox` | `true` (MANDATORY) | Runs the renderer inside Chromium's OS sandbox. |
| `webSecurity` | `true` (MANDATORY) | Enforces Same-Origin Policy (SOP), CORS, and cookie rules. |
| `allowRunningInsecureContent` | `false` (MANDATORY)| Blocks mixed-mode HTTP active content on HTTPS origins. |
| `plugins` | `false` (MANDATORY)| Disables PPAPI/Flash and PDF viewer plugins in agent view. |
| `experimentalFeatures` | `false` (MANDATORY)| Avoids exposing unstable Chromium APIs. |
| `preload` | `NONE` (or hardened minimal) | By default, no preload script is injected into the untrusted page. Automation occurs exclusively out-of-band via CDP. |

---

## 3. Session & Storage Partitioning

### Decision 3.1: Partition Scheme
- **Policy:** The embedded browser runs under a distinct partition:
  ```ts
  const browserSession = session.fromPartition("persist:openbots-browser-agent", {
    cache: true,
  })
  ```
- **Rationale:**
  - `persist:` prefix ensures that when users log into web applications during manual takeover, sessions and cookies persist across OpenBots restarts.
  - Complete isolation from default `session.defaultSession` and OpenBots desktop UI storage. A compromised web session cannot read OpenBots application cookies, tokens, or local storage.
- **Privacy Controls:**
  - A settings action `Clear Browser Agent Data` must be provided in OpenBots preferences to purge cache, cookies, and indexedDB for this partition on demand.

---

## 4. Navigation & Origin Security Rules

### Decision 4.1: URL Scheme Allowlist
```mermaid
graph TD
    NavReq[Navigation Request] --> SchemeCheck{Scheme in Allowlist?}
    SchemeCheck -->|https:// or http://| DestCheck{Destination Check}
    SchemeCheck -->|about:blank| Allow[Allow Navigation]
    SchemeCheck -->|file:, javascript:, data:, chrome:| Deny[Block & Alert]

    DestCheck --> LocalhostCheck{Is Loopback 127.0.0.1 or localhost?}
    LocalhostCheck -->|Yes| DevFlagCheck{Allow Localhost Flag Enabled?}
    DevFlagCheck -->|Yes| Allow
    DevFlagCheck -->|No| DenyLocal[Block: Localhost Access Denied]

    DestCheck --> RFC1918Check{Is RFC 1918 Private Subnet?}
    RFC1918Check -->|Yes| DenyPrivate[Block: Private Subnet Access Denied]
    RFC1918Check -->|No| Allow
```

- **Allowed Schemes:** `https:`, `http:`, `about:blank`.
- **Prohibited Schemes:**
  - `file://`: Strictly blocked. The browser agent cannot open local host files.
  - `javascript:`: Blocked in top-level navigation to prevent DOM-based XSS injection.
  - `data:`: Blocked in top-level navigation (prevents phishing / HTML payloads).
  - `chrome://`, `chrome-extension://`, `devtools://`, `electron://`: Blocked.

### Decision 4.2: Localhost and Private Network Access (SSRF Protection)
- **Problem:** Malicious websites or prompts could instruct the agent to navigate to `http://localhost:8080/admin` or `http://192.168.1.1/` to exploit internal dev servers or router credentials.
- **Rules:**
  1. Top-level navigation and subresource requests to RFC 1918 addresses (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `169.254.0.0/16`) are **blocked by default**.
  2. Localhost (`localhost`, `127.0.0.1`, `::1`) navigation is **blocked by default**, with an explicit, per-project developer setting: `Allow Browser Agent Localhost Access (e.g. for Web Development)`.

---

## 5. Window Management & Popup Mitigation

### Decision 5.1: `setWindowOpenHandler` Policy
- **Policy:** Detached popup windows (`window.open`, target `_blank`, OAuth popups) are intercepted:
  ```ts
  view.webContents.setWindowOpenHandler(({ url }) => {
    // Option A: Navigate the existing inline view in-place if safe
    if (isAllowedUrl(url)) {
      view.webContents.loadURL(url)
    }
    return { action: "deny" }
  })
  ```
- **Rationale:** Preventing popup windows stops untrusted pages from bypassing the chat view container or cluttering the user's OS window manager.

---

## 6. File Downloads, Uploads, and Dialog Interception

### Decision 6.1: File Downloads
- Untrusted web pages must **never** be permitted to download arbitrary files to the user's system without explicit user consent.
- **Policy:**
  - Attach listener to `will-download` event on `browserSession`:
    ```ts
    browserSession.on("will-download", (event, item, webContents) => {
      // By default, prevent automatic downloads
      event.preventDefault()
      // Emit notification to chat: "Web page attempted to download [file]. Click to approve."
    })
    ```

### Decision 6.2: File Uploads (`<input type="file">`)
- Agents cannot autonomously select arbitrary local files from the filesystem to upload to web forms.
- If a file input is triggered:
  - Agent must explicitly request user permission with the exact absolute path.
  - Alternatively, the user performs manual takeover to choose the file via native OS file dialog.

---

## 7. Permission Requests (Camera, Mic, Geolocation, Notifications)

### Decision 7.1: Permission Request Handler
- Modern web pages frequently request permissions for geolocation, camera, microphone, and desktop notifications.
- **Policy:** Enforce explicit denial via `session.setPermissionRequestHandler`:
  ```ts
  browserSession.setPermissionRequestHandler((webContents, permission, callback) => {
    const allowedPermissions = [] // e.g. 'clipboard-read' under explicit user gesture
    if (allowedPermissions.includes(permission)) {
      callback(true)
    } else {
      callback(false) // Deny camera, mic, notifications, geolocation, midi
    }
  })
  ```

---

## 8. Summary of Security Decisions Requiring Stakeholder Approval

| Decision ID | Topic | Recommended Option | Alternative Option | Impact |
| :--- | :--- | :--- | :--- | :--- |
| **SEC-01** | Localhost Access | Blocked by default; toggleable in Project Settings | Always allowed | Prevents dev-server SSRF vs. convenience for local web dev |
| **SEC-02** | Session Partition | `persist:openbots-browser-agent` | In-memory incognito (`""`) | Retains user logins across restarts vs. zero-footprint state |
| **SEC-03** | Popup Handling | Force in-place navigation (`deny` popups) | Allow sandboxed auxiliary modal | Clean inline UX vs. occasional OAuth popup edge cases |
| **SEC-04** | File Downloads | Blocked with in-chat approval pill | Direct download to temp folder | Eliminates drive-by malware delivery |
