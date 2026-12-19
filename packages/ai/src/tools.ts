/**
 * The assistant's tools (prompt 09 §4): names, argument schemas and descriptions. They run on the
 * device; the server only relays what the model asks for.
 */
import { SEMANTIC_TYPES, STATUSES } from '@synqroy/core';
import { z } from 'zod';
import type { ToolDef } from './types.js';

const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .describe('YYYY-MM-DD');
const when = z
  .string()
  .max(40)
  .describe('YYYY-MM-DD for a whole day, or YYYY-MM-DDTHH:mm in the user’s time zone');
const itemId = z.string().max(60).describe('An id returned by another tool');
const path = z.string().max(300).describe('Folder path such as "College/Exams"');

const fields = {
  title: z.string().min(1).max(200),
  type: z.enum(SEMANTIC_TYPES),
  start: when.optional(),
  end: when.optional().describe('End time, or the last day for a whole-day item'),
  due: when.optional().describe('For deadlines, tasks and reminders'),
  description: z.string().max(4000).optional(),
  location: z.string().max(200).optional(),
  priority: z.number().int().min(0).max(4).optional().describe('0 none … 4 critical'),
  availability: z.enum(['free', 'busy', 'tentative', 'unavailable']).optional(),
  tags: z.array(z.string().min(1).max(40)).max(10).optional(),
};

const createArgs = z
  .object({
    ...fields,
    directory: path.optional(),
    repeat: z.string().max(200).optional().describe('RRULE, e.g. FREQ=WEEKLY;BYDAY=MO'),
    alertsMinutesBefore: z.array(z.number().int().min(0).max(40_320)).max(5).optional(),
  })
  .strict();

const occurrence = z
  .string()
  .max(40)
  .optional()
  .describe('For one occurrence of a repeating item: its "occurrence" value. Omit for all.');

/** The write operations; `propose_plan` takes a list of these. */
const WRITE_SCHEMAS = {
  create_item: createArgs,
  update_item: z
    .object({
      id: itemId,
      occurrence,
      changes: z.object(fields).partial().strict(),
    })
    .strict(),
  move_item: z
    .object({ id: itemId, directory: path, createMissing: z.boolean().optional() })
    .strict(),
  delete_item: z.object({ id: itemId, occurrence }).strict(),
  complete_item: z.object({ id: itemId, occurrence, status: z.enum(STATUSES).optional() }).strict(),
  set_alerts: z
    .object({ id: itemId, minutesBefore: z.array(z.number().int().min(0).max(40_320)).max(5) })
    .strict(),
  link_to_tracker: z
    .object({ trackerId: itemId, itemIds: z.array(itemId).min(1).max(20) })
    .strict(),
  create_directory: z.object({ path }).strict(),
} as const;

export type WriteTool = keyof typeof WRITE_SCHEMAS;
export const WRITE_TOOLS = Object.keys(WRITE_SCHEMAS) as WriteTool[];

export type WriteRequest = {
  [K in WriteTool]: { readonly tool: K; readonly args: z.infer<(typeof WRITE_SCHEMAS)[K]> };
}[WriteTool];

const window = { start: date, end: date.describe('Last day, included') };

const READ_SCHEMAS = {
  get_context: z.object({}).strict(),
  search_items: z
    .object({
      query: z.string().min(1).max(300),
      limit: z.number().int().min(1).max(50).optional(),
    })
    .strict(),
  list_occurrences: z
    .object({ ...window, directory: path.optional(), type: z.enum(SEMANTIC_TYPES).optional() })
    .strict(),
  get_item: z.object({ id: itemId }).strict(),
  list_directories: z.object({}).strict(),
  find_free_slots: z
    .object({
      ...window,
      durationMinutes: z.number().int().min(5).max(1440),
      workingHoursOnly: z.boolean().optional(),
      count: z.number().int().min(1).max(20).optional(),
    })
    .strict(),
  get_busy: z.object(window).strict(),
  check_conflicts: z.object({ start: when, end: when }).strict(),
  get_attention_list: z.object({ limit: z.number().int().min(1).max(30).optional() }).strict(),
  aggregate_time: z
    .object({
      ...window,
      groupBy: z.enum(['directory', 'tag', 'type', 'month']),
      query: z.string().max(300).optional(),
    })
    .strict(),
  get_tracker: z.object({ id: itemId }).strict(),
} as const;

export type ReadTool = keyof typeof READ_SCHEMAS;

const planArgs = z
  .object({
    title: z.string().min(1).max(100),
    rationale: z.string().max(500).optional(),
    operations: z
      .array(z.object({ tool: z.enum(WRITE_TOOLS), args: z.record(z.string(), z.unknown()) }))
      .min(1)
      .max(60),
  })
  .strict();

const DESCRIPTIONS: Record<ReadTool | WriteTool | 'propose_plan', string> = {
  get_context: 'Now, the time zone, week start, working hours and today’s counts.',
  search_items:
    'Search all items by text and filters, e.g. "exam type:deadline due:<=+14d" or "tag:work is:overdue".',
  list_occurrences:
    'Everything between two dates (at most 62 days), with repeating items expanded.',
  get_item: 'All details of one item, with its reminders and links.',
  list_directories: 'The folders, with what you are allowed to do in each.',
  find_free_slots: 'Free time between two dates.',
  get_busy: 'Merged busy times between two dates.',
  check_conflicts: 'What overlaps a time you are about to propose.',
  get_attention_list: 'Open items ranked by how pressing they are.',
  aggregate_time: 'Hours and counts grouped by folder, tag, type or month.',
  get_tracker: 'A tracker with its linked items and how long since anything changed.',
  create_item: 'Add one item. It may be applied at once; the result says which.',
  update_item: 'Change an item. The user confirms it first.',
  move_item: 'Move an item to a folder. The user confirms it first.',
  delete_item: 'Move an item to Trash. The user confirms it first.',
  complete_item: 'Mark done, or set another status. The user confirms it first.',
  set_alerts: 'Replace the user’s reminders on an item. The user confirms it first.',
  link_to_tracker: 'Link items to a tracker. The user confirms it first.',
  create_directory: 'Create a folder. The user confirms it first.',
  propose_plan:
    'Several changes as one card the user applies or discards. Use it for two or more changes, never for one.',
};

const SCHEMAS = { ...READ_SCHEMAS, ...WRITE_SCHEMAS, propose_plan: planArgs };
export type ToolName = keyof typeof SCHEMAS;

/** What the model is shown. */
export const TOOL_DEFS: readonly ToolDef[] = (Object.keys(SCHEMAS) as ToolName[]).map((name) => {
  // `operations` stays loosely typed here; each entry is checked on arrival.
  const { $schema: _, ...schema } = z.toJSONSchema(SCHEMAS[name]) as Record<string, unknown>;
  // Length limits are checked on arrival; sending them costs tokens on every call.
  const parameters = JSON.parse(
    JSON.stringify(schema, (key, value: unknown) =>
      (key === 'maxLength' || key === 'minLength') && typeof value === 'number' ? undefined : value,
    ),
  ) as Record<string, unknown>;
  return { name, description: DESCRIPTIONS[name], parameters };
});

export type ToolRequest =
  | { readonly kind: 'read'; readonly tool: ReadTool; readonly args: Record<string, unknown> }
  | {
      readonly kind: 'write';
      readonly requests: readonly WriteRequest[];
      readonly title: string;
      readonly rationale?: string;
      readonly single: boolean;
    }
  | { readonly kind: 'invalid'; readonly message: string };

const problems = (error: z.ZodError): string =>
  error.issues
    .slice(0, 3)
    .map((i) => `${i.path.join('.') || 'arguments'}: ${i.message}`)
    .join('; ');

/** One write operation, checked. */
export function parseWrite(tool: string, args: unknown): WriteRequest | string {
  if (!Object.hasOwn(WRITE_SCHEMAS, tool)) return `${tool} is not a change`;
  const r = WRITE_SCHEMAS[tool as WriteTool].safeParse(args);
  return r.success ? ({ tool, args: r.data } as WriteRequest) : `${tool}: ${problems(r.error)}`;
}

/** Turns what the model asked for into something the app can run, or says what is wrong with it. */
export function parseToolCall(name: string, rawArguments: string): ToolRequest {
  const invalid = (message: string): ToolRequest => ({ kind: 'invalid', message });
  if (!Object.hasOwn(SCHEMAS, name)) return invalid(`There is no tool named ${name}.`);
  let json: unknown;
  try {
    json = rawArguments.trim() === '' ? {} : JSON.parse(rawArguments);
  } catch {
    return invalid('The arguments are not valid JSON.');
  }
  // Models often send null for "not given".
  const clean: unknown = JSON.parse(
    JSON.stringify(json, (_key, value: unknown) => (value === null ? undefined : value)),
  );
  if (name === 'propose_plan') {
    const plan = planArgs.safeParse(clean);
    if (!plan.success) return invalid(problems(plan.error));
    const requests: WriteRequest[] = [];
    for (const op of plan.data.operations) {
      const parsed = parseWrite(op.tool, op.args);
      if (typeof parsed === 'string') return invalid(parsed);
      requests.push(parsed);
    }
    return {
      kind: 'write',
      requests,
      title: plan.data.title,
      ...(plan.data.rationale === undefined ? {} : { rationale: plan.data.rationale }),
      single: false,
    };
  }
  if (Object.hasOwn(WRITE_SCHEMAS, name)) {
    const parsed = parseWrite(name, clean);
    return typeof parsed === 'string'
      ? invalid(parsed)
      : { kind: 'write', requests: [parsed], title: '', single: true };
  }
  const r = READ_SCHEMAS[name as ReadTool].safeParse(clean);
  return r.success
    ? { kind: 'read', tool: name as ReadTool, args: r.data }
    : invalid(problems(r.error));
}
