import type {
  Alert,
  Directory,
  DirectoryId,
  IanaZone,
  ItemId,
  ItemTemporal,
  PlainDate,
  Recurrence,
} from '@kalends/core';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { type ComponentType, type ReactElement, type ReactNode, useState } from 'react';
import { expect, fn, userEvent, within } from 'storybook/test';
import { AlertsEditor } from './AlertsEditor.js';
import { DirectoryPicker } from './DirectoryPicker.js';
import type { JsonSchema, JsonValue } from './json-schema.js';
import { JsonSchemaForm } from './JsonSchemaForm.js';
import { AvailabilityPicker, PriorityPicker, SemanticTypePicker, StatusPicker } from './Pickers.js';
import { RecurrenceEditor } from './RecurrenceEditor.js';
import { RecurrenceScopeDialog } from './RecurrenceScopeDialog.js';
import { TemporalEditor } from './TemporalEditor.js';

const NY = 'America/New_York' as IanaZone;
const ITEM = 'item-1' as ItemId;

const meta: Meta = {
  title: 'Editors',
  decorators: [
    (Story: ComponentType): ReactElement => (
      <div style={{ inlineSize: '32rem' }}>
        <Story />
      </div>
    ),
  ],
};
export default meta;
type Story = StoryObj;

const settingsSchema: JsonSchema = {
  type: 'object',
  required: ['name'],
  properties: {
    name: { type: 'string', title: 'Display name', minLength: 2 },
    mode: { type: 'string', title: 'Mode', enum: ['fast', 'careful'], default: 'fast' },
    retries: { type: 'integer', title: 'Retries', minimum: 0, maximum: 5, default: 1 },
    enabled: { type: 'boolean', title: 'Enabled', default: true },
    tags: { type: 'array', title: 'Tags', items: { type: 'string' }, maxItems: 2 },
  },
};

function SchemaFormDemo(): ReactNode {
  const [value, setValue] = useState<JsonValue>({
    name: 'Kalends',
    mode: 'fast',
    retries: 1,
    enabled: true,
    tags: [],
  });
  return <JsonSchemaForm schema={settingsSchema} value={value} onChange={setValue} />;
}

export const SchemaForm: Story = {
  render: () => <SchemaFormDemo />,
  play: async ({ canvasElement }) => {
    const c = within(canvasElement);
    const name = c.getByRole('textbox', { name: /Display name/ });
    await userEvent.clear(name);
    await userEvent.type(name, 'x');
    await expect(await c.findByText('Must be at least 2 characters')).toBeVisible();
    const add = c.getByRole('button', { name: 'Add' });
    await userEvent.click(add);
    await userEvent.click(add);
    await expect(add).toBeDisabled();
  },
};

const alertsStart: Alert[] = [
  {
    id: 'a1',
    itemId: ITEM,
    trigger: { type: 'relative', anchor: 'start', offset: '-PT15M' },
    source: 'user',
    channels: ['desktop'],
    persistent: false,
    enabled: true,
  } as unknown as Alert,
];

function AlertsDemo(): ReactNode {
  const [alerts, setAlerts] = useState<readonly Alert[]>(alertsStart);
  return <AlertsEditor alerts={alerts} onChange={setAlerts} itemId={ITEM} zone={NY} hour12 />;
}
export const Alerts: Story = { render: () => <AlertsDemo /> };

function RecurrenceDemo(): ReactNode {
  const [value, setValue] = useState<Recurrence | undefined>(undefined);
  return (
    <RecurrenceEditor
      value={value}
      onChange={setValue}
      anchor={{ date: '2026-03-09' as PlainDate, zone: NY, allDay: false }}
    />
  );
}
export const RecurrenceRule: Story = { render: () => <RecurrenceDemo /> };

function TemporalDemo(): ReactNode {
  const [value, setValue] = useState<ItemTemporal>({
    shape: 'interval',
    start: '2026-03-09T14:00:00Z',
    startZone: NY,
    end: '2026-03-09T15:00:00Z',
    endZone: NY,
  } as unknown as ItemTemporal);
  return <TemporalEditor value={value} onChange={setValue} userZone={NY} hour12 />;
}
export const Temporal: Story = { render: () => <TemporalDemo /> };

const dirs = [
  { id: 'w', parentId: null, name: 'Work', kind: 'normal', hidden: false },
  { id: 'p', parentId: 'w', name: 'Projects', kind: 'normal', hidden: false },
  { id: 'm', parentId: null, name: 'Team (synced)', kind: 'mount', hidden: false },
] as unknown as Directory[];

function DirectoryDemo(): ReactNode {
  const [value, setValue] = useState<DirectoryId | null>('w' as DirectoryId);
  return (
    <DirectoryPicker
      directories={dirs}
      value={value}
      onChange={setValue}
      warnings={
        (value as string | null) === 'm' ? ['Members of Team will see this item.'] : undefined
      }
    />
  );
}
export const Directories: Story = { render: () => <DirectoryDemo /> };

function ScopeDemo(): ReactNode {
  const [open, setOpen] = useState(true);
  return (
    <RecurrenceScopeDialog
      isOpen={open}
      onOpenChange={setOpen}
      onApply={fn()}
      isFirst={false}
      exceptionsAfter={2}
      exceptionsTotal={3}
    />
  );
}
export const ScopeDialog: Story = { render: () => <ScopeDemo /> };

function PickersDemo(): ReactNode {
  const [type, setType] = useState<Parameters<typeof SemanticTypePicker>[0]['value']>('task');
  const [status, setStatus] = useState<Parameters<typeof StatusPicker>[0]['value']>('planned');
  const [avail, setAvail] = useState<Parameters<typeof AvailabilityPicker>[0]['value']>('busy');
  const [prio, setPrio] = useState<Parameters<typeof PriorityPicker>[0]['value']>(2);
  return (
    <div style={{ display: 'grid', gap: '1rem' }}>
      <SemanticTypePicker value={type} onChange={setType} />
      <StatusPicker type={type} value={status} onChange={setStatus} />
      <AvailabilityPicker value={avail} onChange={setAvail} />
      <PriorityPicker value={prio} onChange={setPrio} />
    </div>
  );
}
export const Pickers: Story = { render: () => <PickersDemo /> };
