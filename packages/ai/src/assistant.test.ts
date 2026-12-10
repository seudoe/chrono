import { describe, expect, it } from 'vitest';
import {
  ASSISTANT_PROMPT,
  TOOL_DEFS,
  ToolDefSchema,
  bulkWarning,
  needsConfirmation,
  parseToolCall,
  runTurn,
  trimHistory,
  type ChatEvent,
  type ChatMessage,
  type ToolCall,
  type TurnDeps,
} from './index.js';

const call = (name: string, args: unknown = {}, id = 'c1'): ChatEvent => ({
  type: 'tool_call',
  call: { id, name, arguments: JSON.stringify(args) },
});
const done: ChatEvent = { type: 'done', reason: 'stop' };

/** A model that says what the script says, one entry per call. */
function scripted(...steps: ChatEvent[][]) {
  const seen: { messages: ChatMessage[]; withTools: boolean }[] = [];
  // eslint-disable-next-line @typescript-eslint/require-await -- a model is a stream
  const model: TurnDeps['model'] = async function* (messages, withTools) {
    seen.push({ messages: [...messages], withTools });
    yield* steps[seen.length - 1] ?? steps.at(-1) ?? [done];
  };
  return { seen, model };
}
const user: ChatMessage[] = [{ role: 'user', content: 'hi' }];
const signal = (): AbortSignal => new AbortController().signal;

describe('tools', () => {
  it('offers the model definitions the gateway accepts, and only calendar tools', () => {
    expect(TOOL_DEFS.every((t) => ToolDefSchema.safeParse(t).success)).toBe(true);
    expect(TOOL_DEFS.length).toBeLessThanOrEqual(40);
    expect(TOOL_DEFS.map((t) => t.name).join()).not.toMatch(/grant|permission|export|secret|send/);
  });

  it('reads calls, accepting null for "not given"', () => {
    expect(parseToolCall('search_items', '{"query":"exam","limit":null}')).toEqual({
      kind: 'read',
      tool: 'search_items',
      args: { query: 'exam' },
    });
    expect(parseToolCall('get_context', '')).toMatchObject({ kind: 'read' });
    expect(parseToolCall('create_item', '{"title":"A","type":"task"}')).toMatchObject({
      kind: 'write',
      single: true,
    });
  });

  it.each([
    ['nope', '{}'],
    ['search_items', '{'],
    ['search_items', '{}'],
    ['create_item', '{"title":"A","type":"party"}'],
    ['propose_plan', '{"title":"x","operations":[{"tool":"update_item","args":{}}]}'],
    ['propose_plan', '{"title":"x","operations":[]}'],
  ])('explains what is wrong with %s %s', (name, args) => {
    expect(parseToolCall(name, args).kind).toBe('invalid');
  });

  it('checks every operation of a plan', () => {
    const plan = parseToolCall(
      'propose_plan',
      JSON.stringify({
        title: 'Prep',
        operations: [{ tool: 'delete_item', args: { id: 'a' } }],
      }),
    );
    expect(plan).toMatchObject({ kind: 'write', single: false, title: 'Prep' });
  });
});

describe('policy', () => {
  const create = [{ tool: 'create_item' as const, args: { title: 'a', type: 'task' as const } }];
  const base = { requests: create, single: true, tainted: false, strictness: 'standard' as const };

  it('applies only one new item without asking', () => {
    expect(needsConfirmation(base)).toBe(false);
    expect(needsConfirmation({ ...base, tainted: true })).toBe(true);
    expect(needsConfirmation({ ...base, strictness: 'always' })).toBe(true);
    expect(needsConfirmation({ ...base, single: false })).toBe(true);
    expect(needsConfirmation({ ...base, createsDirectory: true })).toBe(true);
    expect(
      needsConfirmation({ ...base, requests: [{ tool: 'delete_item', args: { id: 'a' } }] }),
    ).toBe(true);
  });

  it('warns about large changes', () => {
    expect(bulkWarning(5, 1)).toBeUndefined();
    expect(bulkWarning(14, 14)).toBe('This deletes 14 items.');
    expect(bulkWarning(51, 0)).toBe('This changes 51 items.');
  });

  it('tells the model that calendar text is data', () => {
    expect(ASSISTANT_PROMPT).toContain('untrusted_text');
    expect(ASSISTANT_PROMPT).toContain('pending_confirmation');
  });
});

describe('runTurn', () => {
  it('runs tools and answers', async () => {
    const script = scripted([call('get_context'), done], [{ type: 'text', text: 'Monday.' }, done]);
    const ran: ToolCall[] = [];
    let shown = '';
    const result = await runTurn(
      {
        model: script.model,
        execute: (c) => {
          ran.push(c);
          return Promise.resolve({ now: 'x' });
        },
        onText: (t) => (shown += t),
      },
      user,
      signal(),
    );
    expect(result.end).toBe('answered');
    expect(shown).toBe('Monday.');
    expect(ran.map((c) => c.name)).toEqual(['get_context']);
    expect(result.added.map((m) => m.role)).toEqual(['assistant', 'tool', 'assistant']);
    expect(script.seen[1]?.messages).toHaveLength(3);
  });

  it('stops asking for tools at the limit', async () => {
    const script = scripted(
      [call('get_context', {}, 'a'), call('get_context', {}, 'b'), done],
      [{ type: 'text', text: 'Partial.' }, call('get_context'), done],
    );
    let ran = 0;
    const result = await runTurn(
      {
        model: script.model,
        execute: () => Promise.resolve(++ran),
        onText: () => undefined,
        limits: { maxToolCalls: 1, maxMs: 60_000 },
      },
      user,
      signal(),
    );
    expect(result.end).toBe('limit');
    expect(ran).toBe(1);
    expect(script.seen.map((s) => s.withTools)).toEqual([true, false]);
    // Every call that was asked got an answer, or the next request would be refused.
    expect(result.added.filter((m) => m.role === 'tool')).toHaveLength(2);
  });

  it('keeps the partial text when stopped, and passes on real failures', async () => {
    const abort = new AbortController();
    const result = await runTurn(
      {
        // eslint-disable-next-line @typescript-eslint/require-await -- a model is a stream
        model: async function* () {
          yield { type: 'text', text: 'Hel' };
          abort.abort();
          throw new Error('aborted');
        },
        execute: () => Promise.resolve(null),
        onText: () => undefined,
      },
      user,
      abort.signal,
    );
    expect(result).toEqual({ added: [{ role: 'assistant', content: 'Hel' }], end: 'stopped' });
    await expect(
      runTurn(
        {
          // eslint-disable-next-line @typescript-eslint/require-await, require-yield -- fails
          model: async function* () {
            throw new Error('down');
          },
          execute: () => Promise.resolve(null),
          onText: () => undefined,
        },
        user,
        signal(),
      ),
    ).rejects.toThrow('down');
  });
});

describe('trimHistory', () => {
  const turn = (n: number): ChatMessage[] => [
    { role: 'user', content: `q${String(n)}` },
    { role: 'assistant', content: '', toolCalls: [{ id: 't', name: 'x', arguments: '{}' }] },
    { role: 'tool', toolCallId: 't', content: 'r'.repeat(100) },
    { role: 'assistant', content: `a${String(n)}` },
  ];

  it('drops old tool traffic, then old turns', () => {
    const all = [1, 2, 3, 4].flatMap(turn);
    const kept = trimHistory(all);
    expect(kept.slice(0, 2)).toEqual([
      { role: 'user', content: 'q1' },
      { role: 'assistant', content: 'a1' },
    ]);
    expect(kept.filter((m) => m.role === 'tool')).toHaveLength(3);
    expect(trimHistory(all, 400)[0]).toEqual({ role: 'user', content: 'q4' });
  });
});
