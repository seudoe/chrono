import { describe, expect, it } from 'vitest';
import type { EditorValue } from './ItemEditor.js';
import { markApplied, requestKey, startingValue } from './newDraft.js';

const value = (extra: object): EditorValue =>
  ({
    title: '',
    description: '',
    location: '',
    url: '',
    tags: [],
    directoryId: null,
    temporal: 'clicked',
    ...extra,
  }) as unknown as EditorValue;

const fresh = value({ directoryId: 'work' });

describe('the form for a new item', () => {
  it('takes the date and directory just asked for', () => {
    const request = { draft: { temporal: {}, directoryId: 'work' } };
    expect(startingValue(request, fresh, undefined)).toBe(fresh);
    expect(startingValue(request, fresh, value({ temporal: 'old' }))).toBe(fresh);
    expect(startingValue(request, fresh, value({ title: 'Kept', temporal: 'old' }))).toEqual(
      value({ title: 'Kept', directoryId: 'work' }),
    );
  });

  it('keeps unsent choices the request says nothing about', () => {
    const unsent = value({ title: 'Kept', temporal: 'old', directoryId: 'home' });
    expect(startingValue({ draft: {} }, fresh, unsent)).toEqual(unsent);
  });

  it('keeps later changes when the same request is shown again', () => {
    const request = { draft: { temporal: {} } };
    const key = requestKey(request);
    markApplied(request);
    const unsent = value({ temporal: 'moved' });
    expect(startingValue(request, fresh, unsent)).toBe(unsent);
    expect(requestKey(request)).toBe(key);
    expect(requestKey({})).not.toBe(key);
  });
});
