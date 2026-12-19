// @ts-check
/**
 * Shared ESLint flat config for the whole monorepo (prompt 01 §4/§5).
 * The repo-root eslint.config.js re-exports this, so `eslint .` inside any package finds it.
 *
 * Package dependency boundaries are enforced by dependency-cruiser (.dependency-cruiser.cjs),
 * not here; see docs/adr/0002-monorepo-and-boundaries.md.
 */
import js from '@eslint/js';
import comments from '@eslint-community/eslint-plugin-eslint-comments/configs';
import prettier from 'eslint-config-prettier';
import importX from 'eslint-plugin-import-x';
import jsxA11y from 'eslint-plugin-jsx-a11y';
import react from 'eslint-plugin-react';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';

const TS = ['**/*.ts', '**/*.tsx', '**/*.mts', '**/*.cts'];
const TSX = ['**/*.tsx'];
const TESTS = ['**/*.test.ts', '**/*.test.tsx', '**/test/**', '**/__tests__/**'];

/** Storybook stories: fixtures with demo copy, like tests (they never ship). */
const STORIES = ['**/*.stories.tsx'];

/** Node build/check scripts inside packages (they report on the console). */
const SCRIPTS = ['packages/*/scripts/**/*.ts'];

/** Pure packages: must run unchanged in Node, browsers, workers and React Native (§3). */
const PURE = [
  'packages/config/src/**',
  'packages/core/src/**',
  'packages/interop/src/**',
  'packages/protocol/src/**',
  'packages/sdk/src/**',
  'packages/sync/src/**',
  'packages/ai/src/**',
];

/** UI code where user-facing strings must go through t('key') (§5.11). */
const UI = [
  'packages/ui-kit/src/**/*.tsx',
  'apps/*/src/renderer/**/*.tsx',
  'apps/web/src/**/*.tsx',
  'packages/app/src/ui/**/*.tsx',
];

/**
 * @param {{ rootDir: string }} options rootDir = absolute path of the repo root (for typed linting)
 * @returns {import('typescript-eslint').ConfigArray}
 */
export function synqroyEslintConfig({ rootDir }) {
  return tseslint.config(
    {
      ignores: [
        '**/node_modules/**',
        '**/dist/**',
        '**/out/**',
        '**/coverage/**',
        '**/.turbo/**',
        '**/storybook-static/**',
        '**/*.d.ts',
        'apps/mobile/**',
      ],
    },
    { linterOptions: { reportUnusedDisableDirectives: 'error' } },

    js.configs.recommended,
    comments.recommended,
    {
      rules: {
        // "No disabled rules without an inline justification comment" (§4).
        '@eslint-community/eslint-comments/require-description': ['error', { ignore: [] }],
        '@eslint-community/eslint-comments/no-unlimited-disable': 'error',
        'no-console': 'error',
        eqeqeq: ['error', 'always'],
        'no-restricted-syntax': [
          'error',
          {
            selector: 'ExportAllDeclaration',
            message: 'Use explicit named re-exports so public APIs stay deliberate.',
          },
        ],
      },
    },

    // ---- TypeScript (type-aware) -------------------------------------------------------------
    ...tseslint.configs.strictTypeChecked.map((c) => ({ ...c, files: TS })),
    ...tseslint.configs.stylisticTypeChecked.map((c) => ({ ...c, files: TS })),
    {
      files: TS,
      languageOptions: {
        parserOptions: { projectService: true, tsconfigRootDir: rootDir },
      },
      plugins: { 'import-x': importX },
      rules: {
        '@typescript-eslint/no-explicit-any': 'error',
        '@typescript-eslint/no-non-null-assertion': 'error',
        '@typescript-eslint/consistent-type-imports': [
          'error',
          { fixStyle: 'inline-type-imports' },
        ],
        '@typescript-eslint/consistent-type-exports': 'error',
        '@typescript-eslint/switch-exhaustiveness-check': [
          'error',
          { considerDefaultExhaustiveForUnions: false, requireDefaultForNonUnion: true },
        ],
        '@typescript-eslint/explicit-module-boundary-types': 'error',
        '@typescript-eslint/no-unused-vars': [
          'error',
          { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' },
        ],
        '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: false }],
        'import-x/first': 'error',
        'import-x/no-duplicates': 'error',
        'import-x/newline-after-import': 'error',
        'import-x/no-mutable-exports': 'error',
      },
    },

    // ---- Pure packages ------------------------------------------------------------------------
    {
      files: PURE,
      rules: {
        'no-restricted-globals': [
          'error',
          {
            name: 'process',
            message: 'Pure packages are platform-neutral; inject config instead.',
          },
          { name: 'window', message: 'Pure packages are platform-neutral.' },
          { name: 'document', message: 'Pure packages are platform-neutral.' },
          { name: 'Buffer', message: 'Use Uint8Array in pure packages.' },
        ],
      },
    },
    {
      // §4: never Date arithmetic for calendar logic; Date only behind an injectable Clock at I/O edges.
      files: ['packages/core/src/**', 'packages/interop/src/**', 'packages/sync/src/**'],
      ignores: ['packages/core/src/time/**'],
      rules: {
        'no-restricted-globals': [
          'error',
          { name: 'Date', message: 'Use core/time (Temporal). Date is allowed only at I/O edges.' },
          {
            name: 'process',
            message: 'Pure packages are platform-neutral; inject config instead.',
          },
          { name: 'window', message: 'Pure packages are platform-neutral.' },
          { name: 'document', message: 'Pure packages are platform-neutral.' },
          { name: 'Buffer', message: 'Use Uint8Array in pure packages.' },
        ],
      },
    },
    {
      // §4: nothing outside core/time imports the Temporal polyfill directly.
      files: TS,
      ignores: ['packages/core/src/time/**'],
      rules: {
        'no-restricted-imports': [
          'error',
          {
            paths: [{ name: 'temporal-polyfill', message: 'Import time helpers from core/time.' }],
            patterns: [
              { group: ['temporal-polyfill/*'], message: 'Import time helpers from core/time.' },
            ],
          },
        ],
      },
    },

    // ---- React ----------------------------------------------------------------------------------
    // Spread each preset first and set `files` last, so a preset can never widen or replace it.
    { ...react.configs.flat.recommended, files: TSX },
    { ...react.configs.flat['jsx-runtime'], files: TSX },
    { ...jsxA11y.flatConfigs.strict, files: TSX },
    { ...reactHooks.configs.flat.recommended, files: TSX },
    {
      files: TSX,
      settings: { react: { version: '19.3' } },
      languageOptions: { globals: { ...globals.browser } },
    },
    {
      // �5.11: user-facing strings come from t('key'), including text-bearing attributes.
      files: UI,
      ignores: [...TESTS, ...STORIES],
      rules: {
        'react/jsx-no-literals': ['error', { noStrings: true, ignoreProps: true }],
        'no-restricted-syntax': [
          'error',
          {
            selector: 'ExportAllDeclaration',
            message: 'Use explicit named re-exports so public APIs stay deliberate.',
          },
          {
            selector:
              'JSXAttribute[name.name=/^(aria-label|aria-description|aria-placeholder|aria-roledescription|aria-valuetext|alt|title|placeholder|label)$/] > Literal[value=/[A-Za-z]/]',
            message: "User-facing text must come from t('key') (prompt 01 �5.11).",
          },
        ],
      },
    },

    // ---- Plain JS config files and scripts (no type info) ----------------------------------------
    {
      files: ['**/*.js', '**/*.mjs', '**/*.cjs'],
      ...tseslint.configs.disableTypeChecked,
      languageOptions: { globals: { ...globals.node } },
      rules: { ...tseslint.configs.disableTypeChecked.rules, 'no-console': 'off' },
    },

    // ---- Package scripts (Node) ---------------------------------------------------------------------
    {
      files: SCRIPTS,
      languageOptions: { globals: { ...globals.node } },
      rules: { 'no-console': 'off' },
    },

    // ---- Tests ------------------------------------------------------------------------------------
    {
      files: TESTS,
      rules: {
        '@typescript-eslint/no-non-null-assertion': 'off',
        '@typescript-eslint/explicit-module-boundary-types': 'off',
      },
    },

    prettier,
  );
}
