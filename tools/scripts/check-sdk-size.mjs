// What the SDK adds to an extension, minified and gzipped, against the budgets of prompt 06 §7.
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { build } from 'esbuild';

const src = join(fileURLToPath(new URL('../../', import.meta.url)), 'packages', 'sdk', 'src');

const BUDGETS = [
  { name: 'runtime', code: `export { runExtension } from './runtime.ts';`, kb: 30 },
  { name: 'view', code: `export { acquireViewApi } from './view.ts';`, kb: 12 },
  { name: 'time', code: `export { time, recurrence } from './time.ts';`, kb: 25 },
];

let failed = false;
for (const { name, code, kb } of BUDGETS) {
  const r = await build({
    stdin: { contents: code, resolveDir: src, loader: 'ts' },
    bundle: true,
    write: false,
    minify: true,
    format: 'esm',
    platform: 'browser',
    conditions: ['@synqroy/source', 'import'],
    logLevel: 'silent',
  });
  const size = gzipSync(r.outputFiles[0].contents).length;
  const ok = size <= kb * 1024;
  failed ||= !ok;
  process.stdout.write(
    `${ok ? 'ok  ' : 'FAIL'} sdk ${name}: ${(size / 1024).toFixed(1)} KB (budget ${String(kb)} KB)\n`,
  );
}
process.exit(failed ? 1 : 0);
