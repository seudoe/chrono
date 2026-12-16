import { describe, expect, it } from 'vitest';
import { togglePanel } from './layoutActions.js';
import { NO_LAYOUT, useUi } from './store.js';

describe('togglePanel', () => {
  it('opens and closes a panel that has no tabs', () => {
    useUi.getState().set({ layout: NO_LAYOUT, panel: { size: 360, collapsed: true } });
    togglePanel();
    expect(useUi.getState().panel.collapsed).toBe(false);
    togglePanel();
    expect(useUi.getState().panel.collapsed).toBe(true);
  });
});
