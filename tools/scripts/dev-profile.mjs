// The dev profile path (prompt 01 §10). The desktop app (prompt 04) must import its dev-mode
// userData path from the same rule: <repo>/.dev-profile. It is deliberately inside the repo and
// gitignored, so it can never be the production profile in the OS app-data folder.
import { fileURLToPath } from 'node:url';

export const DEV_PROFILE_DIR = fileURLToPath(new URL('../../.dev-profile/', import.meta.url));
