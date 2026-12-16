import { ProviderError, type ChatEvent, type ChatRequest } from '@kalends/ai';
import { describe, expect, it } from 'vitest';
import { loadConfig } from './config.js';
import {
  Gateway,
  KeyRotator,
  configuredProviders,
  openAiCompatible,
  rotatingOpenAiCompatible,
  transcriber,
} from './providers.js';

const signal = new AbortController().signal;
const request: ChatRequest = {
  system: 's',
  messages: [
    { role: 'user', content: 'hi' },
    { role: 'assistant', content: '', toolCalls: [{ id: '1', name: 'f', arguments: '{}' }] },
    { role: 'tool', toolCallId: '1', content: 'ok' },
  ],
  tools: [{ name: 'f', description: 'd', parameters: { type: 'object' } }],
  maxOutputTokens: 10,
};

const provider = (respond: (body: string) => Response, id = 'p', vision = false) =>
  openAiCompatible({
    id,
    model: 'm',
    vision,
    baseUrl: 'http://model.invalid',
    apiKey: 'k',
    fetch: (_url, init) =>
      Promise.resolve(respond(typeof init?.body === 'string' ? init.body : '')),
  });

async function collect(events: AsyncIterable<ChatEvent>): Promise<ChatEvent[]> {
  const out: ChatEvent[] = [];
  for await (const e of events) out.push(e);
  return out;
}

/** A streamed answer cut into awkward pieces, as networks do. */
function stream(chunks: unknown[]): Response {
  const text = chunks.map((c) => `data: ${JSON.stringify(c)}\n\n`).join('') + 'data: [DONE]\n\n';
  const bytes = new TextEncoder().encode(text);
  return new Response(
    new ReadableStream({
      start(controller) {
        for (let i = 0; i < bytes.length; i += 7) controller.enqueue(bytes.slice(i, i + 7));
        controller.close();
      },
    }),
  );
}

const delta = (value: unknown, finish: string | null = null) => ({
  choices: [{ delta: value, finish_reason: finish }],
});

describe('OpenAI-compatible adapter', () => {
  it('keeps unnumbered tool calls apart (Gemini)', async () => {
    const call = (id: string, name: string) => ({
      tool_calls: [{ id, function: { name, arguments: '{}' } }],
    });
    const events = await collect(
      provider(() =>
        stream([delta(call('a', 'get_context')), delta(call('b', 'list_directories'), 'stop')]),
      ).chat(request, signal),
    );
    expect(events.flatMap((e) => (e.type === 'tool_call' ? [e.call] : []))).toEqual([
      { id: 'a', name: 'get_context', arguments: '{}' },
      { id: 'b', name: 'list_directories', arguments: '{}' },
    ]);
  });

  it('repairs broken arguments and says nothing about status codes', async () => {
    let sent = '';
    const broken: ChatRequest = {
      ...request,
      messages: [
        { role: 'assistant', content: '', toolCalls: [{ id: '1', name: 'f', arguments: '{}{}' }] },
      ],
    };
    const failed = collect(
      provider((body) => {
        sent = body;
        return new Response('no', { status: 400 });
      }).chat(broken, signal),
    );
    await expect(failed).rejects.toThrow(/^The AI could not answer that/);
    expect(sent).toContain('"arguments":"{}"');
  });

  it('joins streamed text and tool calls', async () => {
    let sent = '';
    const events = await collect(
      provider((body) => {
        sent = body;
        return stream([
          delta({ content: 'Hel' }),
          delta({ content: 'lo' }),
          delta({ tool_calls: [{ index: 0, id: 'c1', function: { name: 'add' } }] }),
          delta({ tool_calls: [{ index: 0, function: { arguments: '{"a":' } }] }),
          delta({ tool_calls: [{ index: 0, function: { arguments: '1}' } }] }, 'tool_calls'),
          { choices: [], usage: { prompt_tokens: 4, completion_tokens: 2 } },
          { choices: [], usage: { prompt_tokens: 4, completion_tokens: 2 } },
        ]);
      }).chat(request, signal),
    );
    expect(events).toEqual([
      { type: 'text', text: 'Hel' },
      { type: 'text', text: 'lo' },
      { type: 'usage', inputTokens: 4, outputTokens: 2 },
      { type: 'tool_call', call: { id: 'c1', name: 'add', arguments: '{"a":1}' } },
      { type: 'done', reason: 'tool_calls' },
    ]);
    expect(JSON.parse(sent)).toMatchObject({ stream: true, model: 'm' });
    expect(sent).toContain('"tool_call_id":"1"');
  });

  it.each([
    [429, 'rate_limit'],
    [503, 'overloaded'],
    [413, 'too_long'],
    [401, 'failed'],
  ])('names a %i answer', async (status, kind) => {
    const failing = provider(() => new Response('no', { status }));
    await expect(collect(failing.chat(request, signal))).rejects.toMatchObject({ kind });
  });
});

describe('gateway', () => {
  const answer = () => stream([delta({ content: 'ok' }, 'stop')]);
  const limited = () => new Response('', { status: 429, headers: { 'retry-after': '60' } });

  it('rests a limited provider until it says it is ready', async () => {
    let now = 0;
    let first = 0;
    const gateway = new Gateway(
      [
        provider(() => {
          first += 1;
          return limited();
        }, 'a'),
        provider(answer, 'b'),
      ],
      () => now,
    );
    await collect(gateway.chat(request, signal));
    await collect(gateway.chat(request, signal));
    expect(first).toBe(1);
    now = 61_000;
    await collect(gateway.chat(request, signal));
    expect(first).toBe(2);
  });

  it('says so when every provider is limited', async () => {
    const gateway = new Gateway([provider(limited)], () => 0);
    await expect(collect(gateway.chat(request, signal))).rejects.toBeInstanceOf(ProviderError);
    await expect(collect(gateway.chat(request, signal))).rejects.toMatchObject({
      kind: 'rate_limit',
    });
  });

  it('waits a few seconds when the provider asks for no more than that', async () => {
    let now = 0;
    let calls = 0;
    const waits: number[] = [];
    const soon = () => new Response('', { status: 429, headers: { 'retry-after': '5' } });
    const sleep = (ms: number): Promise<void> => {
      waits.push(ms);
      now += ms;
      return Promise.resolve();
    };
    const recovering = provider(() => (++calls === 1 ? soon() : answer()));
    await collect(new Gateway([recovering], () => now, sleep).chat(request, signal));
    expect(waits).toEqual([5000]);

    // Not for ever: two waits, then the error is passed on.
    waits.length = 0;
    await expect(
      collect(new Gateway([provider(soon)], () => now, sleep).chat(request, signal)),
    ).rejects.toMatchObject({ kind: 'rate_limit' });
    expect(waits).toEqual([5000, 5000]);
  });

  it('sends images only to a provider that reads them', async () => {
    const image = { ...request, image: 'data:image/png;base64,AA' };
    const none = new Gateway([provider(answer)], () => 0);
    await expect(collect(none.chat(image, signal))).rejects.toThrow('images');
    let sent = '';
    const seeing = provider(
      (body) => {
        sent = body;
        return answer();
      },
      'v',
      true,
    );
    const only = { ...image, messages: [{ role: 'user' as const, content: 'read' }] };
    await collect(new Gateway([provider(limited), seeing], () => 0).chat(only, signal));
    expect(sent).toContain('image_url');
  });

  it('uses the placeholder only when no key is set', () => {
    const base = { KALENDS_DATA_DIR: process.env.TEMP ?? '.', KALENDS_SECRET: 's' };
    expect(configuredProviders(loadConfig(base)).map((p) => p.id)).toEqual(['fake']);
    const both = loadConfig({ ...base, GROQ_API_KEY: 'a', GEMINI_API_KEY: 'b' });
    expect(configuredProviders(both).map((p) => p.id)).toEqual(['groq', 'gemini', 'gemini-lite']);
    const one = loadConfig({
      ...base,
      GEMINI_API_KEY: 'b',
      GEMINI_FALLBACK_MODEL: 'gemini-3.8-flash',
    });
    expect(configuredProviders(one).map((p) => p.id)).toEqual(['gemini']);
  });
});

describe('speech to text', () => {
  const config = (extra: Record<string, string>) => loadConfig(extra);

  it('is offered only with a key for it', () => {
    expect(transcriber(config({}))).toBeUndefined();
  });

  it('sends the audio and returns the words', async () => {
    let asked = '';
    const hear = transcriber(config({ GROQ_API_KEY: 'k' }), (url) => {
      asked = url as string;
      return Promise.resolve(Response.json({ text: ' add an exam ' }));
    });
    await expect(hear?.(new Uint8Array([1]), 'audio/webm', signal)).resolves.toBe('add an exam');
    expect(asked).toContain('audio/transcriptions');
    const down = transcriber(config({ GROQ_API_KEY: 'k' }), () =>
      Promise.resolve(new Response('', { status: 500 })),
    );
    await expect(down?.(new Uint8Array([1]), 'audio/webm', signal)).rejects.toBeInstanceOf(
      ProviderError,
    );
  });

  it('rotates through keys and moves to the next on error', async () => {
    const used: string[] = [];
    const hear = transcriber(config({ GROQ_API_KEYS: 'k1, k2, k3' }), (_url, init) => {
      const auth = new Headers(init?.headers).get('authorization') ?? '';
      const key = auth.replace(/^Bearer /, '');
      used.push(key);
      if (key === 'k1') return Promise.resolve(new Response('', { status: 429 }));
      if (key === 'k2') return Promise.resolve(new Response('', { status: 402 }));
      return Promise.resolve(Response.json({ text: `ok-${key}` }));
    });
    await expect(hear?.(new Uint8Array([1]), 'audio/webm', signal)).resolves.toBe('ok-k3');
    expect(used).toEqual(['k1', 'k2', 'k3']);
  });
});

describe('Groq key rotation', () => {
  const bearerKey = (init?: RequestInit): string =>
    (new Headers(init?.headers).get('authorization') ?? '').replace(/^Bearer /, '');

  const okStream = (text: string) => stream([delta({ content: text }, 'stop')]);

  const jsonBody = (text: string) =>
    new Response(
      JSON.stringify({
        choices: [{ message: { content: text }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 1, completion_tokens: 1 },
      }),
    );

  it('rotates round-robin across keys on consecutive requests', async () => {
    const used: string[] = [];
    const base = { KALENDS_DATA_DIR: process.env.TEMP ?? '.', KALENDS_SECRET: 's' };
    const cfg = loadConfig({ ...base, GROQ_API_KEYS: 'k1,k2,k3' });
    const [groq] = configuredProviders(cfg, {
      fetch: (_url, init) => {
        const key = bearerKey(init);
        used.push(key);
        return Promise.resolve(okStream(key));
      },
    });
    expect(groq?.id).toBe('groq');
    const gateway = new Gateway(groq === undefined ? [] : [groq], () => 0);

    const replies: string[] = [];
    for (let i = 0; i < 4; i++) {
      const ev = await collect(gateway.chat(request, signal));
      const text = ev.find((e) => e.type === 'text');
      if (text?.type === 'text') replies.push(text.text);
    }
    expect(used).toEqual(['k1', 'k2', 'k3', 'k1']);
    expect(replies).toEqual(['k1', 'k2', 'k3', 'k1']);
  });

  it('moves immediately to the next key on rate limits, credit limits, auth and network errors', async () => {
    let now = 0;
    const used: string[] = [];
    const provider = rotatingOpenAiCompatible({
      id: 'groq',
      model: 'm',
      vision: false,
      baseUrl: 'http://model.invalid',
      apiKeys: ['k1', 'k2', 'k3', 'k4', 'k5', 'k6'],
      now: () => now,
      fetch: (_url, init) => {
        const key = bearerKey(init);
        used.push(key);
        if (key === 'k1')
          return Promise.resolve(
            new Response('', { status: 429, headers: { 'retry-after': '60' } }),
          );
        if (key === 'k2') return Promise.resolve(new Response('', { status: 402 }));
        if (key === 'k3') return Promise.resolve(new Response('', { status: 401 }));
        if (key === 'k4') return Promise.resolve(new Response('', { status: 503 }));
        if (key === 'k5') return Promise.reject(new TypeError('network down'));
        return Promise.resolve(okStream('from-k6'));
      },
    });

    const first = await collect(provider.chat(request, signal));
    expect(first).toContainEqual({ type: 'text', text: 'from-k6' });
    expect(used).toEqual(['k1', 'k2', 'k3', 'k4', 'k5', 'k6']);

    // Failing keys stay in cooldown on subsequent requests until their rest period ends.
    used.length = 0;
    const second = await collect(provider.chat(request, signal));
    expect(second).toContainEqual({ type: 'text', text: 'from-k6' });
    expect(used).toEqual(['k6']);

    // After 61s, k1 (429), k4 (503) and k5 (network) wake up while k2 (402) and k3 (401) stay rested.
    now = 61_000;
    used.length = 0;
    await collect(provider.chat(request, signal));
    // k1 was rested 60s and is now healthy again, skipping k2 & k3 if cursor landed before them.
    expect(used.every((k) => k !== 'k2' && k !== 'k3')).toBe(true);
  });

  it('rotates on 400/413 and inline SSE error chunks without resting keys for future requests', async () => {
    const used: string[] = [];
    let attempt = 0;
    const provider = rotatingOpenAiCompatible({
      id: 'groq',
      model: 'm',
      vision: false,
      baseUrl: 'http://model.invalid',
      apiKeys: ['k1', 'k2', 'k3'],
      now: () => 0,
      fetch: (_url, init) => {
        const key = bearerKey(init);
        used.push(key);
        attempt += 1;
        if (attempt === 1) return Promise.resolve(new Response('', { status: 413 }));
        if (attempt === 2) {
          return Promise.resolve(stream([{ error: { code: 'rate_limit_exceeded' } }]));
        }
        return Promise.resolve(okStream(`ok-${key}`));
      },
    });

    const first = await collect(provider.chat(request, signal));
    expect(first).toContainEqual({ type: 'text', text: 'ok-k3' });
    expect(used).toEqual(['k1', 'k2', 'k3']);

    // k1 returned 413 (not rested), so it is available again on the next request.
    used.length = 0;
    const second = await collect(provider.chat(request, signal));
    expect(second).toContainEqual({ type: 'text', text: 'ok-k1' });
    expect(used).toEqual(['k1']);
  });

  it('never rotates mid-stream after output started or after abort', async () => {
    let calls = 0;
    const provider = rotatingOpenAiCompatible({
      id: 'groq',
      model: 'm',
      vision: false,
      baseUrl: 'http://model.invalid',
      apiKeys: ['k1', 'k2'],
      fetch: () => {
        calls += 1;
        let step = 0;
        return Promise.resolve(
          new Response(
            new ReadableStream({
              pull(controller) {
                step += 1;
                if (step === 1) {
                  controller.enqueue(
                    new TextEncoder().encode(
                      `data: ${JSON.stringify(delta({ content: 'half' }))}\n\n`,
                    ),
                  );
                } else {
                  controller.error(new Error('dropped'));
                }
              },
            }),
          ),
        );
      },
    });
    await expect(collect(provider.chat(request, signal))).rejects.toThrow('dropped');
    expect(calls).toBe(1);

    const aborted = new AbortController();
    aborted.abort();
    let abortCalls = 0;
    const abortProvider = rotatingOpenAiCompatible({
      id: 'groq',
      model: 'm',
      vision: false,
      baseUrl: 'http://model.invalid',
      apiKeys: ['k1', 'k2'],
      fetch: () => {
        abortCalls += 1;
        return Promise.resolve(okStream('never'));
      },
    });
    await expect(collect(abortProvider.chat(request, aborted.signal))).rejects.toThrow();
    expect(abortCalls).toBe(0);
  });

  it('falls back to Gemini when all Groq keys fail, or waits for the earliest waking key', async () => {
    let now = 0;
    const used: string[] = [];
    const base = { KALENDS_DATA_DIR: process.env.TEMP ?? '.', KALENDS_SECRET: 's' };
    const withGemini = loadConfig({
      ...base,
      GROQ_API_KEYS: 'k1,k2',
      GEMINI_API_KEY: 'gem',
      GEMINI_FALLBACK_MODEL: 'gemini-3.8-flash',
    });
    const providers = configuredProviders(withGemini, {
      now: () => now,
      fetch: (url, init) => {
        const key = bearerKey(init);
        const target = typeof url === 'string' ? url : url instanceof URL ? url.href : url.url;
        used.push(`${target.includes('groq') ? 'groq' : 'gemini'}:${key}`);
        if (key === 'k1' || key === 'k2') return Promise.resolve(new Response('', { status: 402 }));
        return Promise.resolve(jsonBody('from-gemini'));
      },
    });
    const gateway = new Gateway(providers, () => now);
    const events = await collect(gateway.chat({ ...request, schema: { type: 'object' } }, signal));
    expect(events).toContainEqual({ type: 'text', text: 'from-gemini' });
    expect(used).toEqual(['groq:k1', 'groq:k2', 'gemini:gem']);

    // Without Gemini: sleeps for the earliest key (k1 at 4s, vs k2 at 60s) and succeeds.
    now = 0;
    const waits: number[] = [];
    const groqOnly = loadConfig({ ...base, GROQ_API_KEYS: 'k1,k2' });
    let k1Hits = 0;
    const [rotatingGroq] = configuredProviders(groqOnly, {
      now: () => now,
      fetch: (_url, init) => {
        const key = bearerKey(init);
        if (key === 'k1') {
          k1Hits += 1;
          if (k1Hits === 1) {
            return Promise.resolve(
              new Response('', { status: 429, headers: { 'retry-after': '4' } }),
            );
          }
          return Promise.resolve(okStream('k1-recovered'));
        }
        return Promise.resolve(new Response('', { status: 429, headers: { 'retry-after': '60' } }));
      },
    });
    const sleep = (ms: number): Promise<void> => {
      waits.push(ms);
      now += ms;
      return Promise.resolve();
    };
    const waited = await collect(
      new Gateway(rotatingGroq === undefined ? [] : [rotatingGroq], () => now, sleep).chat(
        request,
        signal,
      ),
    );
    expect(waits).toEqual([4000]);
    expect(waited).toContainEqual({ type: 'text', text: 'k1-recovered' });
  });

  it('shares cooldown state between chat and transcriber when given one KeyRotator', async () => {
    const cfg = loadConfig({
      KALENDS_DATA_DIR: process.env.TEMP ?? '.',
      KALENDS_SECRET: 's',
      GROQ_API_KEYS: 'k1,k2',
    });
    const rotator = new KeyRotator(cfg.groqApiKeys, () => 0);
    const chatKeys: string[] = [];
    const hear = transcriber(
      cfg,
      (_url, init) => {
        const key = bearerKey(init);
        if (key === 'k1') return Promise.resolve(new Response('', { status: 402 }));
        return Promise.resolve(Response.json({ text: 'heard' }));
      },
      { rotator },
    );
    await expect(hear?.(new Uint8Array([1]), 'audio/webm', signal)).resolves.toBe('heard');

    const [groq] = configuredProviders(cfg, {
      groqRotator: rotator,
      fetch: (_url, init) => {
        const key = bearerKey(init);
        chatKeys.push(key);
        return Promise.resolve(okStream('ok'));
      },
    });
    await collect(new Gateway(groq === undefined ? [] : [groq], () => 0).chat(request, signal));
    expect(chatKeys).toEqual(['k2']);
  });
});
