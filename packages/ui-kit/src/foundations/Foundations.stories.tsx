import type { Meta, StoryObj } from '@storybook/react-vite';
import { COLOR_ROLES, ITEM_COLOR_IDS } from '../tokens/tokens.generated.js';
import styles from './foundations.module.css';

const meta: Meta = { title: 'Foundations/Tokens' };
export default meta;

/** Every semantic colour role of the current theme. */
export const SemanticColors: StoryObj = {
  render: () => (
    <ul className={styles.grid} aria-label="Semantic colour roles">
      {COLOR_ROLES.map((role) => (
        <li key={role} className={styles.swatch}>
          <span className={styles.chip} style={{ background: `var(--${role})` }} aria-hidden />
          <span className={styles.name}>--{role}</span>
        </li>
      ))}
    </ul>
  ),
};

/** The 16 item colours as event blocks (fill, border, text) and chip dots. */
export const ItemColors: StoryObj = {
  render: () => (
    <ul className={styles.grid} aria-label="Item colours">
      {ITEM_COLOR_IDS.map((id) => (
        <li key={id} className={styles.stack}>
          <div
            className={styles.block}
            style={{
              background: `var(--item-${id}-fill)`,
              borderColor: `var(--item-${id}-border)`,
              color: `var(--item-${id}-text)`,
            }}
          >
            {id} · 09:00–10:00
          </div>
          <span>
            <span
              className={styles.dot}
              style={{ background: `var(--item-${id}-dot)` }}
              aria-hidden
            />
            {id}
          </span>
        </li>
      ))}
    </ul>
  ),
};

const TYPE_ROLES = ['ui', 'ui-strong', 'label', 'caption', 'title', 'heading', 'mono'] as const;

/** Typography roles; times use tabular numerals. */
export const Typography: StoryObj = {
  render: () => (
    <div className={styles.stack}>
      {TYPE_ROLES.map((role) => (
        <p key={role} style={{ font: `var(--font-${role})` }}>
          {role}: Technical interview <time className="synqroy-tabular">16:00–17:00</time>
        </p>
      ))}
    </div>
  ),
};

/** Rows and controls at the current density (switch density in the toolbar). */
export const Density: StoryObj = {
  render: () => (
    <div className={styles.stack}>
      <div>
        {['Career', 'Internships', 'Semester 5'].map((name) => (
          <div key={name} className={styles.row}>
            {name}
          </div>
        ))}
      </div>
      <button type="button" className={styles.control}>
        Create item
      </button>
    </div>
  ),
};
