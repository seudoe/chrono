// @ts-check
import { fileURLToPath } from 'node:url';
import { chronoEslintConfig } from '@chrono/config/eslint';

export default chronoEslintConfig({ rootDir: fileURLToPath(new URL('.', import.meta.url)) });
