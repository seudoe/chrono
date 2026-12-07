/**
 * Validation entry points (prompt 02 §4). Total functions: they return `Result` and never throw
 * on user data.
 */
import type { z } from 'zod';
import { domainError, err, ok, type DomainError, type Result } from '../result/result.js';
import { compareInstants } from '../time/time.js';
import { ItemSchema, type Item, type SemanticType, type Status } from './item.js';

/** One schema problem, with a dotted path for UI field highlighting. */
export interface ValidationIssue {
  readonly path: string;
  readonly message: string;
}

export type ValidationError = DomainError<'VALIDATION_FAILED'>;

/** Validates `input` against any model schema. Errors: `VALIDATION_FAILED` with `details.issues`. */
export function validate<S extends z.ZodType>(
  schema: S,
  input: unknown,
): Result<z.output<S>, ValidationError> {
  const r = schema.safeParse(input);
  if (r.success) return ok(r.data);
  const issues: ValidationIssue[] = r.error.issues.map((i) => ({
    path: i.path.map(String).join('.'),
    message: i.message,
  }));
  return err(domainError('VALIDATION_FAILED', 'The data is not valid.', { issues }));
}

/**
 * Allowed statuses per semantic type (prompt 02 §4, decision A9):
 * - `awaiting_update` only for trackers;
 * - `missed` only for deadlines, tasks and events;
 * - reminders are moments, so they are never `in_progress`.
 */
export const STATUS_MATRIX: Readonly<Record<SemanticType, readonly Status[]>> = {
  event: ['planned', 'in_progress', 'completed', 'cancelled', 'missed'],
  deadline: ['planned', 'in_progress', 'completed', 'cancelled', 'missed'],
  task: ['planned', 'in_progress', 'completed', 'cancelled', 'missed'],
  tracker: ['planned', 'in_progress', 'awaiting_update', 'completed', 'cancelled'],
  log: ['planned', 'in_progress', 'completed', 'cancelled'],
  reminder: ['planned', 'completed', 'cancelled'],
};

export function isStatusAllowed(type: SemanticType, status: Status): boolean {
  return STATUS_MATRIX[type].includes(status);
}

/** Default status for a new item: logs record what happened, so they start `completed`. */
export function defaultStatus(type: SemanticType): Status {
  return type === 'log' ? 'completed' : 'planned';
}

/** Non-fatal observations the UI may surface. */
export type ItemWarning =
  | { readonly code: 'deadline-interval' } // a deadline with a submission window
  | { readonly code: 'fixed-offset-zone'; readonly zone: string }; // Etc/GMT±h from zone-less import

export type ItemValidationError =
  | ValidationError
  | DomainError<'ITEM_INVALID_STATUS' | 'ITEM_ZERO_DURATION' | 'ITEM_INVALID_SHAPE'>;

/**
 * Validates a complete item: the schema, then the cross-field rules.
 *
 * Errors: `VALIDATION_FAILED`, `ITEM_INVALID_STATUS`, `ITEM_ZERO_DURATION` (use a moment
 * instead), `ITEM_INVALID_SHAPE` (reminders must be moments; deadlines moments or intervals).
 */
export function validateItem(
  input: unknown,
): Result<{ item: Item; warnings: ItemWarning[] }, ItemValidationError> {
  const parsed = validate(ItemSchema, input);
  if (!parsed.ok) return parsed;
  const item = parsed.value;
  const t = item.temporal;

  if (!isStatusAllowed(item.semanticType, item.status)) {
    return err(
      domainError('ITEM_INVALID_STATUS', `A ${item.semanticType} cannot be ${item.status}.`, {
        semanticType: item.semanticType,
        status: item.status,
        allowed: STATUS_MATRIX[item.semanticType],
      }),
    );
  }
  if (t.shape === 'interval' && compareInstants(t.start, t.end) === 0) {
    return err(domainError('ITEM_ZERO_DURATION', 'Zero-length interval: use a moment instead.'));
  }
  if (item.semanticType === 'reminder' && t.shape !== 'moment') {
    return err(
      domainError('ITEM_INVALID_SHAPE', 'Reminders happen at a moment.', { shape: t.shape }),
    );
  }
  if (item.semanticType === 'deadline' && t.shape === 'calendar_period') {
    return err(
      domainError('ITEM_INVALID_SHAPE', 'Deadlines are a moment (or a submission window).', {
        shape: t.shape,
      }),
    );
  }

  const warnings: ItemWarning[] = [];
  if (item.semanticType === 'deadline' && t.shape === 'interval')
    warnings.push({ code: 'deadline-interval' });
  const zones =
    t.shape === 'moment' ? [t.zone] : t.shape === 'interval' ? [t.startZone, t.endZone] : [];
  for (const zone of new Set(zones)) {
    if (zone.startsWith('Etc/GMT')) warnings.push({ code: 'fixed-offset-zone', zone });
  }
  return ok({ item, warnings });
}
