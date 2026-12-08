import type { ReactNode } from 'react';
import { Breadcrumb, Breadcrumbs as AriaBreadcrumbs, Link } from 'react-aria-components';
import { useI18n } from '../i18n/I18nProvider.js';
import { Icon, type IconName } from '../icons/Icon.js';
import { MenuButton } from '../menus/Menu.js';
import styles from './navigation.module.css';

export interface Crumb {
  readonly id: string;
  readonly label: string;
  readonly icon?: IconName | undefined;
}

export interface BreadcrumbsProps {
  /** Accessible name of the navigation landmark, e.g. "Location". */
  readonly label: string;
  /** From the root to the current entry (last). */
  readonly items: readonly Crumb[];
  /** A segment was chosen (never the current, last one). */
  readonly onAction: (id: string) => void;
  /** Longer paths keep the first and the last `maxVisible − 2` and fold the rest into a menu. */
  readonly maxVisible?: number | undefined;
}

type Shown =
  | { readonly kind: 'crumb'; readonly crumb: Crumb }
  | { readonly kind: 'folded'; readonly crumbs: readonly Crumb[] };

/** Which segments show, and which fold into the "…" menu. */
export function foldCrumbs(items: readonly Crumb[], maxVisible: number): Shown[] {
  const max = Math.max(3, maxVisible);
  if (items.length <= max) return items.map((crumb) => ({ kind: 'crumb', crumb }));
  const [first, ...rest] = items;
  const tail = rest.slice(rest.length - (max - 2));
  const folded = rest.slice(0, rest.length - (max - 2));
  return [
    ...(first ? [{ kind: 'crumb' as const, crumb: first }] : []),
    { kind: 'folded', crumbs: folded },
    ...tail.map((crumb) => ({ kind: 'crumb' as const, crumb })),
  ];
}

/**
 * The path of the selected item (prompt 03 §4): a `navigation` landmark with an ordered list of
 * links. Each directory is a link; the last segment is the current entry, plain text with
 * `aria-current="page"`. Long paths fold their middle into a menu. Separators
 * are decorative chevrons that mirror in right-to-left layouts.
 */
export function Breadcrumbs({
  label,
  items,
  onAction,
  maxVisible = 4,
}: BreadcrumbsProps): ReactNode {
  const { t } = useI18n();
  const shown = foldCrumbs(items, maxVisible);
  return (
    <nav aria-label={label} className={styles.breadcrumbsNav}>
      <AriaBreadcrumbs className={styles.breadcrumbs}>
        {shown.map((entry, i) => {
          const separator = i < shown.length - 1 && (
            <Icon name="chevron-right" size="xs" className={styles.separator} />
          );
          if (entry.kind === 'folded') {
            return (
              <Breadcrumb key="folded" id="folded" className={styles.crumb}>
                <MenuButton
                  label={t('breadcrumbs.folded', { count: entry.crumbs.length })}
                  entries={entry.crumbs.map((c) => ({ id: c.id, label: c.label, icon: c.icon }))}
                  onAction={onAction}
                />
                {separator}
              </Breadcrumb>
            );
          }
          const { crumb } = entry;
          if (i === shown.length - 1) {
            // The current entry is plain text, not a disabled link.
            return (
              <Breadcrumb key={crumb.id} id={crumb.id} className={styles.crumb}>
                <span className={styles.current} aria-current="page">
                  {crumb.icon && <Icon name={crumb.icon} size="sm" />}
                  {crumb.label}
                </span>
              </Breadcrumb>
            );
          }
          return (
            <Breadcrumb key={crumb.id} id={crumb.id} className={styles.crumb}>
              <Link
                className={styles.crumbLink}
                onPress={() => {
                  onAction(crumb.id);
                }}
              >
                {crumb.icon && <Icon name={crumb.icon} size="sm" />}
                {crumb.label}
              </Link>
              {separator}
            </Breadcrumb>
          );
        })}
      </AriaBreadcrumbs>
    </nav>
  );
}
