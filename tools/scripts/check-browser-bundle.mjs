// Bundles each pure package for `platform: 'browser'` and fails on any Node built-in import
// (prompt 01 §3). These packages must run unchanged in Node, browsers, Web Workers and React
// Native (future mobile). Workspace packages resolve to their sources via `@kalends/source`.
import { builtinModules } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = fileURLToPath(new URL('../../', import.meta.url));

/** Keep in sync with PURE in packages/config/eslint/index.js and CONTRIBUTING.md. */
const PURE_PACKAGES = ['config', 'core', 'interop', 'protocol', 'sdk', 'sync', 'ai'];

const BUILTINS = new Set([...builtinModules, ...builtinModules.map((m) => `node:${m}`)]);

/** Flags Node built-ins with a clear message instead of esbuild's generic resolve error. */
const rejectBuiltins = {
  name: 'reject-node-builtins',
  setup(b) {
    b.onResolve({ filter: /.*/ }, (args) => {
      if (BUILTINS.has(args.path) || args.path.startsWith('node:')) {
        return { errors: [{ text: `Node built-in "${args.path}" imported by ${args.importer}` }] };
      }
      return undefined;
    });
  },
};

let failed = false;
for (const pkg of PURE_PACKAGES) {
  const entry = join(root, 'packages', pkg, 'src', 'index.ts');
  try {
    const result = await build({
      entryPoints: [entry],
      absWorkingDir: join(root, 'packages', pkg),
      bundle: true,
      write: false,
      platform: 'browser',
      format: 'esm',
      target: 'es2023',
      conditions: ['@kalends/source'],
      logLevel: 'silent',
      plugins: [rejectBuiltins],
    });
    const bytes = result.outputFiles.reduce((n, f) => n + f.contents.byteLength, 0);
    console.log(`ok   ${pkg} (${String(bytes)} bytes)`);
  } catch (error) {
    failed = true;
    const errors = /** @type {{ errors?: { text: string }[] }} */ (error).errors ?? [];
    console.error(`FAIL ${pkg}`);
    for (const e of errors) console.error(`     ${e.text}`);
    if (errors.length === 0) console.error(error);
  }
}

if (failed) {
  console.error('\nA pure package does not bundle for the browser. See prompt 01 §3.');
  process.exit(1);
}
