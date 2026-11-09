# openBots

openBots is an open-source, AI-powered development tool and workspace assistant built for autonomous coding, intelligent agent workflows, and multi-model collaboration.

---

## Features

- **Multi-Model AI Support**: Seamlessly integrate with DeepSeek (including DeepSeek-R1 reasoning), Anthropic Claude, OpenAI, Google Gemini, and local models via Ollama or any OpenAI-compatible API.
- **Desktop & Terminal Interfaces**: Choose between a modern, responsive Electron + SolidJS desktop app or a fast, terminal-native TUI.
- **Autonomous Agent Workflows**: Run multi-step agent execution loops with tool calling, filesystem editing, terminal interaction, and web search.
- **Model Context Protocol (MCP)**: First-class support for expanding your toolset with custom and remote MCP servers.
- **Full Privacy & Local Control**: Complete ownership of your data, session histories, and local configurations.

---

## Quick Start

### Prerequisites

- [Bun](https://bun.sh) (v1.4.4 or later)
- Node.js (v20+ recommended)

### Installation

Clone the repository and install dependencies:

```bash
git clone https://github.com/b20vineeth/openBots.git
cd openBots
bun install
```

Dependencies that have no compatible registry release are checked into `vendor/`
(see `vendor/ghostty-web` and `vendor/solidjs-start`), so installation does not
contact an external preview package host.

---

## Running openBots

### 1. Desktop Application

Launch the desktop client in development mode:

```bash
bun run dev:desktop
```

### 2. Terminal Interface (TUI / CLI)

Start the interactive terminal UI:

```bash
bun run dev
```

Or connect to an active local background service:

```bash
bun run dev:live
```

### 3. Desktop app, Web UI / Storybook

Start the OpenBots desktop application (the canonical local UI):

```bash
bun run start
```

`start.cmd` on Windows runs this same command, and an editor or agent launch should too.
See [doc/startup/launch-surfaces.md](doc/startup/launch-surfaces.md) for the surface table, ports
and the development-only startup identity log.

- **Browser app** (web development only, no local backend): `bun run dev:web`
- **Component Storybook**: `bun run dev:storybook`

---

## Configuration

openBots can be configured at the project level via `.openbots/` (or `openbots.json`) or globally in your user configuration directory:

- **Windows**: `%LOCALAPPDATA%\openbots`
- **macOS / Linux**: `~/.config/openbots` and `~/.local/share/openbots`

### Environment Variables

Configure your provider API keys directly:

```bash
export DEEPSEEK_API_KEY="your-key-here"
export OPENAI_API_KEY="your-key-here"
export ANTHROPIC_API_KEY="your-key-here"
export GEMINI_API_KEY="your-key-here"
```

---

## Architecture

openBots is organized as a modular TypeScript/Bun monorepo:

- `packages/desktop`: Electron main process, window management, and native bridge.
- `packages/app`: Core application UI built with SolidJS and Tailwind.
- `packages/core`: Session execution coordinator, agent loops, SQLite persistence, and tool runners.
- `packages/cli`: CLI binaries and background server daemon.
- `packages/ai`: Unified LLM protocol adapters and streaming parsers.
- `packages/tui`: Terminal User Interface powered by `@opentui`.

---

## License

MIT License. See [LICENSE](LICENSE) for details.
