/**
 * README checker for MCP server makers. Reads a README (pasted, or fetched
 * from GitHub in the browser) and checks what people and directories need to
 * install and trust the server: what it does, how to install it, a config
 * per client that parses, keys explained, a tool list, licence, and the
 * details that break when the README is shown off GitHub.
 *
 * Pure: runs in the browser and in tests.
 */

export type CheckState = 'pass' | 'warn' | 'fail';
export interface ReadmeCheck {
  id: string;
  label: string;
  state: CheckState;
  detail: string;
  fix?: string;
}
export interface ReadmeReport {
  checks: ReadmeCheck[];
  score: number;
  words: number;
}

interface CodeBlock {
  lang: string;
  body: string;
}

/** Fenced code blocks, with their language tag. */
export function codeBlocks(md: string): CodeBlock[] {
  return [...md.matchAll(/^(```|~~~)\s*([\w+-]*)[^\n]*\n([\s\S]*?)^\1\s*$/gm)].map((m) => ({ lang: m[2].toLowerCase(), body: m[3] }));
}

const withoutCode = (md: string) => md.replace(/^(```|~~~)[\s\S]*?^\1\s*$/gm, '').replace(/`[^`\n]*`/g, (s) => s);
const headings = (md: string) => [...withoutCode(md).matchAll(/^(#{1,6})\s+(.+?)\s*#*\s*$/gm)].map((m) => ({ level: m[1].length, text: m[2].trim() }));
const stripJsonComments = (text: string) => text.replace(/^\s*\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');

const CLIENTS: [string, RegExp][] = [
  ['Claude Desktop', /claude[ _-]?desktop|claude_desktop_config/i],
  ['Claude Code', /claude[ _-]?code|claude mcp add/i],
  ['Cursor', /\bcursor\b/i],
  ['VS Code', /vs ?code|visual studio code|\.vscode\/mcp\.json|code --add-mcp/i],
  ['Windsurf', /windsurf/i],
  ['Codex', /\bcodex\b/i],
  ['ChatGPT', /chatgpt/i],
  ['Gemini CLI', /gemini[ -]cli/i],
  ['Zed', /\bzed\b/i],
];

const INSTALL_HEADING = /install|setup|set up|getting started|quick ?start|usage|configuration|connect/i;
const INSTALL_COMMAND = /\b(npx\s+(-y\s+)?[@\w]|uvx\s+\w|pip install|pipx install|npm (i|install) (-g )?[@\w]|docker run|claude mcp add|codex mcp add|code --add-mcp|go install|cargo install|brew install|dnx\s)|"(command|url|serverUrl)"\s*:/;
const PLACEHOLDER_TEXT = /\b(TODO|TBD|FIXME|lorem ipsum)\b|your[- ]server[- ]name|<insert[^>]*>|\[insert[^\]]*\]/i;

export function checkReadme(markdown: string): ReadmeReport {
  const md = markdown.replace(/\r\n/g, '\n');
  const checks: ReadmeCheck[] = [];
  const push = (c: ReadmeCheck) => checks.push(c);
  const blocks = codeBlocks(md);
  const prose = withoutCode(md);
  const hs = headings(md);
  const words = prose.replace(/<[^>]+>/g, ' ').replace(/[#>*_`[\]()!|-]/g, ' ').split(/\s+/).filter((w) => /[a-z]/i.test(w)).length;

  // 1. Title
  const h1 = hs.find((h) => h.level === 1) ?? (/<h1[^>]*>([\s\S]*?)<\/h1>/i.test(md) ? { level: 1, text: md.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)![1].replace(/<[^>]+>/g, '').trim() } : undefined);
  const firstHeading = hs[0] && md.trimStart().split('\n').slice(0, 4).some((l) => l.trim() === `${'#'.repeat(hs[0].level)} ${hs[0].text}`) ? hs[0] : undefined;
  push(
    h1
      ? { id: 'title', label: 'Title', state: 'pass', detail: `"${h1.text.slice(0, 80)}"` }
      : firstHeading
        ? { id: 'title', label: 'Title', state: 'warn', detail: `Starts with a level-${firstHeading.level} heading ("${firstHeading.text.slice(0, 60)}"), not a # title.`, fix: 'Make the first heading a single # so directories and search engines read it as the name.' }
        : { id: 'title', label: 'Title', state: 'fail', detail: 'No # heading at the top.', fix: 'Start with "# Your Server Name". Directories and search engines use it as the name.' },
  );

  // 2. What it does, early
  const intro = prose
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#') && !/^(\[!\[|!\[|<img|<p|<\/p|<a |<div|<\/div|\||---|\* \[|- \[)/i.test(l))
    .slice(0, 3)
    .join(' ');
  const introWords = intro.split(/\s+/).filter(Boolean).length;
  push(
    introWords >= 12
      ? { id: 'summary', label: 'What it does', state: 'pass', detail: `Opens with: "${intro.slice(0, 140)}${intro.length > 140 ? '…' : ''}"` }
      : {
          id: 'summary',
          label: 'What it does',
          state: introWords ? 'warn' : 'fail',
          detail: introWords ? `The opening text is only ${introWords} words.` : 'No plain sentence before the first section.',
          fix: 'Under the title, say in one or two sentences what the server lets an agent do and for whom ("Lets Claude, Cursor and other MCP clients search and update Linear issues").',
        },
  );

  // 3. Install section + command
  const installHeading = hs.find((h) => h.level >= 2 && INSTALL_HEADING.test(h.text));
  const installCommand = blocks.some((b) => INSTALL_COMMAND.test(b.body)) || INSTALL_COMMAND.test(md);
  push(
    installHeading && installCommand
      ? { id: 'install', label: 'Install steps', state: 'pass', detail: `"${installHeading.text}" section with a command or config to copy.` }
      : {
          id: 'install',
          label: 'Install steps',
          state: installCommand ? 'warn' : 'fail',
          detail: installCommand ? 'There is an install command, but no Installation or Setup heading leads to it.' : 'No command or config block a user can copy.',
          fix: installCommand
            ? 'Put it under a "## Installation" (or "## Setup") heading so people and parsers find it.'
            : 'Add a "## Installation" section with the exact command (npx -y …, uvx …, docker run -i …) or the remote URL, inside a code block.',
        },
  );

  // 4. Config blocks parse
  const configBlocks = blocks.filter((b) => ['json', 'jsonc', 'json5', ''].includes(b.lang) && /"(mcpServers|servers|command|url|serverUrl)"\s*:/.test(b.body));
  const broken = configBlocks.filter((b) => {
    const body = b.lang === 'jsonc' ? stripJsonComments(b.body) : b.body;
    try {
      JSON.parse(/^\s*"[^"]+"\s*:/.test(body) ? `{${body}}` : body); // an excerpt like "name": { … } is fine
      return false;
    } catch {
      return !/\.\.\.|…/.test(b.body); // a deliberately shortened example is not an error
    }
  });
  if (!configBlocks.length) {
    const toml = blocks.some((b) => /\[mcp_servers\./.test(b.body));
    push({
      id: 'config',
      label: 'Client config',
      state: toml || installCommand ? 'warn' : 'fail',
      detail: installCommand ? 'An install command, but no JSON config block ("mcpServers" or "servers") for apps it does not cover.' : 'No JSON config block ("mcpServers" or "servers").',
      fix: 'Most clients install from a JSON block. Add a complete { "mcpServers": { … } } example that people can paste as is.',
    });
  } else if (broken.length) {
    push({
      id: 'config',
      label: 'Client config',
      state: 'fail',
      detail: `${broken.length} of ${configBlocks.length} config block${configBlocks.length === 1 ? '' : 's'} will not parse as JSON (trailing comma, comment or missing brace).`,
      fix: 'Copy each block into your own client and check it loads. Mark blocks with comments as ```jsonc, and only VS Code accepts those.',
    });
  } else push({ id: 'config', label: 'Client config', state: 'pass', detail: `${configBlocks.length} config block${configBlocks.length === 1 ? '' : 's'}, all valid JSON.` });

  // 5. Clients covered
  const clients = CLIENTS.filter(([, re]) => re.test(md)).map(([name]) => name);
  push(
    clients.length >= 3
      ? { id: 'clients', label: 'Clients covered', state: 'pass', detail: clients.join(', ') }
      : {
          id: 'clients',
          label: 'Clients covered',
          state: clients.length ? 'warn' : 'fail',
          detail: clients.length ? `Only ${clients.join(' and ')}.` : 'No MCP client is named.',
          fix: 'Show setup for at least Claude (Desktop or Code), Cursor and VS Code. Their formats differ: VS Code uses "servers" and a "type".',
        },
  );

  // 7. Keys and env vars explained
  const envNames = [...new Set(blocks.flatMap((b) => [...b.body.matchAll(/"([A-Z][A-Z0-9_]{2,})"\s*:\s*"/g), ...b.body.matchAll(/(?:-e|--env)\s+([A-Z][A-Z0-9_]{2,})=/g)].map((m) => m[1])))];
  const unexplained = envNames.filter((name) => !prose.includes(name));
  if (envNames.length) {
    push(
      unexplained.length
        ? { id: 'env', label: 'Keys and settings', state: 'warn', detail: `Used in config but never explained: ${unexplained.slice(0, 6).join(', ')}.`, fix: 'Add a table of every environment variable: what it is, whether it is required, and where to get the key.' }
        : { id: 'env', label: 'Keys and settings', state: 'pass', detail: `${envNames.length} variable${envNames.length === 1 ? '' : 's'}, each explained in the text.` },
    );
  }

  // 8. Tools listed
  const toolsHeading = hs.find((h) => /\btools?\b|capabilit|features|what (it|you) can do/i.test(h.text));
  const toolNames = new Set([...prose.matchAll(/(?:`|\*\*)([a-z][a-z0-9]*(?:[_-][a-z0-9]+)+)(?:`|\*\*)/g)].map((m) => m[1]));
  push(
    toolsHeading && toolNames.size >= 2
      ? { id: 'tools', label: 'Tool list', state: 'pass', detail: `"${toolsHeading.text}" section, ${toolNames.size} tool names.` }
      : toolsHeading || toolNames.size >= 2
        ? { id: 'tools', label: 'Tool list', state: 'warn', detail: toolsHeading ? `"${toolsHeading.text}" section, but no tool names in backticks.` : `${toolNames.size} tool names, but no Tools heading.`, fix: 'List every tool under "## Tools" as `tool_name`: what it does, so users know what they are giving the agent.' }
        : { id: 'tools', label: 'Tool list', state: 'fail', detail: 'No list of the tools the server exposes.', fix: 'Add "## Tools" with each tool name and one line on what it does. It is the first thing people check before installing.' },
  );

  // 9. Requirements
  const requirements = /node(\.js)?\s*(v?\d|>=|version)|python\s*(3\.\d|>=|version)|requires?|prerequisites|requirements|docker (desktop|installed)|\buv\b/i.test(prose);
  push(
    requirements
      ? { id: 'requirements', label: 'Requirements', state: 'pass', detail: 'Says what needs to be installed first.' }
      : { id: 'requirements', label: 'Requirements', state: 'warn', detail: 'No runtime requirements.', fix: 'Say what must be installed first (Node.js 20+, Python 3.11 and uv, Docker) and any account or plan needed.' },
  );

  // 10. Licence
  const licence = hs.some((h) => /licen[cs]e/i.test(h.text)) || /\b(MIT|Apache[- ]2\.0|GPL|BSD|MPL|ISC)\b.{0,40}licen[cs]e|licen[cs]ed under/i.test(md) || /img\.shields\.io\/[^)]*license/i.test(md);
  push(
    licence
      ? { id: 'licence', label: 'Licence', state: 'pass', detail: 'Licence stated.' }
      : { id: 'licence', label: 'Licence', state: 'warn', detail: 'No licence in the README.', fix: 'Add a "## License" line (and a LICENSE file). Many teams cannot install code without one.' },
  );

  // 11. Security / permissions
  const security = /security|permission|read-only|read only|scopes?\b|access to|data (is|are) sent|privacy|destructive/i.test(prose);
  push(
    security
      ? { id: 'security', label: 'Access and safety', state: 'pass', detail: 'Explains what the server can access.' }
      : { id: 'security', label: 'Access and safety', state: 'warn', detail: 'Nothing on what the server can read, change or send.', fix: 'Add a short "Security" note: which scopes or permissions it needs, which tools change data, and where data goes.' },
  );

  // 12. Relative images and links
  const relative = [...md.matchAll(/!\[[^\]]*\]\((?!<?(?:https?:|data:))<?([^)\s>]+)|<img[^>]+src=["'](?!https?:|data:)([^"']+)/gi)].map((m) => m[1] ?? m[2]);
  push(
    relative.length
      ? { id: 'images', label: 'Images off GitHub', state: 'warn', detail: `${relative.length} image${relative.length === 1 ? '' : 's'} with a relative path (${relative.slice(0, 2).join(', ')}).`, fix: 'npm, PyPI and directories show your README away from the repo, where relative images break. Use full https://raw.githubusercontent.com/… URLs.' }
      : { id: 'images', label: 'Images off GitHub', state: 'pass', detail: 'No relative image paths.' },
  );

  // 13. Leftovers
  const leftover = prose.match(PLACEHOLDER_TEXT);
  if (leftover) push({ id: 'leftovers', label: 'Leftover template text', state: 'warn', detail: `Found "${leftover[0]}".`, fix: 'Remove template and TODO text before launch; it reads as unfinished.' });

  // 14. Length
  push(
    words >= 250
      ? { id: 'length', label: 'Length', state: 'pass', detail: `${words.toLocaleString('en-US')} words of text.` }
      : { id: 'length', label: 'Length', state: words >= 100 ? 'warn' : 'fail', detail: `${words} words of text outside code.`, fix: 'A README this short leaves people guessing. Cover what it does, install, tools, settings and limits; 250 words is a fair floor.' },
  );

  // Info-level extras that never cost points.
  const hasButtons = /cursor\.com\/(en\/)?install-mcp|cursor:\/\/anysphere|vscode\.dev\/redirect|vscode:mcp\/install/.test(md);
  if (!hasButtons && configBlocks.length) checks.push({ id: 'buttons', label: 'One-click install', state: 'warn', detail: 'No Add to Cursor or Install in VS Code buttons.', fix: 'Add install buttons so users skip the config file. The install button generator makes them from your config.' });
  const pypi = /pip install|uvx|pypi\.org/i.test(md);
  if (pypi && !/mcp-name:\s*[\w.-]+\/[\w.-]+/.test(md)) checks.push({ id: 'mcp-name', label: 'Registry marker', state: 'warn', detail: 'A PyPI package with no mcp-name line.', fix: 'To publish to the official MCP Registry, add <!-- mcp-name: io.github.you/your-server --> to the README that ships with the package.' });

  const points = checks.reduce((sum, c) => sum + (c.state === 'pass' ? 1 : c.state === 'warn' ? 0.5 : 0), 0);
  return { checks, score: Math.round((points / checks.length) * 100), words };
}

/** owner/repo from a GitHub URL or "owner/repo". */
export function parseRepo(input: string): { owner: string; repo: string; branch?: string; path?: string } | null {
  const text = input.trim().replace(/\.git$/, '').replace(/\/$/, '');
  const url = text.match(/^(?:https?:\/\/)?(?:www\.)?github\.com\/([\w.-]+)\/([\w.-]+)(?:\/(?:tree|blob)\/([^/]+)(?:\/(.+))?)?$/i);
  if (url) return { owner: url[1], repo: url[2], branch: url[3], path: url[4] };
  const short = text.match(/^([\w.-]+)\/([\w.-]+)$/);
  return short ? { owner: short[1], repo: short[2] } : null;
}

/** raw.githubusercontent.com URLs to try for the repo's README, in order. */
export function readmeUrls(input: string): string[] {
  const repo = parseRepo(input);
  if (!repo) return [];
  const branch = repo.branch ?? 'HEAD';
  const base = `https://raw.githubusercontent.com/${repo.owner}/${repo.repo}/${branch}`;
  if (repo.path && /\.(md|markdown)$/i.test(repo.path)) return [`${base}/${repo.path}`];
  const dir = repo.path ? `${repo.path}/` : '';
  return ['README.md', 'readme.md', 'Readme.md', 'README.MD', 'README'].map((file) => `${base}/${dir}${file}`);
}
