# Startup performance — WP-R06

Branch `fix/OB-packaged-startup`, base `origin/main@34b21a54`. Host Windows 10.0.26300 x64. Captured 2026-11-23.

## 1. Measured

| Scenario | Measurement | Source |
| --- | --- | --- |
| Cold packaged startup to an interactive shell with a live backend | **53.9 s** | packaged E2E `the packaged application starts its backend and reaches its own interface` |
| Packaged window hardening checks after startup | 21.2 s (includes launch) | packaged E2E |
| Packaged embedded-browser check | 21.6 s (includes launch) | packaged E2E |
| Working set at startup, no tabs | **0.51 GB across 4 processes** | packaged E2E stderr |
| Development bundle build | 15.4 s renderer, 1.3 s main | `electron-vite build` log |

The 53.9 s figure is a first cold start of a freshly built, unsigned app in a throwaway profile: Electron cold page
cache, a 263 MB CLI process start, database migration on an empty profile. It is **not** comparable to the historical
5.74 s cold backend number, which was measured on a warm profile with an already-initialised database.

## 2. Not measured

- Warm startup with a healthy backend already running (the test that would measure it — `closing the packaged application
  leaves no app process and relaunching reuses its service` — hangs at `app.close()`, so reuse was never reached).
- First-launch onboarding time.
- CPU usage over the startup window.
- Memory after the shell settles (only the startup sample exists).

## 3. Verdict

Startup is **functional but unmeasured as a distribution**: one cold run reached the shell in 53.9 s and used 0.51 GB.
No warm-reuse number can be quoted until the shutdown/reuse defect (`PROFILE-ISOLATION.md`) is fixed, because every launch
in this build starts a backend.
