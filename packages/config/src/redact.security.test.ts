/**
 * @security: log redaction (prompt 01 §5.8). Adversarial cases: key spelling variants, nesting,
 * arrays, cycles, binary payloads, secrets embedded in free text and error messages.
 */
import { describe, expect, it } from 'vitest';
import { REDACTED, isSensitiveKey, redact, redactSecretsInString } from './redact.js';

describe('@security redact', () => {
  it('removes user content and credentials under any key spelling', () => {
    const out = redact({
      op: 'item.create',
      title: 'Divorce lawyer',
      Description: 'private',
      access_token: 'abc',
      'Refresh-Token': 'def',
      APIKEY: 'ghi',
      nested: { deeper: { notes: 'secret notes', count: 3 } },
      list: [{ prompt: 'what is on my calendar' }],
    });
    expect(out).toEqual({
      op: 'item.create',
      title: REDACTED,
      Description: REDACTED,
      access_token: REDACTED,
      'Refresh-Token': REDACTED,
      APIKEY: REDACTED,
      nested: { deeper: { notes: REDACTED, count: 3 } },
      list: [{ prompt: REDACTED }],
    });
  });

  it('never leaks a sensitive value anywhere in the serialised output', () => {
    const secret = 'S3CRET-VALUE-123';
    const payload = {
      a: { b: { c: { title: secret } } },
      screenshot: secret,
      imageBase64: secret,
      messages: [{ role: 'user', content: secret }],
      authorization: `Bearer ${secret}`,
    };
    expect(JSON.stringify(redact(payload))).not.toContain(secret);
  });

  it('masks tokens inside free text and error messages', () => {
    const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2lnbmF0dXJlLXZhbHVl';
    expect(redactSecretsInString(`failed: Bearer abc.def-ghi`)).toBe(`failed: ${REDACTED}`);
    expect(redactSecretsInString(`key gsk_${'a'.repeat(24)} rejected`)).toBe(
      `key ${REDACTED} rejected`,
    );
    expect(redactSecretsInString(`token ${jwt}`)).toBe(`token ${REDACTED}`);
    expect(redactSecretsInString(`sk-${'x'.repeat(20)}`)).toBe(REDACTED);
    expect(redactSecretsInString(`AIza${'b'.repeat(35)}`)).toBe(REDACTED);
    expect(redactSecretsInString(`ghp_${'c'.repeat(36)}`)).toBe(REDACTED);
    const e = redact({ cause: new Error(`401 for Bearer ${'z'.repeat(10)}`) });
    expect(JSON.stringify(e)).not.toContain('z'.repeat(10));
  });

  it('handles cycles, binary data and depth limits without throwing', () => {
    const cyclic: Record<string, unknown> = { id: 1 };
    cyclic.self = cyclic;
    expect(redact(cyclic)).toEqual({ id: 1, self: '[Circular]' });
    expect(redact({ buf: new Uint8Array(4), ab: new ArrayBuffer(2) })).toEqual({
      buf: '[Binary 4 bytes]',
      ab: '[Binary 2 bytes]',
    });
    expect(redact({ a: { b: { c: 1 } } }, { maxDepth: 2 })).toEqual({ a: { b: '[Truncated]' } });
  });

  it('supports extra per-call keys and leaves primitives alone', () => {
    expect(redact({ calendarName: 'Work' }, { extraKeys: ['calendar_name'] })).toEqual({
      calendarName: REDACTED,
    });
    expect(redact(42)).toBe(42);
    expect(redact(null)).toBeNull();
    expect(isSensitiveKey('ID_TOKEN')).toBe(true);
    expect(isSensitiveKey('itemId')).toBe(false);
  });

  it('does not mutate its input', () => {
    const input = { title: 'x', nested: { token: 'y' } };
    redact(input);
    expect(input).toEqual({ title: 'x', nested: { token: 'y' } });
  });
});
