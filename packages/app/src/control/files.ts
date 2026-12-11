/** Where the desktop app keeps what the controllers remember: plain files, replaced in one step. */
import { readFile, rename, writeFile } from 'node:fs/promises';
import type { TextStore } from './stores.js';

export function fileStore(path: string): TextStore {
  return {
    load: () => readFile(path, 'utf8').catch(() => undefined),
    save: async (text) => {
      await writeFile(`${path}.tmp`, text, 'utf8');
      await rename(`${path}.tmp`, path);
    },
  };
}
