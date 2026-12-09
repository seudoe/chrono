import { type ReactNode, useMemo, useState } from 'react';
import { Button, IconButton } from '../forms/Button.js';
import { Switch } from '../forms/Choices.js';
import { Select } from '../forms/Select.js';
import { NumberField, TextField } from '../forms/TextField.js';
import { useI18n } from '../i18n/I18nProvider.js';
import type { Translate } from '../i18n/translator.js';
import { cx } from '../utils/props.js';
import styles from './editors.module.css';
import {
  type JsonObject,
  type JsonSchema,
  type JsonValue,
  type SchemaError,
  isSupported,
  validate,
} from './json-schema.js';

export interface JsonSchemaFormProps {
  /** Root schema; normally `type: 'object'` (extension and app settings). */
  readonly schema: JsonSchema;
  readonly value: JsonValue;
  readonly onChange: (value: JsonValue) => void;
  /**
   * Errors to show, e.g. from a save attempt. When omitted the form validates itself and shows
   * errors only for fields the user has changed.
   */
  readonly errors?: readonly SchemaError[] | undefined;
  /** Label for a non-object root schema. */
  readonly label?: string | undefined;
  readonly className?: string | undefined;
}

/** Renders a settings form from the JSON Schema subset in `json-schema.ts` (spec §6). */
export function JsonSchemaForm({
  schema,
  value,
  onChange,
  errors,
  label,
  className,
}: JsonSchemaFormProps): ReactNode {
  const { t } = useI18n();
  const [touched, setTouched] = useState<ReadonlySet<string>>(new Set());
  const own = useMemo(() => validate(schema, value), [schema, value]);
  const shown = errors ?? own.filter((e) => touched.has(e.path) || touchedPrefix(touched, e.path));

  if (!isSupported(schema)) return <p className={styles.muted}>{t('schemaForm.unsupported')}</p>;

  const ctx: FieldCtx = {
    t,
    errorFor: (path) => {
      const e = shown.find((x) => x.path === path);
      return e === undefined ? undefined : errorText(t, e);
    },
    touch: (path) => {
      setTouched((prev) => (prev.has(path) ? prev : new Set(prev).add(path)));
    },
  };
  return (
    <div className={cx(styles.stack, className)}>
      {renderField(ctx, schema, value, onChange, '', label ?? schema.title ?? '', false)}
    </div>
  );
}

interface FieldCtx {
  readonly t: Translate;
  readonly errorFor: (path: string) => string | undefined;
  readonly touch: (path: string) => void;
}

/** A changed array also reveals its items' errors ("tags" covers "tags.1"). */
function touchedPrefix(touched: ReadonlySet<string>, path: string): boolean {
  const dot = path.lastIndexOf('.');
  return dot > 0 && touched.has(path.slice(0, dot)) && /^\d+$/.test(path.slice(dot + 1));
}

export function errorText(t: Translate, e: SchemaError): string {
  return t(`schemaForm.error.${e.code}`, e.params);
}

function isObject(v: JsonValue | undefined): v is JsonObject {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function renderField(
  ctx: FieldCtx,
  schema: JsonSchema,
  value: JsonValue | undefined,
  set: (v: JsonValue) => void,
  path: string,
  label: string,
  isRequired: boolean,
): ReactNode {
  const { t } = ctx;
  const change = (v: JsonValue): void => {
    ctx.touch(path);
    set(v);
  };
  const common = {
    label,
    description: schema.description,
    errorMessage: ctx.errorFor(path),
    isRequired,
  };

  if (schema.enum !== undefined) {
    const opts = schema.enum.map((o) => ({
      id: String(o),
      label: schema.enumLabels?.[String(o)] ?? String(o),
    }));
    return (
      <Select
        key={path}
        {...common}
        options={opts}
        value={
          value === null || value === undefined || typeof value === 'object' ? null : String(value)
        }
        onChange={(k) => {
          const hit = schema.enum?.find((o) => String(o) === k);
          if (hit !== undefined) change(hit);
        }}
      />
    );
  }

  switch (schema.type) {
    case 'string':
      return (
        <TextField
          key={path}
          {...common}
          value={typeof value === 'string' ? value : ''}
          onChange={change}
        />
      );
    case 'number':
    case 'integer':
      return (
        <NumberField
          key={path}
          {...common}
          value={typeof value === 'number' ? value : Number.NaN}
          onChange={(n) => {
            change(Number.isNaN(n) ? null : n);
          }}
          {...(schema.minimum === undefined ? {} : { minValue: schema.minimum })}
          {...(schema.maximum === undefined ? {} : { maxValue: schema.maximum })}
          {...(schema.type === 'integer' ? { step: 1 } : {})}
        />
      );
    case 'boolean':
      return (
        <Switch key={path} isSelected={value === true} onChange={change}>
          {label}
        </Switch>
      );
    case 'array': {
      const items = Array.isArray(value) ? (value as readonly JsonValue[]) : [];
      const itemSchema = schema.items ?? { type: 'string' };
      const full = schema.maxItems !== undefined && items.length >= schema.maxItems;
      const err = ctx.errorFor(path);
      return (
        <fieldset key={path} className={styles.fieldset}>
          <legend className={styles.legend}>{label}</legend>
          {schema.description === undefined ? null : (
            <p className={styles.muted}>{schema.description}</p>
          )}
          <ul className={styles.list}>
            {items.map((item, i) => {
              const itemLabel = t('schemaForm.item', { n: i + 1 });
              return (
                <li key={i} className={cx(styles.listItem, styles.row)}>
                  <div className={styles.grow}>
                    {renderField(
                      ctx,
                      itemSchema,
                      item,
                      (v) => {
                        set(items.map((x, j) => (j === i ? v : x)));
                      },
                      `${path}.${String(i)}`,
                      itemLabel,
                      false,
                    )}
                  </div>
                  <IconButton
                    icon="trash"
                    label={t('schemaForm.removeItem', { label: itemLabel })}
                    onPress={() => {
                      change(items.filter((_, j) => j !== i));
                    }}
                  />
                </li>
              );
            })}
          </ul>
          <Button
            variant="secondary"
            icon="plus"
            isDisabled={full}
            onPress={() => {
              set([...items, '']);
            }}
          >
            {t('schemaForm.addItem')}
          </Button>
          {err === undefined ? null : (
            <p role="alert" className={styles.warning}>
              {err}
            </p>
          )}
        </fieldset>
      );
    }
    case 'object': {
      const obj = isObject(value) ? value : {};
      const fields = Object.entries(schema.properties ?? {}).map(([k, child]) =>
        renderField(
          ctx,
          child,
          obj[k],
          (v) => {
            set({ ...obj, [k]: v });
          },
          path === '' ? k : `${path}.${k}`,
          child.title ?? k,
          schema.required?.includes(k) === true,
        ),
      );
      if (path === '') return fields;
      return (
        <fieldset key={path} className={styles.fieldset}>
          <legend className={styles.legend}>{label}</legend>
          <div className={styles.stack}>{fields}</div>
        </fieldset>
      );
    }
  }
}
