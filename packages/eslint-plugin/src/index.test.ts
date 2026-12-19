import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Linter } from 'eslint';
import { afterAll, describe, expect, it } from 'vitest';
import plugin, { PACKAGE_NAME } from './index.js';

const dir = mkdtempSync(join(tmpdir(), 'synqroy-lint-'));
writeFileSync(
  join(dir, 'manifest.json'),
  JSON.stringify({
    manifestVersion: 1,
    contributes: { commands: [{ id: 'a.b.sync' }] },
    network: { origins: ['https://api.example.com', 'https://*.cdn.example.com'] },
  }),
);
afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

const linter = new Linter({ cwd: dir });
/** Rule names reported for `code`, with the recommended settings. */
const found = (code: string): string[] =>
  linter
    .verify(code, [{ files: ['**/*.js'] }, plugin.configs.recommended], {
      filename: join(dir, 'src', 'x.js'),
    })
    .map((m) => (m.ruleId ?? m.message).replace('synqroy/', ''));

describe(PACKAGE_NAME, () => {
  it.each([
    ["import fs from 'node:fs';", 'no-node-builtins'],
    ["import { join } from 'path';", 'no-node-builtins'],
    ["export * from 'fs';", 'no-node-builtins'],
    ["const x = require('child_process');", 'no-node-builtins'],
    ["await import('node:os');", 'no-node-builtins'],
    ["eval('1');", 'no-dynamic-code'],
    ["new Function('return 1');", 'no-dynamic-code'],
    ["setTimeout('run()', 5);", 'no-dynamic-code'],
    ["await fetch('https://api.example.com');", 'no-raw-network'],
    ["new WebSocket('wss://api.example.com');", 'no-raw-network'],
    ['globalThis.fetch;', 'no-raw-network'],
    ["navigator.sendBeacon('u');", 'no-raw-network'],
    ["ctx.subscriptions.push(ctx.api.commands.register('a.b.other', f));", 'declared-commands'],
    ["await ctx.api.network.fetch('https://evil.example.org/x');", 'declared-origins'],
    ['await ctx.api.network.fetch(`https://evil.example.org/${id}`);', 'declared-origins'],
    [
      'export async function activate(ctx) { for (const x of xs) await save(x); }',
      'no-await-in-activate-loop',
    ],
    [
      'export const activate = async () => { while (more) { await next(); } };',
      'no-await-in-activate-loop',
    ],
    ["ctx.api.commands.register('a.b.sync', f);", 'dispose-subscriptions'],
    ['ctx.api.items.onDidChange(f);', 'dispose-subscriptions'],
    ['for (const e of es) await ctx.api.items.create(e);', 'prefer-upsert-external-id'],
    ['es.map((e) => ctx.api.items.create(e));', 'prefer-upsert-external-id'],
  ])('reports %s', (code, rule) => {
    expect(found(code)).toEqual([rule]);
  });

  it.each([
    ["import x from './fs.js';"],
    ['const fetch = () => 1; fetch();'],
    ['const ok = f instanceof Function;'],
    ['await ctx.api.network.fetch(url);'],
    ['setTimeout(() => 1, 5);'],
    ["ctx.subscriptions.push(ctx.api.commands.register('a.b.sync', f));"],
    ["await ctx.api.network.fetch('https://api.example.com/x');"],
    ["await ctx.api.network.fetch('https://a.cdn.example.com/x');"],
    ["await ctx.api.network.fetch('http://localhost:3000/x');"],
    ['await ctx.api.network.fetch(`https://${host}/x`);'],
    ['await ctx.api.network.fetch(`https://api.${tld}`);'],
    ['export async function activate() { const run = async () => { for (;;) await x(); }; }'],
    ['export async function later() { for (const x of xs) await save(x); }'],
    ['await ctx.api.items.create(one);'],
  ])('accepts %s', (code) => {
    expect(found(code)).toEqual([]);
  });

  it('offers to keep a dropped listener', () => {
    const [message] = linter.verify('void ctx.api.items.onDidChange(f);', [
      plugin.configs.recommended,
    ]);
    expect(message?.suggestions?.[0]?.fix.text).toBe(
      'ctx.subscriptions.push(ctx.api.items.onDidChange(f));',
    );
  });

  it('skips the manifest rules where there is no manifest', () => {
    const elsewhere = new Linter({ cwd: tmpdir() });
    expect(
      elsewhere.verify(
        "ctx.subscriptions.push(ctx.api.commands.register('nope', f));",
        [plugin.configs.recommended],
        { filename: join(tmpdir(), 'no-extension', 'x.js') },
      ),
    ).toEqual([]);
  });
});
