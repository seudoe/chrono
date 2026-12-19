import { describe, expect, it } from 'vitest';
import {
  CSP,
  WEB_PREFERENCES,
  isAppUrl,
  isSafeExternalUrl,
  permissionAllowed,
} from './security.js';

describe('@security hardening rules', () => {
  it('web preferences are sandboxed and isolated', () => {
    expect(WEB_PREFERENCES).toMatchObject({
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: false,
      webSecurity: true,
    });
  });
  it('CSP forbids remote scripts, objects, base and forms', () => {
    expect(CSP).toContain("script-src 'self'");
    expect(CSP).toContain("object-src 'none'");
    expect(CSP).toContain("base-uri 'none'");
    expect(CSP).toContain("form-action 'none'");
    expect(CSP).not.toMatch(/unsafe-eval|script-src[^;]*unsafe-inline/);
  });
  it.each([
    ['synqroy-app://app/index.html', true],
    ['synqroy-app://evil/index.html', false],
    ['file:///etc/passwd', false],
    ['https://example.com', false],
    ['not a url', false],
  ])('app origin: %s', (url, expected) => {
    expect(isAppUrl(url)).toBe(expected);
  });
  it.each([
    ['https://example.com/x', true],
    ['http://example.com', true],
    ['file:///C:/Windows/system32/calc.exe', false],
    ['javascript:alert(1)', false],
    ['data:text/html,<script>', false],
    ['synqroy://open/1', false],
    ['ms-msdt:/id', false],
    ['', false],
  ])('external URL: %s', (url, expected) => {
    expect(isSafeExternalUrl(url)).toBe(expected);
  });
  it('only notifications and copying are permitted, for the app origin', () => {
    expect(permissionAllowed('clipboard-sanitized-write', 'synqroy-app://app/index.html')).toBe(
      true,
    );
    expect(permissionAllowed('clipboard-read', 'synqroy-app://app/index.html')).toBe(false);
    expect(permissionAllowed('notifications', 'synqroy-app://app/index.html')).toBe(true);
    expect(permissionAllowed('media', 'synqroy-app://app/index.html')).toBe(false);
    expect(permissionAllowed('media', 'synqroy-app://app/index.html', ['audio'])).toBe(true);
    expect(permissionAllowed('media', 'synqroy-app://app/index.html', ['video', 'audio'])).toBe(
      false,
    );
    expect(permissionAllowed('media', 'https://evil.example', ['audio'])).toBe(false);
    expect(permissionAllowed('notifications', 'https://evil.example')).toBe(false);
  });
});
