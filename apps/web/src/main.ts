import { boot } from './boot.js';
import type { WorkerLike } from './dataClient.js';
import { screen } from './screens.js';
import './start.css';

const root = document.getElementById('root');
if (root === null) throw new Error('missing #root');

if (location.hostname === 'localhost') {
  // Sign-in is registered for 127.0.0.1, and storage differs between the two names.
  location.replace(location.href.replace('//localhost', '//127.0.0.1'));
} else {
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  boot(root, worker as unknown as WorkerLike).catch((e: unknown) => {
    screen(root, 'Kalends could not start', e instanceof Error ? e.message : String(e), [
      {
        label: 'Try again',
        primary: true,
        run: () => {
          location.reload();
        },
      },
    ]);
  });
}
