import type { Directory, DirectoryId } from '@synqroy/core';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../i18n/I18nProvider.js';
import { DirectoryPicker } from './DirectoryPicker.js';

function dir(id: string, name: string, parentId: string | null, extra: Partial<Directory> = {}) {
  return {
    id: id as DirectoryId,
    parentId: parentId as DirectoryId | null,
    name,
    kind: 'normal',
    hidden: false,
    ...extra,
  } as Directory;
}

const DIRS = [
  dir('w', 'Work', null),
  dir('p', 'Projects', 'w'),
  dir('m', 'Synced', null, { kind: 'mount' }),
];

function show(value: string | null, extra: { onCreate?: () => void; warnings?: string[] } = {}) {
  const onChange = vi.fn();
  render(
    <I18nProvider locale="en-US">
      <DirectoryPicker
        directories={DIRS}
        value={value as DirectoryId | null}
        onChange={onChange}
        onCreate={extra.onCreate}
        warnings={extra.warnings}
      />
    </I18nProvider>,
  );
  return onChange;
}

describe('DirectoryPicker', () => {
  it('chooses a folder by path and back to root', async () => {
    const onChange = show(null);
    await userEvent.click(screen.getByRole('button', { name: 'Folder: No folder' }));
    const mount = screen.getByRole('option', { name: /Synced/ });
    expect(mount.getAttribute('aria-disabled')).toBe('true');
    await userEvent.click(screen.getByRole('option', { name: /Projects/ }));
    expect(onChange).toHaveBeenLastCalledWith('p');
  });

  it('chooses the root from a selected folder', async () => {
    const onChange = show('p');
    await userEvent.click(screen.getByRole('button', { name: /^Folder: Work.+Projects$/ }));
    await userEvent.click(screen.getByRole('option', { name: 'No folder' }));
    expect(onChange).toHaveBeenLastCalledWith(null);
  });

  it('filters by search and shows the empty state', async () => {
    show('w');
    await userEvent.click(screen.getByRole('button', { name: /^Folder: Work/ }));
    await userEvent.type(screen.getByRole('textbox', { name: 'Search folders' }), 'zzz');
    expect(screen.getByText('No folders match')).toBeTruthy();
  });

  it('creates a folder inside the selected one and shows warnings', async () => {
    const onCreate = vi.fn();
    show('w', { onCreate, warnings: ['Shared with 2 extensions'] });
    expect(screen.getByRole('status').textContent).toBe('Shared with 2 extensions');
    await userEvent.click(screen.getByRole('button', { name: /^Folder: Work/ }));
    const save = screen.getByRole('button', { name: 'Create' });
    expect(save.hasAttribute('disabled') || save.getAttribute('aria-disabled') === 'true').toBe(
      true,
    );
    await userEvent.type(screen.getByRole('textbox', { name: 'New folder in Work' }), ' Q3 ');
    await userEvent.click(screen.getByRole('button', { name: 'Create' }));
    expect(onCreate).toHaveBeenCalledWith('Q3', 'w');
  });
});
