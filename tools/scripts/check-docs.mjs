// Type-checks every ```ts block in docs/dev, so the guides cannot show code that no longer works.
import { spawnSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const docs = join(root, 'docs', 'dev');
// Inside packages/test, where @synqroy/sdk and the Node types resolve.
const out = join(root, 'packages', 'test', '.docs-check');
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

let blocks = 0;
for (const name of readdirSync(docs).filter((f) => f.endsWith('.md'))) {
  const text = readFileSync(join(docs, name), 'utf8').replaceAll('\r\n', '\n');
  for (const [index, match] of [...text.matchAll(/^```ts\n([\s\S]*?)^```/gm)].entries()) {
    // The export makes each block its own module.
    writeFileSync(join(out, `${name.slice(0, -3)}-${index + 1}.ts`), `${match[1]}\nexport {};\n`);
    blocks++;
  }
}
writeFileSync(
  join(out, 'tsconfig.json'),
  JSON.stringify({
    extends: '../tsconfig.json',
    compilerOptions: {
      noEmit: true,
      rootDir: '../../..',
      lib: ['es2023', 'dom'],
      paths: {
        'synqroy/sdk': ['../../sdk/src/index.ts'],
        'synqroy/sdk/view': ['../../sdk/src/view.ts'],
        'synqroy/test': ['../src/index.ts'],
        'synqroy/test/app': ['../src/app.ts'],
      },
    },
    include: ['*.ts'],
  }),
);
const tsc = join(
  dirname(createRequire(join(root, 'package.json')).resolve('typescript/package.json')),
  'bin',
  'tsc',
);
const run = spawnSync(process.execPath, [tsc, '-p', join(out, 'tsconfig.json')], {
  stdio: 'inherit',
});
if (run.status === 0) rmSync(out, { recursive: true, force: true });
process.stdout.write(`${blocks} code blocks checked\n`);
process.exit(run.status ?? 1);
