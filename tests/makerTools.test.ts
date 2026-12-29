import { describe, expect, it } from 'vitest';
import { badgeMarkdown, checkEntry, installLinks, splitCommand, type ServerEntry } from '../src/installLinks';
import { checkReadme, codeBlocks, parseRepo, readmeUrls } from '../src/readmeCheck';
import { buildServerJson, emptyInput, namespaceAuth, publishSteps, SERVER_SCHEMA_URL, validateServerJson } from '../src/serverJson';

describe('server.json generator', () => {
  const form = () => ({
    ...emptyInput(),
    name: 'io.github.alice/weather',
    title: 'Weather',
    description: 'Forecasts and alerts for any city, from the OpenWeather API',
    version: '1.2.0',
    repositoryUrl: 'https://github.com/alice/weather-mcp.git',
  });

  it('builds a file the validator passes', () => {
    const input = form();
    input.packages[0] = { registryType: 'npm', identifier: '@alice/weather-mcp', version: '', transport: 'stdio', env: [{ name: 'OPENWEATHER_API_KEY', description: 'Your OpenWeather key', isRequired: true, isSecret: true }] };
    input.remotes = [{ type: 'streamable-http', url: 'https://weather.example.com/mcp', headers: [] }];
    const doc = buildServerJson(input);
    expect(doc.$schema).toBe(SERVER_SCHEMA_URL);
    expect(doc.repository).toEqual({ url: 'https://github.com/alice/weather-mcp', source: 'github' });
    expect((doc.packages as Record<string, unknown>[])[0]).toMatchObject({ registryType: 'npm', registryBaseUrl: 'https://registry.npmjs.org', version: '1.2.0', runtimeHint: 'npx', transport: { type: 'stdio' } });
    expect(validateServerJson(doc).filter((i) => i.severity !== 'info')).toEqual([]);
    expect(publishSteps(doc)[0]).toContain('"mcpName": "io.github.alice/weather"');
  });

  it('catches what the registry rejects', () => {
    const issues = validateServerJson({
      name: 'weather',
      description: 'x'.repeat(120),
      version: '^1.0.0',
      packages: [
        { registryType: 'npm', identifier: 'Bad Name', version: 'latest', transport: { type: 'stdio' } },
        { registryType: 'oci', identifier: 'alice/weather', transport: { type: 'stdio' } },
        { registryType: 'mcpb', identifier: 'https://example.com/w.zip', transport: { type: 'stdio' } },
      ],
      remotes: [{ type: 'http', url: 'http://localhost:3000/{tenant}/mcp', headers: [{ name: 'API_KEY', isSecret: 'true' }] }],
      status: 'active',
    });
    const text = issues.map((i) => `${i.severity} ${i.path}: ${i.message}`).join('\n');
    for (const expected of [
      /error name: Use reverse-DNS/,
      /error description: At most 100/,
      /error version: A fixed version/,
      /packages\[0\]\.identifier: Not a valid npm/,
      /packages\[0\]\.version: Use the exact published version/,
      /packages\[1\]\.identifier: Give the full image reference/,
      /packages\[2\]\.identifier: MCPB files must be hosted/,
      /packages\[2\]\.fileSha256/,
      /remotes\[0\]\.type: streamable-http or sse/,
      /remotes\[0\]\.url: Remote servers must be public https/,
      /remotes\[0\]\.variables: The URL uses \{tenant\}/,
      /remotes\[0\]\.headers\[0\]\.isSecret: Must be true or false/,
      /warn status: Not a server.json field/,
      /warn \$schema/,
    ])
      expect(text).toMatch(expected);
  });

  it('explains namespace auth', () => {
    expect(namespaceAuth('io.github.alice/x').kind).toBe('github');
    expect(namespaceAuth('com.example/x').detail).toContain('example.com');
    expect(namespaceAuth('weather/x').kind).toBe('unknown');
  });
});

describe('install button generator', () => {
  const local: ServerEntry = { kind: 'local', name: 'weather', command: 'npx', args: ['-y', '@alice/weather-mcp'], env: { OPENWEATHER_API_KEY: 'YOUR_KEY' } };

  it('builds Cursor and VS Code links that decode back to the config', () => {
    const links = installLinks(local);
    const cursor = new URL(links.cursorWeb);
    expect(cursor.origin + cursor.pathname).toBe('https://cursor.com/install-mcp');
    expect(cursor.searchParams.get('name')).toBe('weather');
    expect(JSON.parse(atob(cursor.searchParams.get('config')!))).toEqual({ command: 'npx', args: ['-y', '@alice/weather-mcp'], env: { OPENWEATHER_API_KEY: 'YOUR_KEY' } });
    expect(links.cursorDeeplink.startsWith('cursor://anysphere.cursor-deeplink/mcp/install?name=weather&config=')).toBe(true);
    const inner = decodeURIComponent(new URL(links.vscodeWeb).searchParams.get('url')!);
    expect(inner.startsWith('vscode:mcp/install?')).toBe(true);
    expect(JSON.parse(decodeURIComponent(inner.slice('vscode:mcp/install?'.length)))).toEqual({ name: 'weather', type: 'stdio', command: 'npx', args: ['-y', '@alice/weather-mcp'], env: { OPENWEATHER_API_KEY: 'YOUR_KEY' } });
    expect(links.claudeCode).toBe('claude mcp add weather -e OPENWEATHER_API_KEY=YOUR_KEY -- npx -y @alice/weather-mcp');
    expect(badgeMarkdown(links)).toContain('[![Add to Cursor](https://cursor.com/deeplink/mcp-install-dark.svg)](https://cursor.com/install-mcp?');
  });

  it('handles remote servers and warns about real keys', () => {
    const remote: ServerEntry = { kind: 'remote', name: 'linear', url: 'https://mcp.linear.app/mcp', headers: {} };
    expect(installLinks(remote).claudeCode).toBe('claude mcp add --transport http linear https://mcp.linear.app/mcp');
    expect(checkEntry(remote)).toEqual([]);
    expect(checkEntry({ ...local, args: ['@alice/weather-mcp'], env: { K: 'ghp_abcdefghijklmnopqrstuvwxyz0123456789' } }).map((w) => w.message).join(' ')).toMatch(/real key/);
    expect(splitCommand('npx -y "my pkg" --flag')).toEqual(['npx', '-y', 'my pkg', '--flag']);
  });
});

describe('README checker', () => {
  const good = `# Weather MCP

Weather MCP lets Claude, Cursor and any MCP client get forecasts and severe weather alerts for any city, using the OpenWeather API.

## Requirements

Node.js 20 or newer and a free OpenWeather API key.

## Installation

### Claude Desktop

\`\`\`json
{ "mcpServers": { "weather": { "command": "npx", "args": ["-y", "@alice/weather-mcp"], "env": { "OPENWEATHER_API_KEY": "your-key" } } } }
\`\`\`

### VS Code

\`\`\`json
{ "servers": { "weather": { "type": "stdio", "command": "npx", "args": ["-y", "@alice/weather-mcp"] } } }
\`\`\`

[![Add to Cursor](https://cursor.com/deeplink/mcp-install-dark.svg)](https://cursor.com/install-mcp?name=weather&config=e30)

| Variable | Required | What |
| --- | --- | --- |
| OPENWEATHER_API_KEY | yes | Your key from openweathermap.org |

## Tools

- \`get_forecast\`: five-day forecast for a city
- \`get_alerts\`: active severe weather alerts

## Security

The server is read-only: it only calls the OpenWeather API with your key and stores nothing.

## License

MIT
`;

  it('passes a complete README', () => {
    const report = checkReadme(good + ' word'.repeat(200));
    expect(report.checks.filter((c) => c.state !== 'pass').map((c) => c.id)).toEqual([]);
    expect(report.score).toBe(100);
  });

  it('flags what is missing', () => {
    const report = checkReadme('# x\n\nTODO\n\n```json\n{ "mcpServers": { "x": { "command": "npx", "args": ["x"], } } }\n```\n\n![shot](docs/shot.png)\n');
    const byId = Object.fromEntries(report.checks.map((c) => [c.id, c.state]));
    expect(byId).toMatchObject({ summary: 'warn', install: 'warn', config: 'fail', clients: 'fail', tools: 'fail', licence: 'warn', images: 'warn', leftovers: 'warn', length: 'fail' });
    expect(report.score).toBeLessThan(40);
  });

  it('reads code blocks and repo URLs', () => {
    expect(codeBlocks('```bash\nnpx -y x\n```\n').map((b) => b.lang)).toEqual(['bash']);
    expect(parseRepo('https://github.com/alice/weather-mcp')).toEqual({ owner: 'alice', repo: 'weather-mcp', branch: undefined, path: undefined });
    expect(readmeUrls('alice/weather-mcp')[0]).toBe('https://raw.githubusercontent.com/alice/weather-mcp/HEAD/README.md');
    expect(readmeUrls('https://github.com/a/b/tree/main/packages/x')[0]).toBe('https://raw.githubusercontent.com/a/b/main/packages/x/README.md');
  });
});
