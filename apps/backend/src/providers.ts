/**
 * Model providers. Groq and Gemini both speak the OpenAI chat-completions format. Groq rotates
 * across every configured API key (moving to the next on error and resting failing keys); when a
 * whole provider is rate-limited or overloaded the next configured provider answers.
 */
import {
  ProviderError,
  type AiProvider,
  type ChatEvent,
  type ChatRequest,
  type ToolCall,
} from '@synqroy/ai';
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
  error?: { message?: string; type?: string; code?: string } | null;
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
    if (chunk.error !== undefined && chunk.error !== null) {
      if (chunk.error.code === 'rate_limit_exceeded') {
        throw new ProviderError('rate_limit', 'The provider is rate limited.');
      }
      throw new ProviderError('failed', 'The AI could not answer that. Try again in a moment.');
    }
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

/** How long a key rests after an auth, billing or permission failure (401, 402, 403). */
const KEY_UNAVAILABLE_MS = 10 * 60_000;
/** Default cooldown when a key is rate-limited without Retry-After, overloaded or unreachable. */
const KEY_DEFAULT_REST_MS = 30_000;

function parseRetryAfterMs(retryAfter: string | null): number | undefined {
  if (retryAfter === null || retryAfter.trim() === '') return undefined;
  const seconds = Number(retryAfter);
  if (!Number.isFinite(seconds) || seconds < 0) return undefined;
  return seconds * 1000;
}

function failure(status: number, retryAfter: string | null): ProviderError {
  const wait = parseRetryAfterMs(retryAfter);
  if (status === 429) return new ProviderError('rate_limit', 'The provider is rate limited.', wait);
  if (status >= 500) return new ProviderError('overloaded', 'The provider is overloaded.', wait);
  if (status === 413) return new ProviderError('too_long', 'The request is too long.');
  return new ProviderError('failed', 'The AI could not answer that. Try again in a moment.');
}

function restDurationMs(status: number | undefined, retryAfterMs: number | undefined): number {
  if (status === undefined) return KEY_DEFAULT_REST_MS;
  if (status === 429 || status >= 500) {
    if (retryAfterMs === undefined) return KEY_DEFAULT_REST_MS;
    return retryAfterMs > 0 ? retryAfterMs : 1_000;
  }
  if (status === 401 || status === 402 || status === 403) return KEY_UNAVAILABLE_MS;
  return 0;
}

interface KeyState {
  restingUntil: number;
  lastError?: ProviderError | undefined;
}

export interface KeyAttempt {
  /** Index of the key being tried (0-based). */
  readonly index: number;
  /** Total number of keys in the rotation pool. */
  readonly total: number;
  /** Record an HTTP failure status so cooldowns distinguish auth/credit limits from 400/413. */
  recordHttpStatus(status: number, retryAfterMs?: number): void;
}

/**
 * Rotates round-robin across a pool of API keys. Each new request starts on the next key, and any
 * failure before output begins moves immediately to the next healthy key while resting keys that
 * hit rate limits, credit limits or server errors.
 */
export class KeyRotator {
  private cursor = 0;
  private readonly states: KeyState[];

  constructor(
    readonly keys: readonly string[],
    private readonly now: () => number = Date.now,
  ) {
    this.states = keys.map(() => ({ restingUntil: 0 }));
  }

  private candidates(): number[] {
    const t = this.now();
    const n = this.keys.length;
    const indices: number[] = [];
    for (let offset = 0; offset < n; offset++) {
      const idx = (this.cursor + offset) % n;
      if ((this.states[idx]?.restingUntil ?? 0) <= t) indices.push(idx);
    }
    return indices;
  }

  private markSuccess(index: number): void {
    const state = this.states[index];
    if (state === undefined) return;
    state.restingUntil = 0;
    state.lastError = undefined;
  }

  private markFailure(
    index: number,
    error: ProviderError,
    status: number | undefined,
    retryAfterMs: number | undefined,
  ): void {
    const state = this.states[index];
    if (state === undefined) return;
    const restMs = restDurationMs(status, retryAfterMs);
    if (restMs > 0) state.restingUntil = this.now() + restMs;
    state.lastError = error;
  }

  private restingError(t: number): ProviderError | undefined {
    let earliest: KeyState | undefined;
    for (const state of this.states) {
      if (state.restingUntil <= t) return undefined;
      if (earliest === undefined || state.restingUntil < earliest.restingUntil) earliest = state;
    }
    if (earliest === undefined) return undefined;
    const waitMs = Math.max(1, earliest.restingUntil - t);
    const err = earliest.lastError;
    if (err !== undefined && (err.kind === 'rate_limit' || err.kind === 'overloaded')) {
      return new ProviderError(err.kind, err.message, waitMs);
    }
    return err;
  }

  private exhaustedError(lastError: ProviderError | undefined): ProviderError {
    return (
      this.restingError(this.now()) ??
      lastError ??
      new ProviderError('failed', 'The AI could not answer that. Try again in a moment.')
    );
  }

  async *stream<T>(
    signal: AbortSignal,
    fn: (apiKey: string, attempt: KeyAttempt) => AsyncIterable<T>,
  ): AsyncIterable<T> {
    if (this.keys.length === 0) {
      throw new ProviderError('failed', 'No AI key is set.');
    }
    const indices = this.candidates();
    if (indices.length === 0) {
      throw this.exhaustedError(undefined);
    }
    let lastError: ProviderError | undefined;
    for (const index of indices) {
      signal.throwIfAborted();
      const apiKey = this.keys[index];
      if (apiKey === undefined) continue;
      this.cursor = (index + 1) % this.keys.length;
      let started = false;
      let status: number | undefined;
      let retryAfterMs: number | undefined;
      const attempt: KeyAttempt = {
        index,
        total: this.keys.length,
        recordHttpStatus(code, waitMs) {
          status = code;
          retryAfterMs = waitMs;
        },
      };
      try {
        for await (const item of fn(apiKey, attempt)) {
          started = true;
          yield item;
        }
        this.markSuccess(index);
        return;
      } catch (err) {
        if (started || signal.aborted) throw err;
        const providerErr =
          err instanceof ProviderError
            ? err
            : new ProviderError('failed', 'The AI provider could not be reached.');
        lastError = providerErr;
        this.markFailure(index, providerErr, status, retryAfterMs);
      }
    }
    throw this.exhaustedError(lastError);
  }

  async run<T>(
    signal: AbortSignal,
    fn: (apiKey: string, attempt: KeyAttempt) => Promise<T>,
  ): Promise<T> {
    for await (const value of this.stream(signal, async function* (apiKey, attempt) {
      yield await fn(apiKey, attempt);
    })) {
      return value;
    }
    throw new ProviderError('failed', 'The AI could not answer that. Try again in a moment.');
  }
}

interface ChatEndpoint {
  readonly id: string;
  readonly model: string;
  readonly vision: boolean;
  readonly baseUrl: string;
  readonly fetch?: typeof fetch;
  readonly gemini?: boolean;
}

async function* sendChat(
  options: ChatEndpoint & {
    readonly apiKey: string;
    readonly keyLabel?: string;
    readonly onHttpStatus?: (status: number, retryAfterMs: number | undefined) => void;
  },
  request: ChatRequest,
  signal: AbortSignal,
): AsyncIterable<ChatEvent> {
  const send = options.fetch ?? fetch;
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
    const label =
      options.keyLabel === undefined ? options.id : `${options.id} (${options.keyLabel})`;
    log(`AI provider ${label} answered ${String(response.status)}.`);
    const retryAfter = response.headers.get('retry-after');
    options.onHttpStatus?.(response.status, parseRetryAfterMs(retryAfter));
    void response.body?.cancel().catch(() => undefined);
    throw failure(response.status, retryAfter);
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
}

export function openAiCompatible(options: ChatEndpoint & { readonly apiKey: string }): AiProvider {
  return {
    id: options.id,
    model: options.model,
    vision: options.vision,
    chat(request, signal) {
      return sendChat(options, request, signal);
    },
  };
}

export function rotatingOpenAiCompatible(
  options: ChatEndpoint & {
    readonly apiKeys?: readonly string[];
    readonly rotator?: KeyRotator;
    readonly now?: () => number;
  },
): AiProvider {
  const rotator = options.rotator ?? new KeyRotator(options.apiKeys ?? [], options.now);
  return {
    id: options.id,
    model: options.model,
    vision: options.vision,
    chat(request, signal) {
      return rotator.stream(signal, (apiKey, attempt) =>
        sendChat(
          {
            ...options,
            apiKey,
            ...(attempt.total > 1
              ? { keyLabel: `key ${String(attempt.index + 1)}/${String(attempt.total)}` }
              : {}),
            onHttpStatus: (status, retryAfterMs) => {
              attempt.recordHttpStatus(status, retryAfterMs);
            },
          },
          request,
          signal,
        ),
      );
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

export interface ProviderOptions {
  readonly fetch?: typeof fetch;
  readonly now?: () => number;
  readonly groqRotator?: KeyRotator;
}

export function configuredProviders(config: Config, options: ProviderOptions = {}): AiProvider[] {
  const list: AiProvider[] = [];
  if (config.groqApiKeys.length > 0) {
    list.push(
      rotatingOpenAiCompatible({
        id: 'groq',
        model: config.GROQ_MODEL,
        vision: false,
        baseUrl: 'https://api.groq.com/openai/v1',
        apiKeys: config.groqApiKeys,
        ...(options.groqRotator === undefined ? {} : { rotator: options.groqRotator }),
        ...(options.now === undefined ? {} : { now: options.now }),
        ...(options.fetch === undefined ? {} : { fetch: options.fetch }),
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
        ...(options.fetch === undefined ? {} : { fetch: options.fetch }),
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
export function transcriber(
  config: Config,
  send: typeof fetch = fetch,
  options: { readonly rotator?: KeyRotator; readonly now?: () => number } = {},
): Transcriber | undefined {
  if (config.groqApiKeys.length === 0) return undefined;
  const rotator = options.rotator ?? new KeyRotator(config.groqApiKeys, options.now);
  return (audio, mime, signal) =>
    rotator.run(signal, async (key, attempt) => {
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
        const suffix =
          attempt.total > 1 ? ` (key ${String(attempt.index + 1)}/${String(attempt.total)})` : '';
        log(`Speech to text${suffix} answered ${String(response.status)}.`);
        const retryAfter = response.headers.get('retry-after');
        attempt.recordHttpStatus(response.status, parseRetryAfterMs(retryAfter));
        void response.body?.cancel().catch(() => undefined);
        throw failure(response.status, retryAfter);
      }
      const body = (await response.json()) as { text?: unknown };
      return typeof body.text === 'string' ? body.text.trim() : '';
    });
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
