import type { ReactNode } from 'react';
import { type Key, Tab, TabList, TabPanel, Tabs as AriaTabs } from 'react-aria-components';
import { useI18n } from '../i18n/I18nProvider.js';
import { Icon, type IconName } from '../icons/Icon.js';
import { cx } from '../utils/props.js';
import styles from './navigation.module.css';

export interface TabSpec {
  readonly id: string;
  readonly label: string;
  readonly icon?: IconName | undefined;
  /** A count shown as a badge and read with the name ("Problems, 3 items"); 0 shows none. */
  readonly badge?: number | undefined;
  readonly isDisabled?: boolean | undefined;
  readonly content: ReactNode;
}

export interface TabsProps {
  /** Accessible name of the tab list. */
  readonly label: string;
  readonly tabs: readonly TabSpec[];
  /** Controlled selection. */
  readonly selectedId?: string | undefined;
  readonly defaultSelectedId?: string | undefined;
  readonly onSelectionChange?: ((id: string) => void) | undefined;
  /**
   * `automatic` (default): arrows select as they move, for panels that appear at once.
   * `manual`: arrows only move focus and Enter/Space selects, for panels that load (UI guide §17).
   */
  readonly activation?: 'automatic' | 'manual' | undefined;
  readonly orientation?: 'horizontal' | 'vertical' | undefined;
  readonly className?: string | undefined;
}

/**
 * APG tabs on React Aria: one Tab stop into the list, arrows move between tabs (Home/End too),
 * Tab moves on to the panel. The selected tab has an underline (a side bar when vertical), not
 * only a colour. Use tabs only for panels sharing one context; separate destinations are links,
 * and a choice of one value is a radio group (UI guide §17).
 */
export function Tabs({
  label,
  tabs,
  selectedId,
  defaultSelectedId,
  onSelectionChange,
  activation = 'automatic',
  orientation = 'horizontal',
  className,
}: TabsProps): ReactNode {
  const { t } = useI18n();
  const disabled = tabs.filter((tab) => tab.isDisabled === true).map((tab) => tab.id);
  return (
    <AriaTabs
      className={cx(styles.tabs, className)}
      orientation={orientation}
      keyboardActivation={activation}
      disabledKeys={disabled}
      {...(selectedId !== undefined && { selectedKey: selectedId })}
      {...(defaultSelectedId !== undefined && { defaultSelectedKey: defaultSelectedId })}
      {...(onSelectionChange && {
        onSelectionChange: (key: Key) => {
          onSelectionChange(String(key));
        },
      })}
    >
      <TabList aria-label={label} className={styles.tabList}>
        {tabs.map((tab) => (
          <Tab key={tab.id} id={tab.id} className={styles.tab}>
            {tab.icon && <Icon name={tab.icon} size="sm" />}
            <span>{tab.label}</span>
            {tab.badge !== undefined && tab.badge > 0 && (
              <>
                <span className={styles.badge} aria-hidden>
                  {tab.badge}
                </span>
                <span className="kalends-visually-hidden">
                  {t('list.separator')}
                  {t('tabs.badge', { count: tab.badge })}
                </span>
              </>
            )}
          </Tab>
        ))}
      </TabList>
      {tabs.map((tab) => (
        <TabPanel key={tab.id} id={tab.id} className={styles.tabPanel}>
          {tab.content}
        </TabPanel>
      ))}
    </AriaTabs>
  );
}
