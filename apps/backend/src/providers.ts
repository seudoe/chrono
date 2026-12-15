/**
 * Model providers. Groq and Gemini both speak the OpenAI chat-completions format. When one is
 * rate-limited or overloaded the next configured provider answers; keys are never rotated.
 */
import {
  ProviderError,
  type AiProvider,
  type ChatEvent,
  type ChatRequest,
  type ToolCall,
} from '@kalends/ai';
import type { Config } from './config.js';
import { log } from './log.js';

interface WireChoice {
  delta?: WireMessage;
  message?: WireMessage;
  finish_reason?: string | null;
}
interface WireMessage {
  content?: string | null;
  tool_calls?: {
    index?: number;
    id?: string;
    function?: { name?: string; arguments?: string };
  }[];
}
interface WireChunk {
  choices?: WireChoice[];
  usage?: { prompt_tokens?: number; completion_tokens?: number } | null;
}

/**
 * Gemini refuses a history whose tool calls carry no "thought signature", which is every call made
 * by another provider (and ours do not keep them). This is Google's value for skipping the check.
 */
const NO_SIGNATURE = { google: { thought_signature: 'skip_thought_signature_validator' } };

function body(model: string, r: ChatRequest, stream: boolean, gemini: boolean): unknown {
  const messages = r.messages.map((m, i) => {
    if (m.role === 'tool') {
      return { role: 'tool', tool_call_id: m.toolCallId, content: m.content };
    }
    if (m.role === 'assistant') {
      return {
        role: 'assistant',
        content: m.content,
        ...(m.toolCalls === undefined
          ? {}
          : {
              tool_calls: m.toolCalls.map((c) => ({
                id: c.id,
                type: 'function',
                function: { name: c.name, arguments: validJson(c.arguments) },
                ...(gemini ? { extra_content: NO_SIGNATURE } : {}),
              })),
            }),
      };
    }
    const withImage = r.image !== undefined && i === r.messages.length - 1;
    return {
      role: 'user',
      content: withImage
        ? [
            { type: 'text', text: m.content },
            { type: 'image_url', image_url: { url: r.image } },
          ]
        : m.content,
    };
  });
  return {
    model,
    stream,
    ...(stream ? { stream_options: { include_usage: true } } : {}),
    max_completion_tokens: r.maxOutputTokens,
    messages: [{ role: 'system', content: r.system }, ...messages],
    ...(r.tools === undefined || r.tools.length === 0
      ? {}
      : { tools: r.tools.map((t) => ({ type: 'function', function: t })) }),
    ...(r.schema === undefined
      ? {}
      : {
          response_format: {
            type: 'json_schema',
            json_schema: { name: 'answer', schema: r.schema },
          },
        }),
  };
}

/** A broken call from an earlier turn must not make every later request fail. */
function validJson(text: string): string {
  try {
    JSON.parse(text);
    return text;
  } catch {
    return '{}';
  }
}

const REASONS: Record<string, 'stop' | 'tool_calls' | 'length' | 'filtered'> = {
  stop: 'stop',
  tool_calls: 'tool_calls',
  length: 'length',
  content_filter: 'filtered',
};

/** Turns response chunks into events, joining tool calls that arrive in pieces. */
async function* events(chunks: AsyncIterable<WireChunk>): AsyncIterable<ChatEvent> {
  const calls: ToolCall[] = [];
  /** Where each numbered piece goes; Gemini numbers none and tells calls apart by id only. */
  const numbered = new Map<number, number>();
  // Groq repeats the totals in more than one chunk, so report only the last.
  let usage: ChatEvent | undefined;
  let reason: ChatEvent & { type: 'done' } = { type: 'done', reason: 'stop' };
  for await (const chunk of chunks) {
    const choice = chunk.choices?.[0];
    const message = choice?.delta ?? choice?.message;
    if (typeof message?.content === 'string' && message.content !== '') {
      yield { type: 'text', text: message.content };
    }
    for (const part of message?.tool_calls ?? []) {
      let at = part.index === undefined ? calls.length - 1 : (numbered.get(part.index) ?? -1);
      const known = calls[at]?.id ?? '';
      if (at < 0 || (part.id !== undefined && known !== '' && part.id !== known)) {
        at = calls.length;
        calls.push({ id: '', name: '', arguments: '' });
      }
      if (part.index !== undefined) numbered.set(part.index, at);
      const call = calls[at] ?? { id: '', name: '', arguments: '' };
      calls[at] = {
        id: part.id ?? call.id,
        name: part.function?.name ?? call.name,
        arguments: call.arguments + (part.function?.arguments ?? ''),
      };
    }
    if (typeof choice?.finish_reason === 'string') {
      reason = { type: 'done', reason: REASONS[choice.finish_reason] ?? 'stop' };
    }
    if (chunk.usage !== undefined && chunk.usage !== null) {
      usage = {
        type: 'usage',
        inputTokens: chunk.usage.prompt_tokens ?? 0,
        outputTokens: chunk.usage.completion_tokens ?? 0,
      };
    }
  }
  if (usage !== undefined) yield usage;
  for (const call of calls) yield { type: 'tool_call', call };
  yield reason;
}

async function* sseChunks(stream: ReadableStream<Uint8Array>): AsyncIterable<WireChunk> {
  const decoder = new TextDecoder();
  let buffer = '';
  for await (const bytes of stream) {
    buffer += decoder.decode(bytes, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      const data = line.startsWith('data:') ? line.slice(5).trim() : '';
      if (data === '' || data === '[DONE]') continue;
      yield JSON.parse(data) as WireChunk;
    }
  }
}

function failure(status: number, retryAfter: string | null): ProviderError {
  const ms = retryAfter === null ? undefined : Number(retryAfter) * 1000;
  const wait = ms === undefined || Number.isNaN(ms) ? undefined : ms;
  if (status === 429) return new ProviderError('rate_limit', 'The provider is rate limited.', wait);
  if (status >= 500) return new ProviderError('overloaded', 'The provider is overloaded.', wait);
  if (status === 413) return new ProviderError('too_long', 'The request is too long.');
  return new ProviderError('failed', 'The AI could not answer that. Try again in a moment.');
}

export function openAiCompatible(options: {
  id: string;
  model: string;
  vision: boolean;
  baseUrl: string;
  apiKey: string;
  fetch?: typeof fetch;
  gemini?: boolean;
}): AiProvider {
  const send = options.fetch ?? fetch;
  return {
    id: options.id,
    model: options.model,
    vision: options.vision,
    async *chat(request, signal) {
      // Structured output cannot be streamed on Groq, so ask for it in one piece.
      const stream = request.schema === undefined;
      const response = await send(`${options.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${options.apiKey}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify(body(options.model, request, stream, options.gemini === true)),
        signal,
      });
      if (!response.ok) {
        // For whoever runs the server; the person asking is told nothing about codes.
        log(`AI provider ${options.id} answered ${String(response.status)}.`);
        throw failure(response.status, response.headers.get('retry-after'));
      }
      if (stream && response.body !== null) {
        yield* events(sseChunks(response.body));
      } else {
        const whole = (await response.json()) as WireChunk;
        yield* events(
          (async function* () {
            yield await Promise.resolve(whole);
          })(),
        );
      }
    },
  };
}

/** Used when no key is set, so the app can be tried without one. It never leaves this machine. */
export const fakeProvider: AiProvider = {
  id: 'fake',
  model: 'fake',
  vision: true,
  async *chat(request) {
    const last = request.messages.at(-1);
    const text =
      request.schema === undefined
        ? `No AI key is set, so this is a placeholder reply to: ${(last?.content ?? '').slice(0, 200)}`
        : '{}';
    yield await Promise.resolve({ type: 'text' as const, text });
    yield { type: 'usage', inputTokens: 0, outputTokens: 0 };
    yield { type: 'done', reason: 'stop' };
  },
};

export function configuredProviders(config: Config): AiProvider[] {
  const list: AiProvider[] = [];
  if (config.GROQ_API_KEY !== undefined) {
    list.push(
      openAiCompatible({
        id: 'groq',
        model: config.GROQ_MODEL,
        vision: false,
        baseUrl: 'https://api.groq.com/openai/v1',
        apiKey: config.GROQ_API_KEY,
      }),
    );
  }
  const key = config.GEMINI_API_KEY;
  if (key !== undefined) {
    const gemini = (id: string, model: string): AiProvider =>
      openAiCompatible({
        id,
        model,
        vision: true,
        baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
        apiKey: key,
        gemini: true,
      });
    list.push(gemini('gemini', config.GEMINI_MODEL));
    if (config.GEMINI_FALLBACK_MODEL !== config.GEMINI_MODEL) {
      list.push(gemini('gemini-lite', config.GEMINI_FALLBACK_MODEL));
    }
  }
  return list.length > 0 ? list : [fakeProvider];
}

export type Transcriber = (
  audio: Uint8Array<ArrayBuffer>,
  mime: string,
  signal: AbortSignal,
) => Promise<string>;

/** Speech to text, when a provider that offers it is set up. The audio is not kept. */
export function transcriber(config: Config, send: typeof fetch = fetch): Transcriber | undefined {
  const key = config.GROQ_API_KEY;
  if (key === undefined) return undefined;
  return async (audio, mime, signal) => {
    const form = new FormData();
    form.set('model', 'whisper-large-v3-turbo');
    form.set('response_format', 'json');
    form.set('file', new Blob([audio], { type: mime }), `speech.${mime.split('/')[1] ?? 'webm'}`);
    const response = await send('https://api.groq.com/openai/v1/audio/transcriptions', {
      method: 'POST',
      headers: { authorization: `Bearer ${key}` },
      body: form,
      signal,
    });
    if (!response.ok) {
      log(`Speech to text answered ${String(response.status)}.`);
      throw failure(response.status, response.headers.get('retry-after'));
    }
    const body = (await response.json()) as { text?: unknown };
    return typeof body.text === 'string' ? body.text.trim() : '';
  };
}

/** The longest a request is held while a provider says how soon it will be free again. */
const MAX_HOLD_MS = 20_000;
const MAX_HOLDS = 2;

const pause = (ms: number, signal: AbortSignal): Promise<void> =>
  new Promise((resolve) => {
    const done = (): void => {
      clearTimeout(timer);
      signal.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener('abort', done);
  });

export class Gateway {
  private readonly restingUntil = new Map<string, number>();

  constructor(
    readonly providers: readonly AiProvider[],
    private readonly now: () => number,
    private readonly sleep: (ms: number, signal: AbortSignal) => Promise<void> = pause,
  ) {}

  /**
   * The first provider that can serve the request. A provider that fails before saying anything is
   * skipped; one that fails midway is reported, because half an answer was already sent.
   */
  async *chat(request: ChatRequest, signal: AbortSignal): AsyncIterable<ChatEvent> {
    const able = this.providers.filter((p) => request.image === undefined || p.vision);
    if (able.length === 0) {
      throw new ProviderError('failed', 'Reading images is not available with this AI setup.');
    }
    let last: ProviderError | undefined;
    for (let attempt = 0; attempt <= MAX_HOLDS; attempt++) {
      // Free tiers limit by the minute and say how long to wait; a short wait beats an error.
      const wait = Math.min(...able.map((p) => (this.restingUntil.get(p.id) ?? 0) - this.now()));
      if (wait > MAX_HOLD_MS) break;
      if (wait > 0) await this.sleep(wait, signal);
      signal.throwIfAborted();
      for (const provider of able) {
        if ((this.restingUntil.get(provider.id) ?? 0) > this.now()) continue;
        let started = false;
        try {
          for await (const event of provider.chat(request, signal)) {
            started = true;
            yield event;
          }
          return;
        } catch (error) {
          if (started || signal.aborted) throw error;
          last =
            error instanceof ProviderError
              ? error
              : new ProviderError('failed', 'The AI provider could not be reached.');
          if (last.kind === 'rate_limit' || last.kind === 'overloaded') {
            this.restingUntil.set(provider.id, this.now() + (last.retryAfterMs ?? 30_000));
          }
        }
      }
      if (last !== undefined && last.kind !== 'rate_limit' && last.kind !== 'overloaded') break;
    }
    throw last ?? new ProviderError('rate_limit', 'Every AI provider is rate limited. Try later.');
  }
}
