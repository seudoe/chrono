import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import { Icon, ICON_NAMES, type IconSize } from './Icon.js';

const meta: Meta = { title: 'Foundations/Icons' };
export default meta;

const SIZES: readonly IconSize[] = ['xs', 'sm', 'md', 'lg', 'xl'];

/** Every icon and domain glyph, labelled with its name, at each size of the scale. */
export const Gallery: StoryObj = {
  render: () => (
    <div style={{ display: 'grid', gap: 'var(--space-6)' }}>
      <ul
        aria-label="Icons"
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fill, minmax(11rem, 1fr))',
          gap: 'var(--space-3)',
          padding: 0,
          listStyle: 'none',
        }}
      >
        {ICON_NAMES.map((name) => (
          <li key={name} style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)' }}>
            <Icon name={name} size="lg" label={name} />
            <code>{name}</code>
          </li>
        ))}
      </ul>
      <p style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-4)' }}>
        {SIZES.map((size) => (
          <Icon key={size} name="calendar" size={size} label={`calendar ${size}`} />
        ))}
      </p>
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getAllByRole('img')).toHaveLength(ICON_NAMES.length + SIZES.length);
    const xs = canvas.getByRole('img', { name: 'calendar xs' }).getBoundingClientRect().width;
    const xl = canvas.getByRole('img', { name: 'calendar xl' }).getBoundingClientRect().width;
    await expect(xs).toBe(12);
    await expect(xl).toBe(24);
  },
};
