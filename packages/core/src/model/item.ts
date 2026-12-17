/**
 * The item model (prompt 02 §4). "Item" is the umbrella term for anything on the calendar.
 * TS types are inferred from the zod schemas. Cross-field rules that need domain logic (the
 * status × type matrix, recurrence rule parsing) live in `validate.ts`.
 */
import { z } from 'zod';
import { compareInstants, comparePlainDates } from '../time/time.js';
import { limits } from './limits.js';
import { PrincipalRefSchema } from './principal.js';
import {
  DurationSchema,
  ExactDurationSchema,
  HexColorSchema,
  HttpUrlSchema,
  IanaZoneSchema,
  ImportBatchIdSchema,
  InstallationIdSchema,
  InstantSchema,
  ItemIdSchema,
  DirectoryIdSchema,
  JsonValueSchema,
  PlainDateSchema,
  lineText,
  multilineText,
  utf8Length,
} from './primitives.js';

export const SEMANTIC_TYPES = ['event', 'deadline', 'task', 'tracker', 'log', 'reminder'] as const;
export type SemanticType = (typeof SEMANTIC_TYPES)[number];

export const STATUSES = [
  'planned',
  'in_progress',
  'awaiting_update',
  'completed',
  'cancelled',
  'missed',
] as const;
export type Status = (typeof STATUSES)[number];

export const AVAILABILITIES = ['free', 'busy', 'tentative', 'unavailable'] as const;
export type Availability = (typeof AVAILABILITIES)[number];

/** 0 none, 1 low, 2 normal, 3 high, 4 critical. */
export const PRIORITIES = [0, 1, 2, 3, 4] as const;
export type Priority = (typeof PRIORITIES)[number];
export const PRIORITY_NAMES = ['none', 'low', 'normal', 'high', 'critical'] as const;

export const SYNC_MODES = ['none', 'subscription', 'one_way', 'two_way', 'detached'] as const;
export const SOURCE_KINDS = ['personal', 'extension', 'import', 'ai', 'capture'] as const;
export type SourceKind = (typeof SOURCE_KINDS)[number];

// ---- Temporal ------------------------------------------------------------------------------------

export const MomentSchema = z
  .object({ shape: z.literal('moment'), at: InstantSchema, zone: IanaZoneSchema })
  .strict();

export const IntervalSchema = z
  .object({
    shape: z.literal('interval'),
    start: InstantSchema,
    startZone: IanaZoneSchema,
    end: InstantSchema,
    endZone: IanaZoneSchema,
  })
  .strict();

export const CalendarPeriodSchema = z
  .object({
    shape: z.literal('calendar_period'),
    startDate: PlainDateSchema,
    /** Exclusive. */
    endDate: PlainDateSchema,
    /** UI hint only. */
    granularity: z.enum(['day', 'week', 'month', 'year']),
  })
  .strict();

/**
 * When an item happens. Interval zones may differ (flights). Zero-length intervals are rejected
 * by `validateItem` with `ITEM_ZERO_DURATION`; a reversed range here is a schema error.
 *
 * TODO(floating): "8 AM wherever I am" floating times are reserved (prompt 02 §18).
 */
export const TemporalSchema = z
  .discriminatedUnion('shape', [MomentSchema, IntervalSchema, CalendarPeriodSchema])
  .superRefine((t, ctx) => {
    if (t.shape === 'interval' && compareInstants(t.end, t.start) < 0) {
      ctx.addIssue({ code: 'custom', path: ['end'], message: 'Interval end is before its start' });
    }
    if (t.shape === 'calendar_period' && comparePlainDates(t.endDate, t.startDate) <= 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['endDate'],
        message: 'Period end (exclusive) must be after its start',
      });
    }
  });
export type ItemTemporal = z.infer<typeof TemporalSchema>;
export type Moment = z.infer<typeof MomentSchema>;
export type Interval = z.infer<typeof IntervalSchema>;
export type CalendarPeriod = z.infer<typeof CalendarPeriodSchema>;

// ---- Recurrence (structure; the RRULE text is validated by core/recurrence) -----------------------

export const RecurrenceSchema = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('rule'),
      rrule: z.string().min(1).max(limits.rruleMaxLength),
      rdates: z
        .array(z.union([InstantSchema, PlainDateSchema]))
        .max(limits.maxRDates)
        .optional(),
      /** RFC 7529 SKIP; default 'omit' (RFC 5545 behaviour). */
      skip: z.enum(['omit', 'backward', 'forward']).optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal('interval'),
      every: ExactDurationSchema,
      count: z.number().int().min(1).max(limits.maxRecurrenceCount).optional(),
      until: InstantSchema.optional(),
    })
    .strict(),
]);
export type Recurrence = z.infer<typeof RecurrenceSchema>;

// ---- Metadata --------------------------------------------------------------------------------------

/** `core` (reserved) or an extension id `publisher.name`. */
export const NamespaceSchema = z.union([z.literal('core'), InstallationIdSchema]);
export type Namespace = z.infer<typeof NamespaceSchema>;

export const MetadataEntrySchema = z
  .object({ visibility: z.enum(['private', 'public']), data: JsonValueSchema })
  .strict()
  .refine(
    (e) => utf8Length(JSON.stringify(e)) <= limits.metadataMaxBytesPerNamespace,
    `Metadata namespace exceeds ${String(limits.metadataMaxBytesPerNamespace)} bytes`,
  );

export const MetadataSchema = z
  .record(
    z
      .string()
      .refine(
        (k) => NamespaceSchema.safeParse(k).success,
        'Namespaces are "core" or publisher.name',
      ),
    MetadataEntrySchema,
  )
  .refine(
    (m) => Object.keys(m).length <= limits.metadataMaxNamespaces,
    'Too many metadata namespaces',
  );
export type Metadata = z.infer<typeof MetadataSchema>;

// ---- Source / ownership ----------------------------------------------------------------------------

export const ItemSourceSchema = z
  .object({
    kind: z.enum(SOURCE_KINDS),
    extensionId: InstallationIdSchema.optional(),
    installationId: InstallationIdSchema.optional(),
    externalId: z.string().min(1).max(1024).optional(),
    importBatchId: ImportBatchIdSchema.optional(),
  })
  .strict()
  .superRefine((s, ctx) => {
    if (s.kind === 'extension' && s.extensionId === undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['extensionId'],
        message: 'Extension items need source.extensionId',
      });
    }
    if (s.kind !== 'extension' && (s.extensionId !== undefined || s.installationId !== undefined)) {
      ctx.addIssue({
        code: 'custom',
        path: ['extensionId'],
        message: 'Only extension items carry an extension id',
      });
    }
  });
export type ItemSource = z.infer<typeof ItemSourceSchema>;

export const OwnerScopeSchema = z
  .object({ type: z.enum(['user', 'group', 'public']), id: z.string().min(1).max(128) })
  .strict();
export type OwnerScope = z.infer<typeof OwnerScopeSchema>;

const TagsSchema = z
  .array(lineText(1, limits.tagMaxLength))
  .max(limits.maxTags)
  .refine(
    (tags) => new Set(tags.map((t) => t.toLowerCase())).size === tags.length,
    'Tags must be unique (case-insensitive)',
  );

// ---- Item ------------------------------------------------------------------------------------------

export const ItemSchema = z
  .object({
    id: ItemIdSchema,
    ownerScope: OwnerScopeSchema,
    directoryId: DirectoryIdSchema.nullable(),
    title: lineText(1, limits.titleMaxLength),
    description: multilineText(limits.descriptionMaxLength).optional(),
    location: lineText(1, limits.locationMaxLength).optional(),
    url: HttpUrlSchema.optional(),
    semanticType: z.enum(SEMANTIC_TYPES),
    temporal: TemporalSchema,
    recurrence: RecurrenceSchema.optional(),
    availability: z.enum(AVAILABILITIES),
    priority: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
    status: z.enum(STATUSES),
    tags: TagsSchema,
    color: HexColorSchema.optional(),
    estimatedEffort: DurationSchema.optional(),
    actual: z
      .object({
        start: InstantSchema.optional(),
        end: InstantSchema.optional(),
        outcome: multilineText(limits.outcomeMaxLength).optional(),
      })
      .strict()
      .refine(
        (a) => a.start === undefined || a.end === undefined || compareInstants(a.end, a.start) >= 0,
        'actual.end is before actual.start',
      )
      .optional(),
    createdBy: PrincipalRefSchema,
    source: ItemSourceSchema,
    /** The installation allowed to sync this item (implicit manager grant, prompt 02 §9). */
    managedBy: InstallationIdSchema.nullable(),
    syncMode: z.enum(SYNC_MODES),
    /** Only the extension that made the item may change what it is and when (see `ops/lock.ts`). */
    locked: z.literal(true).optional(),
    /** Unchecked by the person: listed in its directory, left off the calendar, no reminders. */
    hidden: z.literal(true).optional(),
    /** The extension's event this one was copied from, to edit. The title outlives the original. */
    copyOf: z
      .object({ id: ItemIdSchema, title: lineText(1, limits.titleMaxLength) })
      .strict()
      .optional(),
    metadata: MetadataSchema,
    revision: z.number().int().min(0),
    createdAt: InstantSchema,
    updatedAt: InstantSchema,
    deletedAt: InstantSchema.optional(),
  })
  .strict();
export type Item = z.infer<typeof ItemSchema>;

/** The fields an occurrence override may change (prompt 02 §5.1). */
export const OVERRIDABLE_FIELDS = [
  'title',
  'description',
  'location',
  'temporal',
  'availability',
  'priority',
  'status',
  'tags',
  'color',
] as const;

export const RecurrenceExceptionSchema = z
  .object({
    seriesId: ItemIdSchema,
    /** ORIGINAL start of the occurrence, never an index (decision A18). */
    recurrenceId: z.union([InstantSchema, PlainDateSchema]),
    kind: z.enum(['cancelled', 'override']),
    override: ItemSchema.pick({
      title: true,
      description: true,
      location: true,
      temporal: true,
      availability: true,
      priority: true,
      status: true,
      tags: true,
      color: true,
    })
      .partial()
      .strict()
      .optional(),
    revision: z.number().int().min(0),
  })
  .strict()
  .refine((e) => (e.kind === 'override') === (e.override !== undefined), {
    error: 'Overrides carry `override`; cancellations do not',
    path: ['override'],
  });
export type RecurrenceException = z.infer<typeof RecurrenceExceptionSchema>;
