import type { ReactNode } from 'react';
import { useI18n } from '../i18n/I18nProvider.js';
import { Icon } from '../icons/Icon.js';
import type { ExtensionIdentity } from './model.js';
import styles from './trusted.module.css';

export interface IdentityBlockProps {
  readonly identity: ExtensionIdentity;
  /** `compact` drops the version and source line (frame headers). */
  readonly compact?: boolean | undefined;
}

/**
 * Who an extension is (prompt 03 §8): icon, display name, `publisher.name` id, version and
 * install source. Every trusted surface shows it so an extension cannot pass as another.
 */
export function IdentityBlock({ identity, compact = false }: IdentityBlockProps): ReactNode {
  const { t } = useI18n();
  return (
    <div className={styles.identity} data-source={identity.source}>
      {identity.iconUrl === undefined ? (
        <span className={styles.identityIcon} aria-hidden>
          <Icon name="puzzle" size="lg" />
        </span>
      ) : (
        <img className={styles.identityIcon} src={identity.iconUrl} alt="" />
      )}
      <div className={styles.identityText}>
        <span className={styles.identityName}>{identity.displayName}</span>
        <code className={styles.identityId}>{identity.id}</code>
        {!compact && (
          <span className={styles.identityMeta}>
            {t('trusted.identity.version', { version: identity.version })}
            {t('trusted.identity.separator')}
            <span className={styles.source}>
              {identity.source === 'marketplace' && <Icon name="circle-check" size="xs" />}
              {identity.source === 'development' && <Icon name="triangle-alert" size="xs" />}
              {t(`trusted.source.${identity.source}`)}
            </span>
          </span>
        )}
      </div>
    </div>
  );
}
