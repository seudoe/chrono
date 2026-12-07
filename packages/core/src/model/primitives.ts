/**
 * Zod schemas for the primitive value types (prompt 02 §4). They **validate**, they never
 * transform: a stored value must already be in canonical form, so `schema.parse(x)` returns `x`
 * unchanged. Apps normalise user input (trim, canonicalise instants) before validating.
 */
import { z } from 'zod';
import type { Result } from '../result/result.js';
import {
  isInstallationId,
  isUuidV7,
  type AlertId,
  type DirectoryId,
  type GrantId,
  type GroupId,
  type ImportBatchId,
  type InstallationId,
  type ItemId,
  type SavedViewId,
  type UserId,
  type Uuid,
  type VirtualFolderId,
} from '../ids/ids.js';
import {
  parseDuration,
  parseExactDuration,
  type Duration,
  type ExactDuration,
} from '../time/duration.js';
import {
  parseInstant,
  parsePlainDate,
  parseZone,
  type IanaZone,
  type Instant,
  type PlainDate,
} from '../time/time.js';

/** True when `s` contains C0/C1 control characters (other than 
, 
, 	 when `allowNewlines`). */
export function hasControlChars(s: string, allowNewlines = false): boolean {
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    const control = c < 0x20 || (c >= 0x7f && c <= 0x9f);
    if (control && !(allowNewlines && (c === 0x0a || c === 0x0d || c === 0x09))) return true;
  }
  return false;
}

/** UTF-8 byte length without TextEncoder (not available in every target runtime's type set). */
export function utf8Length(s: string): number {
  let bytes = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x80) bytes += 1;
    else if (c < 0x800) bytes += 2;
    else if (c >= 0xd800 && c <= 0xdbff) {
      bytes += 4; // surrogate pair = one astral code point
      i += 1;
    } else bytes += 3;
  }
  return bytes;
}

/** A validator accepting strings that `parse` accepts **and** that are already canonical. */
const canonical =
  (parse: (v: string) => Result<string, unknown>) =>
  (v: unknown): boolean =>
    typeof v === 'string' && ((r) => r.ok && r.value === v)(parse(v));

export const InstantSchema = z.custom<Instant>(
  (v) => typeof v === 'string' && v.endsWith('Z') && canonical(parseInstant)(v),
  { error: 'Expected a canonical UTC instant (e.g. 2026-12-05T09:30:00Z)' },
);
export const PlainDateSchema = z.custom<PlainDate>(canonical(parsePlainDate), {
  error: 'Expected a date YYYY-MM-DD',
});
export const IanaZoneSchema = z.custom<IanaZone>(canonical(parseZone), {
  error: 'Expected a canonical IANA time zone',
});
export const DurationSchema = z.custom<Duration>(canonical(parseDuration), {
  error: 'Expected a canonical ISO 8601 duration',
});
export const ExactDurationSchema = z.custom<ExactDuration>(canonical(parseExactDuration), {
  error: 'Expected an exact ISO 8601 duration (hours/minutes/seconds)',
});

const uuid = <T extends Uuid>() =>
  z.custom<T>((v) => typeof v === 'string' && isUuidV7(v), {
    error: 'Expected a lowercase UUIDv7',
  });

export const UuidSchema = uuid<Uuid>();
export const ItemIdSchema = uuid<ItemId>();
export const DirectoryIdSchema = uuid<DirectoryId>();
export const AlertIdSchema = uuid<AlertId>();
export const GrantIdSchema = uuid<GrantId>();
export const UserIdSchema = uuid<UserId>();
export const GroupIdSchema = uuid<GroupId>();
export const ImportBatchIdSchema = uuid<ImportBatchId>();
export const SavedViewIdSchema = uuid<SavedViewId>();
export const VirtualFolderIdSchema = uuid<VirtualFolderId>();

export const InstallationIdSchema = z.custom<InstallationId>(
  (v) => typeof v === 'string' && isInstallationId(v),
  { error: 'Expected an extension id publisher.name' },
);

/** `#rrggbb`, lowercase. */
export const HexColorSchema = z
  .string()
  .regex(/^#[0-9a-f]{6}$/, 'Expected a colour #rrggbb (lowercase)');

/**
 * A single-line text field: trimmed, no control characters, `min..max` characters.
 */
export function lineText(min: number, max: number): z.ZodString {
  return z
    .string()
    .min(min)
    .max(max)
    .refine((s) => s.trim() === s, 'Must not start or end with whitespace')
    .refine((s) => !hasControlChars(s), 'Must not contain control characters');
}

/** Multi-line text: newlines and tabs allowed, other control characters not. */
export function multilineText(max: number): z.ZodString {
  return z
    .string()
    .max(max)
    .refine((s) => !hasControlChars(s, true), 'Must not contain control characters');
}

export const HttpUrlSchema = z
  .string()
  .max(2048)
  .refine((s) => /^https?:\/\/[^\s/$.?#][^\s]*$/i.test(s), 'URL must be http(s)');

/** JSON values (metadata payloads). */
export type JsonValue =
  string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };
export const JsonValueSchema: z.ZodType<JsonValue> = z.lazy(() =>
  z.union([
    z.string(),
    z.number().refine(Number.isFinite, 'Numbers must be finite'),
    z.boolean(),
    z.null(),
    z.array(JsonValueSchema),
    z.record(z.string(), JsonValueSchema),
  ]),
);
