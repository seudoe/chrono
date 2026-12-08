import type { Meta, StoryObj } from '@storybook/react-vite';
import type { ComponentType, ReactElement } from 'react';
import { expect, fn, userEvent, within } from 'storybook/test';
import { AccessTraceView } from './AccessTraceView.js';
import { EscalationDialog } from './EscalationDialog.js';
import { ExtensionViewFrame } from './ExtensionViewFrame.js';
import { IdentityBlock } from './IdentityBlock.js';
import { InstallConsentDialog } from './InstallConsentDialog.js';
import type { CapabilityGroup, ExtensionIdentity } from './model.js';
import { PermissionRequestDialog } from './PermissionRequestDialog.js';

const ID: ExtensionIdentity = {
  id: 'acme.exams',
  displayName: 'Exam Sync',
  version: '1.2.0',
  source: 'file',
};
const NET: CapabilityGroup = {
  id: 'net',
  label: 'Connect to: codeforces.com',
  detail: 'Fetches contest dates',
};
const READ: CapabilityGroup = { id: 'read', label: 'Read your Examinations calendar' };
const NOTIFY: CapabilityGroup = { id: 'notify', label: 'Show notifications' };

const meta: Meta = {
  title: 'Trusted',
  decorators: [
    (Story: ComponentType): ReactElement => (
      <div style={{ inlineSize: '36rem' }}>
        <Story />
      </div>
    ),
  ],
};
export default meta;
type Story = StoryObj;

export const Identity: Story = {
  render: () => <IdentityBlock identity={{ ...ID, source: 'marketplace' }} />,
};

export const InstallUnsigned: Story = {
  render: () => (
    <InstallConsentDialog
      isOpen
      identity={ID}
      capabilities={[NET, READ, NOTIFY]}
      transmissions={['codeforces.com']}
      platforms={['Windows', 'macOS', 'Linux']}
      fileHash="sha256:0123456789abcdef0123456789abcdef"
      isSigned={false}
      onConfirm={fn()}
      onCancel={fn()}
    />
  ),
  play: async () => {
    const page = within(document.body);
    await expect(page.getByRole('status')).toHaveTextContent(/not signed/);
  },
};

const onAllow = fn();

export const PermissionRequest: Story = {
  render: () => (
    <PermissionRequestDialog
      isOpen
      identity={ID}
      reason="To add your exam dates to the calendar."
      directories={[
        { id: 'd1', path: 'Work/' },
        { id: 'd2', path: 'Examinations/' },
      ]}
      requestedLevel="read_basic"
      onAllow={onAllow}
      onDeny={fn()}
    />
  ),
  play: async () => {
    const page = within(document.body);
    await userEvent.click(page.getByRole('checkbox', { name: 'Examinations/' }));
    await userEvent.click(page.getByRole('button', { name: 'Allow' }));
    await expect(onAllow).toHaveBeenCalledWith({
      directoryIds: ['d2'],
      level: 'read_basic',
      duration: 'once',
    });
  },
};

export const Escalation: Story = {
  render: () => (
    <EscalationDialog
      isOpen
      identity={{ ...ID, version: '1.3.0' }}
      previous={[NET, READ]}
      next={[READ, NOTIFY]}
      onUpdate={fn()}
      onKeep={fn()}
    />
  ),
};

export const Traces: Story = {
  render: () => (
    <AccessTraceView
      traces={[
        { allowed: true, level: 'read_basic', step: 'ancestor', subject: 'Work/' },
        { allowed: false, level: 'delete', step: 'capability' },
        { allowed: false, level: 'update', step: 'default' },
      ]}
    />
  ),
};

export const Frame: Story = {
  render: () => (
    <ExtensionViewFrame identity={ID} onAction={fn()} isDevMode>
      <p>Extension content renders here.</p>
    </ExtensionViewFrame>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: 'View options' }));
    await expect(
      within(document.body).getByRole('menuitem', { name: 'Open developer tools' }),
    ).toBeInTheDocument();
  },
};
