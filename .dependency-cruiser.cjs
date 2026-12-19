// @ts-check
/**
 * Package dependency boundaries (prompt 01 §3 table, ADR 0002). Run: pnpm check:boundaries.
 *
 * Every row of the table in prompt 01 §3 is one entry in RULES below. Each entry lists:
 *   workspace: the @synqroy packages the package may import (everything else is forbidden)
 *   external:  'any', or the only third-party packages it may import
 *   forbidExternal: third-party packages it must never import (when external is 'any')
 *   builtins:  whether Node built-ins are allowed
 * `@synqroy/config` (brand tokens, redaction) is allowed everywhere: it is the floor every package
 * stands on, and it is itself pure.
 *
 * Test files and tool config files are excluded: tests run in Node and may use dev tooling.
 */

/**
 * Matches a resolved third-party module path. Both the pnpm store layout
 * (node_modules/.pnpm/zod@4/node_modules/zod/...) and a hoisted one (node_modules/zod/...) end in
 * `node_modules/<name>/`, which keeps the regex free of nested quantifiers (dependency-cruiser
 * rejects those as unsafe).
 */
const ext = (names) =>
  `node_modules/(?:${names.map((n) => n.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')).join('|')})/`;

const ws = (pkgs) => `^packages/(?:${pkgs.join('|')})/`;

const ELECTRON = ['electron'];
const REACT = ['react', 'react-dom'];
const DB_DRIVERS = [
  '@libsql/client',
  '@libsql/core',
  'better-sqlite3',
  'libsql',
  'drizzle-orm/libsql',
];
const AI_PROVIDER_SDKS = [
  'groq-sdk',
  '@google/genai',
  '@google/generative-ai',
  '@anthropic-ai/sdk',
  'openai',
];

/**
 * @typedef {{
 *   name: string,
 *   from: string,
 *   workspace: string[],
 *   external: 'any' | string[],
 *   forbidExternal?: string[],
 *   builtins: boolean,
 * }} Boundary
 * @type {Boundary[]}
 */
const RULES = [
  {
    name: 'config',
    from: '^packages/config/src/',
    workspace: ['config'],
    external: ['zod'],
    builtins: false,
  },
  {
    name: 'core',
    from: '^packages/core/',
    workspace: ['core', 'config'],
    external: ['zod', 'temporal-polyfill'],
    builtins: false,
  },
  {
    name: 'interop',
    from: '^packages/interop/',
    workspace: ['interop', 'core', 'config'],
    external: 'any',
    forbidExternal: [...ELECTRON, ...REACT, ...DB_DRIVERS],
    builtins: false,
  },
  {
    name: 'protocol',
    from: '^packages/protocol/',
    workspace: ['protocol', 'core', 'config'],
    external: ['zod'],
    builtins: false,
  },
  {
    name: 'sdk',
    from: '^packages/sdk/',
    workspace: ['sdk', 'protocol', 'config'],
    external: [],
    builtins: false,
  },
  {
    name: 'ui-kit',
    from: '^packages/ui-kit/',
    workspace: ['ui-kit', 'core', 'config'],
    external: 'any',
    forbidExternal: [...ELECTRON, ...DB_DRIVERS, 'drizzle-orm'],
    builtins: false,
  },
  {
    name: 'db',
    from: '^packages/db/',
    workspace: ['db', 'core', 'config'],
    external: 'any',
    forbidExternal: [...ELECTRON, ...REACT],
    builtins: true,
  },
  {
    name: 'sync',
    from: '^packages/sync/',
    workspace: ['sync', 'core', 'protocol', 'config'],
    external: 'any',
    forbidExternal: [...ELECTRON, ...REACT, ...DB_DRIVERS],
    builtins: false,
  },
  {
    name: 'ai',
    from: '^packages/ai/',
    workspace: ['ai', 'core', 'config'],
    external: 'any',
    forbidExternal: [...ELECTRON, ...REACT, ...DB_DRIVERS, ...AI_PROVIDER_SDKS],
    builtins: false,
  },
  {
    name: 'api-client',
    from: '^packages/api-client/',
    workspace: ['api-client', 'config'],
    external: ['zod'],
    builtins: false,
  },
  {
    name: 'host',
    from: '^packages/host/',
    workspace: ['host', 'core', 'protocol', 'config'],
    external: 'any',
    forbidExternal: [...ELECTRON, ...REACT],
    builtins: true,
  },
  {
    name: 'app',
    from: '^packages/app/',
    workspace: ['app', 'ai', 'api-client', 'core', 'host', 'protocol', 'sync', 'ui-kit', 'config'],
    external: 'any',
    forbidExternal: ELECTRON,
    builtins: true,
  },
  {
    name: 'test',
    from: '^packages/test/',
    workspace: ['test', 'host', 'sdk', 'protocol', 'core', 'config'],
    external: 'any',
    forbidExternal: ELECTRON,
    builtins: true,
  },
  {
    name: 'cli',
    from: '^packages/cli/',
    workspace: ['cli', 'protocol', 'config'],
    external: 'any',
    forbidExternal: [...ELECTRON, ...REACT],
    builtins: true,
  },
  {
    name: 'create-synqroy-extension',
    from: '^packages/create-synqroy-extension/',
    workspace: ['create-synqroy-extension', 'protocol', 'config'],
    external: 'any',
    forbidExternal: [...ELECTRON, ...REACT],
    builtins: true,
  },
  {
    name: 'synqroy',
    from: '^packages/synqroy/',
    workspace: [
      'synqroy',
      'cli',
      'create-synqroy-extension',
      'sdk',
      'test',
      'eslint-plugin',
      'host',
      'protocol',
      'core',
      'config',
    ],
    external: 'any',
    forbidExternal: ELECTRON,
    builtins: true,
  },
  {
    name: 'eslint-plugin',
    from: '^packages/eslint-plugin/',
    workspace: ['eslint-plugin', 'protocol', 'config'],
    external: 'any',
    forbidExternal: [...ELECTRON, ...REACT],
    builtins: true,
  },
  {
    name: 'template',
    from: '^packages/_template/',
    workspace: ['_template', 'config'],
    external: [],
    builtins: false,
  },
];

/** @type {import('dependency-cruiser').IForbiddenRuleType[]} */
const forbidden = [];

for (const r of RULES) {
  forbidden.push({
    name: `${r.name}: workspace imports`,
    comment: `${r.name} may import only: ${r.workspace.join(', ')} (prompt 01 §3).`,
    severity: 'error',
    from: { path: r.from },
    to: { path: '^(?:packages|apps|extensions)/', pathNot: ws(r.workspace) },
  });
  if (r.external !== 'any') {
    forbidden.push({
      name: `${r.name}: third-party imports`,
      comment: `${r.name} may import only these third-party packages: ${r.external.join(', ') || 'none'}.`,
      severity: 'error',
      from: { path: r.from },
      to: {
        path: 'node_modules/',
        ...(r.external.length > 0 ? { pathNot: ext(r.external) } : {}),
      },
    });
  } else if (r.forbidExternal && r.forbidExternal.length > 0) {
    forbidden.push({
      name: `${r.name}: forbidden third-party imports`,
      comment: `${r.name} must never import: ${r.forbidExternal.join(', ')}.`,
      severity: 'error',
      from: { path: r.from },
      to: { path: ext(r.forbidExternal) },
    });
  }
  if (!r.builtins) {
    forbidden.push({
      name: `${r.name}: no Node built-ins`,
      comment: `${r.name} must run in browsers, workers and React Native.`,
      severity: 'error',
      from: { path: r.from },
      to: { dependencyTypes: ['core'] },
    });
  }
}

forbidden.push(
  {
    name: 'apps: no cross-app imports',
    comment: 'apps/* may import any package but never another app (prompt 01 §3).',
    severity: 'error',
    from: { path: '^apps/([^/]+)/' },
    to: { path: '^apps/', pathNot: '^apps/$1/' },
  },
  {
    name: 'packages: never import apps or extensions',
    severity: 'error',
    from: { path: '^packages/' },
    to: { path: '^(?:apps|extensions)/' },
  },
  {
    name: 'extensions: public SDK only',
    comment: 'First-party extensions are built only with @synqroy/sdk (prompt 01 §3, prompt 11).',
    severity: 'error',
    from: { path: '^extensions/([^/]+)/' },
    to: { path: '^(?:packages|apps|extensions)/', pathNot: ['^packages/sdk/', '^extensions/$1/'] },
  },
  {
    name: 'extensions: no Node built-ins',
    severity: 'error',
    from: { path: '^extensions/' },
    to: { dependencyTypes: ['core'] },
  },
  {
    name: 'temporal polyfill only in core/time',
    comment: 'Nothing outside core/time imports the polyfill (prompt 01 §4).',
    severity: 'error',
    from: { pathNot: '^packages/core/src/time/' },
    to: { path: ext(['temporal-polyfill']) },
  },
  {
    name: 'no unresolvable imports',
    comment:
      'Usually an import of a package that is not declared in this package.json (pnpm is strict). Declare it, if the §3 table allows it.',
    severity: 'error',
    from: {},
    // Vite's `?raw` gives a file as text; the checker does not know the suffix.
    to: { couldNotResolve: true, pathNot: '[?]raw$' },
  },
  {
    name: 'no circular dependencies',
    severity: 'error',
    from: {},
    to: { circular: true },
  },
);

/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden,
  options: {
    doNotFollow: { path: 'node_modules' },
    exclude: {
      path: [
        '(^|/)dist/',
        '(^|/)coverage/',
        '\\.(test|security\\.test|e2e\\.test)\\.tsx?$',
        '(^|/)test/',
        '(^|/)bench/',
        '(^|/)storybook-static/',
        '(^|/)\\.storybook/',
        '^packages/[a-z-]+/(scripts|tokens)/',
        '(^|/)(vitest|vitest\\.bench|tsup|vite|electron\\.vite|playwright)\\.config\\.[cm]?[jt]s$',
        '(^|/)eslint\\.config\\.[cm]?js$',
        '^packages/config/(eslint|vitest)/',
      ],
    },
    tsPreCompilationDeps: true,
    tsConfig: { fileName: 'tsconfig.base.json' },
    combinedDependencies: false,
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['@synqroy/source', 'import', 'types', 'default'],
      mainFields: ['module', 'main', 'types'],
      extensions: ['.ts', '.tsx', '.js', '.mjs', '.json'],
    },
    reporterOptions: { text: { highlightFocused: true } },
  },
};
