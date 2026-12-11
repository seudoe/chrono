/**
 * What the model is asked to answer when it reads a capture (prompt 10 §6.2). Dates stay as they
 * were written (a missing year is left out); turning them into real times happens on the device.
 */
import { z } from 'zod';

const WEEKDAYS = [
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
  'sunday',
] as const;
export type CaptureWeekday = (typeof WEEKDAYS)[number];

const text = (max: number): z.ZodType<string | undefined> =>
  z
    .string()
    .optional()
    .transform((s) => {
      const trimmed = s?.trim().slice(0, max);
      return trimmed === '' ? undefined : trimmed;
    });

const Candidate = z.object({
  title: z
    .string()
    .trim()
    .min(1)
    .transform((s) => s.slice(0, 200)),
  semanticType: z.enum(['event', 'deadline', 'task', 'reminder']).catch('event'),
  when: z.object({
    date: text(10),
    weekday: z.enum(WEEKDAYS).optional().catch(undefined),
    startTime: text(5),
    endDate: text(10),
    endTime: text(5),
    zoneText: text(40),
  }),
  recurrenceText: text(100),
  location: text(200),
  url: text(500),
  description: text(2000),
  destinationHint: text(200),
  priorityHint: z.enum(['low', 'normal', 'high', 'critical']).optional().catch(undefined),
  ambiguities: z.array(z.string().max(200)).max(8).catch([]),
  sourceText: text(500),
});
export type CaptureCandidate = z.infer<typeof Candidate>;

export const MAX_CAPTURE_CANDIDATES = 30;

export interface CaptureAnswer {
  readonly candidates: readonly CaptureCandidate[];
  readonly noEventsReason?: string;
}

/** Reads a model answer. Entries that are unusable are dropped; `undefined` if the whole is. */
export function parseCaptureAnswer(value: unknown): CaptureAnswer | undefined {
  const outer = z
    .object({ candidates: z.array(z.unknown()), noEventsReason: z.string().optional() })
    .safeParse(value);
  if (!outer.success) return undefined;
  const candidates = outer.data.candidates.slice(0, MAX_CAPTURE_CANDIDATES).flatMap((c) => {
    // Models write null for "not shown".
    const cleaned = JSON.parse(
      JSON.stringify(c, (_k, v: unknown) => (v === null ? undefined : v)),
    ) as unknown;
    const parsed = Candidate.safeParse(cleaned);
    return parsed.success ? [parsed.data] : [];
  });
  if (candidates.length === 0 && outer.data.candidates.length > 0) return undefined;
  const reason = outer.data.noEventsReason?.trim().slice(0, 300);
  return {
    candidates,
    ...(reason === undefined || reason === '' ? {} : { noEventsReason: reason }),
  };
}

const str = { type: 'string' } as const;

/** The same shape as JSON Schema, kept small: it is sent with every capture. */
export const CAPTURE_JSON_SCHEMA = {
  type: 'object',
  properties: {
    candidates: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          title: str,
          semanticType: { type: 'string', enum: ['event', 'deadline', 'task', 'reminder'] },
          when: {
            type: 'object',
            properties: {
              date: { type: 'string', description: 'YYYY-MM-DD, or MM-DD if no year is shown' },
              weekday: { type: 'string', enum: WEEKDAYS },
              startTime: { type: 'string', description: 'HH:mm, 24 hour' },
              endDate: str,
              endTime: str,
              zoneText: { type: 'string', description: 'The time zone as written, e.g. IST' },
            },
          },
          recurrenceText: str,
          location: str,
          url: str,
          description: str,
          destinationHint: { type: 'string', description: 'Folder the user asked for' },
          priorityHint: { type: 'string', enum: ['low', 'normal', 'high', 'critical'] },
          ambiguities: { type: 'array', items: str },
          sourceText: { type: 'string', description: 'The words this came from' },
        },
        required: ['title', 'semanticType', 'when', 'ambiguities'],
      },
    },
    noEventsReason: str,
  },
  required: ['candidates'],
} as const;
