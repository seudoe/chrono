import { describe, expect, it } from 'vitest';
import { type JsonSchema, defaultValue, isSupported, validate } from './json-schema.js';

const schema: JsonSchema = {
  type: 'object',
  required: ['name', 'tags'],
  properties: {
    name: { type: 'string', minLength: 2, maxLength: 5, pattern: '^[a-z]+$' },
    count: { type: 'integer', minimum: 1, maximum: 10, default: 3 },
    ratio: { type: 'number' },
    on: { type: 'boolean' },
    mode: { type: 'string', enum: ['a', 'b'] },
    tags: { type: 'array', items: { type: 'string' }, maxItems: 2 },
    nested: { type: 'object', properties: { url: { type: 'string' } } },
  },
};

const codes = (v: Parameters<typeof validate>[1]): string[] =>
  validate(schema, v).map((e) => `${e.path}:${e.code}`);

describe('json-schema', () => {
  it('builds defaults of the right shape', () => {
    expect(defaultValue(schema)).toEqual({
      name: '',
      count: 3,
      ratio: null,
      on: false,
      mode: 'a',
      tags: [],
      nested: { url: '' },
    });
  });
  it('accepts a valid value', () => {
    expect(
      codes({
        name: 'abc',
        count: 4,
        ratio: 0.5,
        on: true,
        mode: 'b',
        tags: ['x'],
        nested: { url: 'u' },
      }),
    ).toEqual([]);
  });
  it('reports required, string, number and enum errors', () => {
    expect(codes({ name: '', tags: [] })).toEqual(['name:required', 'tags:required']);
    expect(codes({ name: 'ABCDEFG', count: 2.5, tags: ['x'], mode: 'z' })).toEqual([
      'name:maxLength',
      'name:pattern',
      'count:integer',
      'mode:enum',
    ]);
    expect(codes({ name: 'a', count: 0, tags: ['x'] })).toEqual([
      'name:minLength',
      'count:minimum',
    ]);
    expect(codes({ name: 'ab', count: 11, tags: ['x'] })).toEqual(['count:maximum']);
  });
  it('reports array and type errors', () => {
    expect(codes({ name: 'ab', tags: ['x', '', 'y'] })).toEqual([
      'tags:maxItems',
      'tags.1:required',
    ]);
    expect(codes({ name: 'ab', tags: 'x', on: 'yes', ratio: 'n', nested: 1 })).toEqual([
      'ratio:type',
      'on:type',
      'tags:type',
      'nested:type',
    ]);
    expect(validate(schema, 5)).toEqual([{ path: '', code: 'type', params: { type: 'object' } }]);
    expect(validate({ type: 'string' }, 1)[0]?.code).toBe('type');
    expect(validate({ type: 'array', minItems: 1 }, [])[0]?.code).toBe('minItems');
  });
  it('ignores an invalid pattern', () => {
    expect(validate({ type: 'string', pattern: '(' }, 'x')).toEqual([]);
  });
  it('limits the supported subset', () => {
    expect(isSupported(schema)).toBe(true);
    const deep: JsonSchema = {
      type: 'object',
      properties: { a: { type: 'object', properties: { b: { type: 'object', properties: {} } } } },
    };
    expect(isSupported(deep)).toBe(false);
    expect(isSupported({ type: 'array', items: { type: 'number' } })).toBe(false);
    expect(isSupported({ type: 'object' })).toBe(false);
  });
});
