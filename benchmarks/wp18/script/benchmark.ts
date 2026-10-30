import { main } from "../src/runner/cli.ts"

process.exit(await main(process.argv.slice(2)))
