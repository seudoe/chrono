import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../i18n/I18nProvider.js';
import { CounterStrip } from './CounterStrip.js';
import {
  type Counters,
  nextTrackerItem,
  type TrackerLinkedItem,
  trackerProgress,
} from './model.js';
import { TrackerCard } from './TrackerCard.js';

const COUNTERS: Counters = { now: 1, active: 4, upcoming: 2, overdue: 3, today: 0 };
const ITEMS: TrackerLinkedItem[] = [
  { id: 'a', title: 'Register', status: 'completed', when: 'Mon 6 Jan' },
  { id: 'b', title: 'Old form', status: 'cancelled' },
  { id: 'c', title: 'Admit card', status: 'planned', when: 'Tue 14 Jan', role: 'Admit card' },
  { id: 'd', title: 'Exam day', status: 'planned' },
];

function wrap(ui: ReactElement) {
  return render(<I18nProvider locale="en-US">{ui}</I18nProvider>);
}

describe('model helpers', () => {
  it('drops cancelled items from the total and finds the next open item', () => {
    expect(trackerProgress(ITEMS)).toEqual({ done: 1, total: 3 });
    expect(nextTrackerItem(ITEMS)?.id).toBe('c');
    expect(nextTrackerItem([ITEMS[0]!, ITEMS[1]!])).toBeUndefined();
  });
});

describe('CounterStrip', () => {
  it('names each counter in full and reports the selected kind', async () => {
    const onSelect = vi.fn();
    wrap(<CounterStrip counters={COUNTERS} onSelect={onSelect} />);
    const list = screen.getByRole('list', { name: 'Overview' });
    expect(within(list).getAllByRole('button')).toHaveLength(5);
    expect(screen.getByRole('button', { name: '1 item happening now' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '0 items today' })).toBeTruthy();
    const overdue = screen.getByRole('button', { name: '3 overdue items' });
    expect(overdue.getAttribute('data-alert')).toBe('true');
    expect(screen.getByText('overdue items')).toBeTruthy();
    await userEvent.click(overdue);
    expect(onSelect).toHaveBeenCalledWith('overdue');
  });

  it('hides short labels when condensed and only alerts on overdue above zero', () => {
    wrap(<CounterStrip counters={{ ...COUNTERS, overdue: 0 }} onSelect={vi.fn()} condensed />);
    expect(screen.queryByText('overdue items')).toBeNull();
    expect(
      screen.getByRole('button', { name: '0 overdue items' }).getAttribute('data-alert'),
    ).toBeNull();
  });
});

describe('TrackerCard', () => {
  it('shows progress, the next item, the stale note and opens items', async () => {
    const onOpenItem = vi.fn();
    wrap(
      <TrackerCard
        title="GATE 2027"
        status="planned"
        items={ITEMS}
        staleSince="12 Dec"
        onOpenItem={onOpenItem}
      />,
    );
    const card = screen.getByRole('article', { name: 'GATE 2027' });
    expect(within(card).getByRole('heading', { name: 'GATE 2027' })).toBeTruthy();
    expect(within(card).getByRole('progressbar').getAttribute('aria-valuetext')).toBe('1 of 3');
    expect(within(card).getByRole('note').textContent).toContain('No updates since 12 Dec');
    expect(within(card).getByText('Next: Admit card')).toBeTruthy();
    const steps = within(within(card).getByRole('list', { name: 'Linked items' })).getAllByRole(
      'listitem',
    );
    expect(steps[2]?.getAttribute('aria-current')).toBe('step');
    expect(steps[2]?.textContent).toContain('Tue 14 Jan · Admit card');
    await userEvent.click(within(card).getByRole('button', { name: 'Exam day' }));
    expect(onOpenItem).toHaveBeenCalledWith('d');
  });

  it('reports all done without buttons, stale note or timeline when empty', () => {
    wrap(<TrackerCard title="Done" status="completed" items={[ITEMS[0]!]} />);
    expect(screen.getByText('Nothing left to do')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByRole('note')).toBeNull();
    wrap(<TrackerCard title="Empty" status="planned" items={[]} />);
    const empty = screen.getByRole('article', { name: 'Empty' });
    expect(within(empty).queryByRole('list')).toBeNull();
    expect(within(empty).getByRole('progressbar').getAttribute('aria-valuetext')).toBe('0 of 0');
  });
});
