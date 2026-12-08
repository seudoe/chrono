import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, fn, screen, userEvent, waitFor, within } from 'storybook/test';
import type { ItemColorId } from '../tokens/tokens.generated.js';
import { Button, IconButton, ToggleIconButton } from './Button.js';
import { Checkbox, RadioGroup, SegmentedControl, Slider, Switch } from './Choices.js';
import { ColorSwatchPicker } from './ColorSwatchPicker.js';
import { Field } from './Field.js';
import { ComboBox, Select } from './Select.js';
import { TagInput } from './TagInput.js';
import { NumberField, TextArea, TextField } from './TextField.js';

const meta: Meta = { title: 'Forms/Controls' };
export default meta;
type Story = StoryObj;

const stack = { display: 'grid', gap: 'var(--space-6)', maxInlineSize: '24rem' } as const;
const row = {
  display: 'flex',
  flexWrap: 'wrap',
  gap: 'var(--space-4)',
  alignItems: 'center',
} as const;

export const Buttons: StoryObj<{ onPress: () => void }> = {
  args: { onPress: fn() },
  render: (args) => (
    <div style={row}>
      <Button variant="primary" icon="plus" onPress={args.onPress}>
        Create item
      </Button>
      <Button variant="secondary">Cancel</Button>
      <Button variant="ghost">Show details</Button>
      <Button variant="danger">Delete directory</Button>
      <Button variant="primary" isDisabled>
        Save
      </Button>
      <IconButton icon="settings" label="Settings" />
      <ToggleIconButton icon="list-checks" label="Show completed" />
    </div>
  ),
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const create = canvas.getByRole('button', { name: 'Create item' });
    create.focus();
    await userEvent.keyboard('{Enter}');
    await userEvent.keyboard(' ');
    await expect(args.onPress).toHaveBeenCalledTimes(2);
    // Icon-only buttons are named by their label, and the label shows as a tooltip on focus.
    await userEvent.tab();
    await userEvent.tab();
    await userEvent.tab();
    await userEvent.tab();
    await expect(canvas.getByRole('button', { name: 'Settings' })).toHaveFocus();
    await waitFor(() => expect(screen.getByRole('tooltip')).toHaveTextContent('Settings'));
    const toggle = canvas.getByRole('button', { name: 'Show completed' });
    await userEvent.click(toggle);
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  },
};

function PendingDemo() {
  const [pending, setPending] = useState(false);
  return (
    <Button
      variant="primary"
      isPending={pending}
      onPress={() => {
        setPending(true);
      }}
    >
      Save changes
    </Button>
  );
}

/** A pending button keeps its width and focus; the label is hidden under a spinner. */
export const PendingButton: Story = {
  render: () => <PendingDemo />,
  play: async ({ canvasElement }) => {
    const button = within(canvasElement).getByRole('button', { name: 'Save changes' });
    const before = button.getBoundingClientRect().width;
    await userEvent.click(button);
    await waitFor(() => expect(button).toHaveAttribute('data-pending', 'true'));
    await expect(button.getBoundingClientRect().width).toBe(before);
    await expect(button).toHaveFocus();
  },
};

export const TextFields: Story = {
  render: () => (
    <div style={stack}>
      <TextField label="Title" description="Shown in every view." isRequired />
      <TextField label="Location" placeholder="Room or link" />
      <TextField
        label="Directory name"
        defaultValue="Semester/5"
        errorMessage="A name can't contain “/”."
      />
      <TextArea label="Notes" />
      <NumberField label="Repeat every" defaultValue={2} minValue={1} maxValue={99} />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const title = canvas.getByRole('textbox', { name: /Title/ });
    await expect(title).toBeRequired();
    await expect(title).toHaveAccessibleDescription('Shown in every view.');
    const name = canvas.getByRole('textbox', { name: 'Directory name' });
    await expect(name).toHaveAttribute('aria-invalid', 'true');
    await expect(name).toHaveAccessibleDescription(/can't contain/);
    // The text area grows with its content.
    const notes = canvas.getByRole('textbox', { name: 'Notes' });
    const h0 = notes.getBoundingClientRect().height;
    await userEvent.type(notes, 'one{Enter}two{Enter}three{Enter}four{Enter}five{Enter}six');
    await expect(notes.getBoundingClientRect().height).toBeGreaterThan(h0);
    // Number field: arrow keys step; the steppers are labelled by React Aria.
    const every = canvas.getByRole('textbox', { name: 'Repeat every' });
    await userEvent.click(every);
    await userEvent.keyboard('{ArrowUp}{ArrowUp}');
    await expect(every).toHaveValue('4');
    await expect(canvas.getByRole('button', { name: /Increase/ })).toBeInTheDocument();
  },
};

const TYPES = [
  {
    id: 'event',
    label: 'Event',
    description: 'Something that happens at a time.',
    icon: 'type-event',
  },
  {
    id: 'deadline',
    label: 'Deadline',
    description: 'A moment something is due.',
    icon: 'type-deadline',
  },
  {
    id: 'task',
    label: 'Task',
    description: 'Work to do, optionally scheduled.',
    icon: 'type-task',
  },
] as const;

const ZONES = [
  { id: 'Europe/London', label: 'London' },
  { id: 'Asia/Kolkata', label: 'Kolkata' },
  { id: 'America/New_York', label: 'New York' },
  { id: 'Australia/Lord_Howe', label: 'Lord Howe' },
];

export const SelectAndComboBox: Story = {
  render: () => (
    <div style={stack}>
      <Select label="Type" options={TYPES} defaultValue="event" />
      <ComboBox label="Time zone" options={ZONES} />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const trigger = canvas.getByRole('button', { name: /Type/ });
    trigger.focus();
    await userEvent.keyboard('{ArrowDown}');
    const listbox = await screen.findByRole('listbox');
    await userEvent.keyboard('{ArrowDown}{Enter}');
    await waitFor(() => expect(listbox).not.toBeInTheDocument());
    await expect(trigger).toHaveTextContent('Deadline');
    await expect(trigger).toHaveFocus();
    // Combobox filters as you type and says when nothing matches.
    const zone = canvas.getByRole('combobox', { name: 'Time zone' });
    await userEvent.type(zone, 'kol');
    const options = await screen.findAllByRole('option');
    await expect(options.map((o) => o.textContent)).toEqual(['Kolkata']);
    await userEvent.keyboard('{ArrowDown}{Enter}');
    await expect(zone).toHaveValue('Kolkata');
    await userEvent.clear(zone);
    await userEvent.type(zone, 'zzz');
    await expect(await screen.findByText('No matches')).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
  },
};

function ChoicesDemo() {
  const [view, setView] = useState<'day' | 'week' | 'month'>('week');
  return (
    <div style={stack}>
      <Checkbox defaultSelected>Show weekends</Checkbox>
      <Checkbox isIndeterminate>Career (some subdirectories shown)</Checkbox>
      <Switch defaultSelected>Show week numbers</Switch>
      <RadioGroup
        label="When the day doesn't exist"
        defaultValue="omit"
        options={[
          { id: 'omit', label: 'Skip that month' },
          { id: 'backward', label: 'Use the last day of the month' },
          { id: 'forward', label: 'Use the first day of the next month' },
        ]}
      />
      <SegmentedControl
        label="View"
        value={view}
        onChange={setView}
        segments={[
          { id: 'day', label: 'Day' },
          { id: 'week', label: 'Week' },
          { id: 'month', label: 'Month' },
        ]}
      />
      <Slider label="Snap to" defaultValue={15} minValue={5} maxValue={30} step={5} />
    </div>
  );
}

export const Choices: Story = {
  render: () => <ChoicesDemo />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('checkbox', { name: /Career/ })).toBePartiallyChecked();
    const weekends = canvas.getByRole('checkbox', { name: 'Show weekends' });
    await userEvent.click(weekends);
    await expect(weekends).not.toBeChecked();
    const sw = canvas.getByRole('switch', { name: 'Show week numbers' });
    sw.focus();
    await userEvent.keyboard(' ');
    await expect(sw).not.toBeChecked();
    // Radio: arrow keys move the selection.
    const omit = canvas.getByRole('radio', { name: 'Skip that month' });
    omit.focus();
    await userEvent.keyboard('{ArrowDown}');
    await expect(canvas.getByRole('radio', { name: /last day/ })).toBeChecked();
    // Segmented control: arrows move focus, Space selects; there is always one selection.
    const week = canvas.getByRole('radio', { name: 'Week' });
    week.focus();
    await userEvent.keyboard('{ArrowRight} ');
    await expect(canvas.getByRole('radio', { name: 'Month' })).toBeChecked();
    await userEvent.keyboard(' ');
    await expect(canvas.getByRole('radio', { name: 'Month' })).toBeChecked();
    // Slider steps by 5 with arrow keys.
    const slider = canvas.getByRole('slider', { name: 'Snap to' });
    slider.focus();
    await userEvent.keyboard('{ArrowRight}');
    await expect(slider).toHaveValue('20');
  },
};

function TagDemo() {
  const [tags, setTags] = useState<readonly string[]>(['Work']);
  return (
    <div style={stack}>
      <TagInput
        label="Tags"
        value={tags}
        onChange={setTags}
        suggestions={['Work', 'Exams', 'Gym', 'Internship']}
      />
    </div>
  );
}

export const Tags: Story = {
  render: () => <TagDemo />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const input = canvas.getByRole('combobox', { name: 'Tags' });
    await userEvent.type(input, 'Reading{Enter}');
    // Adding a tag closes the suggestions (they don't pop open on the now-empty input).
    await waitFor(() => expect(input).toHaveAttribute('aria-expanded', 'false'));
    await expect(canvas.getByRole('row', { name: 'Reading' })).toBeInTheDocument();
    await expect(input).toHaveValue('');
    // Case-insensitive duplicate guard, announced.
    await userEvent.type(input, 'work{Enter}');
    await expect(canvas.getByText('“work” is already added.')).toBeInTheDocument();
    await expect(canvas.getAllByRole('row')).toHaveLength(2);
    // A suggestion can be picked with the keyboard.
    await userEvent.clear(input);
    await userEvent.type(input, 'gy');
    await screen.findByRole('option', { name: 'Gym' });
    await userEvent.keyboard('{ArrowDown}{Enter}');
    await expect(canvas.getByRole('row', { name: 'Gym' })).toBeInTheDocument();
    // Remove buttons are named after their tag.
    await userEvent.click(canvas.getByRole('button', { name: 'Remove Work' }));
    await expect(canvas.queryByRole('row', { name: 'Work' })).not.toBeInTheDocument();
  },
};

function SwatchDemo() {
  const [color, setColor] = useState<ItemColorId>('blue');
  return (
    <div style={stack}>
      <ColorSwatchPicker label="Colour" value={color} onChange={setColor} />
      <output>{color}</output>
    </div>
  );
}

export const ColorSwatches: Story = {
  render: () => <SwatchDemo />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const blue = canvas.getByRole('option', { name: 'Blue' });
    await expect(blue).toHaveAttribute('aria-selected', 'true');
    blue.focus();
    await userEvent.keyboard('{ArrowRight}{Enter}');
    await expect(canvas.getByRole('option', { name: 'Indigo' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await expect(canvas.getByRole('status')).toHaveTextContent('indigo');
  },
};

/** `Field` wires a custom control: label, description and error text via aria-describedby. */
export const CustomField: Story = {
  render: () => (
    <div style={stack}>
      <Field
        label="Start"
        description="In your time zone."
        errorMessage="Start must be before end."
        isRequired
      >
        {(aria) => <input {...aria} type="text" defaultValue="18:00" />}
      </Field>
    </div>
  ),
  play: async ({ canvasElement }) => {
    const input = within(canvasElement).getByRole('textbox', { name: /Start/ });
    await expect(input).toHaveAccessibleDescription('In your time zone. Start must be before end.');
    await expect(input).toHaveAttribute('aria-invalid', 'true');
    await expect(input).toHaveAttribute('aria-required', 'true');
  },
};
