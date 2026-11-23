# Upgrade and data preservation — WP-R06

Branch `fix/OB-packaged-startup`, base `origin/main@34b21a54`. Captured 2026-11-23.

## 1. Result: NOT EXECUTED

No supported previous release artifact was available for this build (the only installer on this host is the one built in
this pass, version `2.1.4`, channel `dev`, CLI `0.0.0-fix-OB-packaged-startup-…`). Upgrading from a version to itself
proves nothing about migrations, so no upgrade was run.

The installer E2E contains an upgrade stage; see `WINDOWS-INSTALLER-REPORT.md` for what it actually exercised.

## 2. Nothing below is verified

Projects, chat history, preferences, provider configurations, secure credentials (OB-ENV), agent configurations, skills,
plugins, MCP and UTCP configurations, Knowledge Base records, scheduler configuration, browser sessions/partitions, task
history, File Activity, security audit records.

## 3. Why this matters more than usual here

Two facts in this build make an untested upgrade risky:

1. The channel-derived registration filename (`service-<channel>.json`) changes whenever the CLI version's channel
   changes; an upgrade that switches channel leaves the old registration behind, and the desktop will look for the new
   name. `registration-file.ts` handles naming, but nothing verifies what happens to the stale file.
2. The profile-isolation failure (`PROFILE-ISOLATION.md`) means the backend dies with the app, so an interrupted upgrade
   has no running service to reconcile against.

## 4. Required test design

1. Build N and N+1 installers from adjacent commits with the same channel.
2. Install N into a throwaway profile, create a project, chat, credential, skill and plugin, and one audit record.
3. Install N+1 over it; assert every item survives byte-for-byte where it should, and that migrations run once.
4. Interrupt N+1 mid-install; assert N still starts and data is intact.
5. Uninstall and reinstall; assert user projects remain and application config is rewritten cleanly.

All steps must use synthetic credentials and a temporary profile — never the developer's active profile.
