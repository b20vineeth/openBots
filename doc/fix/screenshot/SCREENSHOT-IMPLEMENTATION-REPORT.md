# Screenshot Implementation Report

Branch `feature/OB-screenshot-verification`, worktree `.worktrees/OB-screenshot`, base `c47dd14c`.
Source commit under test: `6cea363f`.

## 1. Capability matrix

| Capability | Status | Evidence |
| --- | --- | --- |
| Browser tab capture | **IMPLEMENTED (previous pass)** | `playwright.screenshot` captures the selected page; `packages/core/test/playwright.test.ts` |
| Browser popup capture | **PARTIAL** | Popups are adoptable tabs (`select_tab`); no dedicated popup capture scenario was run |
| Full-page capture | **IMPLEMENTED (previous pass)** | `fullPage: true` is the default |
| Viewport capture | **IMPLEMENTED (previous pass)** | `fullPage: false` |
| Element capture | **IMPLEMENTED (previous pass)** | Captured through the element's own locator |
| Selected region capture | **IMPLEMENTED (previous pass)** | Validated clip; refused before capture when non-finite, negative, zero-sized or over 20,000 px on an edge |
| PNG dimension reporting | **IMPLEMENTED (previous pass)** | IHDR read back from the written file |
| Electron application window capture | **NOT IMPLEMENTED** | No server→desktop capture channel exists; see §4 |
| Screenshot comparison | **IMPLEMENTED (this pass)** | 10 tests in `packages/core/test` |
| Screenshot AI analysis | **NOT IMPLEMENTED** | No vision generation entrypoint; see §4 |
| File Activity evidence | **NOT IMPLEMENTED** | No renderer surface yet |
| Task Replay evidence | **NOT IMPLEMENTED** | No renderer surface yet |
| To-Do screenshot verification | **NOT IMPLEMENTED** | No checklist item can reference a screenshot yet |

Preserved from `92a957e0` without change: element/region/viewport framing, region validation, PNG
dimensions, artifact confinement, and the permission-card `approved` state.

## 2. Comparison design (new)

`packages/core/src/screenshot/compare.ts`

- Decodes with Photon, the runtime already used for prompt image normalization; no dependency added.
- Configurable per-channel tolerance and allowed changed ratio.
- Excluded regions never contribute to the changed count, the ratio or the reported bounding box.
- Changed pixels are clustered on a 16 px tile grid into up to 12 rectangles, largest first.
- Each image is indexed with its own row stride, so a dimension change is reported as a difference in
  the uncovered area rather than misaligning every row.
- Job size is bounded at 25,000,000 pixels before any buffer is allocated.
- The difference PNG paints changed pixels red and dims unchanged ones.

`screenshot.compare` (`packages/core/src/tool/plugin/screenshot.ts`)

- Requires the `screenshot.compare` permission.
- Accepts only `.png` paths that resolve inside the authorized project; the difference image is
  written inside `<project>/.openbots/screenshots`.
- Returns the structured verdict plus a text summary that explicitly says a visual difference is
  evidence, not a confirmed regression.

Both expected animation/timestamp differences and the "do not report as a regression" rule are
expressed by the `ignore` regions and the verdict wording; the tool never claims causation.

## 3. Tests run

| Command | Directory | Result |
| --- | --- | --- |
| `bun test test/screenshot-compare.test.ts` | `packages/core` | 7 pass / 0 fail |
| `bun test test/screenshot-tool.test.ts` | `packages/core` | 3 pass / 0 fail |
| `bun test test/playwright.test.ts test/config/image.test.ts` | `packages/core` | 26 pass / 0 fail |
| `bun run check` | worktree root | exit 0, 34/34 tasks |

Comparison cases covered: identical images, one changed control with an exact bounding box, tolerance
suppression, allowed-ratio suppression, excluded dynamic region, dimension change, non-PNG refusal,
path traversal refusal, and a successful end-to-end tool call that writes the difference artifact.

## 4. Not implemented, with reasons

- **Electron capture.** Tools execute in the server sidecar. `webContents.capturePage()` is in the
  desktop main process. No channel lets the server request a capture, and introducing one requires a
  new authenticated loopback control channel, window-ownership validation, project and task
  authorization, and project-scoped evidence storage. None of that exists, and this pass did not
  build it.
- **AI analysis.** `packages/ai` can carry media in messages, but the `Generate` service exposes only
  `text`, so a tool cannot call a vision model today. A real implementation needs a media-capable
  generation entrypoint, a model-capability check that fails with a clear error instead of switching
  providers, and an approval gate before a screenshot leaves the machine. Not attempted, rather than
  replaced with pixel heuristics labelled as AI analysis.
- **Evidence surfaces.** File Activity, Task Replay and the To-Do checklist do not read screenshot
  artifacts. A screenshot alone must not establish successful backend execution, so the design needs
  tool results and assertions beside the image; not built in this pass.

## 5. Security posture

- Every path is resolved and prefix-checked against the authorized project; traversal is refused
  before the file is read.
- Non-PNG inputs are refused.
- The comparison permission is asserted through the existing Permission service, so an unapproved
  call fails closed.
- Evidence is written inside the project, not to a shared directory.
- No prompt content is interpreted; the tool returns structured facts.

## 6. Limitations

- Only PNG is supported. JPEG/webp comparison would need a decode step and is not claimed.
- Comparison has no per-region threshold, only one global tolerance and one allowed ratio.
- The Electron capture and AI analysis paths are absent, so the screenshot capability is not complete
  against the WP-R11 requirement set.

## Second pass: desktop capture bridge (2026-11-23)

`experimental.desktop` is a narrow RPC domain (`packages/schema/src/desktop.ts`) with three methods —
`attach`, `request`, `result` — and one `control` event. A request names an allowlisted surface
(`window`, `settings`, `project`, `modal`, `todo`, `file-activity`, `replay`, `error`) and an optional
window id. There is no method that evaluates code, navigates, reads files or reaches another Electron
API, so the channel cannot be widened by a caller.

On the server (`packages/core/src/desktop/bridge.ts`) the project comes from the stored session, never
from the request. A desktop attaches to one session; capture is dispatched only to the attachment for
the calling tool's own session; and an attachment stops authorizing as soon as the session moves to
another project. Unknown, expired, foreign and already-answered request ids are refused. An answer
must arrive within 20 seconds; a closed connection, a replaced attachment or an interrupt fails the
call instead of returning a guess.

`screenshot.capture` (`packages/core/src/tool/plugin/screenshot.ts`) requires `screenshot.capture`,
writes the PNG to `.openbots/screenshots/capture-<timestamp>-<surface>.png` inside the project, and
refuses bytes that are not a PNG or whose IHDR dimensions differ from the dimensions the desktop
reported.

### Not implemented

The Electron half does not exist yet. Nothing in `packages/desktop` attaches to `experimental.desktop`,
resolves an application window or calls `webContents.capturePage()` for it, so `screenshot.capture`
always refuses with `[desktop.unavailable]` in a running app. Application capture is **not delivered**.
No real-window PNG exists, and no Electron test was run for this capability.

### Tests actually run

- `bun test test/desktop-capture.test.ts test/screenshot-tool.test.ts` from `packages/core`:
  9 pass, 0 fail. Covered: authorized capture and project-scoped artifact write; fail-closed with no
  desktop; another session's desktop cannot answer; an unissued request id is refused; non-PNG bytes
  are discarded without writing; a reported desktop failure is surfaced.
- `bun run check` from the repository root: 34/34 tasks, 0 errors.
