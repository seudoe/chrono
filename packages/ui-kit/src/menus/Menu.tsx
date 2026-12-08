import type { ReactNode } from 'react';
import {
  Header,
  type Key,
  Menu as AriaMenu,
  MenuItem,
  MenuSection,
  MenuTrigger,
  Separator,
  SubmenuTrigger,
  Text,
} from 'react-aria-components';
import { KeyboardShortcut } from '../feedback/KeyboardShortcut.js';
import { IconButton } from '../forms/Button.js';
import { Icon, type IconName } from '../icons/Icon.js';
import { PopoverSurface } from '../overlays/Popover.js';
import styles from './menu.module.css';

/** An action (or a checkable entry inside a selectable section). */
export interface MenuActionSpec {
  readonly kind?: 'item';
  readonly id: string;
  readonly label: string;
  readonly icon?: IconName | undefined;
  /** Shortcut hint, e.g. `Mod+Shift+P` (display only; the app owns the binding). */
  readonly shortcut?: string | undefined;
  readonly isDisabled?: boolean | undefined;
  /** Why it is disabled, shown as visible text under the label (never tooltip-only). */
  readonly disabledReason?: string | undefined;
  /** A submenu. */
  readonly children?: readonly MenuEntry[] | undefined;
}

export interface MenuSeparatorSpec {
  readonly kind: 'separator';
  readonly id: string;
}

/** A group of entries; with `selectionMode` its entries are checkable (checkmarks). */
export interface MenuSectionSpec {
  readonly kind: 'section';
  readonly id: string;
  readonly title?: string | undefined;
  readonly selectionMode?: 'single' | 'multiple' | undefined;
  readonly selectedKeys?: readonly string[] | undefined;
  readonly onSelectionChange?: ((keys: readonly string[]) => void) | undefined;
  readonly items: readonly (MenuActionSpec | MenuSeparatorSpec)[];
}

export type MenuEntry = MenuActionSpec | MenuSeparatorSpec | MenuSectionSpec;

function renderAction(item: MenuActionSpec, onAction: (id: string) => void): ReactNode {
  const row = (
    <MenuItem
      key={item.id}
      id={item.id}
      textValue={item.label}
      isDisabled={item.isDisabled ?? false}
      className={styles.item}
    >
      {({ isSelected, hasSubmenu, selectionMode }) => (
        <>
          <span className={styles.check}>
            {selectionMode !== 'none' && isSelected && <Icon name="check" size="sm" />}
          </span>
          <Text slot="label" className={styles.label}>
            {item.icon && <Icon name={item.icon} size="sm" />}
            {item.label}
          </Text>
          {item.shortcut !== undefined && (
            <span className={styles.shortcut}>
              <KeyboardShortcut keys={item.shortcut} />
            </span>
          )}
          {hasSubmenu && <Icon name="chevron-right" size="sm" className={styles.chevron} />}
          {item.isDisabled && item.disabledReason !== undefined && (
            <Text slot="description" className={styles.description}>
              {item.disabledReason}
            </Text>
          )}
        </>
      )}
    </MenuItem>
  );
  if (!item.children) return row;
  return (
    <SubmenuTrigger key={item.id}>
      {row}
      <PopoverSurface>
        <MenuList entries={item.children} label={item.label} onAction={onAction} />
      </PopoverSurface>
    </SubmenuTrigger>
  );
}

function renderEntry(entry: MenuEntry, onAction: (id: string) => void): ReactNode {
  if (entry.kind === 'separator') return <Separator key={entry.id} className={styles.separator} />;
  if (entry.kind !== 'section') return renderAction(entry, onAction);
  return (
    <MenuSection
      key={entry.id}
      id={entry.id}
      {...(entry.selectionMode && { selectionMode: entry.selectionMode })}
      {...(entry.selectedKeys && { selectedKeys: new Set<Key>(entry.selectedKeys) })}
      {...(entry.onSelectionChange && {
        onSelectionChange: (keys: 'all' | Set<Key>) => {
          const all = entry.items.flatMap((i) => (i.kind === 'separator' ? [] : [i.id]));
          entry.onSelectionChange?.(keys === 'all' ? all : [...keys].map(String));
        },
      })}
    >
      {entry.title !== undefined && <Header className={styles.sectionHeader}>{entry.title}</Header>}
      {entry.items.map((i) => renderEntry(i, onAction))}
    </MenuSection>
  );
}

export interface MenuListProps {
  readonly entries: readonly MenuEntry[];
  /** Accessible name of the menu. */
  readonly label: string;
  readonly onAction: (id: string) => void;
  readonly onClose?: (() => void) | undefined;
  /** Focus an item on mount (context menus; MenuTrigger handles this itself). */
  readonly focusOnOpen?: 'first' | 'last' | undefined;
}

/** The menu itself (APG menu): arrows, Home/End, type-ahead, → opens a submenu, ← / Esc close it. */
export function MenuList({
  entries,
  label,
  onAction,
  onClose,
  focusOnOpen,
}: MenuListProps): ReactNode {
  return (
    <AriaMenu
      aria-label={label}
      className={styles.menu}
      onAction={(key) => {
        onAction(String(key));
      }}
      {...(onClose && { onClose })}
      {...(focusOnOpen && { autoFocus: focusOnOpen })}
    >
      {entries.map((e) => renderEntry(e, onAction))}
    </AriaMenu>
  );
}

export interface MenuButtonProps extends MenuListProps {
  /** Icon of the trigger button; its accessible name is `label`. */
  readonly icon?: IconName | undefined;
}

/** An icon button that opens a menu ("More actions"). */
export function MenuButton({
  icon = 'more',
  label,
  entries,
  onAction,
}: MenuButtonProps): ReactNode {
  return (
    <MenuTrigger>
      <IconButton icon={icon} label={label} />
      <PopoverSurface placement="bottom end">
        <MenuList entries={entries} label={label} onAction={onAction} />
      </PopoverSurface>
    </MenuTrigger>
  );
}
