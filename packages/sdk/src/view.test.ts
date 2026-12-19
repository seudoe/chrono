import { describe, expect, it } from 'vitest';
import { acquireViewApi } from './view.js';
import { defineManifest } from './manifest.js';

describe('view api', () => {
  it('delivers state, theme, early messages and replies; acquires only once', async () => {
    const sent: Record<string, unknown>[] = [];
    let deliver: (m: unknown) => void = () => undefined;
    const view = acquireViewApi({
      postMessage: (m) => {
        const msg = m as { id?: number };
        sent.push(m as Record<string, unknown>);
        if (msg.id !== undefined) {
          queueMicrotask(() => {
            deliver({ v: 1, id: msg.id, result: { items: [], nextCursor: null } });
          });
        }
      },
      onMessage: (listener) => {
        deliver = listener;
      },
    });
    expect(() => acquireViewApi()).toThrow(/once/);

    const event = (name: string, payload: unknown) => {
      deliver({ v: 1, event: name, payload });
    };
    event('view.message', { viewId: 'v', message: 'early' });
    const posted = view.postMessage('hello');
    event('view.init', {
      viewId: 'v',
      state: { tab: 2 },
      tokens: { '--synqroy-text': '#000' },
      environment: { locale: 'en', zone: 'UTC', platform: 'x', reducedMotion: false },
    });
    await view.ready;
    await posted;
    expect(sent[0]).toMatchObject({
      method: 'views.postMessage',
      params: { viewId: 'v', message: 'hello' },
    });
    expect(view.getState()).toEqual({ tab: 2 });
    expect(view.environment?.zone).toBe('UTC');

    const got: unknown[] = [];
    view.onMessage((m) => got.push(m));
    event('view.message', { viewId: 'v', message: 'later' });
    expect(got).toEqual(['early', 'later']);

    const themes: unknown[] = [];
    view.theme.onDidChange((t) => themes.push(t));
    event('theme.changed', { tokens: { '--synqroy-text': '#fff' } });
    expect(view.theme.tokens['--synqroy-text']).toBe('#fff');
    expect(themes).toHaveLength(1);

    view.setState({ tab: 3 });
    expect(sent.at(-1)).toEqual({ type: 'synqroy-view-state', state: { tab: 3 } });
    expect(() => {
      view.setState('x'.repeat(70_000));
    }).toThrow(/64 KB/);
    expect((await view.api.items.query()).items).toEqual([]);
  });

  it('keeps defineManifest a pure pass-through', () => {
    const m = {
      manifestVersion: 1,
      id: 'a.b',
      displayName: 'B',
      version: '1.0.0',
      description: 'd',
    } as const;
    expect(defineManifest(m)).toBe(m);
  });
});
