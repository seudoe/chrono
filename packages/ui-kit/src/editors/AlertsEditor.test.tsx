import {
  instantFromEpochMs,
  type Alert,
  type AlertId,
  type IanaZone,
  type ItemId,
} from '@kalends/core';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../i18n/I18nProvider.js';
import { AlertsEditor } from './AlertsEditor.js';

const UTC = 'UTC' as IanaZone;
const ITEM = 'item-1' as ItemId;
const AT = instantFromEpochMs(Date.parse('2026-05-04T09:00:00Z'));

function alert(over: Partial<Alert> = {}): Alert {
  return {
    id: 'a1' as AlertId,
    itemId: ITEM,
    trigger: { type: 'relative', anchor: 'start', offset: '-PT15M' },
    source: 'user',
    channels: ['desktop'],
    persistent: false,
    enabled: true,
    ...over,
  } as Alert;
}

function Harness({
  initial,
  spy,
  onChangePolicy,
}: {
  initial: Alert[];
  spy: (v: Alert[]) => void;
  onChangePolicy?: (a: Alert) => void;
}) {
  const [value, setValue] = useState(initial);
  return (
    <I18nProvider locale="en-US">
      <AlertsEditor
        alerts={value}
        itemId={ITEM}
        zone={UTC}
        defaultAt={AT}
        newId={() => 'new' as AlertId}
        onChangePolicy={onChangePolicy}
        onChange={(v) => {
          spy(v);
          setValue(v);
        }}
      />
    </I18nProvider>
  );
}

const last = (spy: ReturnType<typeof vi.fn>): Alert[] => spy.mock.lastCall?.[0] as Alert[];

async function pick(trigger: RegExp, option: string) {
  await userEvent.click(screen.getByRole('button', { name: trigger }));
  await userEvent.click(await screen.findByRole('option', { name: option }));
}

describe('AlertsEditor', () => {
  it('adds a 15-minute alert and removes it', async () => {
    const spy = vi.fn();
    render(<Harness initial={[]} spy={spy} />);
    expect(screen.getByText('No alerts')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Add alert' }));
    expect(last(spy)[0]).toMatchObject({ id: 'new', source: 'user', enabled: true });
    expect(last(spy)[0]?.trigger).toMatchObject({ type: 'relative', anchor: 'start' });
    await userEvent.click(screen.getByRole('button', { name: 'Remove alert' }));
    expect(last(spy)).toEqual([]);
  });

  it('switches kind, toggles flags and anchor', async () => {
    const spy = vi.fn();
    render(<Harness initial={[alert()]} spy={spy} />);
    await userEvent.click(screen.getByRole('switch', { name: 'Keep until dismissed' }));
    expect(last(spy)[0]?.persistent).toBe(true);
    await userEvent.click(screen.getByRole('switch', { name: 'On' }));
    expect(last(spy)[0]?.enabled).toBe(false);
    await pick(/Relative to/, 'End');
    expect(last(spy)[0]?.trigger).toMatchObject({ anchor: 'end', offset: '-PT15M' });
    await pick(/When/, 'After');
    expect(last(spy)[0]?.trigger).toMatchObject({ anchor: 'end', offset: 'PT15M' });
    await userEvent.click(screen.getByRole('radio', { name: 'At a set time' }));
    expect(last(spy)[0]?.trigger).toEqual({ type: 'absolute', at: AT });
    await userEvent.click(screen.getByRole('radio', { name: 'Before or after' }));
    expect(last(spy)[0]?.trigger.type).toBe('relative');
  });

  it('shows policy alerts read-only with a change-policy action', async () => {
    const spy = vi.fn();
    const onChangePolicy = vi.fn();
    render(
      <Harness
        initial={[
          alert({ source: 'policy' }),
          alert({
            id: 'a2' as AlertId,
            source: 'extension',
            trigger: { type: 'absolute', at: AT },
          }),
        ]}
        spy={spy}
        onChangePolicy={onChangePolicy}
      />,
    );
    expect(screen.getByText(/Set by policy/)).toBeTruthy();
    expect(screen.getByText(/Set by an extension/)).toBeTruthy();
    expect(screen.queryByRole('switch')).toBeNull();
    await userEvent.click(screen.getAllByRole('button', { name: 'Change policy' })[0]!);
    expect(onChangePolicy).toHaveBeenCalledWith(expect.objectContaining({ source: 'policy' }));
  });

  it('shows an unexpressible offset as a summary', () => {
    render(
      <Harness
        initial={[
          alert({
            trigger: { type: 'relative', anchor: 'start', offset: '-PT1H30M' },
          } as Partial<Alert>),
        ]}
        spy={vi.fn()}
      />,
    );
    expect(screen.queryByRole('textbox', { name: 'Amount' })).toBeNull();
  });
});
