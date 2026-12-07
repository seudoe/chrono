/**
 * Redaction helpers for logs and telemetry (prompt 01 §5.8).
 *
 * Rule: event titles/descriptions, tokens, screenshots and AI prompts are never logged at
 * `info` or above. Loggers call {@link redact} on every structured payload before writing it.
 */

/** Replacement text for removed values. */
export const REDACTED = '[REDACTED]';

/**
 * Object keys whose values are always removed, compared case-insensitively after stripping
 * `_` and `-` (so `access_token`, `accessToken` and `Access-Token` all match).
 */
export const SENSITIVE_KEYS: ReadonlySet<string> = new Set(
  [
    // user content
    'title',
    'description',
    'notes',
    'location',
    'attendees',
    'body',
    'text',
    'summary',
    // AI
    'prompt',
    'messages',
    'completion',
    'systemPrompt',
    // capture
    'screenshot',
    'image',
    'imageBase64',
    'imageData',
    // credentials
    'password',
    'secret',
    'token',
    'accessToken',
    'refreshToken',
    'idToken',
    'apiKey',
    'authorization',
    'cookie',
    'setCookie',
    'clientSecret',
    'privateKey',
    'sessionId',
    'email',
  ].map(normaliseKey),
);

function normaliseKey(key: string): string {
  return key.replace(/[-_]/g, '').toLowerCase();
}

/** Returns true when values stored under `key` must not be logged. */
export function isSensitiveKey(key: string): boolean {
  return SENSITIVE_KEYS.has(normaliseKey(key));
}

const SECRET_PATTERNS: readonly RegExp[] = [
  /\bBearer\s+[A-Za-z0-9._~+/=-]+/gi,
  /\b(?:sk|pk|rk)-[A-Za-z0-9_-]{16,}/g, // provider-style API keys
  /\bgsk_[A-Za-z0-9]{20,}/g, // Groq
  /\bAIza[0-9A-Za-z_-]{30,}/g, // Google
  /\bgh[pousr]_[A-Za-z0-9]{30,}/g, // GitHub
  /\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, // JWT
];

/**
 * Masks credential-looking substrings (bearer tokens, API keys, JWTs) inside free text such as
 * error messages. It does not detect user content; use {@link redact} on structured data.
 */
export function redactSecretsInString(input: string): string {
  let out = input;
  for (const pattern of SECRET_PATTERNS) out = out.replace(pattern, REDACTED);
  return out;
}

export interface RedactOptions {
  /** Maximum nesting depth before values are replaced with `'[Truncated]'`. Default 8. */
  readonly maxDepth?: number;
  /** Extra keys to treat as sensitive for this call. */
  readonly extraKeys?: readonly string[];
}

/**
 * Returns a deep copy of `value` that is safe to log: values under sensitive keys are replaced
 * with {@link REDACTED}, strings are scrubbed with {@link redactSecretsInString}, cycles become
 * `'[Circular]'` and binary data becomes `'[Binary n bytes]'`. Never mutates the input.
 *
 * @example redact({ op: 'item.create', title: 'Dentist' }) // { op: 'item.create', title: '[REDACTED]' }
 */
export function redact(value: unknown, options: RedactOptions = {}): unknown {
  const maxDepth = options.maxDepth ?? 8;
  const extra = new Set((options.extraKeys ?? []).map(normaliseKey));
  const seen = new WeakSet<object>();

  const sensitive = (key: string): boolean => isSensitiveKey(key) || extra.has(normaliseKey(key));

  const walk = (v: unknown, depth: number): unknown => {
    if (typeof v === 'string') return redactSecretsInString(v);
    if (v === null || typeof v !== 'object') return v;
    if (v instanceof Uint8Array) return `[Binary ${String(v.byteLength)} bytes]`;
    if (v instanceof ArrayBuffer) return `[Binary ${String(v.byteLength)} bytes]`;
    if (seen.has(v)) return '[Circular]';
    if (depth >= maxDepth) return '[Truncated]';
    seen.add(v);
    if (v instanceof Error) {
      return { name: v.name, message: redactSecretsInString(v.message) };
    }
    if (Array.isArray(v)) return v.map((x) => walk(x, depth + 1));
    const out: Record<string, unknown> = {};
    for (const [k, inner] of Object.entries(v)) {
      out[k] = sensitive(k) ? REDACTED : walk(inner, depth + 1);
    }
    return out;
  };

  return walk(value, 0);
}

/**
 * Paths for pino's built-in `redact` option (Node/Electron main), as a second layer behind
 * {@link redact}. Covers the sensitive keys at the top level and one level down.
 */
export const PINO_REDACT_PATHS: readonly string[] = [
  'title',
  'description',
  'notes',
  'location',
  'prompt',
  'messages',
  'screenshot',
  'image',
  'imageBase64',
  'password',
  'token',
  'accessToken',
  'refreshToken',
  'apiKey',
  'authorization',
  'cookie',
  'email',
].flatMap((k) => [k, `*.${k}`]);
