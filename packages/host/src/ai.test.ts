import { describe, expect, it } from 'vitest';
import { mainHandlers, type MainHandlerDeps } from './mainHandlers.js';

const run = async (ai: MainHandlerDeps['ai'], method: string, params: unknown) => {
  const handler = mainHandlers({ ai } as MainHandlerDeps)[method];
  return handler?.(params, { conn: { extensionId: 'a.b' } } as never);
};

describe('extension AI calls', () => {
  it('returns text, or the structured answer when a schema is given', async () => {
    const prompts: string[] = [];
    const ai: MainHandlerDeps['ai'] = (id, prompt) => {
      prompts.push(`${id} ${prompt}`);
      return Promise.resolve({ text: 'hello', data: { n: 1 } });
    };
    expect(await run(ai, 'ai.complete', { prompt: 'Hi' })).toEqual({ ok: true, value: 'hello' });
    expect(await run(ai, 'ai.extract', { text: 'one', schema: {} })).toEqual({
      ok: true,
      value: { n: 1 },
    });
    expect(prompts[0]).toBe('a.b Hi');
    expect(prompts[1]).toContain('<text>\none\n</text>');
  });

  it('explains being signed out or refused', async () => {
    const out = await run(() => Promise.resolve(undefined), 'ai.complete', { prompt: 'Hi' });
    expect(out).toMatchObject({ ok: false, error: { message: 'Sign in to Kalends to use AI.' } });
    const full = await run(() => Promise.reject(new Error('Daily limit reached.')), 'ai.complete', {
      prompt: 'Hi',
    });
    expect(full).toMatchObject({ ok: false, error: { message: 'Daily limit reached.' } });
  });
});
