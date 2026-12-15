import { instantFromEpochMs, type IanaZone, type ItemTemporal } from '@kalends/core';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../i18n/I18nProvider.js';
import { TemporalEditor } from './TemporalEditor.js';

const UTC = 'UTC' as IanaZone;
const at = (iso: string) => instantFromEpochMs(Date.parse(iso));

function Harness({ initial, spy }: { initial: ItemTemporal; spy: (v: ItemTemporal) => void }) {
  const [value, setValue] = useState(initial);
  return (
    <I18nProvider locale="en-US">
      <TemporalEditor
        value={value}
        userZone={UTC}
        onChange={(v) => {
          spy(v);
          setValue(v);
        }}
      />
    </I18nProvider>
  );
}

const moment: ItemTemporal = { shape: 'moment', at: at('2026-05-04T14:00:00Z'), zone: UTC };

async function typeTime(name: string, text: string) {
  const input = screen.getByRole('combobox', { name });
  await userEvent.clear(input);
  await userEvent.type(input, text);
  fireEvent.blur(input);
}

describe('TemporalEditor', () => {
  it('switches shapes', async () => {
    const spy = vi.fn();
    render(<Harness initial={moment} spy={spy} />);
    await userEvent.click(screen.getByRole('radio', { name: 'From – to' }));
    expect(spy).toHaveBeenLastCalledWith(expect.objectContaining({ shape: 'interval' }));
    expect(screen.getByRole('combobox', { name: 'End time' })).toBeTruthy();
    await userEvent.click(screen.getByRole('radio', { name: 'All day / days' }));
    expect(spy).toHaveBeenLastCalledWith(
      expect.objectContaining({ shape: 'calendar_period', startDate: '2026-05-04' }),
    );
  });

  it('edits a moment time and notes a DST gap', async () => {
    const spy = vi.fn();
    const ny = 'America/New_York' as IanaZone;
    render(
      <Harness initial={{ shape: 'moment', at: at('2026-03-08T06:00:00Z'), zone: ny }} spy={spy} />,
    );
    await typeTime('Time', '02:30');
    expect(screen.getByRole('status').textContent).toContain('03:30');
  });

  it('keeps the length when the interval start moves and flags a reversed end', async () => {
    const spy = vi.fn();
    render(
      <Harness
        initial={{
          shape: 'interval',
          start: at('2026-05-04T14:00:00Z'),
          startZone: UTC,
          end: at('2026-05-04T15:00:00Z'),
          endZone: UTC,
        }}
        spy={spy}
      />,
    );
    await typeTime('Start time', '16:00');
    expect(spy).toHaveBeenLastCalledWith(
      expect.objectContaining({
        start: at('2026-05-04T16:00:00Z'),
        end: at('2026-05-04T17:00:00Z'),
      }),
    );
    await typeTime('End time', '10:00');
    expect(screen.getByText('The end must be after the start.')).toBeTruthy();
  });

  it('toggles a separate end zone', async () => {
    const spy = vi.fn();
    render(<Harness initial={moment} spy={spy} />);
    await userEvent.click(screen.getByRole('radio', { name: 'From – to' }));
    await userEvent.click(screen.getByRole('switch', { name: 'Different end time zone' }));
    expect(screen.getByRole('combobox', { name: 'End time zone' })).toBeTruthy();
    await userEvent.click(screen.getByRole('switch', { name: 'Different end time zone' }));
    expect(screen.queryByRole('combobox', { name: 'End time zone' })).toBeNull();
  });
});
