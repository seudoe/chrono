import { describe, expect, it } from 'vitest';
import { BRAND, packageName } from './brand.js';
import brandJson from './brand.json' with { type: 'json' };

describe('brand', () => {
  it('brand.json matches brand.ts', () => {
    expect(brandJson).toEqual(BRAND);
  });

  it('builds scoped package names', () => {
    expect(packageName('sdk')).toBe('@synqroy/sdk');
  });

  it('uses a dotted package extension and a reverse-DNS app id', () => {
    expect(BRAND.packageExtension).toMatch(/^\.[a-z0-9]+$/);
    expect(BRAND.appId).toMatch(/^[a-z0-9-]+(\.[a-z0-9-]+){2,}$/);
  });
});
