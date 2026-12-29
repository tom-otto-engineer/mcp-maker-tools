# mcp-maker-tools

Four checks to run on an MCP server before you launch it, from the terminal or CI:

| Command | What it checks | Browser version |
| --- | --- | --- |
| `readme` | Whether your README tells people what the server does, how to install it and how to configure their app | [MCP README checker](https://launchmcp.co/mcp-readme-checker) |
| `server-json` | Your `server.json` against the official MCP Registry schema (2025-12-11), plus the namespace proof you need to publish | [server.json generator](https://launchmcp.co/mcp-server-json-generator) |
| `tools` | Your tool names, descriptions and input schemas, the way a model will read them | [Tool description linter](https://launchmcp.co/mcp-tool-description-linter) |
| `install-buttons` | Builds "Add to Cursor" and "Install in VS Code" buttons for your README, plus the `claude mcp add` line | [Install button generator](https://launchmcp.co/mcp-install-button-generator) |

The browser versions on [Launch MCP](https://launchmcp.co) run the same code. Nothing leaves your machine.

## Setup

Needs Node.js 22.18 or newer (it runs the TypeScript directly, no build step).

```bash
git clone <this repo> && cd mcp-maker-tools
npm install   # dev tools only: TypeScript and Vitest
```

## Commands

```bash
# README: score out of 100, with a fix for each warning (exit 1 on a failed check)
node src/cli.ts readme ../my-server/README.md

# server.json: schema problems and the publish steps for your namespace
node src/cli.ts server-json ../my-server/server.json

# tools: pass a saved tools/list response, its result, or a bare array of tools
npx @modelcontextprotocol/inspector --cli node build/index.js --method tools/list > tools.json
node src/cli.ts tools tools.json

# install buttons for a local server...
node src/cli.ts install-buttons my-server -- npx -y @you/my-server
# ...or a remote one
node src/cli.ts install-buttons my-server --url https://example.com/mcp
```

Every command reads stdin when you pass `-` instead of a file, so it drops into a CI step:

```yaml
- run: node mcp-maker-tools/src/cli.ts readme README.md
- run: node mcp-maker-tools/src/cli.ts server-json server.json
```

## As a library

```ts
import { checkReadme } from './src/readmeCheck.ts';
import { validateServerJson } from './src/serverJson.ts';
import { lintTools } from './src/toolLint.ts';
import { installLinks, badgeMarkdown } from './src/installLinks.ts';
```

All four modules are pure functions with no dependencies.

## Tests

```bash
npm test
npm run typecheck
```

## When it passes

Launch it. [Launch MCP](https://launchmcp.co/submit) is a launch site for MCP servers: makers post what they built and get upvotes, comments and their first users.

## License

MIT
