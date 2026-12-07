// Wipes the dev profile. Refuses to touch anything outside the repo's .dev-profile folder.
import { existsSync, rmSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEV_PROFILE_DIR } from './dev-profile.mjs';

const repoRoot = resolve(fileURLToPath(new URL('../../', import.meta.url)));
const target = resolve(DEV_PROFILE_DIR);

if (basename(target) !== '.dev-profile' || dirname(target) !== repoRoot) {
  console.error(`Refusing to delete ${target}: not the repo's .dev-profile folder.`);
  process.exit(1);
}
if (!existsSync(target)) {
  console.log('No dev profile to reset.');
} else {
  rmSync(target, { recursive: true, force: true });
  console.log(`Deleted dev profile at ${target}`);
}
