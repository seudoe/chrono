// Self-test for .dependency-cruiser.cjs: plants one deliberate violation per rule family in real
// package folders, cruises only those probe files, and fails unless every expected rule fires
// (and the control probe passes). Probe files are always deleted, even on failure.
//
// Why: a mistake in the cruiser options (for example excluding node_modules edges) silently turns
// rules off while `pnpm check:boundaries` stays green. Run alone, never in parallel with builds.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { cruise } from 'dependency-cruiser';

const root = fileURLToPath(new URL('../../', import.meta.url));
const require = createRequire(import.meta.url);
const config = require(join(root, '.dependency-cruiser.cjs'));
const NAME = '__boundary_probe__.ts';

/** [file, source, expected rule name or null for "must pass"] */
const PROBES = [
  [
    `packages/core/src/${NAME}`,
    "import { readFileSync } from 'node:fs';\nexport const p = readFileSync;\n",
    'core: no Node built-ins',
  ],
  [
    `packages/core/src/a/${NAME}`,
    "import { Temporal } from 'temporal-polyfill';\nexport const p = Temporal;\n",
    'temporal polyfill only in core/time',
  ],
  [
    `packages/sdk/src/${NAME}`,
    "import { ok } from '../../core/src/index.js';\nexport const p = ok;\n",
    'sdk: workspace imports',
  ],
  [
    `packages/core/src/b/${NAME}`,
    "import { PACKAGE_NAME } from '../../../../apps/desktop/src/index.js';\nexport const p = PACKAGE_NAME;\n",
    'packages: never import apps or extensions',
  ],
  [
    `apps/web/src/${NAME}`,
    "import { PACKAGE_NAME } from '../../desktop/src/index.js';\nexport const p = PACKAGE_NAME;\n",
    'apps: no cross-app imports',
  ],
  [
    `extensions/github/src/${NAME}`,
    "import { PACKAGE_NAME } from '../../../packages/protocol/src/index.js';\nexport const p = PACKAGE_NAME;\n",
    'extensions: public SDK only',
  ],
  [
    `extensions/codeforces/src/${NAME}`,
    "import { PACKAGE_NAME } from '@kalends/protocol';\nexport const p = PACKAGE_NAME;\n",
    'no unresolvable imports',
  ],
  [`packages/protocol/src/${NAME}`, "import { z } from 'zod';\nexport const p = z;\n", null],
  [
    `packages/core/src/time/${NAME}`,
    "import { Temporal } from 'temporal-polyfill';\nexport const p = Temporal;\n",
    null,
  ],
];

const created = [];
let failed = false;
try {
  for (const [file, source] of PROBES) {
    const abs = join(root, file);
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, source);
    created.push(abs);
  }
  process.chdir(root);
  const result = await cruise(
    PROBES.map(([file]) => file),
    { ...config.options, ruleSet: { forbidden: config.forbidden }, validate: true, maxDepth: 1 },
  );
  const violations = result.output.summary.violations;
  for (const [file, , expected] of PROBES) {
    const rules = violations.filter((v) => v.from === file).map((v) => v.rule.name);
    const ok = expected === null ? rules.length === 0 : rules.includes(expected);
    console.log(
      `${ok ? 'ok  ' : 'FAIL'} ${file}: expected ${expected ?? 'no violation'}, got [${rules.join(', ')}]`,
    );
    if (!ok) failed = true;
  }
} finally {
  for (const abs of created) rmSync(abs, { force: true });
  for (const dir of ['packages/core/src/a', 'packages/core/src/b']) {
    rmSync(join(root, dir), { recursive: true, force: true });
  }
}
if (failed) {
  console.error(
    '\nBoundary rules self-test failed: some rules did not fire. Check .dependency-cruiser.cjs.',
  );
  process.exit(1);
}
console.log('\nBoundary rules self-test passed.');
