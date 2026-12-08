import type { ReactNode } from 'react';
import { useI18n } from '../i18n/I18nProvider.js';
import { MenuButton, type MenuEntry } from '../menus/Menu.js';
import { IdentityBlock } from './IdentityBlock.js';
import type { ExtensionIdentity } from './model.js';
import styles from './trusted.module.css';

export type FrameAction = 'reload' | 'devtools' | 'report';

export interface ExtensionViewFrameProps {
  readonly identity: ExtensionIdentity;
  readonly onAction: (action: FrameAction) => void;
  /** Shows "Open developer tools"; only true in development mode. */
  readonly isDevMode?: boolean | undefined;
  /** The view body; the app mounts the sandboxed iframe here. */
  readonly children: ReactNode;
}

/** Host chrome around an extension view (prompt 03 §8): identity header plus a menu. */
export function ExtensionViewFrame({
  identity,
  onAction,
  isDevMode = false,
  children,
}: ExtensionViewFrameProps): ReactNode {
  const { t } = useI18n();
  const entries: MenuEntry[] = [
    { id: 'reload', label: t('trusted.frame.reload'), icon: 'refresh' },
    ...(isDevMode
      ? [{ id: 'devtools', label: t('trusted.frame.devtools'), icon: 'keyboard' } as const]
      : []),
    { id: 'report', label: t('trusted.frame.report'), icon: 'circle-alert' },
  ];
  return (
    <section
      className={styles.frame}
      aria-label={t('trusted.frame.providedBy', { name: identity.displayName })}
    >
      <header className={styles.frameHeader}>
        <span className={styles.muted}>
          {t('trusted.frame.providedBy', { name: identity.displayName })}
        </span>
        <IdentityBlock identity={identity} compact />
        <MenuButton
          label={t('trusted.frame.menu')}
          entries={entries}
          onAction={(id) => {
            if (id === 'reload' || id === 'devtools' || id === 'report') onAction(id);
          }}
        />
      </header>
      <div className={styles.frameBody}>{children}</div>
    </section>
  );
}
