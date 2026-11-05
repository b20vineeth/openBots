// @ts-ignore Bun embeds static file imports when compiling the CLI.
import go from "./grammars/tree-sitter-go.wasm" with { type: "file" }
// @ts-ignore Bun embeds static file imports when compiling the CLI.
import java from "./grammars/tree-sitter-java.wasm" with { type: "file" }
// @ts-ignore Bun embeds static file imports when compiling the CLI.
import javascript from "./grammars/tree-sitter-javascript.wasm" with { type: "file" }
// @ts-ignore Bun embeds static file imports when compiling the CLI.
import python from "./grammars/tree-sitter-python.wasm" with { type: "file" }
// @ts-ignore Bun embeds static file imports when compiling the CLI.
import sql from "./grammars/tree-sitter-sql.wasm" with { type: "file" }
// @ts-ignore Bun embeds static file imports when compiling the CLI.
import tsx from "./grammars/tree-sitter-tsx.wasm" with { type: "file" }
// @ts-ignore Bun embeds static file imports when compiling the CLI.
import typescript from "./grammars/tree-sitter-typescript.wasm" with { type: "file" }

export const parserGrammarWasm = { go, java, javascript, python, sql, tsx, typescript }
