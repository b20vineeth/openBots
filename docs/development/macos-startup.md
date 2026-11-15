# macOS startup

OpenBots Desktop runs through Bun, Electron and Vite/Rolldown. This page covers the supported
runtime, installing the prerequisites, and the two supported ways to start the app on macOS.

## Supported environment

| Requirement | Version |
| --- | --- |
| macOS | 13 or newer, Apple Silicon (`arm64`) or Intel (`x86_64`) |
| Node.js | **>= 22.12.0** (enforced) |
| Bun | **1.4.4** (the version pinned in `packageManager`) |
| Xcode Command Line Tools | Required only when a native dependency needs rebuilding |

The Node.js baseline is not arbitrary. Rolldown 1.2.5 imports `node:util.styleText`, Vite 8 declares
`^20.19.0 || >=22.12.0`, and Electron 44.9.1 declares `node >= 22.12.0`. OpenBots therefore requires
Node.js 22.12 or newer; the desktop launcher and `bun run dev:desktop` both refuse to start on an
older runtime.

## Install Node.js

Homebrew:

```bash
brew install node@22
export PATH="$(brew --prefix node@22)/bin:$PATH"
```

nvm:

```bash
nvm install 22
nvm use 22
```

fnm, Volta and the official Node.js installer work as well. The launcher looks for Node.js on
`PATH`, then in Homebrew, Volta, nvm and fnm locations, because Finder starts scripts with a minimal
`PATH`.

## Install Bun

```bash
curl -fsSL https://bun.sh/install | bash
```

Open a new terminal afterwards so `~/.bun/bin` is on `PATH`.

## Install dependencies

From the repository root:

```bash
bun install
```

The launcher never installs dependencies for you. If `node_modules` or Electron is missing it stops
and asks you to run `bun install`.

## Start OpenBots

Terminal:

```bash
./start-openbots-macos.command
```

Finder: double-click `start-openbots-macos.command`. The executable bit is committed to Git; if a
copy lost it, restore it with `chmod +x start-openbots-macos.command`.

Directly through Bun:

```bash
bun run dev:desktop
```

Both paths run the same runtime validation before Vite or Electron starts. The direct command is the
official desktop development entry point; the launcher only adds prerequisite checks and PATH
resolution for Finder.

## Standard startup sequence

```bash
node --version
bun --version
bun install
./start-openbots-macos.command
```

## Verify the application

A successful launch prints the runtime summary, then the Electron window opens. The main process
starts the isolated backend service and the renderer connects to Vite. The window restores the
previous session when one exists; otherwise it shows the welcome screen. The chat composer, model
selector and Settings should all respond.

## Common failures

### `node:util` does not provide an export named `styleText`

The Node.js used by the desktop child processes is too old. Check the executable:

```bash
which node
node --version
```

Use Node.js 22.12 or newer and restart the terminal. `bun run dev:desktop` prints the detected
executable, version and required baseline before aborting.

### Electron `ERR_REQUIRE_ESM` for `@electron/get`

Electron 44's installer is CommonJS and requires the ESM-only `@electron/get`. OpenBots runs that
installer with Bun instead of Node, and only when the Electron binary is missing or does not match
the installed package. If it still fails, remove the generated binary and retry:

```bash
rm -rf node_modules/electron/dist
bun install
```

### Rolldown native binding or import failures

Confirm the Node.js version first. Then reinstall dependencies without changing the lockfile:

```bash
bun install --frozen-lockfile
```

The `@rolldown/binding-darwin-arm64` package must be present for Apple Silicon.

### Certificate validation errors during install

Do not disable TLS verification or use insecure install flags. Fix the certificate chain or proxy
configuration instead, for example by trusting the corporate root certificate in the system keychain
and setting `NODE_EXTRA_CA_CERTS` to its path.

### Port 5173 already in use

`dev.ts` refuses to start when another renderer dev server owns the port, because the window would
load that checkout's UI. Stop the other process and retry.
