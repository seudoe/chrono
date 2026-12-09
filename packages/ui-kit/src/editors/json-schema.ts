/**
 * The JSON Schema subset `JsonSchemaForm` renders (spec §6): string, number/integer, boolean,
 * enum, array of strings, and objects nested one level below the root object.
 */
export type JsonValue = string | number | boolean | null | readonly JsonValue[] | JsonObject;
export interface JsonObject {
  readonly [key: string]: JsonValue;
}

export interface JsonSchema {
  readonly type: 'string' | 'number' | 'integer' | 'boolean' | 'array' | 'object';
  readonly title?: string | undefined;
  readonly description?: string | undefined;
  readonly default?: JsonValue | undefined;
  readonly enum?: readonly (string | number)[] | undefined;
  /** Display text for enum values (by `String(value)`); the raw value is shown when missing. */
  readonly enumLabels?: Readonly<Record<string, string>> | undefined;
  readonly minLength?: number | undefined;
  readonly maxLength?: number | undefined;
  readonly pattern?: string | undefined;
  readonly minimum?: number | undefined;
  readonly maximum?: number | undefined;
  readonly items?: JsonSchema | undefined;
  readonly minItems?: number | undefined;
  readonly maxItems?: number | undefined;
  readonly properties?: Readonly<Record<string, JsonSchema>> | undefined;
  readonly required?: readonly string[] | undefined;
}

export type SchemaErrorCode =
  | 'required'
  | 'type'
  | 'minimum'
  | 'maximum'
  | 'integer'
  | 'minLength'
  | 'maxLength'
  | 'pattern'
  | 'enum'
  | 'minItems'
  | 'maxItems';

export interface SchemaError {
  /** Dot path from the root ("" for the root, "a.b", "tags.2"). */
  readonly path: string;
  readonly code: SchemaErrorCode;
  readonly params?: Readonly<Record<string, string | number>> | undefined;
}

/** Whether the form can render this schema at the given nesting depth (root object = 0). */
export function isSupported(schema: JsonSchema, depth = 0): boolean {
  switch (schema.type) {
    case 'array':
      return schema.items?.type === 'string' && schema.items.enum === undefined;
    case 'object':
      return (
        depth <= 1 &&
        schema.properties !== undefined &&
        Object.values(schema.properties).every(
          (p) => (p.type !== 'object' || depth < 1) && isSupported(p, depth + 1),
        )
      );
    case 'boolean':
    case 'integer':
    case 'number':
    case 'string':
      return true;
  }
}

/** Initial value: `default` when given, otherwise an empty value of the right shape. */
export function defaultValue(schema: JsonSchema): JsonValue {
  if (schema.default !== undefined) return schema.default;
  switch (schema.type) {
    case 'string':
      return schema.enum?.[0] ?? '';
    case 'number':
    case 'integer':
      return schema.enum?.[0] ?? null;
    case 'boolean':
      return false;
    case 'array':
      return [];
    case 'object': {
      const out: Record<string, JsonValue> = {};
      for (const [k, p] of Object.entries(schema.properties ?? {})) out[k] = defaultValue(p);
      return out;
    }
  }
}

function isObject(v: JsonValue | undefined): v is JsonObject {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isEmpty(v: JsonValue | undefined): boolean {
  return v === undefined || v === null || v === '';
}

function compilePattern(pattern: string): RegExp | null {
  try {
    return new RegExp(pattern, 'u');
  } catch {
    return null;
  }
}

/** Validate `value` against `schema`; returns every error found (empty when valid). */
export function validate(
  schema: JsonSchema,
  value: JsonValue | undefined,
  path = '',
): SchemaError[] {
  const errors: SchemaError[] = [];
  const err = (code: SchemaErrorCode, params?: Record<string, string | number>): void => {
    errors.push(params === undefined ? { path, code } : { path, code, params });
  };
  if (isEmpty(value)) return errors; // presence is checked by the parent's `required`
  switch (schema.type) {
    case 'string': {
      if (typeof value !== 'string') return [{ path, code: 'type', params: { type: 'string' } }];
      const len = Array.from(value).length;
      if (schema.minLength !== undefined && len < schema.minLength)
        err('minLength', { n: schema.minLength });
      if (schema.maxLength !== undefined && len > schema.maxLength)
        err('maxLength', { n: schema.maxLength });
      if (schema.pattern !== undefined && compilePattern(schema.pattern)?.test(value) === false)
        err('pattern');
      break;
    }
    case 'number':
    case 'integer': {
      if (typeof value !== 'number' || !Number.isFinite(value))
        return [{ path, code: 'type', params: { type: 'number' } }];
      if (schema.type === 'integer' && !Number.isInteger(value)) err('integer');
      if (schema.minimum !== undefined && value < schema.minimum)
        err('minimum', { n: schema.minimum });
      if (schema.maximum !== undefined && value > schema.maximum)
        err('maximum', { n: schema.maximum });
      break;
    }
    case 'boolean':
      if (typeof value !== 'boolean') return [{ path, code: 'type', params: { type: 'boolean' } }];
      break;
    case 'array': {
      if (!Array.isArray(value)) return [{ path, code: 'type', params: { type: 'array' } }];
      const items = value as readonly JsonValue[];
      if (schema.minItems !== undefined && items.length < schema.minItems)
        err('minItems', { n: schema.minItems });
      if (schema.maxItems !== undefined && items.length > schema.maxItems)
        err('maxItems', { n: schema.maxItems });
      if (schema.items !== undefined) {
        const itemSchema = schema.items;
        items.forEach((item, i) => {
          const p = path === '' ? String(i) : `${path}.${String(i)}`;
          if (isEmpty(item)) errors.push({ path: p, code: 'required' });
          else errors.push(...validate(itemSchema, item, p));
        });
      }
      break;
    }
    case 'object': {
      if (!isObject(value)) return [{ path, code: 'type', params: { type: 'object' } }];
      for (const [k, p] of Object.entries(schema.properties ?? {})) {
        const childPath = path === '' ? k : `${path}.${k}`;
        const child = value[k];
        if (
          schema.required?.includes(k) === true &&
          (isEmpty(child) || (Array.isArray(child) && child.length === 0))
        )
          errors.push({ path: childPath, code: 'required' });
        else errors.push(...validate(p, child, childPath));
      }
      break;
    }
  }
  if (schema.enum !== undefined && !schema.enum.includes(value as string | number)) err('enum');
  return errors;
}
