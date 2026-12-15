import { ProviderError, type ChatEvent, type ChatRequest } from '@kalends/ai';
import { describe, expect, it } from 'vitest';
import { loadConfig } from './config.js';
import { Gateway, configuredProviders, openAiCompatible, transcriber } from './providers.js';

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
});
