# OB-VIS — Diagram, chart and architecture visualization

## 1. Git

- Analyzed commit: `871e812a` (`test: verify phase 1 readiness across mcp, lint and task evidence`)
- Branch: `phase-1-verification`, one commit ahead of `origin/main` (`97a1ecbb`)
- Working tree at start: 18 entries — the preserved Phase 1 UI work (7 modified sources + docs/specs) and
  temporary logs. Nothing was reverted, stashed or committed. The visualization work below is **uncommitted**,
  as the brief requires.

## 2. Reused components

| Need | Reused |
| --- | --- |
| Skill discovery, `SKILL.md` parsing, install | `packages/core/src/skill/*` (`import.ts`, `authoring.ts`, `seed.ts`) |
| Skill selection | Existing description-driven routing — the skill's `name`/`description` frontmatter is what the agent sees; no second selector was added |
| Markdown + fenced code | `packages/session-ui/src/components/markdown.tsx` (`decorateVisualization` replaces the previous `decorateMermaid`) |
| Mermaid engine and its strict security config | `packages/session-ui/src/components/markdown-mermaid.ts` (`mermaid` 11.17.2, `securityLevel: "strict"`, `htmlLabels: false`) |
| Popup surface | `@openbots/ui/global-dialog` (`GlobalDialog`, kobalte focus trap + Escape) |
| Buttons, icons, theme tokens | `@openbots/ui/icon-button`, `@openbots/ui/icon`, `--v2-*` tokens |
| Mounting into an imperative renderer | The existing `render()`-into-host pattern used for the markdown copy button |
| Export | Browser blob download, so the desktop's own download/save handling applies |

## 3. New components

- `packages/session-ui/src/components/visualization/model.ts` — the visualization contract and the
  validators for untrusted model output (`readMermaid`, `readChart`, `safeTitle`, `visualizationFilename`).
- `packages/session-ui/src/components/visualization/visualization.tsx` — header, toolbar, zoom/pan, source
  view, fullscreen, export, error card.
- `visualization/mount.tsx` — Solid root per markdown code block, with a disposer.
- `visualization/echarts.ts` — lazy ECharts load, theme helpers.
- `visualization/export.ts` — SVG download, SVG→PNG rasterisation, data-URL download.
- `visualization/visualization.css` — panel styling on existing tokens.
- `visualization/visualization.stories.tsx` — the three skill outputs, light and dark, plus refusals.

## 4. Skills

Three filesystem skills, seeded through the existing importer:

- `packages/core/src/skill/seed/diagram-generator/{SKILL.md,references/diagram-types.md}`
- `packages/core/src/skill/seed/chart-generator/{SKILL.md,references/chart-types.md}`
- `packages/core/src/skill/seed/architecture-diagram-generator/{SKILL.md,references/architecture-patterns.md}`

`seed.ts` was generalised from the single release-notes seed to a list, so all four bundled skills install
through `SkillImport.install` on first run, keep the slug folder, are renamed to their user-facing title, and
never overwrite an existing folder. `supervisor.ts` seeds them at startup.

## 5. Files modified

- `packages/session-ui/src/components/markdown.tsx` — mounts a visualization per code block, disposes on
  re-render and unmount.
- `packages/session-ui/src/components/markdown.css` — hides the raw fence once a visualization owns it.
- `packages/session-ui/src/components/markdown-mermaid.ts` — Mermaid themed from app tokens (base theme in
  light, dark theme in dark) instead of the default lavender palette.
- `packages/core/src/skill/seed.ts`, `packages/core/src/plugin/supervisor.ts`.
- `packages/session-ui/package.json`, `bun.lock` — dependency.

## 6. Dependencies added

`echarts@6.1.0` (session-ui). No other package. Mermaid was already present.

## 7. Security controls

- Mermaid: validated before render (type allowlist, 40k chars, 500 lines); refuses `%%{...}%%` directives,
  `click` handlers, `javascript:` and `<script>`; rendering stays on `securityLevel: "strict"` with HTML labels
  off.
- ECharts: JSON only, so no function can arrive; top-level allowlist (unknown keys are refused, not dropped);
  series-type allowlist; recursion rejects `__proto__`, `constructor`, `prototype`, `formatter`, `renderItem`,
  `graphic`, `toolbox`; bounded to 24 series / 20,000 points / 200k chars; accepted option is re-parsed from JSON
  so only plain data reaches ECharts.
- Exports are blobs from the DOM the app already rendered — no arbitrary path writes, no embedded remote
  resources in the exported SVG.
- No credential, network call or provider key was added; no Electron setting was changed.

## 8. Test results

| Check | Result |
| --- | --- |
| `bun test --conditions=browser src/components/visualization` | **39 pass, 0 fail** |
| `bun test --conditions=browser src` (session-ui, whole package) | **351 pass, 0 fail** |
| `bun test test/skill-seed.test.ts` (core) | **4 pass, 0 fail** |
| `bun run --cwd packages/session-ui typecheck` | pass (288 files) |
| `bun run --cwd packages/core typecheck` | pass (2,075 files) |
| `bun run lint:changed` | pass — 0 problems in 18 changed files |

The unit tests cover type detection, all supported heads, helper rejection, size and node bounds, prototype
pollution, unsupported settings, unsupported series types, dataset bounds, title and filename derivation, and
skill installation/idempotency.

## 9. Renderer verification (Storybook, manually driven)

Verified in the running Storybook (`localhost:6006`), stories under `components-visualization`:

- flowchart rendered from markdown; ER, architecture and bar/line charts rendered;
- header shows title, `MERMAID`/`ECHARTS` badge, and nine labelled toolbar buttons;
- zoom in `100% → 120%`, zoom out `→ 80%`, transform applied to the canvas;
- source view opens and shows the exact source;
- fullscreen dialog opens with the title and a live diagram;
- refusals render as readable cards that keep the source (directive and `formatter` examples);
- light and dark both render; the chart uses the brand palette and a single heading.
- The chart was re-rendered after the contract was re-typed to Effect `Schema.Json` with `Schema.is` guards
  (the repo's anti-slop rules forbid `typeof` narrowing and `unknown`-valued dictionaries); output is unchanged.

Not verified: an actual file landing on disk from SVG/PNG export (needs the desktop download path), keyboard
tab order, panning with a real pointer drag, and horizontal overflow at other window widths.

## 10. E2E

Not run. The app E2E harness cannot mount the composer — existing **P0-4** (`docs/issues/P0-4-project-activation-composer.md`):
the fixture project renders `ProjectLanding` and no `[data-component="composer-editor"]`. That is an existing
application failure, not a visualization failure; the brief forbids touching it and forbids claiming E2E success.
The visualization path was therefore verified at the renderer level, through the same `Markdown` component the
chat uses.

## 11. Windows verification

All of the above ran on this Windows host (win32, Bun 1.4.4, Chromium preview). Seeded skill installation was
executed on Windows paths.

## 12. macOS verification

**Not performed.** This host is Windows-only; nothing in the change uses a platform-specific API (blob download,
Mermaid, ECharts are portable), but macOS remains unverified.

## 13. Screenshots

- `docs/verification/ui/viz-diagram-light.png` — diagram-generator output
- `docs/verification/ui/viz-architecture-light-2.png` — architecture-diagram-generator output
- `docs/verification/ui/viz-chart-light-2.png` — chart-generator output (light)
- `docs/verification/ui/viz-chart-dark.png` — chart-generator output (dark)
- `docs/verification/ui/viz-invalid-source.png` — safe refusals
- `docs/verification/ui/viz-fullscreen-dark.png` — fullscreen preview

## 14. Known limitations

- Backend selection is by fence language (`mermaid`, `echarts`), which the skills are instructed to emit; a model
  that ignores the instruction falls back to an ordinary code block, not to a renderer guess.
- The Mermaid theme is fixed at first render; switching light/dark in-session does not repaint existing diagrams
  until they are re-mounted. Charts pick the theme at init and are re-created on remount.
- `dataZoom` and `toolbox` are not allowlisted, so long series are aggregated rather than zoomable; ECharts pan is
  therefore limited to its own interactions.
- PNG/SVG export writes through a browser download, not the desktop `FilesSaveFile` dialog.
- Titles come from `%% title:` / Mermaid `title` / the chart heading; otherwise the panel falls back to "Diagram"
  or "Chart".
- Only Mermaid and ECharts exist. D2, PlantUML, BPMN, diagrams.net, interactive editing and collaboration are
  deferred, with the renderer seam (`Visualization` union + one mount point) as the extension point.

## 15. Remaining blockers (unchanged by this work)

P0-1 approval-scope escalation, P0-2 session isolation, P0-3 Windows shell confinement, P0-4 project
activation/composer, macOS runtime verification, and the security suite's 47 failures.

## 16. Git status

Uncommitted by design: nothing was committed, merged or pushed. `git status` on `phase-1-verification` shows the
previously preserved Phase 1 UI work plus every file listed in §3–§6 of this report.
