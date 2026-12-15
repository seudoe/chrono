import { render } from '@testing-library/react';
import { AVAILABILITIES, PRIORITIES, SEMANTIC_TYPES } from '@kalends/core';
import { describe, expect, it } from 'vitest';
import {
  availabilityGlyph,
  Icon,
  ICON_NAMES,
  priorityGlyph,
  shapeGlyph,
  typeGlyph,
} from './Icon.js';

describe('Icon', () => {
  it('is decorative without a label and an image with one', () => {
    const { container, rerender } = render(<Icon name="calendar" />);
    const svg = container.querySelector('svg');
    expect(svg?.getAttribute('aria-hidden')).toBe('true');
    expect(svg?.getAttribute('role')).toBeNull();
    rerender(<Icon name="calendar" label="Calendar" />);
    expect(container.querySelector('svg')?.getAttribute('role')).toBe('img');
    expect(container.querySelector('svg')?.getAttribute('aria-label')).toBe('Calendar');
  });

  it('has a glyph for every semantic type, availability, priority and shape', () => {
    for (const t of SEMANTIC_TYPES) expect(ICON_NAMES).toContain(typeGlyph(t));
    for (const a of AVAILABILITIES) expect(ICON_NAMES).toContain(availabilityGlyph(a));
    for (const p of PRIORITIES) {
      const g = priorityGlyph(p);
      if (p === 0) expect(g).toBeUndefined();
      else expect(ICON_NAMES).toContain(g);
    }
    expect(shapeGlyph('moment')).toBe('shape-moment');
    expect(shapeGlyph('interval')).toBe('shape-interval');
    expect(shapeGlyph('calendar_period')).toBe('shape-period');
  });
});
