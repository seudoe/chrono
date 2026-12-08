import { useState, type ReactNode } from 'react';
import { Button } from '../forms/Button.js';
import { Checkbox, RadioGroup } from '../forms/Choices.js';
import { Select } from '../forms/Select.js';
import { useI18n } from '../i18n/I18nProvider.js';
import { Dialog } from '../overlays/Dialog.js';
import { IdentityBlock } from './IdentityBlock.js';
import {
  ACCESS_LEVELS,
  GRANT_DURATIONS,
  type AccessLevel,
  type ExtensionIdentity,
  type GrantDuration,
  type PermissionDecision,
} from './model.js';
import styles from './trusted.module.css';

export interface PermissionDirectory {
  readonly id: string;
  /** Full path, e.g. "Work/Examinations". */
  readonly path: string;
}

export interface PermissionRequestDialogProps {
  readonly isOpen: boolean;
  readonly identity: ExtensionIdentity;
  /** Extension-supplied text; rendered as untrusted quoted text, never as markup. */
  readonly reason: string;
  readonly directories: readonly PermissionDirectory[];
  /** Directories pre-ticked (the ones the extension asked for). */
  readonly requestedDirectoryIds?: readonly string[] | undefined;
  readonly requestedLevel: AccessLevel;
  readonly defaultDuration?: GrantDuration | undefined;
  readonly onAllow: (decision: PermissionDecision) => void;
  readonly onDeny: () => void;
}

/** Runtime permission prompt (prompt 03 §8). The user may narrow directories, level, duration. */
export function PermissionRequestDialog({
  isOpen,
  identity,
  reason,
  directories,
  requestedDirectoryIds = [],
  requestedLevel,
  defaultDuration = 'once',
  onAllow,
  onDeny,
}: PermissionRequestDialogProps): ReactNode {
  const { t } = useI18n();
  const [selected, setSelected] = useState<ReadonlySet<string>>(
    () => new Set(requestedDirectoryIds),
  );
  const [level, setLevel] = useState<AccessLevel>(requestedLevel);
  const [duration, setDuration] = useState<GrantDuration>(defaultDuration);
  const none = selected.size === 0;

  const toggle = (id: string, on: boolean): void => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  };

  return (
    <Dialog
      title={t('trusted.permission.title', { name: identity.displayName })}
      isOpen={isOpen}
      onOpenChange={(open) => {
        if (!open) onDeny();
      }}
      width="medium"
      actions={
        <>
          <Button variant="secondary" onPress={onDeny}>
            {t('trusted.permission.deny')}
          </Button>
          <Button
            variant="primary"
            isDisabled={none}
            onPress={() => {
              onAllow({
                directoryIds: directories.filter((d) => selected.has(d.id)).map((d) => d.id),
                level,
                duration,
              });
            }}
          >
            {t('trusted.permission.allow')}
          </Button>
        </>
      }
    >
      <div className={styles.stack}>
        <IdentityBlock identity={identity} compact />
        <figure className={styles.reason}>
          <figcaption className={styles.muted}>{t('trusted.permission.reason')}</figcaption>
          <blockquote className={styles.blockquote}>{reason}</blockquote>
        </figure>
        <fieldset className={styles.fieldset}>
          <legend className={styles.heading}>{t('trusted.permission.directories')}</legend>
          {directories.map((d) => (
            <Checkbox
              key={d.id}
              isSelected={selected.has(d.id)}
              onChange={(on) => {
                toggle(d.id, on);
              }}
            >
              {d.path}
            </Checkbox>
          ))}
          {none ? (
            <p className={styles.warning} role="status">
              {t('trusted.permission.noneSelected')}
            </p>
          ) : null}
        </fieldset>
        <Select<AccessLevel>
          label={t('trusted.permission.level')}
          options={ACCESS_LEVELS.map((l) => ({ id: l, label: t(`trusted.level.${l}`) }))}
          value={level}
          onChange={(l) => {
            if (l !== null) setLevel(l as AccessLevel);
          }}
        />
        <RadioGroup
          label={t('trusted.permission.duration')}
          options={GRANT_DURATIONS.map((d) => ({ id: d, label: t(`trusted.duration.${d}`) }))}
          value={duration}
          onChange={(d) => {
            setDuration(d as GrantDuration);
          }}
          orientation="horizontal"
        />
      </div>
    </Dialog>
  );
}
