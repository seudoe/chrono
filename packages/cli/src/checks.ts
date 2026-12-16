/**
 * Static checks on what actually ships (prompt 07 §3.2): the bundle is parsed, so a problem inside
 * a dependency is found too, and its source map points back at the original file and line.
 */
import { TraceMap, originalPositionFor } from '@jridgewell/trace-mapping';
import { METHODS, wildcardMatches, type Manifest } from '@kalends/protocol';
import { parse, type Node } from 'acorn';
import { full } from 'acorn-walk';
import { analyze } from 'eslint-scope';

export interface Diagnostic {
  readonly severity: 'error' | 'warning';
  readonly code: string;
  readonly message: string;
  readonly file?: string;
  readonly line?: number;
  readonly hint?: string;
}

interface Loose {
  type: string;
  name?: string;
  value?: unknown;
  start: number;
  object?: Loose;
  property?: Loose;
  callee?: Loose;
  arguments?: Loose[];
  source?: Loose;
  loc?: { start: { line: number; column: number } };
}

const NETWORK = new Set([
  'fetch',
  'XMLHttpRequest',
  'WebSocket',
  'EventSource',
  'WebTransport',
  'importScripts',
]);

/** Dotted names of a member chain: `ctx.api.items.create` → ['ctx','api','items','create']. */
function chain(node: Loose | undefined): string[] {
  if (node === undefined) return [];
  if (node.type === 'Identifier') return [node.name ?? ''];
  if (node.type !== 'MemberExpression') return ['?'];
  const value = node.property?.value;
  const name = node.property?.name ?? (typeof value === 'string' ? value : '?');
  return [...chain(node.object), name];
}

/** Code that is not the author's to fix: the SDK itself. */
const isSdk = (file: string): boolean =>
  /(^|\/)(@kalends\/sdk|node_modules\/kalends\/dist\/sdk|packages\/(sdk|protocol|core|kalends\/dist\/sdk))\//.test(
    file,
  ) || file === 'kalends-entry.js';
const isDependency = (file: string): boolean => file.includes('node_modules/');

export interface BundleFacts {
  readonly diagnostics: Diagnostic[];
  /** Every `api.<namespace>.<method>` the code calls. */
  readonly methods: Set<string>;
  readonly commands: Set<string>;
}

/** `code` is the built bundle and `map` its source map (JSON text). */
export function checkBundle(code: string, map: string, manifest: Manifest): BundleFacts {
  const trace = new TraceMap(map);
  const diagnostics: Diagnostic[] = [];
  const methods = new Set<string>();
  const commands = new Set<string>();
  const seen = new Set<string>();

  const origin = (node: Loose): { file: string; line: number } => {
    const at = originalPositionFor(trace, {
      line: node.loc?.start.line ?? 1,
      column: node.loc?.start.column ?? 0,
    });
    return {
      file: (at.source ?? 'kalends-entry.js').replace(/^(\.\.\/)+/, ''),
      line: at.line ?? 1,
    };
  };
  const report = (
    node: Loose,
    severity: Diagnostic['severity'],
    code_: string,
    message: string,
    hint: string,
  ): void => {
    const at = origin(node);
    if (isSdk(at.file)) return;
    const key = `${code_}|${at.file}|${String(at.line)}|${message}`;
    if (seen.has(key)) return;
    seen.add(key);
    diagnostics.push({ severity, code: code_, message, file: at.file, line: at.line, hint });
  };

  const ast = parse(code, {
    ecmaVersion: 'latest',
    sourceType: 'module',
    locations: true,
    ranges: true,
  });

  // Names used but declared nowhere: the globals this code really reaches.
  const scopes = analyze(ast as never, { ecmaVersion: 2022, sourceType: 'module' });
  const unresolved = scopes.globalScope?.through ?? [];
  const globalUses = new Set<number>();
  for (const ref of unresolved) {
    const id = ref.identifier as unknown as Loose & { range?: [number, number] };
    globalUses.add(id.range?.[0] ?? id.start);
  }

  full(ast, (raw: Node) => {
    const node = raw as unknown as Loose;
    if (node.type === 'Identifier' && globalUses.has(node.start)) {
      if (node.name === 'eval') {
        report(
          node,
          'error',
          'dynamic-code',
          'eval runs text as code.',
          'Write the code directly.',
        );
      }
      if (node.name !== undefined && NETWORK.has(node.name)) {
        report(
          node,
          'error',
          'raw-network',
          `"${node.name}" is blocked in the sandbox.`,
          'Use ctx.api.network.fetch.',
        );
      }
    }
    if (node.type === 'CallExpression' || node.type === 'NewExpression') {
      const path = chain(node.callee);
      const name = path.at(-1) ?? '';
      const first = node.arguments?.[0];
      const bare = path.length === 1 && globalUses.has(node.callee?.start ?? -1);
      if (bare && name === 'Function') {
        report(
          node,
          'error',
          'dynamic-code',
          'Function() runs text as code.',
          'Write the code directly.',
        );
      }
      if (
        (name === 'setTimeout' || name === 'setInterval') &&
        (first?.type === 'TemplateLiteral' ||
          (first?.type === 'Literal' && typeof first.value === 'string'))
      ) {
        report(node, 'error', 'dynamic-code', `${name} with a string.`, 'Pass a function.');
      }
      if (
        ['globalThis', 'self'].includes(path[0] ?? '') &&
        path.length === 2 &&
        NETWORK.has(name)
      ) {
        report(
          node,
          'error',
          'raw-network',
          `"${name}" is blocked in the sandbox.`,
          'Use ctx.api.network.fetch.',
        );
      }
      const api = path.indexOf('api');
      if (api >= 0 && path.length > api + 2) {
        const method = path.slice(api + 1).join('.');
        const at = origin(node);
        if (method in METHODS && !isSdk(at.file)) {
          methods.add(method);
          if (method === 'commands.register' && typeof first?.value === 'string') {
            commands.add(first.value);
          }
        }
      }
    }
    if (node.type === 'ImportExpression') {
      const target = typeof node.source?.value === 'string' ? node.source.value : '';
      if (/^(https?:)?\/\//.test(target)) {
        report(node, 'error', 'raw-network', 'Code cannot be loaded from the web.', 'Bundle it.');
      }
    }
    if (node.type === 'Literal' && typeof node.value === 'string') {
      const match = /^https:\/\/[^/\s?#'"]+/.exec(node.value);
      if (match !== null && !isDependency(origin(node).file)) {
        let url: string | undefined;
        try {
          url = new URL(node.value).origin;
        } catch {
          url = undefined;
        }
        if (url !== undefined && !manifest.network.origins.some((o) => wildcardMatches(o, url))) {
          report(
            node,
            'warning',
            'undeclared-origin',
            `${url} is not in network.origins.`,
            'Add it to the manifest (with a privacy.transmits entry) if you request it.',
          );
        }
      }
    }
  });

  return { diagnostics, methods, commands };
}

/** What the code does against what the manifest asks for. */
export function checkUsage(facts: BundleFacts, manifest: Manifest): Diagnostic[] {
  const declared = new Set([...manifest.capabilities.required, ...manifest.capabilities.optional]);
  const out: Diagnostic[] = [];
  const missing = new Map<string, string>();
  for (const method of facts.methods) {
    const needs = METHODS[method as keyof typeof METHODS].requires;
    if (needs.length > 0 && !needs.some((c) => declared.has(c))) {
      missing.set(needs.join(' or '), method);
    }
  }
  for (const [needs, method] of missing) {
    out.push({
      severity: 'warning',
      code: 'missing-capability',
      message: `Uses api.${method}, but ${needs} is not in capabilities.`,
      file: 'manifest.json',
      hint: 'Add it to capabilities.required (or optional, and ask with permissions.request).',
    });
  }
  const listed = new Set(manifest.contributes.commands.map((c) => c.id));
  for (const id of facts.commands) {
    if (!listed.has(id)) {
      out.push({
        severity: 'error',
        code: 'undeclared-command',
        message: `Command "${id}" is registered but not in contributes.commands.`,
        file: 'manifest.json',
        hint: 'Add it to contributes.commands.',
      });
    }
  }
  if (facts.methods.has('commands.register')) {
    for (const id of listed) {
      if (facts.commands.has(id)) continue;
      out.push({
        severity: 'warning',
        code: 'unregistered-command',
        message: `Command "${id}" is declared but never registered by name.`,
        file: 'manifest.json',
        hint: 'Register it in activate(), or remove it.',
      });
    }
  }
  return out;
}

const SECRETS: readonly (readonly [string, RegExp])[] = [
  ['a private key', /-----BEGIN (?:RSA |EC |OPENSSH |PGP )?PRIVATE KEY-----/],
  ['an AWS access key', /\bAKIA[0-9A-Z]{16}\b/],
  ['a GitHub token', /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{60,})\b/],
  ['a Google API key', /\bAIza[0-9A-Za-z_-]{35}\b/],
  ['a Slack token', /\bxox[abpr]-[0-9A-Za-z-]{20,}\b/],
  ['an API secret key', /\b(?:sk|gsk|rk)[-_](?:live_|proj-)?[A-Za-z0-9]{32,}\b/],
];

/** The kind of secret and its line, never the value. */
export function findSecrets(text: string, file: string): Diagnostic[] {
  const out: Diagnostic[] = [];
  text.split('\n').forEach((content, i) => {
    for (const [what, pattern] of SECRETS) {
      if (!pattern.test(content)) continue;
      out.push({
        severity: 'error',
        code: 'secret',
        message: `This looks like ${what}.`,
        file,
        line: i + 1,
        hint: 'Remove it and revoke it. Everyone who installs your extension can read the package.',
      });
    }
  });
  return out;
}
