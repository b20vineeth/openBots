import { defineConfig } from "vite"
import solid from "vite-plugin-solid"

export default defineConfig({
  root: "e2e/browser/src/renderer",
  base: "./",
  plugins: [solid()],
  build: {
    outDir: "../../out/renderer",
    emptyOutDir: true,
    target: "chrome130",
  },
})
