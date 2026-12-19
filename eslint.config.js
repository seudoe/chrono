// @ts-check
import { fileURLToPath } from 'node:url';
import { synqroyEslintConfig } from '@synqroy/config/eslint';

export default synqroyEslintConfig({ rootDir: fileURLToPath(new URL('.', import.meta.url)) });
