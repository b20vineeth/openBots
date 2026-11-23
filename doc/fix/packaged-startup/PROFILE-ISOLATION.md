# Profile isolation and backend reuse — WP-R06

Branch `fix/OB-packaged-startup`, base `origin/main@34b21a54`. Host Windows 10.0.26300 x64. Captured 2026-11-23.

## 1. Result: FAILING (2 of 2 scenarios)

| Scenario | Result |
| --- | --- |
| `closing the packaged application leaves no app process and relaunching reuses its service` | **fail** — `app.close()` never completed; test timeout 240,000 ms |
| `the backend the application starts stays in its own profile and can be stopped` | **fail** — after `app.close()`, `expect(existsSync(registration)).toBe(true)` received `false` |

Evidence: `evidence/.audit-r06-packaged-e2e.log`; failure directories
`packages/desktop/test-results/packaged-closing-the-packa-506ae-aunching-reuses-its-service/` and
`packages/desktop/test-results/packaged-the-backend-the-a-f3565--profile-and-can-be-stopped/`.

## 2. What the scenarios prove

1. The per-profile registration file **is** written while the app runs: the first assertion in scenario 2 polls
   `root/state/openbots/service-fix-OB-packaged-startup.json` and passes, and its `pid` is alive.
2. After a clean quit, **that file is gone**, so the backend the app started died with it. The next launch therefore
   cannot reuse a service and must cold-start a backend — every launch is a cold launch.
3. The machine-wide registration (`~/.local/state/openbots/…`) was not touched, so the profile separation itself holds;
   what fails is persistence of the profile's own service past the app's exit.

## 3. Leading hypothesis (not fixed)

`packages/client/src/service-contender.ts` starts the daemon with `detached: true` and `child.unref()`, so the CLI is
meant to outlive the launcher. Playwright's `app.close()` terminates the Electron process tree; a detached child still
carries its parent PID on Windows, so `taskkill /T`-style termination reaches it and the CLI removes its registration as
it exits. The desktop registers no shutdown effect that stops the service (`Shutdown.add` appears only in
`extension/index.ts`), so the app is not stopping it deliberately.

This was **not repaired** in this pass: changing daemon detachment/job-object behaviour touches process ownership, and a
wrong fix orphans backends — strictly worse than the current behaviour.

## 4. Shutdown hang

The first scenario hangs inside `app.close()` for the full 240 s budget. `before-quit` prevents the quit, runs
`prepareToRestart` (bounded at 10 s by `Shutdown.layerWith`), then calls `app.quit()` again; the second pass is allowed
once `shutdownReady` is set. A hang beyond the 10 s bound means the quit path is not reaching the second `app.quit()`,
not that shutdown work is slow. No `close`-preventDefault handler exists on the windows
(`grep 'on("close"' packages/desktop/src/main` → only `window-state.ts` bookkeeping), so a window guard is ruled out.

## 5. Impact

- PKG-01 (duplicate backend): not observed — one backend per launch.
- PKG-04/PKG-05 (shutdown): **reproducible P0**, 2/2.
- PKG-06 (profile isolation): the isolation itself holds; the reuse/lifecycle contract does not.
- PKG-11/PKG-12 (upgrade, data preservation): cannot be exercised until quit is reliable.
