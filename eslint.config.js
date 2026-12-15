// @ts-check
import { fileURLToPath } from 'node:url';
import { kalendsEslintConfig } from '@kalends/config/eslint';

export default kalendsEslintConfig({ rootDir: fileURLToPath(new URL('.', import.meta.url)) });
