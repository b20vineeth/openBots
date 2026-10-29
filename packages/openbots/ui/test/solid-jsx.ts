import { plugin } from "bun"

// Bun transpiles TSX against the tsconfig `jsxImportSource`, but `solid-js/jsx-runtime` has no runtime
// exports because Solid's compiler normally replaces JSX. Tests run without that compiler, so compile
// JSX against Solid's hyperscript runtime instead.
const transpiler = new Bun.Transpiler({
  loader: "tsx",
  trimUnusedImports: true,
  tsconfig: { compilerOptions: { jsx: "react-jsx", jsxImportSource: "solid-js/h" } },
})

// The transpiler names the runtime helpers per file (`jsx_ab12cd`) but does not emit the import for them, so a
// file that compiles JSX would reference helpers that do not exist. Add the import it needs.
function compile(source: string) {
  const code = transpiler.transformSync(source)
  const helpers = [...new Set([...code.matchAll(/\b(?:jsx|jsxs|jsxDEV|Fragment)_[a-z0-9]+/g)].map((match) => match[0]))]

  if (helpers.length === 0) return code

  const imports = helpers.map((helper) => {
    const name = helper.slice(0, helper.lastIndexOf("_"))

    return name === "jsx" || name === "jsxs" || name === "jsxDEV" || name === "Fragment"
      ? `${name} as ${helper}`
      : helper
  })

  return `import { ${imports.join(", ")} } from "solid-js/h/jsx-runtime"\n${code}`
}

plugin({
  name: "solid-jsx-runtime",
  setup(build) {
    build.onLoad({ filter: /\.[jt]sx$/ }, async (args) => ({
      contents: compile(await Bun.file(args.path).text()),
      loader: "js",
    }))
  },
})
