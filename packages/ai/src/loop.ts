/**
 * One user turn (prompt 09 §5): ask the model, run the tools it asks for, ask again, within hard
 * limits. The model and the tools are passed in, so the same loop runs against a script in tests.
 */
import type { ChatEvent, ChatMessage, ToolCall } from './types.js';

export interface TurnLimits {
  readonly maxToolCalls: number;
  readonly maxMs: number;
}
export const TURN_LIMITS: TurnLimits = { maxToolCalls: 12, maxMs: 60_000 };

export interface TurnDeps {
  /** `withTools` is false for the last call, which must answer with what it has. */
  readonly model: (
    messages: readonly ChatMessage[],
    withTools: boolean,
    signal: AbortSignal,
  ) => AsyncIterable<ChatEvent>;
  /** Runs one tool and returns the JSON the model gets back. */
  readonly execute: (call: ToolCall) => Promise<unknown>;
  readonly onText: (delta: string) => void;
  readonly now?: () => number;
  readonly limits?: TurnLimits;
}

export interface TurnResult {
  /** What this turn adds to the conversation. */
  readonly added: ChatMessage[];
  readonly end: 'answered' | 'limit' | 'stopped' | 'cut_off';
}

export async function runTurn(
  deps: TurnDeps,
  history: readonly ChatMessage[],
  signal: AbortSignal,
): Promise<TurnResult> {
  const limits = deps.limits ?? TURN_LIMITS;
  const now = deps.now ?? Date.now;
  const started = now();
  const added: ChatMessage[] = [];
  let used = 0;
  let limited = false;
  /** Read again after every await: the user may press Stop at any point. */
  const stopped = (): boolean => signal.aborted;

  for (;;) {
    const withTools = !limited;
    let text = '';
    const calls: ToolCall[] = [];
    let reason = 'stop';
    try {
      for await (const e of deps.model([...history, ...added], withTools, signal)) {
        if (stopped()) break;
        if (e.type === 'text') {
          text += e.text;
          deps.onText(e.text);
        } else if (e.type === 'tool_call' && withTools) calls.push(e.call);
        else if (e.type === 'done') reason = e.reason;
      }
    } catch (error) {
      if (!stopped()) throw error;
    }
    if (stopped()) {
      // Keep what the user saw; unanswered tool calls would make the history invalid.
      if (text !== '') added.push({ role: 'assistant', content: text });
      return { added, end: 'stopped' };
    }
    if (calls.length === 0) {
      added.push({ role: 'assistant', content: text });
      return { added, end: limited ? 'limit' : reason === 'length' ? 'cut_off' : 'answered' };
    }

    const asked = calls.slice(0, 20);
    added.push({ role: 'assistant', content: text, toolCalls: asked });
    for (const call of asked) {
      let result: unknown;
      if (stopped()) result = { error: 'The user stopped the request.' };
      else if (used >= limits.maxToolCalls || now() - started > limits.maxMs) {
        limited = true;
        result = { error: 'Limit reached. Answer with what you already have.' };
      } else {
        used++;
        result = await deps.execute(call);
      }
      added.push({
        role: 'tool',
        toolCallId: call.id,
        content: JSON.stringify(result).slice(0, 40_000),
      });
    }
    if (stopped()) return { added, end: 'stopped' };
    if (used >= limits.maxToolCalls || now() - started > limits.maxMs) limited = true;
  }
}

/** Longest history sent to the model, in characters (about 8,000 tokens). */
const BUDGET = 32_000;

/**
 * What of an older conversation to send. Tool traffic is kept for the last three turns only, and
 * the oldest turns go first when it is still too long.
 */
export function trimHistory(messages: readonly ChatMessage[], budget = BUDGET): ChatMessage[] {
  const turns: ChatMessage[][] = [];
  for (const m of messages) {
    if (m.role === 'user' || turns.length === 0) turns.push([m]);
    else turns[turns.length - 1]?.push(m);
  }
  const slim = turns.map((turn, i) =>
    i >= turns.length - 3
      ? turn
      : turn.flatMap((m): ChatMessage[] =>
          m.role === 'tool' || (m.role === 'assistant' && m.content === '')
            ? []
            : m.role === 'assistant'
              ? [{ role: 'assistant', content: m.content }]
              : [m],
        ),
  );
  const size = (t: readonly ChatMessage[]): number => JSON.stringify(t).length;
  let total = slim.reduce((n, t) => n + size(t), 0);
  let count = slim.reduce((n, t) => n + t.length, 0);
  // The gateway takes at most 100 messages, and a turn can add about 25.
  while (slim.length > 1 && (total > budget || count > 60)) {
    const dropped = slim.shift() ?? [];
    total -= size(dropped);
    count -= dropped.length;
  }
  return slim.flat();
}
