# WP-20-SSO-02 — Browser authentication session and cookie lifecycle

## Existing behavior

- Each chat browser already used one Electron partition shared by its tabs, so Chromium retained cookies during normal
  navigation and applied Secure and SameSite rules itself.
- Main-frame redirects and popup adoption already passed through the browser's destination policy. Context isolation,
  sandboxing, web security, permission denial, and agent authorization were already enforced.
- Tab restoration stored only tab IDs and URLs. It deliberately did not serialize cookies, tokens, page storage, or
  control state. The site-information menu already supported clearing the current site's cookies and origin storage.
- The partition name was random and non-persistent, so authentication could not survive an application restart. A
  session close also did not explicitly clear every in-memory storage class before releasing the partition.

## Changes

- Temporary authentication remains the default. Its opaque partition profile stays stable across transport suspension
  and retry while the chat browser is open, preventing unintended cookie loss.
- The existing site-information panel now offers an explicit per-chat option to retain authentication after restart.
  It selects an Electron `persist:` partition whose random ID is stored in the session-scoped extension store.
- Turning persistence off clears the entire persistent partition before reconnecting with a new temporary profile.
  Closing a temporary chat browser clears all partition storage after its pages close.
- Profile IDs contain no project names, hosts, URLs, cookies, or tokens. Each session receives a different profile, so
  projects and chats do not share authentication data. No cookie API is exposed to the agent protocol.

## Verification scope

- Unit coverage verifies temporary/persistent partition selection, isolation, restoration metadata redaction, and
  preservation of the profile across suspension and reconnect.
- The Windows Electron browser keeper uses a local OIDC-shaped authorization redirect. It verifies an HttpOnly
  SameSite cookie reaches the callback, survives reload, and is removed by logout.
- Chromium remains responsible for Secure/SameSite enforcement; production code does not rewrite cookie attributes.

## Limitations

- Windows build and automated Electron coverage were available. No macOS host was available.
- No authorized enterprise identity provider or Windows Integrated Authentication environment was available. This work
  does not claim successful enterprise SSO, Kerberos, NTLM, MFA, or conditional-access integration.
- Integrated authentication remains governed by Chromium and operating-system policy; OpenBots does not automatically
  grant credentials or import Chrome/Edge cookies.
