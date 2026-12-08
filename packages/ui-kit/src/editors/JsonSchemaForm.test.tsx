import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../i18n/I18nProvider.js';
import { JsonSchemaForm } from './JsonSchemaForm.js';
import type { JsonSchema, JsonValue } from './json-schema.js';

const SCHEMA: JsonSchema = {
  type: 'object',
  required: ['name'],
  properties: {
    name: { type: 'string', title: 'Name', minLength: 2 },
    count: { type: 'integer', title: 'Count', minimum: 0 },
    on: { type: 'boolean', title: 'Enabled' },
    mode: { type: 'string', title: 'Mode', enum: ['fast', 'slow'] },
    tags: { type: 'array', title: 'Tags', items: { type: 'string' }, maxItems: 2 },
    nested: { type: 'object', title: 'Nested', properties: { x: { type: 'number' } } },
  },
};

function Harness({ initial, spy }: { initial: JsonValue; spy: (v: JsonValue) => void }) {
  const [v, setV] = useState(initial);
  return (
    <I18nProvider locale="en-US">
      <JsonSchemaForm
        schema={SCHEMA}
        value={v}
        onChange={(n) => {
          setV(n);
          spy(n);
        }}
      />
    </I18nProvider>
  );
}

describe('JsonSchemaForm', () => {
  it('edits each field type and shows errors only after touch', async () => {
    const spy = vi.fn();
    render(<Harness initial={{ name: 'ok', tags: ['a'] }} spy={spy} />);
    expect(screen.queryByText(/at least 2 characters/)).toBeNull();

    const name = screen.getByRole('textbox', { name: /^Name/ });
    await userEvent.clear(name);
    await userEvent.type(name, 'x');
    expect(screen.getByText('Must be at least 2 characters')).toBeTruthy();

    await userEvent.click(screen.getByRole('switch', { name: 'Enabled' }));
    await userEvent.click(screen.getByRole('button', { name: /Mode/ }));
    await userEvent.click(await screen.findByRole('option', { name: 'slow' }));
    await userEvent.type(screen.getByRole('textbox', { name: /^Count/ }), '3');
    await userEvent.tab();

    await userEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(screen.getByRole('button', { name: 'Add' }).hasAttribute('disabled')).toBe(true);
    await userEvent.click(screen.getByRole('button', { name: 'Remove Item 1' }));

    expect(screen.getByRole('group', { name: 'Nested' })).toBeTruthy();
    expect(spy.mock.lastCall?.[0]).toMatchObject({
      name: 'x',
      on: true,
      mode: 'slow',
      count: 3,
      tags: [''],
    });
  }, 15_000); // many sequential interactions; slow under full-suite load

  it('shows passed errors immediately', () => {
    render(
      <I18nProvider locale="en-US">
        <JsonSchemaForm
          schema={SCHEMA}
          value={{}}
          onChange={vi.fn()}
          errors={[
            { path: 'name', code: 'required' },
            { path: 'tags', code: 'minItems', params: { n: 1 } },
          ]}
        />
      </I18nProvider>,
    );
    expect(screen.getByText('Required')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toBe('Add at least 1 item');
  });

  it('renders a notice for unsupported schemas', () => {
    render(
      <I18nProvider locale="en-US">
        <JsonSchemaForm
          schema={{ type: 'array', items: { type: 'number' } }}
          value={{}}
          onChange={vi.fn()}
        />
      </I18nProvider>,
    );
    expect(screen.getByText('This setting can’t be edited here.')).toBeTruthy();
  });
});
