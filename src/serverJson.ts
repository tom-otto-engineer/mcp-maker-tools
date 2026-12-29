/**
 * server.json generator for the official MCP Registry (schema 2025-12-11).
 * Builds the file from a simple form and checks any server.json against the
 * schema's rules plus the registry's ownership checks, so a maker learns what
 * will fail before running `mcp-publisher publish`.
 *
 * Pure: runs in the browser and in Node.
 */

export const SERVER_SCHEMA_URL = 'https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json';

export type RegistryType = 'npm' | 'pypi' | 'nuget' | 'oci' | 'mcpb' | 'cargo';
export const REGISTRY_TYPES: { id: RegistryType; label: string; runtimeHint?: string; baseUrl?: string; example: string }[] = [
  { id: 'npm', label: 'npm', runtimeHint: 'npx', baseUrl: 'https://registry.npmjs.org', example: '@you/weather-mcp' },
  { id: 'pypi', label: 'PyPI', runtimeHint: 'uvx', baseUrl: 'https://pypi.org', example: 'weather-mcp' },
  { id: 'nuget', label: 'NuGet', runtimeHint: 'dnx', baseUrl: 'https://api.nuget.org/v3/index.json', example: 'You.WeatherMcp' },
  { id: 'cargo', label: 'crates.io', baseUrl: 'https://crates.io', example: 'weather-mcp' },
  { id: 'oci', label: 'Docker / OCI', example: 'ghcr.io/you/weather-mcp:1.0.0' },
  { id: 'mcpb', label: 'MCP Bundle (.mcpb)', example: 'https://github.com/you/weather-mcp/releases/download/v1.0.0/weather.mcpb' },
];

export interface EnvVarInput {
  name: string;
  description: string;
  isRequired: boolean;
  isSecret: boolean;
}

export interface PackageInput {
  registryType: RegistryType;
  identifier: string;
  version: string;
  transport: 'stdio' | 'streamable-http';
  /** Only for a package that serves HTTP itself, e.g. http://localhost:3000/mcp. */
  transportUrl?: string;
  fileSha256?: string;
  env: EnvVarInput[];
}

export interface RemoteInput {
  type: 'streamable-http' | 'sse';
  url: string;
  headers: EnvVarInput[];
}

export interface ServerJsonInput {
  name: string;
  title: string;
  description: string;
  version: string;
  repositoryUrl: string;
  subfolder: string;
  websiteUrl: string;
  packages: PackageInput[];
  remotes: RemoteInput[];
}

const clean = <T extends Record<string, unknown>>(obj: T): T =>
  Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined && v !== '' && !(Array.isArray(v) && v.length === 0))) as T;

const inputs = (list: EnvVarInput[]) =>
  list
    .filter((e) => e.name.trim())
    .map((e) => clean({ name: e.name.trim(), description: e.description.trim() || undefined, isRequired: e.isRequired || undefined, isSecret: e.isSecret || undefined }));

/** The registry's repository.source for a URL: github, gitlab, or the host name. */
function repoSource(url: string): string {
  try {
    const host = new URL(url).hostname.replace(/^www\./, '');
    if (host === 'github.com') return 'github';
    if (host === 'gitlab.com') return 'gitlab';
    return host.split('.')[0];
  } catch {
    return 'github';
  }
}

/** The form, as a server.json object in the registry's key order. */
export function buildServerJson(input: ServerJsonInput): Record<string, unknown> {
  const packages = input.packages
    .filter((p) => p.identifier.trim())
    .map((p) => {
      const meta = REGISTRY_TYPES.find((t) => t.id === p.registryType);
      const versioned = p.registryType !== 'oci' && p.registryType !== 'mcpb';
      return clean({
        registryType: p.registryType,
        registryBaseUrl: meta?.baseUrl,
        identifier: p.identifier.trim(),
        version: versioned ? p.version.trim() || input.version.trim() || undefined : p.registryType === 'mcpb' ? p.version.trim() || undefined : undefined,
        fileSha256: p.registryType === 'mcpb' ? p.fileSha256?.trim().toLowerCase() || undefined : undefined,
        runtimeHint: meta?.runtimeHint,
        transport: p.transport === 'stdio' ? { type: 'stdio' } : { type: 'streamable-http', url: p.transportUrl?.trim() || 'http://localhost:3000/mcp' },
        environmentVariables: inputs(p.env),
      });
    });
  const remotes = input.remotes.filter((r) => r.url.trim()).map((r) => clean({ type: r.type, url: r.url.trim(), headers: inputs(r.headers) }));
  return clean({
    $schema: SERVER_SCHEMA_URL,
    name: input.name.trim(),
    title: input.title.trim() || undefined,
    description: input.description.trim(),
    version: input.version.trim(),
    websiteUrl: input.websiteUrl.trim() || undefined,
    repository: input.repositoryUrl.trim() ? clean({ url: input.repositoryUrl.trim().replace(/\.git$/, '').replace(/\/$/, ''), source: repoSource(input.repositoryUrl), subfolder: input.subfolder.trim() || undefined }) : undefined,
    packages,
    remotes,
  });
}

export type Severity = 'error' | 'warn' | 'info';
export interface ServerJsonIssue {
  severity: Severity;
  path: string;
  message: string;
}

const NAME = /^[a-zA-Z0-9.-]+\/[a-zA-Z0-9._-]+$/;
const SEMVER = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?(\+[0-9A-Za-z.-]+)?$/;
const RANGE = /^[\^~><=*]|\s-\s|\|\||^x$|\.x\b|\*$/i;
const HTTP = /^https?:\/\/[^\s]+$/;
const OCI_HOSTS = /^(docker\.io|ghcr\.io|quay\.io|mcr\.microsoft\.com|[\w.-]+\.pkg\.dev|[\w.-]+\.azurecr\.io)\//;
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** The namespace part of a server name and what the registry needs to let you publish under it. */
export function namespaceAuth(name: string): { kind: 'github' | 'domain' | 'unknown'; detail: string } {
  const ns = name.split('/')[0] ?? '';
  const gh = ns.match(/^io\.github\.([A-Za-z0-9-]+)$/);
  if (gh) return { kind: 'github', detail: `Run \`mcp-publisher login github\` signed in as ${gh[1]}. For an organisation you must be an owner, and publish from GitHub Actions or with a token that has read:org, because the device login only grants your personal namespace.` };
  if (/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(ns)) {
    const domain = ns.split('.').reverse().join('.');
    return { kind: 'domain', detail: `Prove you own ${domain} (or the domain above it): a "v=MCPv1" TXT record on that domain itself (\`mcp-publisher login dns --domain ${domain}\`) or the same record served at https://${domain}/.well-known/mcp-registry-auth (\`login http\`).` };
  }
  return { kind: 'unknown', detail: 'Use io.github.<your-username>/<server> or a reverse domain you own, such as com.example/<server>.' };
}

/** What the maker has to add to the package itself so the registry accepts it. */
export function ownershipStep(registryType: string, name: string): string | null {
  switch (registryType) {
    case 'npm':
      return `Add "mcpName": "${name}" to package.json and publish that version to npm.`;
    case 'pypi':
    case 'nuget':
      return `Put <!-- mcp-name: ${name} --> on its own line in the README that ships with the package, then publish.`;
    case 'cargo':
      return `Put mcp-name: ${name} in the crate README as visible text (crates.io strips HTML comments), then publish.`;
    case 'oci':
      return `Add LABEL io.modelcontextprotocol.server.name="${name}" to your Dockerfile and push the image.`;
    case 'mcpb':
      return 'The download URL must contain "mcp", and fileSha256 must be the SHA-256 of the file (openssl dgst -sha256 your.mcpb).';
    default:
      return null;
  }
}

function checkInputs(list: unknown, path: string, issues: ServerJsonIssue[]) {
  if (list === undefined) return;
  if (!Array.isArray(list)) {
    issues.push({ severity: 'error', path, message: 'Must be a list.' });
    return;
  }
  const seen = new Set<string>();
  list.forEach((item, i) => {
    const at = `${path}[${i}]`;
    if (!isObject(item) || typeof item.name !== 'string' || !item.name.trim()) {
      issues.push({ severity: 'error', path: at, message: 'Each entry needs a "name".' });
      return;
    }
    if (seen.has(item.name)) issues.push({ severity: 'error', path: at, message: `"${item.name}" is listed twice.` });
    seen.add(item.name);
    if (!item.description) issues.push({ severity: 'warn', path: at, message: `Describe ${item.name}: clients show this text when they ask the user for the value.` });
    if (/key|token|secret|password/i.test(item.name) && item.isSecret !== true) issues.push({ severity: 'warn', path: at, message: `${item.name} looks like a secret: set "isSecret": true so clients mask it.` });
    for (const flag of ['isRequired', 'isSecret'] as const) if (flag in item && typeof item[flag] !== 'boolean') issues.push({ severity: 'error', path: `${at}.${flag}`, message: 'Must be true or false, not a string.' });
    if ('default' in item && typeof item.default !== 'string') issues.push({ severity: 'error', path: `${at}.default`, message: 'Defaults are strings, even for numbers.' });
  });
}

/** Every problem the registry (or a client) would hit with this server.json. */
export function validateServerJson(doc: unknown): ServerJsonIssue[] {
  const issues: ServerJsonIssue[] = [];
  const add = (severity: Severity, path: string, message: string) => issues.push({ severity, path, message });
  if (!isObject(doc)) return [{ severity: 'error', path: '', message: 'server.json must be a JSON object.' }];

  if (doc.$schema === undefined) add('warn', '$schema', `Add "$schema": "${SERVER_SCHEMA_URL}" so editors and the publisher check the right version.`);
  else if (typeof doc.$schema === 'string' && !/static\.modelcontextprotocol\.io\/schemas\/[\d-]+\/server\.schema\.json$/.test(doc.$schema)) add('warn', '$schema', 'This is not an official server.json schema URL.');
  else if (typeof doc.$schema === 'string' && !doc.$schema.includes('2025-12-11')) add('info', '$schema', 'An older schema version. The registry still reads it, but 2025-12-11 is current.');

  const name = typeof doc.name === 'string' ? doc.name : '';
  if (!name) add('error', 'name', 'Required: a name such as io.github.you/weather.');
  else if (!NAME.test(name)) add('error', 'name', 'Use reverse-DNS format with exactly one slash, letters, digits, dots and dashes: io.github.you/weather.');
  else if (namespaceAuth(name).kind === 'unknown') add('warn', 'name', namespaceAuth(name).detail);
  if (name.length > 200) add('error', 'name', 'At most 200 characters.');

  if (typeof doc.description !== 'string' || !doc.description.trim()) add('error', 'description', 'Required: one sentence on what the server does.');
  else {
    if (doc.description.length > 100) add('error', 'description', `At most 100 characters (yours is ${doc.description.length}).`);
    if (/^(an?|the)?\s*mcp server\.?$/i.test(doc.description.trim()) || doc.description.trim().length < 20) add('warn', 'description', 'Say what it does, for example "Search and update Linear issues from your agent".');
  }
  if (doc.title !== undefined && (typeof doc.title !== 'string' || doc.title.length > 100)) add('error', 'title', 'A string of at most 100 characters.');

  const version = typeof doc.version === 'string' ? doc.version : '';
  if (!version) add('error', 'version', 'Required, for example 1.0.0.');
  else if (RANGE.test(version) || version === 'latest') add('error', 'version', 'A fixed version, not a range or "latest".');
  else if (!SEMVER.test(version)) add('warn', 'version', 'Use semantic versioning (1.2.3) so clients can sort versions.');

  if (doc.websiteUrl !== undefined && (typeof doc.websiteUrl !== 'string' || !/^https:\/\//.test(doc.websiteUrl))) add('error', 'websiteUrl', 'Must be an https URL.');
  if (doc.repository !== undefined) {
    if (!isObject(doc.repository) || typeof doc.repository.url !== 'string' || typeof doc.repository.source !== 'string') add('error', 'repository', 'Needs "url" and "source" (for example "github").');
    else if (!HTTP.test(doc.repository.url)) add('error', 'repository.url', 'Must be a URL.');
  } else add('info', 'repository', 'Add your repository so directories and clients can link to the source.');

  const packages = doc.packages;
  const remotes = doc.remotes;
  if (packages !== undefined && !Array.isArray(packages)) add('error', 'packages', 'Must be a list.');
  if (remotes !== undefined && !Array.isArray(remotes)) add('error', 'remotes', 'Must be a list.');
  const pkgList = Array.isArray(packages) ? packages : [];
  const remoteList = Array.isArray(remotes) ? remotes : [];
  if (!pkgList.length && !remoteList.length) add('error', 'packages', 'Add at least one package or one remote, or clients have no way to install the server.');

  pkgList.forEach((pkg, i) => {
    const at = `packages[${i}]`;
    if (!isObject(pkg)) return add('error', at, 'Must be an object.');
    const type = pkg.registryType;
    if (typeof type !== 'string' || !REGISTRY_TYPES.some((t) => t.id === type)) add('error', `${at}.registryType`, 'One of npm, pypi, nuget, cargo, oci or mcpb.');
    const id = typeof pkg.identifier === 'string' ? pkg.identifier.trim() : '';
    if (!id) add('error', `${at}.identifier`, 'Required: the package name, image or download URL.');
    if (!isObject(pkg.transport) || typeof pkg.transport.type !== 'string') add('error', `${at}.transport`, 'Required: { "type": "stdio" } for most packages.');
    else if (!['stdio', 'streamable-http', 'sse'].includes(pkg.transport.type)) add('error', `${at}.transport.type`, 'stdio, streamable-http or sse.');
    else if (pkg.transport.type !== 'stdio' && (typeof pkg.transport.url !== 'string' || !HTTP.test(pkg.transport.url))) add('error', `${at}.transport.url`, 'An HTTP transport needs the local URL the package serves on.');
    if (pkg.version === 'latest') add('error', `${at}.version`, 'Use the exact published version, not "latest".');
    if (typeof pkg.version === 'string' && RANGE.test(pkg.version)) add('error', `${at}.version`, 'A fixed version, not a range.');
    if (['npm', 'pypi', 'nuget', 'cargo'].includes(String(type)) && !pkg.version) add('warn', `${at}.version`, 'Pin the package version that matches this release.');
    if (type === 'npm' && id && !/^(@[a-z0-9][\w.-]*\/)?[a-z0-9][\w.-]*$/.test(id)) add('error', `${at}.identifier`, 'Not a valid npm package name (lowercase, optional @scope/).');
    if (type === 'oci') {
      if (id && !OCI_HOSTS.test(id)) add('error', `${at}.identifier`, 'Give the full image reference on a supported registry: docker.io/…, ghcr.io/…, quay.io/…, *.pkg.dev/…, *.azurecr.io/… or mcr.microsoft.com/….');
      if (id && !/[:@]/.test(id.split('/').pop() ?? '')) add('warn', `${at}.identifier`, 'Pin a tag or digest (…:1.0.0) so this release always runs the same image.');
    }
    if (type === 'mcpb') {
      if (id && !/^https:\/\/(github\.com|gitlab\.com)\//.test(id)) add('error', `${at}.identifier`, 'MCPB files must be hosted on GitHub or GitLab releases.');
      if (id && !/mcp/i.test(id)) add('error', `${at}.identifier`, 'The download URL must contain "mcp" (the .mcpb extension counts).');
      if (typeof pkg.fileSha256 !== 'string' || !/^[a-f0-9]{64}$/.test(pkg.fileSha256)) add('error', `${at}.fileSha256`, 'Required for MCPB: the file’s SHA-256 as 64 lowercase hex characters.');
    }
    checkInputs(pkg.environmentVariables, `${at}.environmentVariables`, issues);
  });

  remoteList.forEach((remote, i) => {
    const at = `remotes[${i}]`;
    if (!isObject(remote)) return add('error', at, 'Must be an object.');
    if (remote.type !== 'streamable-http' && remote.type !== 'sse') add('error', `${at}.type`, 'streamable-http or sse ("http" is VS Code’s word, not the registry’s).');
    if (remote.type === 'sse') add('info', `${at}.type`, 'SSE is deprecated in the MCP spec. Publish a streamable-http remote too if you have one.');
    const url = typeof remote.url === 'string' ? remote.url : '';
    if (!HTTP.test(url)) add('error', `${at}.url`, 'Required: the public URL of the server.');
    else {
      if (/^http:\/\//.test(url)) add('error', `${at}.url`, 'Remote servers must be public https URLs.');
      if (/localhost|127\.0\.0\.1/.test(url)) add('error', `${at}.url`, 'A remote must be publicly reachable, not localhost.');
      const vars = [...url.matchAll(/\{([^}]+)\}/g)].map((m) => m[1]);
      const declared = isObject(remote.variables) ? Object.keys(remote.variables) : [];
      for (const v of vars) if (!declared.includes(v)) add('error', `${at}.variables`, `The URL uses {${v}}, so declare it under "variables".`);
    }
    checkInputs(remote.headers, `${at}.headers`, issues);
  });

  const known = new Set(['$schema', 'name', 'title', 'description', 'version', 'websiteUrl', 'repository', 'packages', 'remotes', 'icons', '_meta']);
  for (const key of Object.keys(doc)) if (!known.has(key)) add('warn', key, `Not a server.json field, so the registry ignores it${key === 'version_detail' || key === 'status' ? ' (it belonged to an old schema)' : ''}.`);
  return issues;
}

/** The steps left after the file is right, for this file's packages and namespace. */
export function publishSteps(doc: Record<string, unknown>): string[] {
  const name = typeof doc.name === 'string' ? doc.name : 'io.github.you/server';
  const steps: string[] = [];
  const types = [...new Set((Array.isArray(doc.packages) ? doc.packages : []).map((p) => (isObject(p) ? String(p.registryType) : '')))].filter(Boolean);
  for (const type of types) {
    const step = ownershipStep(type, name);
    if (step) steps.push(step);
  }
  steps.push(namespaceAuth(name).detail);
  steps.push('Save the file as server.json in your repository root and run `mcp-publisher publish`.');
  return steps;
}

/** A blank form with one npm package, the most common starting point. */
export function emptyInput(): ServerJsonInput {
  return {
    name: '',
    title: '',
    description: '',
    version: '1.0.0',
    repositoryUrl: '',
    subfolder: '',
    websiteUrl: '',
    packages: [{ registryType: 'npm', identifier: '', version: '', transport: 'stdio', env: [] }],
    remotes: [],
  };
}
