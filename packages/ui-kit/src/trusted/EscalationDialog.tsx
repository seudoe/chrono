import type { ReactNode } from 'react';
import { Button } from '../forms/Button.js';
import { useI18n } from '../i18n/I18nProvider.js';
import { Dialog } from '../overlays/Dialog.js';
import { CapabilityList } from './InstallConsentDialog.js';
import { IdentityBlock } from './IdentityBlock.js';
import { diffCapabilities, type CapabilityGroup, type ExtensionIdentity } from './model.js';
import styles from './trusted.module.css';

export interface EscalationDialogProps {
  readonly isOpen: boolean;
  /** Identity of the new version. */
  readonly identity: ExtensionIdentity;
  readonly previous: readonly CapabilityGroup[];
  readonly next: readonly CapabilityGroup[];
  readonly onUpdate: () => void;
  readonly onKeep: () => void;
}

/** Update that asks for more capabilities (prompt 03 §8): shows the diff, new ones first. */
export function EscalationDialog({
  isOpen,
  identity,
  previous,
  next,
  onUpdate,
  onKeep,
}: EscalationDialogProps): ReactNode {
  const { t } = useI18n();
  const diff = diffCapabilities(previous, next);
  const groups = [
    ['added', diff.added],
    ['removed', diff.removed],
    ['unchanged', diff.unchanged],
  ] as const;
  return (
    <Dialog
      title={t('trusted.escalation.title', {
        name: identity.displayName,
        version: identity.version,
      })}
      isOpen={isOpen}
      onOpenChange={(open) => {
        if (!open) onKeep();
      }}
      width="medium"
      actions={
        <>
          <Button variant="secondary" onPress={onKeep}>
            {t('trusted.escalation.keep')}
          </Button>
          <Button variant="primary" onPress={onUpdate}>
            {t('trusted.escalation.update')}
          </Button>
        </>
      }
    >
      <div className={styles.stack}>
        <IdentityBlock identity={identity} compact />
        {groups.map(([kind, items]) =>
          items.length === 0 ? null : (
            <section key={kind} className={styles.section}>
              <h3 className={styles.heading}>{t(`trusted.escalation.${kind}`)}</h3>
              <CapabilityList items={items} marker={kind} />
            </section>
          ),
        )}
      </div>
    </Dialog>
  );
}
