import {
  instantFromEpochMs,
  type IanaZone,
  type Item,
  type ItemId,
  type PlainDate,
  type Recurrence,
} from '@synqroy/core';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../i18n/I18nProvider.js';
import { RecurrenceEditor } from './RecurrenceEditor.js';
import type { Anchor } from './recurrence-model.js';

const UTC = 'UTC' as IanaZone;
const ANCHOR: Anchor = { date: '2026-05-04' as PlainDate, zone: UTC, allDay: false };
const START = instantFromEpochMs(Date.parse('2026-05-04T09:00:00Z'));
const SERIES = {
  id: 'item-1' as ItemId,
  title: 'Standup',
  temporal: { shape: 'moment', at: START, zone: UTC },
} as unknown as Item;

type Spy = (v: Recurrence | undefined) => void;

function Harness({
  initial,
  spy,
  series,
}: {
  initial: Recurrence | undefined;
  spy: Spy;
  series?: Item;
}) {
  const [value, setValue] = useState(initial);
  return (
    <I18nProvider locale="en-US">
      <RecurrenceEditor
        value={value}
        anchor={ANCHOR}
        series={series}
        previewFrom={instantFromEpochMs(Date.parse('2026-05-01T00:00:00Z'))}
        onChange={(v) => {
          spy(v);
          setValue(v);
        }}
      />
    </I18nProvider>
  );
}

async function pick(trigger: RegExp, option: string | RegExp): Promise<void> {
  await userEvent.click(screen.getByRole('button', { name: trigger }));
  await userEvent.click(await screen.findByRole('option', { name: option }));
}

const lastRule = (spy: ReturnType<typeof vi.fn<Spy>>): string => {
  const v = spy.mock.lastCall?.[0];
  return v?.kind === 'rule' ? v.rrule : '';
};

describe('RecurrenceEditor', () => {
  it('applies presets and clears back to none', async () => {
    const spy = vi.fn<Spy>();
    render(<Harness initial={undefined} spy={spy} />);
    await pick(/Repeat/, 'Daily');
    expect(lastRule(spy)).toMatch(/FREQ=DAILY/);
    expect(screen.getAllByText('Daily').length).toBeGreaterThan(0);
    await pick(/Repeat/, 'Does not repeat');
    expect(spy.mock.lastCall?.[0]).toBeUndefined();
  });

  it('edits a custom rule: unit, weekdays, ends', async () => {
    const spy = vi.fn<Spy>();
    render(<Harness initial={undefined} spy={spy} />);
    await pick(/Repeat/, 'Custom…');
    expect(spy).toHaveBeenCalled();
    await pick(/Unit/, /^weeks?$/);
    expect(lastRule(spy)).toMatch(/FREQ=WEEKLY/);
    const days = screen.getByRole('group', { name: 'Repeat on' });
    await userEvent.click(within(days).getByRole('checkbox', { name: 'Wed' }));
    expect(lastRule(spy)).toMatch(/BYDAY=.*WE/);
    await userEvent.click(screen.getByRole('radio', { name: 'After' }));
    expect(lastRule(spy)).toMatch(/COUNT=/);
    expect(screen.getByRole('textbox', { name: 'occurrences' })).toBeDefined();
    await userEvent.click(screen.getByRole('radio', { name: 'On date' }));
    expect(lastRule(spy)).toMatch(/UNTIL=/);
    await userEvent.click(screen.getByRole('radio', { name: 'Never' }));
    expect(lastRule(spy)).not.toMatch(/UNTIL|COUNT/);
    await pick(/Unit/, /^months?$/);
    expect(screen.getByRole('button', { name: /On day 4/ })).toBeDefined();
    await userEvent.click(screen.getByRole('button', { name: 'Edit as text' }));
    expect(screen.getByRole('textbox', { name: /RRULE/ })).toBeDefined();
  });

  it('falls back to raw text for rules the form cannot show', async () => {
    const spy = vi.fn<Spy>();
    const initial: Recurrence = { kind: 'rule', rrule: 'FREQ=MONTHLY;BYDAY=MO,TU;BYSETPOS=-1' };
    render(<Harness initial={initial} spy={spy} />);
    const box = screen.getByRole('textbox', { name: /RRULE/ });
    expect(screen.getByText(/too detailed/)).toBeDefined();
    await userEvent.clear(box);
    await userEvent.type(box, 'FREQ=BOGUS');
    expect(screen.getByText(/This rule is not valid/)).toBeDefined();
    expect(spy).not.toHaveBeenCalled();
    await userEvent.clear(box);
    await userEvent.click(box);
    await userEvent.paste('FREQ=DAILY;INTERVAL=2');
    expect(lastRule(spy)).toBe('FREQ=DAILY;INTERVAL=2');
  });

  it('previews the next occurrences, or says there are none', () => {
    const { unmount } = render(
      <Harness initial={{ kind: 'rule', rrule: 'FREQ=DAILY' }} spy={vi.fn()} series={SERIES} />,
    );
    const preview = screen.getByRole('region', { name: 'Next occurrences' });
    expect(within(preview).getAllByRole('listitem')).toHaveLength(5);
    unmount();
    render(
      <Harness
        initial={{ kind: 'rule', rrule: 'FREQ=DAILY;UNTIL=20260430T000000Z' }}
        spy={vi.fn()}
        series={SERIES}
      />,
    );
    expect(screen.getByText('No upcoming occurrences')).toBeDefined();
  });
});
