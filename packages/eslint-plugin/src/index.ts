/**
 * @kalends/eslint-plugin: lint rules for extension authors.
 *
 * ```js
 * // eslint.config.js
 * import kalends from '@kalends/eslint-plugin';
 * export default [kalends.configs.recommended];
 * ```
 */
import type { ESLint, Linter } from 'eslint';
import { rules } from './rules.js';

/** Package identifier, used by smoke tests and diagnostics. */
export const PACKAGE_NAME = '@kalends/eslint-plugin';

const severity: Record<keyof typeof rules, 'error' | 'warn'> = {
  'no-node-builtins': 'error',
  'no-dynamic-code': 'error',
  'no-raw-network': 'error',
  'declared-commands': 'error',
  'declared-origins': 'error',
  'no-await-in-activate-loop': 'warn',
  'dispose-subscriptions': 'warn',
  'prefer-upsert-external-id': 'warn',
};

const recommended: Linter.Config = {
  name: 'kalends/recommended',
  rules: Object.fromEntries(
    Object.entries(severity).map(([name, level]) => [`kalends/${name}`, level]),
  ),
};

const plugin: ESLint.Plugin & { configs: { recommended: Linter.Config } } = {
  meta: { name: PACKAGE_NAME, version: '0.0.0' },
  rules,
  configs: { recommended },
};
recommended.plugins = { kalends: plugin };

export { rules };
export default plugin;
