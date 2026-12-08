import type { Decorator, Preview } from '@storybook/react-vite';
import { ChronoProvider, type ThemePreference } from '../src/theme/ChronoProvider.js';
import type { Density } from '../src/tokens/tokens.generated.js';
import '../src/styles/index.css';

const withChrono: Decorator = (Story, context) => {
  const theme = (context.globals.theme ?? 'light') as ThemePreference;
  const density = (context.globals.density ?? 'compact') as Density;
  return (
    <ChronoProvider theme={theme} density={density} locale="en-GB">
      <Story />
    </ChronoProvider>
  );
};

const preview: Preview = {
  decorators: [withChrono],
  globalTypes: {
    theme: {
      description: 'Colour theme',
      toolbar: {
        title: 'Theme',
        icon: 'mirror',
        items: ['light', 'dark', 'system'],
        dynamicTitle: true,
      },
    },
    density: {
      description: 'Density',
      toolbar: {
        title: 'Density',
        icon: 'component',
        items: ['compact', 'comfortable'],
        dynamicTitle: true,
      },
    },
  },
  initialGlobals: { theme: 'light', density: 'compact' },
  parameters: {
    layout: 'padded',
    // §11.2: axe runs on every story; any violation fails the test run.
    a11y: { test: 'error', context: 'body' },
    backgrounds: { disable: true },
  },
};

export default preview;
