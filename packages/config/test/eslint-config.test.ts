/**
 * Proves the shared ESLint config enforces the prompt 01 rules, and that eslint-plugin-react and
 * eslint-plugin-jsx-a11y still work on our ESLint major (they are on a peer-range override; see
 * pnpm-workspace.yaml and ADR 0001).
 */
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));
// Probe files do not exist on disk, so the test routes them to typescript-eslint's default
// project instead of writing temporary files into real packages (which parallel CI jobs would see).
const PROBE = '__eslint_probe__';
const eslint = new ESLint({
  cwd: repoRoot,
  overrideConfig: {
    files: ['**/*.ts', '**/*.tsx'],
    languageOptions: {
      parserOptions: {
        projectService: {
          allowDefaultProject: [
            `packages/*/src/${PROBE}.ts`,
            `packages/*/src/${PROBE}.tsx`,
            `packages/*/src/*/${PROBE}.ts`,
          ],
          defaultProject: fileURLToPath(new URL('./probe.tsconfig.json', import.meta.url)),
        },
      },
    },
  },
});

async function ruleIds(filePath: string, code: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath: `${repoRoot}${filePath}` });
  return (result?.messages ?? []).map((m) => m.ruleId ?? `fatal: ${m.message}`);
}

describe('shared ESLint config', { timeout: 120_000 }, () => {
  it('bans Date in core outside core/time', async () => {
    const ids = await ruleIds(
      `packages/core/src/${PROBE}.ts`,
      'export const probe = (): number => new Date().getTime();\n',
    );
    expect(ids).toContain('no-restricted-globals');
  });

  it('allows Date inside core/time', async () => {
    const ids = await ruleIds(
      `packages/core/src/time/${PROBE}.ts`,
      'export const probe = (): number => new Date(0).getTime();\n',
    );
    expect(ids).not.toContain('no-restricted-globals');
  });

  it('restricts the Temporal polyfill to core/time', async () => {
    const ids = await ruleIds(
      `packages/sdk/src/${PROBE}.ts`,
      "import { Temporal } from 'temporal-polyfill';\nexport const probe = Temporal;\n",
    );
    expect(ids).toContain('no-restricted-imports');
  });

  it('bans process in pure packages', async () => {
    const ids = await ruleIds(
      `packages/protocol/src/${PROBE}.ts`,
      'export const probe = (): unknown => process;\n',
    );
    expect(ids).toContain('no-restricted-globals');
  });

  it('bans any, non-null assertions and export *', async () => {
    const ids = await ruleIds(
      `packages/core/src/${PROBE}.ts`,
      "export * from './result/index.js';\nexport const f = (x: any): unknown => x;\nexport const g = (m: Map<string, number>): number => m.get('a')!;\n",
    );
    expect(ids).toEqual(
      expect.arrayContaining([
        'no-restricted-syntax',
        '@typescript-eslint/no-explicit-any',
        '@typescript-eslint/no-non-null-assertion',
      ]),
    );
  });

  it('requires a justification on eslint-disable comments', async () => {
    const ids = await ruleIds(
      `packages/core/src/${PROBE}.ts`,
      '// eslint-disable-next-line @typescript-eslint/no-explicit-any\nexport const f = (x: any): unknown => x;\n',
    );
    expect(ids).toContain('@eslint-community/eslint-comments/require-description');
  });

  it('enforces jsx-a11y, React rules and t() strings in UI code', async () => {
    const ids = await ruleIds(
      `packages/ui-kit/src/${PROBE}.tsx`,
      [
        'export function Probe(): React.JSX.Element {',
        '  return (',
        '    <div onClick={() => undefined}>',
        '      <img src="a.png" />',
        '      <button type="button" aria-label="Close" />',
        '      Hello',
        '    </div>',
        '  );',
        '}',
        '',
      ].join('\n'),
    );
    expect(ids).toEqual(
      expect.arrayContaining([
        'jsx-a11y/alt-text',
        'jsx-a11y/click-events-have-key-events',
        'react/jsx-no-literals',
        'no-restricted-syntax',
      ]),
    );
  });

  it('accepts clean UI code', async () => {
    const ids = await ruleIds(
      `packages/ui-kit/src/${PROBE}.tsx`,
      [
        'declare function t(key: string): string;',
        'export function Probe(): React.JSX.Element {',
        "  return <button type=\"button\" aria-label={t('common.close')}>{t('common.close')}</button>;",
        '}',
        '',
      ].join('\n'),
    );
    expect(ids).toEqual([]);
  });
});
