import type { StorybookConfig } from '@storybook/react-vite';
import { defaultClientConditions } from 'vite';

/** Storybook for the kit (prompt 03 §11.1): Vite builder, a11y checks, stories run by Vitest. */
const config: StorybookConfig = {
  framework: '@storybook/react-vite',
  stories: ['../src/**/*.stories.tsx'],
  addons: ['@storybook/addon-a11y', '@storybook/addon-vitest'],
  core: { disableTelemetry: true },
  viteFinal: (vite) => ({
    ...vite,
    // Workspace packages resolve to their TypeScript sources, as in tests.
    resolve: { ...vite.resolve, conditions: ['@kalends/source', ...defaultClientConditions] },
  }),
};

export default config;
