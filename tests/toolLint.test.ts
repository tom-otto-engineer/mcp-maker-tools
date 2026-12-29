import { describe, expect, it } from 'vitest';
import { lintTools, parsePastedTools } from '../src/toolLint';

describe('lintTools', () => {
  it('passes a well described tool', () => {
    const result = lintTools([
      {
        name: 'search_issues',
        description: 'Search open and closed issues in one repository by keyword. Returns up to 20 issues with number, title, state and URL. Read-only.',
        inputSchema: {
          type: 'object',
          properties: {
            repo: { type: 'string', description: 'Repository as owner/name, for example octocat/hello-world.' },
            query: { type: 'string', description: 'Words to search for in titles and bodies.' },
          },
          required: ['repo', 'query'],
        },
      },
    ]);
    expect(result.errors).toBe(0);
    expect(result.tools).toBe(1);
  });

  it('flags a tool with no description', () => {
    const result = lintTools([{ name: 'do_it', inputSchema: { type: 'object', properties: {} } }]);
    expect(result.findings.some((f) => f.tool === 'do_it')).toBe(true);
    expect(result.score).toBeLessThan(100);
  });
});

describe('parsePastedTools', () => {
  it('reads a tools/list response, a bare array and one tool', () => {
    const tool = { name: 'a', description: 'x' };
    expect(parsePastedTools(JSON.stringify({ jsonrpc: '2.0', id: 1, result: { tools: [tool] } }))).toHaveLength(1);
    expect(parsePastedTools(JSON.stringify([tool, tool]))).toHaveLength(2);
    expect(parsePastedTools(JSON.stringify(tool))).toHaveLength(1);
    expect(parsePastedTools('not json')).toBeNull();
  });
});
