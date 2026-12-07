import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { ConfigError, loadConfig } from './env.js';

const Env = z.object({
  PORT: z.coerce.number().int().positive().default(8787),
  AI_PROVIDER: z.enum(['groq', 'gemini', 'claude']),
  GROQ_API_KEY: z.string().min(1),
});

describe('loadConfig', () => {
  it('parses and applies defaults', () => {
    expect(loadConfig(Env, { AI_PROVIDER: 'groq', GROQ_API_KEY: 'k' })).toEqual({
      PORT: 8787,
      AI_PROVIDER: 'groq',
      GROQ_API_KEY: 'k',
    });
  });

  it('lists every problem by name without echoing values', () => {
    let caught: unknown;
    try {
      loadConfig(Env, { PORT: '-1', AI_PROVIDER: 'openai', GROQ_API_KEY: undefined }, 'backend');
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(ConfigError);
    const error = caught as ConfigError;
    expect(error.problems.map((p) => p.split(':')[0])).toEqual([
      'PORT',
      'AI_PROVIDER',
      'GROQ_API_KEY',
    ]);
    expect(error.message).toContain('Invalid backend configuration');
    expect(error.message).not.toContain('openai');
  });

  it('reports root-level problems', () => {
    expect(() =>
      loadConfig(
        z.object({}).refine(() => false, 'bad'),
        {},
      ),
    ).toThrow('(root): bad');
  });
});
