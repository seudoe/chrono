// Copies the trusted extension-host bootstrap next to the built main process.
import { cpSync, mkdirSync } from 'node:fs';
mkdirSync('dist/extensions/host', { recursive: true });
cpSync('src/extensions/host', 'dist/extensions/host', { recursive: true });
// Shared with the web app, which puts it into its own view frames.
cpSync('../../packages/app/src/extensions/view-bootstrap.js', 'dist/extensions/host/view.js');
