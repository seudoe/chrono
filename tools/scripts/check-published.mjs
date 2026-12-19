// Decision J2 check: every publishable package, packed exactly as npm would receive it, installs
// and runs in an empty project, and never depends on a private @synqroy package.
//
// Steps: pnpm pack each package → inspect the packed manifest → npm install all tarballs into a
// fresh temp project → import each package at runtime → typecheck an import of each with strict
// settings and skipLibCheck off (catches .d.ts files that still reference private packages).
// Requires `pnpm build` first. Needs network access for third-party dependencies.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const PUBLISHABLE = ['sdk', 'protocol', 'test', 'cli', 'eslint-plugin', 'create-synqroy-extension'];

/** Quotes one argument for the shell. Our arguments are fixed flags and temp paths. */
const quote = (a) => (/^[\w@./:=-]+$/.test(a) ? a : `"${a.replace(/"/g, '\\"')}"`);

// npm/pnpm are .cmd shims on Windows, which Node only spawns through a shell. Pass one
// pre-quoted command string (not an args array) so nothing is concatenated unescaped.
const run = (cmd, args, cwd) => {
  const r = spawnSync([cmd, ...args].map(quote).join(' '), { cwd, encoding: 'utf8', shell: true });
  if (r.status !== 0) {
    throw new Error(`${cmd} ${args.join(' ')} failed in ${cwd}\n${r.stdout}\n${r.stderr}`);
  }
  return r.stdout;
};

/** Names of every private workspace package. */
const privateNames = new Set();
for (const group of ['packages', 'apps', 'extensions']) {
  for (const dir of readdirSync(join(root, group))) {
    try {
      const pkg = JSON.parse(readFileSync(join(root, group, dir, 'package.json'), 'utf8'));
      if (pkg.private) privateNames.add(pkg.name);
    } catch {
      // folder without package.json (e.g. apps/mobile): not a package
    }
  }
}

const work = mkdtempSync(join(tmpdir(), 'synqroy-published-'));
const tarballs = join(work, 'tarballs');
const consumer = join(work, 'consumer');
mkdirSync(tarballs);
mkdirSync(consumer);
const problems = [];
const packed = [];

try {
  for (const dir of PUBLISHABLE) {
    const out = run(
      'pnpm',
      ['pack', '--pack-destination', tarballs, '--json'],
      join(root, 'packages', dir),
    );
    const info = JSON.parse(out);
    const m = info.manifest;
    packed.push({ name: m.name, file: info.filename, bin: m.bin });
    for (const field of ['dependencies', 'peerDependencies', 'optionalDependencies']) {
      for (const [dep, range] of Object.entries(m[field] ?? {})) {
        if (privateNames.has(dep)) problems.push(`${m.name}: ${field} has private package ${dep}`);
        if (/^(workspace|catalog):/.test(String(range)))
          problems.push(`${m.name}: ${field}.${dep} = ${range}`);
      }
    }
    if (m.private) problems.push(`${m.name}: marked private`);
    if (!info.files.some((f) => f.path === 'dist/index.js'))
      problems.push(`${m.name}: dist/index.js missing (run pnpm build)`);
    if (JSON.stringify(m.exports ?? {}).includes('@synqroy/source')) {
      problems.push(`${m.name}: published exports still contain the @synqroy/source condition`);
    }
  }

  writeFileSync(
    join(consumer, 'package.json'),
    JSON.stringify(
      {
        name: 'consumer',
        private: true,
        type: 'module',
        dependencies: Object.fromEntries(packed.map((p) => [p.name, `file:${p.file}`])),
      },
      null,
      2,
    ),
  );
  run(
    'npm',
    ['install', '--no-audit', '--no-fund', '--ignore-scripts', '--loglevel=error'],
    consumer,
  );

  // Runtime: every package imports in plain Node with no workspace around it.
  const imports = packed
    .map((p) => `import * as m${String(packed.indexOf(p))} from '${p.name}';`)
    .join('\n');
  const checks = packed
    .map(
      (p, i) =>
        `if (Object.keys(m${String(i)}).length === 0) throw new Error('${p.name} exports nothing');`,
    )
    .join('\n');
  writeFileSync(
    join(consumer, 'runtime.mjs'),
    `${imports}\n${checks}\nconsole.log('runtime ok');\n`,
  );
  run('node', ['runtime.mjs'], consumer);

  // Types: strict consumer typecheck with skipLibCheck off.
  writeFileSync(
    join(consumer, 'types.ts'),
    `${imports}\nexport const all = [${packed.map((_, i) => `m${String(i)}`).join(', ')}];\n`,
  );
  writeFileSync(
    join(consumer, 'tsconfig.json'),
    JSON.stringify({
      compilerOptions: {
        target: 'ES2023',
        module: 'NodeNext',
        moduleResolution: 'NodeNext',
        strict: true,
        noEmit: true,
        skipLibCheck: false,
        types: [],
      },
      files: ['types.ts'],
    }),
  );
  run(
    'node',
    [join(root, 'node_modules', 'typescript', 'bin', 'tsc'), '-p', 'tsconfig.json'],
    consumer,
  );
} catch (error) {
  problems.push(String(error instanceof Error ? error.message : error));
} finally {
  rmSync(work, { recursive: true, force: true });
}

if (problems.length > 0) {
  console.error('Published package check failed:');
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}
console.log(
  `ok: ${packed.map((p) => p.name).join(', ')} install, import and typecheck standalone.`,
);
