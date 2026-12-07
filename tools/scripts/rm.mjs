// Cross-platform `rm -rf` for package clean scripts: node rm.mjs <path>...
import { rmSync } from 'node:fs';
import { resolve } from 'node:path';

for (const target of process.argv.slice(2)) {
  rmSync(resolve(process.cwd(), target), { recursive: true, force: true });
}
