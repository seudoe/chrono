import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../i18n/I18nProvider.js';
import { createTranslator } from '../i18n/translator.js';
import { AccessTraceView, formatTrace } from './AccessTraceView.js';
import { EscalationDialog } from './EscalationDialog.js';
import { ExtensionViewFrame } from './ExtensionViewFrame.js';
import { InstallConsentDialog } from './InstallConsentDialog.js';
import {
  type CapabilityGroup,
  diffCapabilities,
  type ExtensionIdentity,
  shortHash,
} from './model.js';
import { PermissionRequestDialog } from './PermissionRequestDialog.js';

const ID: ExtensionIdentity = {
  id: 'acme.exams',
  displayName: 'Exam Sync',
  version: '1.2.0',
  source: 'file',
};
const A: CapabilityGroup = { id: 'net', label: 'Connect to: codeforces.com' };
const B: CapabilityGroup = { id: 'read', label: 'Read your Examinations calendar' };
const C: CapabilityGroup = { id: 'notify', label: 'Show notifications' };
const HASH = 'sha256:0123456789abcdef0123456789abcdef';

function wrap(ui: ReactElement) {
  return render(<I18nProvider locale="en-US">{ui}</I18nProvider>);
}

describe('model helpers', () => {
  it('diffs capabilities by id', () => {
    const diff = diffCapabilities([A, B], [B, C]);
    expect(diff.added).toEqual([C]);
    expect(diff.removed).toEqual([A]);
    expect(diff.unchanged).toEqual([B]);
  });

  it('shortens long hashes and strips the algorithm prefix', () => {
    expect(shortHash(HASH)).toBe('01234567…cdef');
    expect(shortHash('sha256-abc')).toBe('abc');
  });
});

describe('formatTrace', () => {
  const { t } = createTranslator('en-US');
  it('explains every resolution step', () => {
    const cases = [
      [{ allowed: false, level: 'update', step: 'restriction' }, 'Denied: a global restriction'],
      [{ allowed: false, level: 'delete', step: 'capability' }, '“Delete items” is beyond'],
      [{ allowed: true, level: 'create', step: 'manager' }, 'Allowed: the directory manager'],
      [
        { allowed: false, level: 'read_full', step: 'explicit', subject: 'Exams/' },
        '“Exams/” denies “Read full details” for this extension; explicit rule',
      ],
      [
        { allowed: true, level: 'read_basic', step: 'ancestor', subject: 'Work/' },
        '“Work/” allows “Read basic details” for this extension; nearest',
      ],
      [{ allowed: false, level: 'move', step: 'default' }, 'denied by default'],
    ] as const;
    for (const [trace, text] of cases) expect(formatTrace(trace, t)).toContain(text);
  });

  it('renders a labelled list', () => {
    wrap(<AccessTraceView traces={[{ allowed: true, level: 'discover', step: 'manager' }]} />);
    const list = screen.getByRole('list', { name: 'Access decisions' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(1);
  });
});

describe('InstallConsentDialog', () => {
  it('shows identity, capabilities, short hash and unsigned warning', async () => {
    const onConfirm = vi.fn();
    wrap(
      <InstallConsentDialog
        isOpen
        identity={ID}
        capabilities={[A, B]}
        transmissions={[]}
        platforms={['Windows', 'macOS']}
        fileHash={HASH}
        isSigned={false}
        onConfirm={onConfirm}
        onCancel={vi.fn()}
      />,
    );
    expect(screen.getByRole('dialog', { name: 'Install Exam Sync?' })).toBeTruthy();
    expect(screen.getByText('acme.exams')).toBeTruthy();
    expect(screen.getByText(A.label)).toBeTruthy();
    expect(screen.getByText(/does not send data/)).toBeTruthy();
    expect(screen.getByText('01234567…cdef').getAttribute('title')).toBe(HASH);
    expect(screen.getByRole('status').textContent).toMatch(/not signed/);
    await userEvent.click(screen.getByRole('button', { name: 'Install' }));
    expect(onConfirm).toHaveBeenCalledOnce();
  });

  it('omits the warning for signed packages and lists transmissions', () => {
    wrap(
      <InstallConsentDialog
        isOpen
        identity={ID}
        capabilities={[A]}
        transmissions={['codeforces.com']}
        platforms={['Windows']}
        fileHash="abc"
        isSigned
        onConfirm={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.getByText('codeforces.com')).toBeTruthy();
  });
});

describe('PermissionRequestDialog', () => {
  const dirs = [
    { id: 'd1', path: 'Work/' },
    { id: 'd2', path: 'Examinations/' },
  ];
  function show(requested: string[] = []) {
    const onAllow = vi.fn();
    const onDeny = vi.fn();
    wrap(
      <PermissionRequestDialog
        isOpen
        identity={ID}
        reason="Sync exam dates <script>"
        directories={dirs}
        requestedDirectoryIds={requested}
        requestedLevel="read_basic"
        onAllow={onAllow}
        onDeny={onDeny}
      />,
    );
    return { onAllow, onDeny };
  }

  it('disables Allow until a directory is chosen, then reports the decision', async () => {
    const { onAllow } = show();
    const allow = screen.getByRole('button', { name: 'Allow' });
    expect(allow.hasAttribute('disabled') || allow.getAttribute('aria-disabled') === 'true').toBe(
      true,
    );
    expect(screen.getByRole('status').textContent).toMatch(/at least one/);
    expect(screen.getByText('Sync exam dates <script>')).toBeTruthy();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Examinations/' }));
    await userEvent.click(screen.getByRole('checkbox', { name: 'Work/' }));
    await userEvent.click(screen.getByRole('radio', { name: 'Always' }));
    await userEvent.click(screen.getByRole('button', { name: 'Allow' }));
    expect(onAllow).toHaveBeenCalledWith({
      directoryIds: ['d1', 'd2'],
      level: 'read_basic',
      duration: 'always',
    });
  });

  it('preselects requested directories and denies', async () => {
    const { onAllow, onDeny } = show(['d2']);
    expect(screen.getByRole<HTMLInputElement>('checkbox', { name: 'Examinations/' }).checked).toBe(
      true,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Deny' }));
    expect(onDeny).toHaveBeenCalledOnce();
    expect(onAllow).not.toHaveBeenCalled();
  });
});

describe('EscalationDialog', () => {
  it('groups added, removed and unchanged capabilities', async () => {
    const onUpdate = vi.fn();
    wrap(
      <EscalationDialog
        isOpen
        identity={ID}
        previous={[A, B]}
        next={[B, C]}
        onUpdate={onUpdate}
        onKeep={vi.fn()}
      />,
    );
    const headings = screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent);
    expect(headings).toEqual(['New', 'No longer needed', 'Already allowed']);
    expect(screen.getByText(C.label).closest('ul')?.getAttribute('data-diff')).toBe('added');
    await userEvent.click(screen.getByRole('button', { name: 'Allow and update' }));
    expect(onUpdate).toHaveBeenCalledOnce();
  });

  it('skips empty groups', () => {
    wrap(
      <EscalationDialog
        isOpen
        identity={ID}
        previous={[A]}
        next={[A, C]}
        onUpdate={vi.fn()}
        onKeep={vi.fn()}
      />,
    );
    expect(screen.queryByRole('heading', { name: 'No longer needed' })).toBeNull();
  });
});

describe('ExtensionViewFrame', () => {
  async function openMenu(isDevMode: boolean) {
    const onAction = vi.fn();
    wrap(
      <ExtensionViewFrame identity={ID} onAction={onAction} isDevMode={isDevMode}>
        <p>body</p>
      </ExtensionViewFrame>,
    );
    expect(screen.getByRole('region', { name: 'Provided by Exam Sync' })).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'View options' }));
    return onAction;
  }

  it('hides developer tools outside dev mode and forwards actions', async () => {
    const onAction = await openMenu(false);
    expect(screen.queryByRole('menuitem', { name: 'Open developer tools' })).toBeNull();
    await userEvent.click(screen.getByRole('menuitem', { name: 'Reload view' }));
    expect(onAction).toHaveBeenCalledWith('reload');
  });

  it('offers developer tools in dev mode', async () => {
    await openMenu(true);
    expect(screen.getByRole('menuitem', { name: 'Open developer tools' })).toBeTruthy();
  });
});
