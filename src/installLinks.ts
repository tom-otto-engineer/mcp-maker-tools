/**
 * One-click install links for an MCP server: Cursor's deeplink and VS Code's
 * mcp/install URL, wrapped in https links that work inside a GitHub README,
 * plus badge Markdown and HTML to paste. Formats from Cursor's and VS Code's
 * own docs (checked 2026-12-08).
 *
 * Pure: runs in the browser and in tests.
 */

export interface LocalServer {
  kind: 'local';
  name: string;
  command: string;
  args: string[];
  env: Record<string, string>;
}
export interface RemoteServer {
  kind: 'remote';
  name: string;
  url: string;
  headers: Record<string, string>;
}
export type ServerEntry = LocalServer | RemoteServer;

/** Splits a command line into words, honouring single and double quotes. Null when a quote is left open. */
export function splitCommand(line: string): string[] | null {
  const words: string[] = [];
  let current = '';
  let quote: string | null = null;
  let started = false;
  for (const char of line.trim()) {
    if (quote) {
      if (char === quote) quote = null;
      else current += char;
    } else if (char === '"' || char === "'") {
      quote = char;
      started = true;
    } else if (/\s/.test(char)) {
      if (started) words.push(current);
      current = '';
      started = false;
    } else {
      current += char;
      started = true;
    }
  }
  if (quote) return null;
  if (started) words.push(current);
  return words;
}

const nonEmpty = (map: Record<string, string>) => (Object.keys(map).length ? map : undefined);

/** Cursor's mcp.json entry (no name inside). */
export function cursorConfig(server: ServerEntry): Record<string, unknown> {
  if (server.kind === 'remote') return { url: server.url, ...(nonEmpty(server.headers) ? { headers: server.headers } : {}) };
  return { command: server.command, args: server.args, ...(nonEmpty(server.env) ? { env: server.env } : {}) };
}

/** VS Code's install payload: the mcp.json entry plus its name. */
export function vsCodeConfig(server: ServerEntry): Record<string, unknown> {
  if (server.kind === 'remote') return { name: server.name, type: 'http', url: server.url, ...(nonEmpty(server.headers) ? { headers: server.headers } : {}) };
  return { name: server.name, type: 'stdio', command: server.command, args: server.args, ...(nonEmpty(server.env) ? { env: server.env } : {}) };
}

/** UTF-8 safe base64, in the browser and in Node. */
export function base64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

export interface InstallLinks {
  cursorDeeplink: string;
  cursorWeb: string;
  vscode: string;
  vscodeWeb: string;
  vscodeInsiders: string;
  vscodeInsidersWeb: string;
  claudeCode: string;
}

const shellArg = (value: string) => (/^[\w@%+=:,./-]+$/.test(value) ? value : `'${value.replace(/'/g, `'\\''`)}'`);

export function installLinks(server: ServerEntry): InstallLinks {
  const name = encodeURIComponent(server.name);
  const cursorPayload = encodeURIComponent(base64(JSON.stringify(cursorConfig(server))));
  const vsPayload = encodeURIComponent(JSON.stringify(vsCodeConfig(server)));
  const vscode = `vscode:mcp/install?${vsPayload}`;
  const vscodeInsiders = `vscode-insiders:mcp/install?${vsPayload}`;
  const claudeCode =
    server.kind === 'remote'
      ? `claude mcp add --transport http ${shellArg(server.name)} ${shellArg(server.url)}${Object.entries(server.headers)
          .map(([k, v]) => ` --header ${shellArg(`${k}: ${v}`)}`)
          .join('')}`
      : `claude mcp add ${shellArg(server.name)}${Object.entries(server.env)
          .map(([k, v]) => ` -e ${shellArg(`${k}=${v}`)}`)
          .join('')} -- ${[server.command, ...server.args].map(shellArg).join(' ')}`;
  return {
    cursorDeeplink: `cursor://anysphere.cursor-deeplink/mcp/install?name=${name}&config=${cursorPayload}`,
    cursorWeb: `https://cursor.com/install-mcp?name=${name}&config=${cursorPayload}`,
    vscode,
    vscodeWeb: `https://vscode.dev/redirect?url=${encodeURIComponent(vscode)}`,
    vscodeInsiders,
    vscodeInsidersWeb: `https://insiders.vscode.dev/redirect?url=${encodeURIComponent(vscodeInsiders)}`,
    claudeCode,
  };
}

export const BADGES = {
  cursorDark: 'https://cursor.com/deeplink/mcp-install-dark.svg',
  cursorLight: 'https://cursor.com/deeplink/mcp-install-light.svg',
  vscode: 'https://img.shields.io/badge/VS_Code-Install_Server-0098FF?style=flat-square&logo=visualstudiocode&logoColor=white',
  vscodeInsiders: 'https://img.shields.io/badge/VS_Code_Insiders-Install_Server-24bfa5?style=flat-square&logo=visualstudiocode&logoColor=white',
};

/** README Markdown with all three buttons, https links only (GitHub strips custom schemes). */
export function badgeMarkdown(links: InstallLinks, theme: 'dark' | 'light' = 'dark'): string {
  return [
    `[![Add to Cursor](${theme === 'dark' ? BADGES.cursorDark : BADGES.cursorLight})](${links.cursorWeb})`,
    `[![Install in VS Code](${BADGES.vscode})](${links.vscodeWeb})`,
    `[![Install in VS Code Insiders](${BADGES.vscodeInsiders})](${links.vscodeInsidersWeb})`,
  ].join(' ');
}

const escapeAttr = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;');

/** The same buttons as HTML, for docs sites and landing pages. */
export function badgeHtml(links: InstallLinks, theme: 'dark' | 'light' = 'dark'): string {
  return [
    `<a href="${escapeAttr(links.cursorWeb)}"><img src="${theme === 'dark' ? BADGES.cursorDark : BADGES.cursorLight}" alt="Add to Cursor" height="32"></a>`,
    `<a href="${escapeAttr(links.vscodeWeb)}"><img src="${escapeAttr(BADGES.vscode)}" alt="Install in VS Code" height="20"></a>`,
    `<a href="${escapeAttr(links.vscodeInsidersWeb)}"><img src="${escapeAttr(BADGES.vscodeInsiders)}" alt="Install in VS Code Insiders" height="20"></a>`,
  ].join('\n');
}

export interface LinkWarning {
  level: 'error' | 'warn';
  message: string;
}

const SECRET = /\b(ghp_[A-Za-z0-9]{30,}|github_pat_\w{40,}|sk-(?:ant-|proj-)?[\w-]{24,}|xox[abpr]-[\w-]{20,}|AKIA[0-9A-Z]{16}|AIza[\w-]{30,}|sk_live_\w{20,})\b/;

/** What to fix before publishing these buttons. */
export function checkEntry(server: ServerEntry): LinkWarning[] {
  const out: LinkWarning[] = [];
  if (!server.name.trim()) out.push({ level: 'error', message: 'Give the server a name. It becomes its key in the user’s config.' });
  else if (!/^[A-Za-z0-9_-]+$/.test(server.name)) out.push({ level: 'warn', message: 'Keep the name to letters, digits, - and _. Some apps build tool names from it.' });
  if (server.kind === 'remote') {
    if (!/^https:\/\/[^\s]+$/.test(server.url)) out.push({ level: 'error', message: 'A remote server needs a public https URL.' });
  } else {
    if (!server.command.trim()) out.push({ level: 'error', message: 'Add the command that starts your server, such as npx -y @you/your-mcp.' });
    if (/^\.{1,2}\/|^~\//.test(server.command) || server.args.some((a) => /^\.{1,2}\/|^~\//.test(a))) out.push({ level: 'warn', message: 'Relative and ~ paths break when someone else installs it. Publish a package and run it with npx, uvx or docker.' });
  }
  const values = server.kind === 'remote' ? Object.values(server.headers) : Object.values(server.env);
  if (values.some((v) => SECRET.test(v))) out.push({ level: 'error', message: 'A real key is in the config. Install links are public: use a placeholder such as YOUR_API_KEY and tell users where to get theirs.' });
  const length = installLinks(server).vscodeWeb.length;
  if (length > 2000) out.push({ level: 'warn', message: `The VS Code link is ${length} characters. Some sites cut long links: move long values out of args if you can.` });
  return out;
}
