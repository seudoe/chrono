import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

/** The sandboxed renderer, built to `dist/renderer` and served by `synqroy-app://`. */
export default defineConfig({
  root: 'src/renderer',
  base: './',
  plugins: [react()],
  resolve: { conditions: ['@synqroy/source'] },
  build: {
    outDir: '../../dist/renderer',
    emptyOutDir: true,
    target: 'chrome140',
    sourcemap: true,
    cssCodeSplit: false,
  },
  server: { port: 5183, strictPort: true },
});
