import type { IanaZone, PlainDate } from '@synqroy/core';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { type ReactNode, useState } from 'react';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import { at, timed } from './calendar/fixtures.js';
import { ScheduleList } from './calendar/ScheduleList.js';
import { CalendarProvider } from './calendar/settings.js';
import { RecurrenceScopeDialog } from './editors/RecurrenceScopeDialog.js';

/** The §25.8 acceptance scenarios not covered by a component's own stories. */
interface ScenarioArgs {
  readonly onApply: (scope: string) => void;
  readonly onOpenEntry: (entry: unknown) => void;
}

const meta: Meta<ScenarioArgs> = { title: 'Acceptance/Scenarios' };
export default meta;
type Story = StoryObj<ScenarioArgs>;

const NY = 'America/New_York' as IanaZone;

/** Presses Tab until the focused element matches, so the test does not hard-code tab order. */
async function tabTo(match: (el: Element) => boolean): Promise<Element> {
  for (let i = 0; i < 12; i += 1) {
    await userEvent.tab();
    const el = document.activeElement;
    if (el && match(el)) return el;
  }
  throw new Error('focus never reached the expected element');
}

function ScopeScenario({ onApply }: { onApply: (scope: string) => void }): ReactNode {
  const [open, setOpen] = useState(true);
  return (
    <RecurrenceScopeDialog
      isOpen={open}
      onOpenChange={setOpen}
      onApply={onApply}
      isFirst={false}
      exceptionsAfter={0}
      exceptionsTotal={0}
    />
  );
}

/** Scenario: edit one occurrence of a recurring item using only the keyboard. */
export const EditOneOccurrence: Story = {
  args: { onApply: fn() },
  render: (args) => <ScopeScenario onApply={args.onApply} />,
  play: async ({ args }) => {
    const body = within(document.body);
    await body.findByRole('dialog', { name: 'Change recurring item' });
    await tabTo((el) => el.getAttribute('type') === 'radio');
    // Move away from the default and back, so the choice is made by keyboard.
    await userEvent.keyboard('{ArrowDown}');
    await expect(body.getByRole('radio', { name: 'This and following' })).toBeChecked();
    await userEvent.keyboard('{ArrowUp}');
    await expect(body.getByRole('radio', { name: 'This occurrence' })).toBeChecked();
    await tabTo((el) => el.textContent === 'Apply');
    await userEvent.keyboard('{Enter}');
    await expect(args.onApply).toHaveBeenCalledWith('this');
  },
};

const DAY = '2026-03-10' as PlainDate;
const ENTRIES = [
  timed('standup', `${DAY}T09:00`, `${DAY}T09:15`, NY, {
    title: 'Weekly standup with the platform and design teams',
    isRecurring: true,
  }),
  timed('focus', `${DAY}T13:00`, `${DAY}T15:00`, NY, { title: 'Focus time' }),
];

/** Scenario: 200% text at 320 CSS px reflows into one column without sideways scrolling. */
export const LargeTextNarrow: Story = {
  args: { onOpenEntry: fn() },
  render: (args) => (
    <CalendarProvider settings={{ zone: NY, hourCycle: 'h12' }}>
      <div
        data-testid="viewport"
        style={{
          inlineSize: '320px',
          blockSize: '40rem',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        <ScheduleList
          startDate={DAY}
          days={1}
          entries={ENTRIES}
          label="Schedule"
          now={at(`${DAY}T08:00`, NY)}
          onOpenEntry={args.onOpenEntry}
        />
      </div>
    </CalendarProvider>
  ),
  play: async ({ canvasElement, args }) => {
    const root = document.documentElement;
    const before = root.style.fontSize;
    root.style.fontSize = '200%';
    try {
      const c = within(canvasElement);
      const viewport = c.getByTestId('viewport');
      const region = c.getByRole('region', { name: 'Schedule' });
      await waitFor(() => expect(viewport.scrollWidth).toBeLessThanOrEqual(viewport.clientWidth));
      await expect(region.scrollWidth).toBeLessThanOrEqual(region.clientWidth);
      await tabTo((el) => el.tagName === 'BUTTON' && el.textContent.includes('Weekly standup'));
      await userEvent.keyboard('{Enter}');
      await expect(args.onOpenEntry).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'standup' }),
      );
    } finally {
      root.style.fontSize = before;
    }
  },
};
