import { type KeyboardEvent, type PointerEvent, type ReactNode, useId, useRef } from 'react';
import { Button, Disclosure, DisclosurePanel, Heading } from 'react-aria-components';
import { useI18n } from '../i18n/I18nProvider.js';
import { Icon, type IconName } from '../icons/Icon.js';
import { Tabs } from '../navigation/Tabs.js';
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
  /** Fixed height of the open section in px; `undefined` sizes it to its content. */
  readonly height?: number | undefined;
  /** Gives the section a resize handle; called with `undefined` to restore the automatic height. */
  readonly onHeightChange?: ((height: number | undefined) => void) | undefined;
  readonly children: ReactNode;
}

const MIN_SECTION = 48;
const MAX_SECTION = 1200;
const clampHeight = (h: number): number =>
  Math.min(MAX_SECTION, Math.max(MIN_SECTION, Math.round(h)));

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
  height,
  onHeightChange,
  children,
}: SidebarSectionProps): ReactNode {
  const { t } = useI18n();
  const panel = useRef<HTMLDivElement>(null);
  const drag = useRef<{ y: number; h: number } | null>(null);
  const current = (): number => height ?? panel.current?.offsetHeight ?? MIN_SECTION;
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    const step = e.shiftKey ? 32 : 8;
    if (e.key === 'ArrowDown') onHeightChange?.(clampHeight(current() + step));
    else if (e.key === 'ArrowUp') onHeightChange?.(clampHeight(current() - step));
    else if (e.key === 'Home' || e.key === 'Enter') onHeightChange?.(undefined);
    else return;
    e.preventDefault();
  };
  const onPointerDown = (e: PointerEvent<HTMLDivElement>): void => {
    drag.current = { y: e.clientY, h: current() };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>): void => {
    if (drag.current) onHeightChange?.(clampHeight(drag.current.h + e.clientY - drag.current.y));
  };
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
      <DisclosurePanel
        ref={panel}
        className={styles.sectionPanel}
        {...(height !== undefined && { style: { blockSize: height } })}
        data-sized={height !== undefined ? '' : undefined}
      >
        {children}
      </DisclosurePanel>
      {onHeightChange !== undefined && (
        // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- APG window splitter
        <div
          role="separator"
          aria-orientation="horizontal"
          aria-label={t('section.resize', { title })}
          aria-valuenow={height}
          aria-valuemin={MIN_SECTION}
          aria-valuemax={MAX_SECTION}
          // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- APG window splitter
          tabIndex={0}
          className={styles.sectionGrip}
          onKeyDown={onKeyDown}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={() => {
            drag.current = null;
          }}
          onDoubleClick={() => {
            onHeightChange(undefined);
          }}
        />
      )}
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
      label={label}
      tabs={tabs}
      selectedId={selectedId}
      onSelectionChange={onSelectionChange}
      className={cx(styles.sidebarTabs, className)}
    />
  );
}
