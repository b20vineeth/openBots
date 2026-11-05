// workerd has no filesystem paths to tree-sitter grammar artifacts. CodeParser
// loads these lazily and fails with a clear error when initialization is
// impossible, so empty paths keep module load side-effect free.
export const parserGrammarWasm = { go: "", java: "", javascript: "", python: "", sql: "", tsx: "", typescript: "" }
