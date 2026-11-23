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
