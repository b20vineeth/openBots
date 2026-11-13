# OB-DOC: document generation (Phase 1 P0)

Status: **Increment 1 partially complete.** Excel authoring core is implemented and tested. Word, PDF
and shared artifact management are not started. The spreadsheet tool is not registered yet, so the
model cannot call generation end to end.

## Architecture as found

- Skills are filesystem folders with a `SKILL.md`; bundled ones are inlined into
  `packages/core/src/skill/seed.ts` and installed through `SkillImport`. They carry instructions, not
  executable code, so a skill alone cannot produce a workbook.
- `packages/core/src/builtin-agent.ts` already defines the **Document & Excel** agent
  (`document-excel`) whose `tools` list names `spreadsheet`, `documents`, `pdf`, `office365`,
  `sharepoint`, `google-drive`. None of those tools exist: `packages/core/src/tool/plugin` has no such
  files, so the agent currently declares capabilities it cannot run.
- Tool plugins follow a fixed shape (`packages/core/src/tool/plugin/write.ts`): `ctx.tool.transform`,
  an Effect Schema `Input`/`Output`, and file work through `FileAccess.resolve` +
  `authorizeMutation` + `FileMutation.write`, registered in `packages/core/src/plugin/internal.ts`.
- No document libraries were present. `exceljs@4.4.0` was added to `packages/core`.

## Implemented

`packages/core/src/spreadsheet/workbook.ts` — a pure XLSX authoring core:

- `build(spec)` writes worksheets with columns, rows, header styling, alternating banding, merges,
  freeze panes, auto filter and formulas (`{ formula, result }`).
- `update(existing, spec)` rewrites only the worksheets the spec names and leaves the rest untouched.
- `inspect(bytes)` reads sheets, rows, formulas and merge ranges back through the same parser a
  preview would use.
- `toCsv(bytes, sheet)` exports one worksheet with CSV quoting.
- `validate(spec)` refuses empty workbooks, invalid/duplicate sheet names, malformed merge ranges and
  — deliberately — native charts, because ExcelJS cannot author them. Substituting an image would be a
  silent lie about the artifact.

`packages/core/test/spreadsheet.test.ts` — 8 tests, all passing: multi-sheet round trip with formulas,
header styling and banding, chart refusal, invalid-name refusal, single-sheet update isolation, CSV
quoting, 5,000-row sheet.

Sample artifact: `docs/verification/documents/sample-test-execution.xlsx` (9,194 bytes, sha256
`956561f5c12babee6d3537b5184baa90…`): Summary (formula total), Test Cases, Defects, Metrics
(cross-sheet formulas).

## Not implemented

1. **Tool registration.** A `spreadsheet` tool plugin was written and reverted: its `execute` return
   type does not satisfy the `Tool.Info` output contract (`Result<Struct<…>>` mismatch) and resolving
   that needs more work than could be verified here. Until it is registered, the agent cannot generate
   a workbook from chat.
2. **excel-generator skill** — not written, because it would instruct the model to call a tool that
   does not exist.
3. **Word**: no `word-generator`, no `docx` dependency, no sample DOCX.
4. **PDF**: no `pdf-generator`, no PDF library, no sample PDF.
5. **Shared artifacts**: no artifact record, card, preview, Open/Save As, or project/conversation
   association.
6. Native Excel charts need a library that supports them (ExcelJS does not); `excel4node` is the
   candidate to evaluate before promising charts.
7. macOS verification of any of the above.

## Verification

```
cd packages/core
bun test test/spreadsheet.test.ts   # 8 pass, 0 fail
bun typecheck                       # clean, 2,078 files
```
