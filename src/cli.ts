#!/usr/bin/env node
/**
 * mcp-maker-tools: pre-launch checks for an MCP server you built.
 *
 *   node src/cli.ts readme README.md
 *   node src/cli.ts server-json server.json
 *   node src/cli.ts tools tools.json            (a tools/list response or a tools array)
 *   node src/cli.ts install-buttons my-server -- npx -y @you/my-server
 *   node src/cli.ts install-buttons my-server --url https://example.com/mcp
 */
import { readFileSync } from 'node:fs';
import { badgeMarkdown, checkEntry, installLinks, type ServerEntry } from './installLinks.ts';
import { checkReadme } from './readmeCheck.ts';
import { publishSteps, validateServerJson } from './serverJson.ts';
import { lintTools, parsePastedTools } from './toolLint.ts';

const USAGE = `Usage:
  mcp-maker-tools readme <README.md|->
  mcp-maker-tools server-json <server.json|->
  mcp-maker-tools tools <tools.json|->
  mcp-maker-tools install-buttons <name> --url <https://...>
  mcp-maker-tools install-buttons <name> -- <command> [args...]`;

const read = (path: string | undefined) => readFileSync(!path || path === '-' ? 0 : path, 'utf8');

function main(argv: string[]): number {
  const [command, ...rest] = argv;

  if (command === 'readme') {
    const report = checkReadme(read(rest[0]));
    console.log(`README score: ${report.score}/100 (${report.words} words)`);
    for (const c of report.checks) console.log(`[${c.state}] ${c.label}: ${c.detail}${c.fix && c.state !== 'pass' ? `\n  ${c.fix}` : ''}`);
    return report.checks.some((c) => c.state === 'fail') ? 1 : 0;
  }

  if (command === 'server-json') {
    let doc: unknown;
    try {
      doc = JSON.parse(read(rest[0]));
    } catch (error) {
      console.error(`Not valid JSON: ${(error as Error).message}`);
      return 1;
    }
    const issues = validateServerJson(doc);
    for (const i of issues) console.log(`[${i.severity}] ${i.path || '(root)'}: ${i.message}`);
    if (!issues.length) console.log('No problems found.');
    if (doc && typeof doc === 'object') {
      console.log('\nTo publish:');
      for (const step of publishSteps(doc as Record<string, unknown>)) console.log(`- ${step}`);
    }
    return issues.some((i) => i.severity === 'error') ? 1 : 0;
  }

  if (command === 'tools') {
    const tools = parsePastedTools(read(rest[0]));
    if (!tools) {
      console.error('No tools found. Pass a tools/list response, its result, or an array of tools.');
      return 1;
    }
    const result = lintTools(tools);
    console.log(`${result.tools} tools, score ${result.score}/100, ${result.errors} errors, ${result.warnings} warnings`);
    for (const f of result.findings) console.log(`\n[${f.level}] ${f.tool ?? '(all tools)'}: ${f.message}\n  ${f.fix}`);
    return result.errors ? 1 : 0;
  }

  if (command === 'install-buttons') {
    const name = rest[0] ?? '';
    const urlAt = rest.indexOf('--url');
    const dashAt = rest.indexOf('--');
    let server: ServerEntry;
    if (urlAt >= 0) server = { kind: 'remote', name, url: rest[urlAt + 1] ?? '', headers: {} };
    else if (dashAt >= 0 && rest[dashAt + 1]) server = { kind: 'local', name, command: rest[dashAt + 1], args: rest.slice(dashAt + 2), env: {} };
    else return fail('Give --url for a remote server, or -- followed by the command for a local one.');
    const warnings = checkEntry(server);
    for (const w of warnings) console.error(`[${w.level}] ${w.message}`);
    if (warnings.some((w) => w.level === 'error')) return 1;
    const links = installLinks(server);
    console.log(`README buttons:\n\n${badgeMarkdown(links)}\n\nClaude Code:\n\n${links.claudeCode}`);
    return 0;
  }

  console.log(USAGE);
  return command === '--help' || command === '-h' ? 0 : 2;
}

function fail(message: string): number {
  console.error(`${message}\n\n${USAGE}`);
  return 2;
}

process.exitCode = main(process.argv.slice(2));
