import type { ReactNode } from 'react';
import { Button } from '../forms/Button.js';
import { Icon } from '../icons/Icon.js';
import { useI18n } from '../i18n/I18nProvider.js';
import { Dialog } from '../overlays/Dialog.js';
import { IdentityBlock } from './IdentityBlock.js';
import { shortHash, type CapabilityGroup, type ExtensionIdentity } from './model.js';
import styles from './trusted.module.css';

export interface InstallConsentDialogProps {
  readonly isOpen: boolean;
  readonly identity: ExtensionIdentity;
  readonly capabilities: readonly CapabilityGroup[];
  /** Plain-language descriptions of data leaving Kalends; empty means none. */
  readonly transmissions: readonly string[];
  readonly platforms: readonly string[];
  /** Package file hash; shown shortened, full value in the title tooltip. */
  readonly fileHash: string;
  readonly isSigned: boolean;
  readonly onConfirm: () => void;
  readonly onCancel: () => void;
}

/** Install consent (prompt 03 §8): identity, capabilities, transmissions, platforms, hash. */
export function InstallConsentDialog({
  isOpen,
  identity,
  capabilities,
  transmissions,
  platforms,
  fileHash,
  isSigned,
  onConfirm,
  onCancel,
}: InstallConsentDialogProps): ReactNode {
  const { t } = useI18n();
  return (
    <Dialog
      title={t('trusted.install.title', { name: identity.displayName })}
      isOpen={isOpen}
      onOpenChange={(open) => {
        if (!open) onCancel();
      }}
      width="medium"
      actions={
        <>
          <Button variant="secondary" onPress={onCancel}>
            {t('dialog.cancel')}
          </Button>
          <Button variant="primary" onPress={onConfirm}>
            {t('trusted.install.confirm')}
          </Button>
        </>
      }
    >
      <div className={styles.stack}>
        <IdentityBlock identity={identity} />
        <section className={styles.section}>
          <h3 className={styles.heading}>{t('trusted.install.capabilities')}</h3>
          <CapabilityList items={capabilities} />
        </section>
        <section className={styles.section}>
          <h3 className={styles.heading}>{t('trusted.install.transmissions')}</h3>
          {transmissions.length === 0 ? (
            <p className={styles.muted}>{t('trusted.install.noTransmissions')}</p>
          ) : (
            <ul className={styles.list}>
              {transmissions.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          )}
        </section>
        <dl className={styles.facts}>
          <dt>{t('trusted.install.platforms')}</dt>
          <dd>{platforms.join(', ')}</dd>
          <dt>{t('trusted.install.hash')}</dt>
          <dd>
            <code title={fileHash}>{shortHash(fileHash)}</code>
          </dd>
        </dl>
        {isSigned ? null : (
          <p className={styles.warning} role="status">
            <Icon name="triangle-alert" size="sm" />
            <span>{t('trusted.install.unsigned')}</span>
          </p>
        )}
      </div>
    </Dialog>
  );
}

/** Shared capability list; `marker` lets the escalation diff tag each row. */
export function CapabilityList({
  items,
  marker,
}: {
  readonly items: readonly CapabilityGroup[];
  readonly marker?: 'added' | 'removed' | 'unchanged' | undefined;
}): ReactNode {
  return (
    <ul className={styles.list} data-diff={marker}>
      {items.map((c) => (
        <li key={c.id} className={styles.capability}>
          <span>{c.label}</span>
          {c.detail === undefined ? null : <span className={styles.muted}>{c.detail}</span>}
        </li>
      ))}
    </ul>
  );
}
