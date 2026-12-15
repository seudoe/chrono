import type { Directory, DirectoryId } from '@kalends/core';
import { type ReactNode, useMemo, useState } from 'react';
import { DialogTrigger, ListBox, ListBoxItem } from 'react-aria-components';
import { Button } from '../forms/Button.js';
import { TextField } from '../forms/TextField.js';
import listbox from '../forms/listbox.module.css';
import { useI18n } from '../i18n/I18nProvider.js';
import { Popover } from '../overlays/Popover.js';
import { directoryOptions, isValidDirectoryName } from './directory-model.js';
import styles from './editors.module.css';

const ROOT = '__root__';

export interface DirectoryPickerProps {
  readonly directories: readonly Directory[];
  readonly value: DirectoryId | null;
  readonly onChange: (id: DirectoryId | null) => void;
  /** Enables inline folder creation inside the selected folder (or at the root). */
  readonly onCreate?: ((name: string, parentId: DirectoryId | null) => void) | undefined;
  /** Exposure warnings for the chosen folder (e.g. "shared with 2 extensions"). */
  readonly warnings?: readonly string[] | undefined;
  readonly label?: string | undefined;
}

/** Folder chooser (spec §6): searchable full-path list, mounts read-only, inline create. */
export function DirectoryPicker({
  directories,
  value,
  onChange,
  onCreate,
  warnings = [],
  label,
}: DirectoryPickerProps): ReactNode {
  const { t } = useI18n();
  const [isOpen, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [name, setName] = useState('');
  const all = useMemo(() => directoryOptions(directories), [directories]);
  const shown = useMemo(() => directoryOptions(directories, query), [directories, query]);
  const current = all.find((o) => o.id === value);
  const fieldLabel = label ?? t('directory.label');
  // New folders never go inside a mount: extensions own those trees.
  const parent = current?.isMount === true ? undefined : current;

  const choose = (key: string): void => {
    onChange(key === ROOT ? null : (key as DirectoryId));
    setOpen(false);
  };
  const create = (): void => {
    if (onCreate === undefined || !isValidDirectoryName(name)) return;
    onCreate(name.trim(), parent?.id ?? null);
    setName('');
  };

  return (
    <div className={styles.stack}>
      <span className={styles.muted}>{fieldLabel}</span>
      <DialogTrigger isOpen={isOpen} onOpenChange={setOpen}>
        <Button icon="folder" aria-label={`${fieldLabel}: ${current?.path ?? t('directory.root')}`}>
          {current?.path ?? t('directory.root')}
        </Button>
        <Popover label={t('directory.choose')} className={styles.popover}>
          <div className={styles.stack}>
            <TextField label={t('directory.search')} value={query} onChange={setQuery} />
            <ListBox
              aria-label={t('directory.choose')}
              className={listbox.listbox}
              selectionMode="single"
              selectedKeys={[value ?? ROOT]}
              disabledKeys={all.filter((o) => o.isMount).map((o) => o.id)}
              disallowEmptySelection
              onSelectionChange={(keys) => {
                const key = keys === 'all' ? undefined : [...keys][0];
                if (key !== undefined) choose(String(key));
              }}
              renderEmptyState={() => <span className={styles.muted}>{t('directory.empty')}</span>}
            >
              {query.trim() === '' && (
                <ListBoxItem id={ROOT} textValue={t('directory.root')} className={listbox.option}>
                  {t('directory.root')}
                </ListBoxItem>
              )}
              {shown.map((o) => (
                <ListBoxItem key={o.id} id={o.id} textValue={o.path} className={listbox.option}>
                  {o.path}
                  {o.isMount && <span className={listbox.description}>{t('directory.mount')}</span>}
                </ListBoxItem>
              ))}
            </ListBox>
            {onCreate !== undefined && (
              <div className={styles.row}>
                <TextField
                  className={styles.grow}
                  label={
                    parent === undefined
                      ? t('directory.create')
                      : t('directory.createIn', { parent: parent.path })
                  }
                  value={name}
                  onChange={setName}
                />
                <Button icon="plus" isDisabled={!isValidDirectoryName(name)} onPress={create}>
                  {t('directory.save')}
                </Button>
              </div>
            )}
          </div>
        </Popover>
      </DialogTrigger>
      {warnings.map((w) => (
        <p key={w} role="status" className={styles.warning}>
          {w}
        </p>
      ))}
    </div>
  );
}
