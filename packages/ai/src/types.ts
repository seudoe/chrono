/** The provider-neutral shapes of a model call (prompt 08 §8.1). */
import { z } from 'zod';

export const ToolCallSchema = z
  .object({
    id: z.string().max(200),
    name: z.string().max(100),
    arguments: z.string().max(100_000),
  })
  .strict();
export type ToolCall = z.infer<typeof ToolCallSchema>;

export const ChatMessageSchema = z.discriminatedUnion('role', [
  z.object({ role: z.literal('user'), content: z.string().max(100_000) }).strict(),
  z
    .object({
      role: z.literal('assistant'),
      content: z.string().max(100_000),
      toolCalls: z.array(ToolCallSchema).max(20).optional(),
    })
    .strict(),
  z
    .object({
      role: z.literal('tool'),
      toolCallId: z.string().max(200),
      content: z.string().max(100_000),
    })
    .strict(),
]);
export type ChatMessage = z.infer<typeof ChatMessageSchema>;

export const ToolDefSchema = z
  .object({
    name: z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/),
    description: z.string().max(2000),
    parameters: z.record(z.string(), z.unknown()),
  })
  .strict();
export type ToolDef = z.infer<typeof ToolDefSchema>;

export interface ChatRequest {
  readonly system: string;
  readonly messages: readonly ChatMessage[];
  readonly tools?: readonly ToolDef[];
  /** Ask for an answer matching this JSON Schema. */
  readonly schema?: Readonly<Record<string, unknown>>;
  /** A `data:` URL; needs a provider that reads images. */
  readonly image?: string;
  readonly maxOutputTokens: number;
}

export type ChatEvent =
  | { readonly type: 'text'; readonly text: string }
  | { readonly type: 'tool_call'; readonly call: ToolCall }
  | { readonly type: 'usage'; readonly inputTokens: number; readonly outputTokens: number }
  | { readonly type: 'done'; readonly reason: 'stop' | 'tool_calls' | 'length' | 'filtered' };

export type ProviderErrorKind = 'rate_limit' | 'overloaded' | 'too_long' | 'failed';

export class ProviderError extends Error {
  constructor(
    readonly kind: ProviderErrorKind,
    message: string,
    readonly retryAfterMs?: number,
  ) {
    super(message);
    this.name = 'ProviderError';
  }
}

export interface AiProvider {
  readonly id: string;
  readonly model: string;
  readonly vision: boolean;
  chat(request: ChatRequest, signal: AbortSignal): AsyncIterable<ChatEvent>;
}
