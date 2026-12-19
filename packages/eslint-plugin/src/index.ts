/**
 * @synqroy/eslint-plugin: lint rules for extension authors.
 *
 * ```js
 * // eslint.config.js
 * import synqroy from '@synqroy/eslint-plugin';
 * export default [synqroy.configs.recommended];
 * ```
 */
import type { ESLint, Linter } from 'eslint';
import { rules } from './rules.js';

/** Package identifier, used by smoke tests and diagnostics. */
export const PACKAGE_NAME = '@synqroy/eslint-plugin';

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
  name: 'synqroy/recommended',
  rules: Object.fromEntries(
    Object.entries(severity).map(([name, level]) => [`synqroy/${name}`, level]),
  ),
};

const plugin: ESLint.Plugin & { configs: { recommended: Linter.Config } } = {
  meta: { name: PACKAGE_NAME, version: '0.0.0' },
  rules,
  configs: { recommended },
};
recommended.plugins = { synqroy: plugin };

export { rules };
export default plugin;
