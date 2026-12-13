import { beforeEach, describe, expect, it } from 'vitest';
import { requestNewItem } from './newItem.js';
import { useUi } from './store.js';

const draft = (): unknown => useUi.getState().creating?.draft;

beforeEach(() => {
  useUi.getState().set({ creating: null, folder: null });
});

describe('a new item', () => {
  it('goes into the selected directory unless it names one', () => {
    requestNewItem({ title: 'a' });
    expect(draft()).toEqual({ title: 'a' });
    useUi.getState().set({ folder: 'work' });
    requestNewItem({ title: 'a' });
    expect(draft()).toEqual({ title: 'a', directoryId: 'work' });
    requestNewItem({ directoryId: 'home' });
    expect(draft()).toEqual({ directoryId: 'home' });
  });
});
