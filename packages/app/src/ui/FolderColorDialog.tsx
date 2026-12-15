/** Choosing a directory's colour and, if wanted, how each status looks in it. */
import { useState, type ReactNode } from 'react';
import type { Directory } from '@kalends/core';
import {
  Button,
  ColorSwatchPicker,
  Dialog,
  ITEM_COLOR_IDS,
  Select,
  useI18n,
  type ItemColorId,
} from '@kalends/ui-kit';
import { patchDirectory } from './actions.js';
import { folderLook, type ShadeGroup, type Strength } from './folderLook.js';
import { t } from './i18n.js';
import { hexOfColor, nearestColorId } from './time.js';

type Shades = NonNullable<Directory['shades']>;

const GROUPS: readonly ShadeGroup[] = ['open', 'done', 'dropped'];
const STRENGTHS: readonly Strength[] = ['full', 'pale', 'faint'];
const AUTO = 'auto';

/** A group's row with one choice changed; "auto" takes it away. */
function changed(
  shades: Shades,
  group: ShadeGroup,
  patch: { color?: string | undefined } | { strength?: Strength | undefined },
): Shades {
  const row = Object.fromEntries(
    Object.entries({ ...shades[group], ...patch }).filter(([, v]) => v !== undefined),
  );
  const rest = Object.fromEntries(Object.entries(shades).filter(([k]) => k !== group));
  return Object.keys(row).length === 0 ? rest : { ...rest, [group]: row };
}

export function FolderColorDialog({
  directory,
  directories,
  onClose,
}: {
  readonly directory: Directory;
  readonly directories: ReadonlyMap<string, Directory>;
  readonly onClose: () => void;
}): ReactNode {
  const { t: kt } = useI18n();
  const [color, setColor] = useState<ItemColorId | undefined>(nearestColorId(directory.color));
  const [shades, setShades] = useState<Shades>(directory.shades ?? {});
  const [editing, setEditing] = useState(directory.shades !== undefined);
  // What it would be with no colour of its own.
  const inherited = folderLook(directories, directory.parentId ?? directory.id).color;

  const save = (): void => {
    void patchDirectory(directory.id, {
      color: color === undefined ? null : hexOfColor(color),
      shades: Object.keys(shades).length === 0 ? null : shades,
    });
    onClose();
  };

  const colors: { id: string; label: string }[] = [
    { id: AUTO, label: t('folderColor.same') },
    ...ITEM_COLOR_IDS.map((id) => ({ id: id, label: kt(`color.${id}`) })),
  ];
  const strengths: { id: string; label: string }[] = [
    { id: AUTO, label: t('folderColor.automatic') },
    ...STRENGTHS.map((id) => ({ id: id, label: t(`folderColor.${id}`) })),
  ];

  return (
    <Dialog
      title={t('folderColor.title', { name: directory.name })}
      isOpen
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      actions={
        <>
          <Button variant="secondary" onPress={onClose}>
            {t('editor.cancel')}
          </Button>
          <Button variant="primary" onPress={save}>
            {t('name.save')}
          </Button>
        </>
      }
    >
      <ColorSwatchPicker
        label={t('folderColor.color')}
        value={color ?? inherited}
        onChange={setColor}
      />
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBlock: 8 }}>
        <Button
          variant="secondary"
          isDisabled={color === undefined}
          onPress={() => {
            setColor(undefined);
          }}
        >
          {t('folderColor.useAutomatic')}
        </Button>
        <Button
          variant="secondary"
          onPress={() => {
            if (editing) setShades({});
            setEditing(!editing);
          }}
        >
          {editing ? t('folderColor.resetShades') : t('folderColor.editShades')}
        </Button>
      </div>
      <p>{t('folderColor.hint')}</p>
      {editing &&
        GROUPS.map((group) => (
          <fieldset key={group} style={{ border: 0, padding: 0, margin: '8px 0' }}>
            <legend>{t(`folderColor.group.${group}`)}</legend>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <Select
                label={t('folderColor.color')}
                options={colors}
                value={nearestColorId(shades[group]?.color) ?? AUTO}
                onChange={(key) => {
                  const next = ITEM_COLOR_IDS.find((c) => c === key);
                  setShades(
                    changed(shades, group, {
                      color: next === undefined ? undefined : hexOfColor(next),
                    }),
                  );
                }}
              />
              <Select
                label={t('folderColor.strength')}
                options={strengths}
                value={shades[group]?.strength ?? AUTO}
                onChange={(key) => {
                  const next = STRENGTHS.find((s) => s === key);
                  setShades(changed(shades, group, { strength: next }));
                }}
              />
            </div>
          </fieldset>
        ))}
    </Dialog>
  );
}
