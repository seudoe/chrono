// Removes repo-root caches. Package outputs are cleaned by each package's own `clean` script.
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
for (const dir of ['.turbo', 'coverage']) {
  rmSync(join(root, dir), { recursive: true, force: true });
}
