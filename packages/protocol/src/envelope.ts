/** The wire envelope (prompt 05 §6.1). Structured-clone-safe JSON only. */
import { z } from 'zod';
import { ENVELOPE_VERSION } from './version.js';
import { RPC_ERROR_CODES } from './errors.js';

/** Largest serialised message either side accepts (prompt 05 §5.3). */
export const MAX_MESSAGE_BYTES = 1024 * 1024;

const Id = z.union([z.string().min(1).max(64), z.number().int().nonnegative()]);

export const RequestSchema = z
  .object({
    v: z.literal(ENVELOPE_VERSION),
    id: Id,
    method: z.string().min(3).max(64),
    params: z.unknown().optional(),
  })
  .strict();
export type Request = z.infer<typeof RequestSchema>;

export const ErrorBodySchema = z
  .object({
    code: z.enum(RPC_ERROR_CODES),
    message: z.string().max(2000),
    data: z.record(z.string(), z.unknown()).optional(),
  })
  .strict();

export const ResponseSchema = z
  .object({ v: z.literal(ENVELOPE_VERSION), id: Id, result: z.unknown() })
  .strict();
export const ErrorResponseSchema = z
  .object({ v: z.literal(ENVELOPE_VERSION), id: Id, error: ErrorBodySchema })
  .strict();
export const EventSchema = z
  .object({
    v: z.literal(ENVELOPE_VERSION),
    event: z.string().min(3).max(64),
    payload: z.unknown(),
  })
  .strict();
export const CancelSchema = z.object({ v: z.literal(ENVELOPE_VERSION), cancel: Id }).strict();

export type Response = z.infer<typeof ResponseSchema>;
export type ErrorResponse = z.infer<typeof ErrorResponseSchema>;
export type EventMessage = z.infer<typeof EventSchema>;
export type CancelMessage = z.infer<typeof CancelSchema>;

export type Inbound = Request | CancelMessage;
export type ParsedInbound =
  | { readonly kind: 'request'; readonly message: Request }
  | { readonly kind: 'cancel'; readonly message: CancelMessage }
  | { readonly kind: 'bad_version' }
  | { readonly kind: 'invalid' };

/** True when `value` is plain JSON (no functions, symbols, cycles, class instances or huge depth). */
export function isPlainJson(value: unknown, depth = 0): boolean {
  if (depth > 64) return false;
  if (value === null) return true;
  if (typeof value === 'string' || typeof value === 'boolean') return true;
  if (typeof value === 'number') return Number.isFinite(value);
  if (typeof value !== 'object') return false;
  if (Array.isArray(value)) return value.every((v) => isPlainJson(v, depth + 1));
  const proto: unknown = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return false;
  return Object.values(value as Record<string, unknown>).every((v) => isPlainJson(v, depth + 1));
}

/** Classifies a message coming from an extension. Never throws. */
export function parseInbound(raw: unknown): ParsedInbound {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return { kind: 'invalid' };
  const v = (raw as { v?: unknown }).v;
  if (v !== ENVELOPE_VERSION) return { kind: 'bad_version' };
  if (!isPlainJson(raw)) return { kind: 'invalid' };
  if ('cancel' in raw) {
    const c = CancelSchema.safeParse(raw);
    return c.success ? { kind: 'cancel', message: c.data } : { kind: 'invalid' };
  }
  const r = RequestSchema.safeParse(raw);
  return r.success ? { kind: 'request', message: r.data } : { kind: 'invalid' };
}

export function okResponse(id: Request['id'], result: unknown): Response {
  return { v: ENVELOPE_VERSION, id, result };
}

export function errorResponse(
  id: Request['id'],
  code: ErrorResponse['error']['code'],
  message: string,
  data?: Record<string, unknown>,
): ErrorResponse {
  return {
    v: ENVELOPE_VERSION,
    id,
    error: { code, message, ...(data === undefined ? {} : { data }) },
  };
}

export function eventMessage(event: string, payload: unknown): EventMessage {
  return { v: ENVELOPE_VERSION, event, payload };
}
