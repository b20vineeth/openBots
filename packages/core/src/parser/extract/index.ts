export * as Extractors from "./index.js"

import type { ExtractInput, ExtractResult } from "./outline.js"
import { GoExtract } from "./go.js"
import { JavaExtract } from "./java.js"
import { JavaScriptExtract } from "./javascript.js"
import { PythonExtract } from "./python.js"
import { SqlExtract } from "./sql.js"

export function extract(input: ExtractInput): ExtractResult {
  if (input.language === "java") return JavaExtract.extract(input)
  if (input.language === "python") return PythonExtract.extract(input)
  if (input.language === "go") return GoExtract.extract(input)
  if (input.language === "sql") return SqlExtract.extract(input)
  return JavaScriptExtract.extract(input)
}
