import path from "node:path"
import { fileURLToPath } from "node:url"

// The grammar files ship next to this module so Node builds resolve them without
// a package manager layout. Packaged executables point the environment variables
// at their extracted asset directory instead.
const directory = fileURLToPath(new URL("./grammars/", import.meta.url))

export const parserGrammarWasm = {
  go: process.env.openbots_TREE_SITTER_GO_WASM_PATH ?? path.join(directory, "tree-sitter-go.wasm"),
  java: process.env.openbots_TREE_SITTER_JAVA_WASM_PATH ?? path.join(directory, "tree-sitter-java.wasm"),
  javascript:
    process.env.openbots_TREE_SITTER_JAVASCRIPT_WASM_PATH ?? path.join(directory, "tree-sitter-javascript.wasm"),
  python: process.env.openbots_TREE_SITTER_PYTHON_WASM_PATH ?? path.join(directory, "tree-sitter-python.wasm"),
  sql: process.env.openbots_TREE_SITTER_SQL_WASM_PATH ?? path.join(directory, "tree-sitter-sql.wasm"),
  tsx: process.env.openbots_TREE_SITTER_TSX_WASM_PATH ?? path.join(directory, "tree-sitter-tsx.wasm"),
  typescript:
    process.env.openbots_TREE_SITTER_TYPESCRIPT_WASM_PATH ?? path.join(directory, "tree-sitter-typescript.wasm"),
}
