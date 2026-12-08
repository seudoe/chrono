import { type ReactNode, useId } from 'react';
import {
  Button,
  Disclosure,
  DisclosurePanel,
  Heading,
  type Key,
  Tab,
  TabList,
  TabPanel,
  Tabs,
} from 'react-aria-components';
import { useI18n } from '../i18n/I18nProvider.js';
import { Icon, type IconName } from '../icons/Icon.js';
import { cx } from '../utils/props.js';
import styles from './shell.module.css';

export interface SidebarViewProps {
  readonly title: string;
  /** Header actions (IconButtons, a MenuButton). */
  readonly actions?: ReactNode;
  readonly children: ReactNode;
}

/** A side-bar view: a header with title and actions, then stacked sections or content. */
export function SidebarView({ title, actions, children }: SidebarViewProps): ReactNode {
  const id = useId();
  return (
    <section className={styles.sidebarView} aria-labelledby={id}>
      <div className={styles.viewHeader}>
        <h2 id={id} className={styles.viewTitle}>
          {title}
        </h2>
        {actions}
      </div>
      <div className={styles.viewBody}>{children}</div>
    </section>
  );
}

export interface SidebarSectionProps {
  readonly title: string;
  readonly actions?: ReactNode;
  readonly isExpanded?: boolean | undefined;
  readonly defaultExpanded?: boolean | undefined;
  readonly onExpandedChange?: ((expanded: boolean) => void) | undefined;
  readonly children: ReactNode;
}

/**
 * A collapsible section of a side-bar view (VS Code "view": Directories, Saved views…). The
 * header is a disclosure button; its actions show on hover and on keyboard focus.
 */
export function SidebarSection({
  title,
  actions,
  isExpanded,
  defaultExpanded = true,
  onExpandedChange,
  children,
}: SidebarSectionProps): ReactNode {
  const { t } = useI18n();
  return (
    <Disclosure
      className={styles.section}
      defaultExpanded={defaultExpanded}
      {...(isExpanded !== undefined && { isExpanded })}
      {...(onExpandedChange && { onExpandedChange })}
    >
      <div className={styles.sectionHeader}>
        <Heading level={3} style={{ display: 'contents' }}>
          <Button slot="trigger" className={styles.sectionToggle}>
            <Icon name="chevron-right" size="sm" className={styles.twisty} />
            {title}
          </Button>
        </Heading>
        {actions !== undefined && (
          <div
            role="group"
            aria-label={t('section.actions', { title })}
            className={styles.sectionActions}
          >
            {actions}
          </div>
        )}
      </div>
      <DisclosurePanel className={styles.sectionPanel}>{children}</DisclosurePanel>
    </Disclosure>
  );
}

export interface SidebarTab {
  readonly id: string;
  readonly label: string;
  readonly icon?: IconName | undefined;
  readonly content: ReactNode;
}

export interface SidebarTabsProps {
  /** Accessible name of the tab list. */
  readonly label: string;
  readonly tabs: readonly SidebarTab[];
  readonly selectedId?: string | undefined;
  readonly onSelectionChange?: ((id: string) => void) | undefined;
  readonly className?: string | undefined;
}

/** Tabs of the secondary side bar (decision H1: Details | Assistant). APG tabs, automatic activation. */
export function SidebarTabs({
  label,
  tabs,
  selectedId,
  onSelectionChange,
  className,
}: SidebarTabsProps): ReactNode {
  return (
    <Tabs
      className={cx(styles.tabs, className)}
      {...(selectedId !== undefined && { selectedKey: selectedId })}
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
            {tab.label}
          </Tab>
        ))}
      </TabList>
      {tabs.map((tab) => (
        <TabPanel key={tab.id} id={tab.id} className={styles.tabPanel}>
          {tab.content}
        </TabPanel>
      ))}
    </Tabs>
  );
}
